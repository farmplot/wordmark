/**
 * 合并语料：真实文章句 + 词典例句 → data/corpus/corpus.jsonl；未覆盖词 → gap.jsonl。
 *
 * 语料行格式：{ word, sentence, translation, level, source, density? }
 *  - source=real:<文章>   来自真实文章，density 为每百词生词数，hardWords 列出句内全部生词
 *  - source=dict          来自 KyleBing/english-vocabulary 自带例句（BSD-3-Clause）
 *
 * 用法：node scripts/build-corpus-merge.mjs
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'corpus');
const WORDS = path.join(DIR, 'words.jsonl');
const REAL_SOURCES = ['real-articles.jsonl', 'i21st-sentences.jsonl', 'cd-sentences.jsonl'];
const DICT_EXTRA = path.join(DIR, 'dict-extra.jsonl');
const CORPUS = path.join(DIR, 'corpus.jsonl');
const GAP = path.join(DIR, 'gap.jsonl');
const META = path.join(DIR, 'meta.json');

const words = (await readFile(WORDS, 'utf8'))
  .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
const real = (await Promise.all(
  REAL_SOURCES.map(async (f) => (await readFile(path.join(DIR, f), 'utf8'))
    .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line))),
)).flat();

const covered = new Set(real.flatMap((r) => r.hardWords));
const rows = real.map((r) => ({
  word: r.word,
  sentence: r.sentence,
  translation: '',
  level: r.level,
  source: r.source,
  density: r.density,
  hardWords: r.hardWords,
}));

for (const w of words) {
  if (w.level !== 'cet4' || w.sentences.length === 0) continue;
  for (const s of w.sentences) {
    rows.push({ word: w.word, sentence: s.en, translation: s.zh, level: 'cet4', source: 'dict' });
  }
  covered.add(w.word);
}

for (const line of (await readFile(DICT_EXTRA, 'utf8')).split('\n')) {
  if (line.trim() === '') continue;
  const s = JSON.parse(line);
  if (!s.en || s.en.trim().length < 20) continue;
  rows.push({ word: s.word, sentence: s.en, translation: s.zh, level: 'cet4', source: `dict:${s.srcFile}` });
  covered.add(s.word);
}

const gap = words
  .filter((w) => w.level === 'cet4' && !covered.has(w.word))
  .map((w) => ({ word: w.word, gloss: w.gloss, pos: w.pos }));

await writeFile(CORPUS, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
await writeFile(GAP, `${gap.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

const perWord = new Map();
for (const r of rows) perWord.set(r.word, (perWord.get(r.word) ?? 0) + 1);
const occurrences = [...perWord.values()];
const meta = {
  generatedAt: new Date().toISOString(),
  wordsTotal: words.length,
  cet4Total: words.filter((w) => w.level === 'cet4').length,
  corpusRows: rows.length,
  sources: {
    'real:greatwork.html': 'paulgraham.com/greatwork.html（作者公开博客）',
    'real:samaltman.html': 'blog.samaltman.com/how-to-be-successful（作者公开博客）',
    'real:danluu.html': 'danluu.com/why-benchmark/（作者公开博客）',
    'real:i21st:*': '21英语网 www.i21st.cn/article/{story,shuangyu}（双语新闻，学习用途转载）',
    'real:chinadaily:*': 'chinadaily.com.cn world/china/opinion/business 频道（英文新闻）',
    dict: 'KyleBing/english-vocabulary，BSD-3-Clause，full_line_jsonl/sentence/正序/四级.jsonl',
    'dict:高中/考研/六级': '同上仓库高中/考研/六级例句文件，按本词表过滤后存为 dict-extra.jsonl',
  },
  densityTarget: { per100Words: '3-5', minOccurrencesPerWord: 3 },
  coverage: {
    coveredWords: covered.size,
    gapWords: gap.length,
    densityBandRows: real.filter((r) => r.density >= 3 && r.density <= 8).length,
    wordOccurrences: { min: Math.min(...occurrences), median: occurrences.sort((a, b) => a - b)[Math.floor(occurrences.length / 2)], max: Math.max(...occurrences) },
  },
  gapNextStep: '剩余 88 个缺口词（多为 ankle/bacon 等具体名词，新闻语料罕见）：对 gap.jsonl 接入 LLM 造句后并入 corpus.jsonl（source=generated），重跑本脚本刷新统计。真实新闻句无成对译文；i21st 双语页的中文对照在抓取时未保留，如需可扩展抓取器回填。',
};
await writeFile(META, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

console.log(`✓ 语料 ${rows.length} 行 → ${path.relative(ROOT, CORPUS)}`);
console.log(`  覆盖生词 ${covered.size}，缺口 ${gap.length} → ${path.relative(ROOT, GAP)}`);
console.log(`  每词出现次数 min/median/max = ${meta.coverage.wordOccurrences.min}/${meta.coverage.wordOccurrences.median}/${meta.coverage.wordOccurrences.max}`);
