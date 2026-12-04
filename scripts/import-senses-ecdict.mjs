/**
 * 从 ECDICT（stardict.db）给「人工整理分片里没有多义项的词」补义项。
 *
 * map.md「Not yet specified」的那 437 条：`data/parts/` 人工词条里，`data/senses/cet4.json`
 * 没覆盖的词——恰是最该判义项的难词，但 TypeWords 只开源了 CET-4 一份词库，缺的上游
 * 数据在这批词上没有来源。ECDICT（skywind3000/ECDICT，MIT）的 `translation` 字段按
 * 「词性 释义, 释义」分行，天然是多义项形状，作为这批词的义项来源。
 *
 * 规则：
 * - 只补 `data/senses/cet4.json` 里**没有**的词，绝不覆盖已有条目；
 * - 每行按词性归组，一个词性组 = 一个义项组（组内「，」分隔的同义词并为一个义项），
 *   与 import-senses.mjs 的 cleanGroup 同一套原子化；
 * - 带「[标签]」的行（[化] [经] [医] 等领域限定）整行丢弃——领域义项对阅读场景是噪声；
 * - 形状约束同 schema：≤6 条/词、单义项 ≤3 原子、单原子 ≤10 字。
 *
 * 用法（先 `gh release download 1.0.28 -R skywind3000/ECDICT -p ecdict-sqlite-28.zip`
 * 并解压到 .tmp-ref/ECDICT/）：
 *   node scripts/import-senses-ecdict.mjs
 */

import { readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MAX_SENSES_PER_WORD } from './senses-schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join(ROOT, '.tmp-ref', 'ECDICT', 'stardict.db');
const SENSES_FILE = path.join(ROOT, 'data', 'senses', 'cet4.json');

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

function cleanGroup(text) {
  const atoms = String(text)
    .normalize('NFKC')
    .replace(/<[^>]*>/g, '')
    .replace(/[[【][^\]】]*[\]】]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/^[a-zA-Z.]+/, '')
    .split(/[，,、]/)
    .map((atom) => atom.replace(/[^\u4e00-\u9fff]/g, '').trim())
    .filter((atom) => atom !== '')
    .map((atom) => ([...atom].length > 10 ? [...atom].slice(0, 10).join('') : atom));
  const unique = [...new Set(atoms)].slice(0, 3);
  return unique.length === 0 ? null : unique.join('/');
}

/** ECDICT 一条 translation → 义项数组。按词性行分组；带 [标签] 的行先丢，全被丢时再保留。
 *
 * `gloss` 是词表里那条压缩展示释义：把它对得上的义项排到第一，回退到首项时与页内展示一致
 * （spec 02 Q3「好的那一项永远在选项里」——虽然 `senses[0] === gloss` 的硬校验已随
 * 「义项表由服务端持有」作废，顺序仍然值得对齐）。
 */
export function sensesFromTranslation(translation, gloss = '') {
  const lines = String(translation ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const general = lines.filter((line) => !/^[[][^[\]]+]\s*/.test(line));
  // 只有领域义项的词（durability 的 "[计] 耐久性, 耐用性, 持久性"）不能整词丢掉，退而用它们
  const candidates = general.length > 0 ? general : lines;
  const senses = [];
  const seen = new Set();
  for (const line of candidates) {
    const sense = cleanGroup(line);
    if (!sense) continue;
    // vt./vi. 常给同一组同义词（如 abate 的两行），按原子集合去重而非字面去重
    const key = sense.split('/').sort().join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    senses.push(sense);
    if (senses.length >= MAX_SENSES_PER_WORD) break;
  }
  return alignToGloss(coalesce(senses), gloss);
}

/**
 * 合并「意思相同、只是 ECDICT 按词性分了行」的义项：
 * `shove` 的 `推/挤` 与 `推挤/猛推/强使`、`sweep` 的 `扫除/打扫/肃清` 与 `扫/打扫/袭击`
 * 都在讲同一件事（ECTICT 的 vt./vi./n. 分行）。判定 = 共享任一原子（子串包含算共享），
 * 合并后保留原子最多的那组，不把同义词堆成一大条。
 *
 * 不合并的边界：完全不共享原子的两条（`cause` 的「原因/目标」与「引起/使产生」）
 * 是不同的义项，必须留着——那正是语境义要区分的东西。
 */
export function coalesce(senses) {
  const atomsOf = (sense) => sense.split('/');
  const shares = (a, b) =>
    atomsOf(a).some((x) => atomsOf(b).some((y) => x.includes(y) || y.includes(x)));
  const kept = [];
  for (const sense of senses) {
    const host = kept.find((other) => shares(other, sense));
    if (host === undefined) {
      kept.push(sense);
      continue;
    }
    if (atomsOf(sense).length > atomsOf(host).length) kept[kept.indexOf(host)] = sense;
  }
  return kept;
}

/** 把与 `gloss` 共享原子最多的义项提到首位；对不上时保持 ECDICT 的原顺序。
 *
 * 这里**不**把 `gloss` 本身补成一条义项：`ambiguous` 的 gloss「模糊的」与 ECDICT 的
 * 「不明确的/模棱两可的」是同一条义项，补进去只会造出一个假的多义项——服务端为它多做一次
 * 前向，得出来的两选项语义相同。真正单义的词因此只会剩一条，由调用方跳过不写表。
 */
export function alignToGloss(senses, gloss) {
  const glossAtoms = String(gloss ?? '')
    .replace(/[；;]/g, ',')
    .split(/[,，、/]/)
    .map((atom) => atom.trim())
    .filter((atom) => atom.length >= 2);
  if (senses.length < 2 || glossAtoms.length === 0) return senses;
  const score = (sense) => {
    const atoms = sense.split('/');
    return glossAtoms.reduce(
      (total, g) => total + (atoms.some((a) => a.includes(g) || g.includes(a)) ? 1 : 0),
      0,
    );
  };
  const scored = senses.map((sense, index) => ({ sense, index, score: score(sense) }));
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.score === 0) return senses;
  return [best.sense, ...senses.filter((_, index) => index !== best.index)];
}

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function main() {
  if (!(await exists(DB))) {
    fail(`找不到 ${DB}。先从 https://github.com/skywind3000/ECDICT/releases/tag/1.0.28\n` +
      `  下载 ecdict-sqlite-28.zip 解压到 .tmp-ref/ECDICT/，再重跑本脚本。`);
  }
  if (!(await exists(SENSES_FILE))) fail(`找不到 ${SENSES_FILE}`);

  const table = JSON.parse(await readFile(SENSES_FILE, 'utf8'));

  const words = [];
  for (const part of ['1', '2', '3', '4', '5', '6', '7']) {
    const file = path.join(ROOT, 'data', 'parts', `dict-part-${part}.json`);
    for (const entry of JSON.parse(await readFile(file, 'utf8'))) {
      const word = String(entry.word ?? '').trim().toLowerCase();
      if (/^[a-z]+$/.test(word)) words.push(word);
    }
  }
  const missing = [...new Set(words)].filter((word) => !(word in table));
  console.log(`人工分片 ${new Set(words).size} 词，其中 ${missing.length} 个没有义项条目，从 ECDICT 补齐…`);

  const script = buildQueryScript(missing);
  let rows;
  try {
    const jsonOut = execFileSync('sqlite3', [DB], { input: script, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    rows = JSON.parse(jsonOut).map((row) => [row.word, row.translation ?? '']);
  } catch (error) {
    fail(`sqlite3 查询失败：${error.message}`);
  }

  const byWord = new Map(rows.map(([word, translation]) => [word.toLowerCase(), translation]));
  const glossOf = new Map();
  for (const part of ['1', '2', '3', '4', '5', '6', '7']) {
    const file = path.join(ROOT, 'data', 'parts', `dict-part-${part}.json`);
    for (const entry of JSON.parse(await readFile(file, 'utf8'))) {
      glossOf.set(String(entry.word ?? '').trim().toLowerCase(), String(entry.gloss ?? ''));
    }
  }

  let added = 0;
  let multi = 0;
  let stillMissing = [];
  for (const word of missing) {
    const translation = byWord.get(word);
    if (!translation) {
      stillMissing.push(word);
      continue;
    }
    const senses = sensesFromTranslation(translation, glossOf.get(word) ?? '');
    if (senses.length === 0) {
      stillMissing.push(word);
      continue;
    }
    table[word] = senses;
    added += 1;
    if (senses.length >= 2) multi += 1;
  }

  await writeFile(SENSES_FILE, `${JSON.stringify(table)}\n`, 'utf8');
  console.log(`✓ 补 ${added} 词（其中 ${multi} 个 2 义项以上），义项表共 ${Object.keys(table).length} 词 → data/senses/cet4.json`);
  if (stillMissing.length > 0) {
    console.log(`⚠ ${stillMissing.length} 个词 ECDICT 无有效义项：${stillMissing.slice(0, 20).join(', ')}${stillMissing.length > 20 ? ' …' : ''}`);
  }
  for (const word of ['cause', 'consider', 'effect', 'ambiguous', 'abate']) {
    if (table[word]) console.log(`  ${word.padEnd(12)} ${table[word].join(' | ')}`);
  }
}

/** 生成一段 SQL：JSON 输出，交给 sqlite3 批量执行。 */
function buildQueryScript(missing) {
  const quoted = missing.map((word) => `'${word.replace(/'/g, "''")}'`).join(',');
  return [
    '.mode json',
    `SELECT word, COALESCE(translation,'') AS translation FROM stardict WHERE LOWER(word) IN (${quoted});`,
  ].join('\n') + '\n';
}

// 只有直接运行时才执行导入；被测试 import 时只导出纯函数。
const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) await main();
