/**
 * 合并 CET-4 大纲词表：现有 wordmark 词表 + KyleBing/english-vocabulary 四级表。
 *
 * 来源：
 *   - 现有 src/data/dict.zh.json（wordmark 自带，含人工 parts 与 TypeWords 导入）
 *   - KyleBing/english-vocabulary，BSD-3-Clause，full_line_jsonl/sentence/正序/四级.jsonl
 *     https://github.com/KyleBing/english-vocabulary
 *
 * 规则：
 *   - 只收小写 ASCII 纯字母词元（与 build-dict.mjs 一致），专有名词剔除；
 *   - 已存在的词保留原 level 与 gloss（人工/既有优先），新词标 cet4；
 *   - 每条带 source 字段：existing / kylebing；带例句 taken 供语料环节使用。
 *
 * 用法：node scripts/build-corpus-words.mjs <kylebing-jsonl>
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CURRENT = path.join(ROOT, 'src', 'data', 'dict.zh.json');
const OUT = path.join(ROOT, 'data', 'corpus', 'words.jsonl');

const source = process.argv[2];
if (!source) {
  console.error('用法：node scripts/build-corpus-words.mjs <kylebing-jsonl>');
  process.exit(1);
}

const current = JSON.parse(await readFile(CURRENT, 'utf8'));
const common = new Set();
for (const file of ['common-words-a.json', 'common-words-b.json']) {
  const list = JSON.parse(await readFile(path.join(ROOT, 'data', 'reference', file), 'utf8'));
  for (const word of list) common.add(word);
}
const seen = new Map();
for (const entry of current) {
  if (!/^[a-z]+$/.test(entry.word)) continue;
  seen.set(entry.word, {
    word: entry.word,
    level: entry.level,
    gloss: entry.gloss,
    pos: entry.pos ?? '',
    source: 'existing',
    sentences: [],
  });
}

const lines = (await readFile(source, 'utf8')).split('\n').filter((line) => line.trim() !== '');
let added = 0;
for (const line of lines) {
  const row = JSON.parse(line);
  if (!/^[a-z]+$/.test(row.word)) continue;
  if (seen.has(row.word)) continue;
  const gloss = (row.translations ?? [])
    .map((t) => String(t.translation ?? '').trim())
    .find((text) => text !== '') ?? '';
  if (gloss === '') continue;
  const sentences = (row.sentences ?? [])
    .map((s) => ({ en: String(s.sentence ?? '').trim(), zh: String(s.translation ?? '').trim() }))
    .filter((s) => s.en !== '');
  seen.set(row.word, {
    word: row.word,
    level: common.has(row.word) ? 'basic' : 'cet4',
    gloss: gloss.slice(0, 14),
    pos: (row.translations ?? [])[0]?.type ?? '',
    source: 'kylebing',
    sentences,
  });
  added += 1;
}

const words = [...seen.values()].sort((a, b) => a.word.localeCompare(b.word));
await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, `${words.map((w) => JSON.stringify(w)).join('\n')}\n`, 'utf8');
const levels = {};
for (const w of words) levels[w.level] = (levels[w.level] ?? 0) + 1;
console.log(`✓ 合并 ${words.length} 词 → ${path.relative(ROOT, OUT)}（新增 ${added}）`);
console.log(`  难度分布：${JSON.stringify(levels)}`);
console.log(`  带例句 ${words.filter((w) => w.sentences.length > 0).length} 词`);
