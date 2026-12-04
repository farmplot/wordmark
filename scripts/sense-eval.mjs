/**
 * 语境义评测台。
 *
 * 三条硬约束（见 spec #17 的「评测」）：
 * - **切句复用生产源码**：不在本文件里重写一遍切句，而是运行时把 src/core/sentence.ts
 *   转译后导入。评测与线上因此不可能悄悄分叉。
 * - **默认重放**：网络与模型调用落盘缓存，无网可复现；`--record` 才真发请求。
 * - **人工集才算准确率**：teacher 标签只回答「A 比 B 好」，并随报告披露两条噪声。
 *
 * 用法：
 *   node scripts/sense-eval.mjs --init-gold            # 从既有数据集生成 160 条待标注骨架
 *   node scripts/sense-eval.mjs --record               # 真调服务并落盘缓存
 *   node scripts/sense-eval.mjs                        # 默认重放缓存，出表
 *   node scripts/sense-eval.mjs --save=before.json     # 存档
 *   node scripts/sense-eval.mjs --compare=before.json  # 与存档对比
 *
 * 上线门槛：人工集 top1 相对「永远首义项」的提升，配对 bootstrap 的 95% CI 不含 0。
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { transform } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GOLD_FILE = path.join(ROOT, 'data', 'eval', 'sense-gold.jsonl');
const CACHE_DIR = path.join(ROOT, 'data', 'eval', 'cache');
const SENSES_FILE = path.join(ROOT, 'data', 'senses', 'cet4.json');
const DATASET = path.join(ROOT, 'prototype', 'mt-align', 'dataset-v3', 'items.jsonl');
const SENTENCE_TS = path.join(ROOT, 'src', 'core', 'sentence.ts');
const DEFAULT_ENDPOINT = 'http://127.0.0.1:8317';

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a === `--${name}`);
const value = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const RECORD = flag('record') !== undefined;
const INIT_GOLD = flag('init-gold') !== undefined;
const ENDPOINT = value('endpoint', DEFAULT_ENDPOINT).replace(/\/+$/, '');
const SAVE = value('save', null);
const COMPARE = value('compare', null);

/** 真实文章平均 4.67 个义项，留出集只有 3.59；抽样向多义项侧分层，避免小集偏易。 */
const TARGET_PER_BUCKET = { 2: 24, 3: 40, 4: 52, 5: 44 };

async function loadProductionSentence() {
  const source = await readFile(SENTENCE_TS, 'utf8');
  const { code } = await transform(source, { loader: 'ts', format: 'esm' });
  const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  return import(url);
}

async function readJsonl(file) {
  const raw = await readFile(file, 'utf8');
  return raw.trim().split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
}

function stableHash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
}

async function initGold() {
  const [items, senses] = await Promise.all([readJsonl(DATASET), readFile(SENSES_FILE, 'utf8').then(JSON.parse)]);
  const buckets = { 2: [], 3: [], 4: [], 5: [] };
  for (const item of items) {
    const list = senses[item.word];
    if (!list || list.length < 2) continue;
    const count = Math.min(list.length, 5);
    if (!buckets[count]) continue;
    // originalPicked 是 teacher 在原序下的选择，与生产义项表顺序一致。
    if (!Number.isInteger(item.originalPicked) || item.originalPicked < 0 || item.originalPicked >= list.length) continue;
    buckets[count].push({ item, list });
  }

  const picked = [];
  for (const [count, target] of Object.entries(TARGET_PER_BUCKET)) {
    const pool = buckets[count];
    // 固定步距抽样：同一份数据集在任何机器上生成同一份骨架。
    const step = pool.length / target;
    for (let i = 0; i < target && pool.length > 0; i += 1) {
      picked.push(pool[Math.floor(i * step)]);
    }
  }

  await mkdir(path.dirname(GOLD_FILE), { recursive: true });
  const lines = picked.map(({ item, list }) =>
    JSON.stringify({
      id: item.id,
      word: item.word,
      sentence: item.sentence,
      senses: list,
      gold: item.originalPicked,
      goldSource: 'teacher',
    }),
  );
  await writeFile(GOLD_FILE, `${lines.join('\n')}\n`, 'utf8');
  console.log(`✓ 生成 ${lines.length} 条标注骨架 → ${path.relative(ROOT, GOLD_FILE)}`);
  console.log('  goldSource=teacher，只能作相对排序；人工盲标后把 gold 改成下标或 "none"、');
  console.log('  goldSource 改成 "human"，评测台才会计算 top1 与上线门槛。');
  return 0;
}

function validateGold(items) {
  const seen = new Set();
  for (const item of items) {
    if (typeof item.id !== 'string' || item.id === '') throw new Error('gold: id 必须是非空字符串');
    if (seen.has(item.id)) throw new Error(`gold: id 重复 ${item.id}`);
    seen.add(item.id);
    if (typeof item.word !== 'string' || !/^[a-z]+$/.test(item.word)) throw new Error(`gold: ${item.id} 词元非法`);
    if (typeof item.sentence !== 'string' || item.sentence === '') throw new Error(`gold: ${item.id} 缺句子`);
    if (!Array.isArray(item.senses) || item.senses.length < 2) throw new Error(`gold: ${item.id} 的 senses 少于 2 条`);
    if (item.senses.some((s) => typeof s !== 'string' || s === '')) throw new Error(`gold: ${item.id} 有空义项`);
    if (item.gold !== 'none' && (!Number.isInteger(item.gold) || item.gold < 0 || item.gold >= item.senses.length)) {
      throw new Error(`gold: ${item.id} 的 gold 越界（应为下标或 "none"）`);
    }
  }
}

/** 用生产切句定位目标词所在的句子，避免评测句子与线上句子分叉。 */
function productionSentence(sentenceApi, sentence, word) {
  const offset = sentence.toLowerCase().indexOf(word.toLowerCase());
  if (offset < 0) return sentence;
  // 切句在换行/句末标点处分段；目标词落在哪段就取哪段，与 content/sentence-context.ts 一致。
  const spans = sentenceApi.sentenceSpans(sentence);
  const span = spans.find((s) => offset >= s.start && offset < s.end);
  return span ? sentenceApi.sentenceAt(sentence, offset)?.text ?? sentence : sentence;
}

async function cachePath(request) {
  return path.join(CACHE_DIR, `${stableHash(request)}.json`);
}

async function fetchPick(request) {
  const file = await cachePath(request);
  if (!RECORD) {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch {
      return null;
    }
  }
  const response = await fetch(`${ENDPOINT}/select`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ protocolVersion: 1, items: [request] }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) return null;
  const payload = await response.json();
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(payload), 'utf8');
  return payload;
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

/** 配对 bootstrap：逐条比较「打分器命中」与「首义项命中」的差，重采样算 95% CI。 */
function pairedBootstrap(diffs, rounds = 2000) {
  if (diffs.length < 2) return { low: 0, high: 0, mean: 0 };
  let seed = 20260914;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const means = [];
  for (let r = 0; r < rounds; r += 1) {
    let sum = 0;
    for (let i = 0; i < diffs.length; i += 1) sum += diffs[Math.floor(rand() * diffs.length)];
    means.push(sum / diffs.length);
  }
  means.sort((a, b) => a - b);
  return {
    low: means[Math.floor(rounds * 0.025)],
    high: means[Math.floor(rounds * 0.975)],
    mean: diffs.reduce((a, b) => a + b, 0) / diffs.length,
  };
}

function pct(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function table(rows) {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => String(row[col]).length)));
  return rows
    .map((row) => `| ${row.map((cell, i) => String(cell).padEnd(widths[i])).join(' | ')} |`)
    .join('\n');
}

async function main() {
  if (INIT_GOLD) return initGold();

  const [gold, sentenceApi] = await Promise.all([readJsonl(GOLD_FILE), loadProductionSentence()]);
  validateGold(gold);

  const human = gold.filter((item) => item.goldSource === 'human');
  const teacher = gold.filter((item) => item.goldSource !== 'human');

  const results = [];
  let cacheHits = 0;
  let requests = 0;
  const latencies = [];
  for (const item of gold) {
    const sentence = productionSentence(sentenceApi, item.sentence, item.word);
    const request = { id: item.id, sentence, word: item.word };
    const started = Date.now();
    const payload = await fetchPick(request);
    const elapsed = Date.now() - started;
    if (!RECORD) cacheHits += 1;
    else {
      requests += 1;
      latencies.push(elapsed);
    }
    const row = payload?.results?.find((r) => r.id === item.id);
    results.push({ item, row, missing: payload === null });
  }

  const withPick = results.filter((r) => Number.isInteger(r.row?.index) && r.row.index >= 0);
  const fallback = results.filter((r) => r.row?.index === -1);
  const missing = results.filter((r) => r.missing);
  const top1 = (set, humanOnly) =>
    set.filter((r) =>
      (!humanOnly || r.item.goldSource === 'human') &&
      r.item.gold !== 'none' &&
      r.row?.index === r.item.gold,
    ).length;
  const top2 = (set, useHuman) =>
    set.filter((r) => {
      if (!useHuman || r.item.gold === 'none' || !Array.isArray(r.row?.scores)) return false;
      const order = r.row.scores
        .map((score, index) => ({ score, index }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((entry) => entry.index);
      return order.includes(r.item.gold);
    }).length;

  const humanPicked = withPick.filter((r) => r.item.goldSource === 'human');
  const humanNone = results.filter((r) => r.item.goldSource === 'human' && r.item.gold === 'none');
  const diffs = humanPicked
    .filter((r) => r.item.gold !== 'none')
    .map((r) => (r.row.index === r.item.gold ? 1 : 0) - (0 === r.item.gold ? 1 : 0));
  const ci = pairedBootstrap(diffs);
  const baselineHits = humanPicked.filter((r) => r.item.gold === 0).length;
  const scorerHits = top1(humanPicked, true);
  const totalHumanJudged = humanPicked.length + humanNone.length;

  console.log(table([
    ['指标', '值', '口径'],
    ['样本', String(gold.length), `人工 ${human.length} / teacher ${teacher.length}`],
    ['top1（人工集）', totalHumanJudged ? `${scorerHits}/${totalHumanJudged} = ${pct(scorerHits / totalHumanJudged)}` : '—', '仅 goldSource=human'],
    ['top2（人工集）', totalHumanJudged ? `${top2(humanPicked, true)}/${totalHumanJudged}` : '—', '按分数排序前二'],
    ['首义项基线', totalHumanJudged ? `${baselineHits}/${totalHumanJudged} = ${pct(baselineHits / totalHumanJudged)}` : '—', '永远取 senses[0]'],
    ['覆盖率', pct(withPick.length / Math.max(1, gold.length)), '服务端给了下标'],
    ['回退率', pct(fallback.length / Math.max(1, gold.length)), 'index=-1'],
    ['缓存命中', String(cacheHits), RECORD ? '本次为录制模式' : '默认重放，不发请求'],
    ['请求次数', String(requests), RECORD ? '真调服务' : '0（离线）'],
    ['延迟 p50/p95', `${percentile(latencies, 0.5)}/${percentile(latencies, 0.95)}ms`, '仅录制模式'],
  ]));

  if (teacher.length > 0) {
    const teacherPicked = withPick.filter((r) => r.item.goldSource !== 'human');
    const teacherFirst = teacherPicked.filter((r) => r.item.gold === 0).length;
    const teacherScorer = top1(teacherPicked, false);
    console.log('');
    console.log(table([
      ['相对排序（teacher 标签，不是准确率）', '条数'],
      ['打分器与 teacher 标签一致', String(teacherScorer)],
      ['首义项与 teacher 标签一致', String(teacherFirst)],
      ['差值', teacherScorer - teacherFirst >= 0 ? `+${teacherScorer - teacherFirst}` : String(teacherScorer - teacherFirst)],
    ]));
    console.log('噪声披露：① 标签来自 teacher，与方法独立裁判的一致率约 71%；');
    console.log('         ② teacher 输入句子的边界质量差（v1 切句有长文本块），相对排序只回答 A 比 B 好。');
    console.log('「与译文相容率」只作置信度信号，不作准确率。留出集 71.8% 也只作相对指标。');
  }

  console.log('');
  if (human.length === 0) {
    console.log('上线门槛：无法判定——人工集还没有 goldSource=human 的标注。');
    console.log('  做法：node scripts/sense-label.mjs 生成盲标页，导出后 node scripts/sense-label.mjs --import=<文件>。');
  } else if (totalHumanJudged === 0) {
    console.log(`上线门槛：无法判定——已有 ${human.length} 条人工标注，但都没有缓存结果。`);
    console.log('  做法：起本机打分服务后跑 npm run sense:eval:record 录制缓存。');
  } else {
    if (human.length < 20) console.log(`注意：人工集只有 ${human.length} 条，CI 不可作为上线依据。`);
    const pass = ci.low > 0;
    console.log(
      `上线门槛：top1 提升 ${ci.mean >= 0 ? '+' : ''}${(ci.mean * 100).toFixed(1)}pp，` +
        `配对 bootstrap 95% CI [${(ci.low * 100).toFixed(1)}, ${(ci.high * 100).toFixed(1)}]pp → ${pass ? '通过' : '不通过'}`,
    );
  }
  if (missing.length > 0) {
    console.log(`注意：${missing.length} 条没有缓存结果，默认重放下按「没拿到」计；要补录请跑 --record。`);
  }

  const snapshot = {
    savedAt: new Date().toISOString(),
    samples: gold.length,
    human: human.length,
    top1: totalHumanJudged ? scorerHits / totalHumanJudged : null,
    baseline: totalHumanJudged ? baselineHits / totalHumanJudged : null,
    ci,
    coverage: withPick.length / Math.max(1, gold.length),
    fallback: fallback.length / Math.max(1, gold.length),
  };
  if (SAVE) {
    await mkdir(path.dirname(SAVE), { recursive: true });
    await writeFile(SAVE, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    console.log(`已存档 → ${SAVE}`);
  }
  if (COMPARE) {
    const before = JSON.parse(await readFile(COMPARE, 'utf8'));
    const delta = snapshot.top1 === null || before.top1 === null ? 'n/a' : `${((snapshot.top1 - before.top1) * 100).toFixed(1)}pp`;
    console.log(`与 ${COMPARE} 相比：top1 ${pct(before.top1 ?? 0)} → ${pct(snapshot.top1 ?? 0)}（${delta}）`);
  }
  return 0;
}

await main();
