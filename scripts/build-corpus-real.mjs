/**
 * 从缓存的真实文章提取句子，用合并词表统计 CET-4 生词密度。
 *
 * 用法：node scripts/build-corpus-real.mjs <文章目录>
 * 正文区域与句子切分复用 scripts/try-article.mjs 的启发式；
 * 只输出「含至少一个 CET-4 生词」的句子，并附带密度与来源。
 *
 * 密度口径：hard / total * 100（每 100 词里的 CET-4 生词数）。
 * 目标 3-5，过密（>8）或过疏（<2）的句子在下游筛选时剔除。
 */

import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORDS = path.join(ROOT, 'data', 'corpus', 'words.jsonl');
const OUT = path.join(ROOT, 'data', 'corpus', 'real-articles.jsonl');

const dir = process.argv[2];
if (!dir) {
  console.error('用法：node scripts/build-corpus-real.mjs <文章目录>');
  process.exit(1);
}

const words = (await readFile(WORDS, 'utf8'))
  .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
const levels = new Map(words.map((w) => [w.word, w.level]));

const FUNCTION_WORDS = new Set(
  `the a an and or but if so as of to in on at by for with from into over under about after before between during
   without within across behind beyond up down out off again further then once here there when where why how all any
   both each few more most other some such no nor not only own same than too very can will just should now
   i me my we our you your he him his she her it its they them their this that these those who whom which what whose
   is am are was were be been being have has had having do does did doing would could shall may might must
   one two three four five six seven eight nine ten first second third next last many much every another
   don't didn't doesn't isn't aren't wasn't weren't can't couldn't won't wouldn't shouldn't it's that's
   i'm i've you're you've we're they're he's she's there's what's let's`
    .split(/\s+/).filter((word) => word !== ''),
);

function mainRegion(document) {
  for (const selector of ['article', '[role="main"]', 'main', '.post-content, .entry-content, .article-body']) {
    const element = document.querySelector(selector);
    if (element && (element.textContent ?? '').length > 800) return element;
  }
  return document.body;
}

function extractSentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40 && s.length <= 400 && /[a-zA-Z]/.test(s));
}

function analyze(sentence) {
  const tokens = sentence
    .match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? [];
  const content = tokens
    .map((raw) => raw.replace(/['\u2019]/g, '').toLowerCase())
    .filter((w) => w.length >= 3 && !FUNCTION_WORDS.has(w));
  const hard = content.filter((w) => (levels.get(w) ?? '') === 'cet4');
  return {
    total: content.length,
    hard: hard.length,
    words: [...new Set(hard)],
    density: content.length ? Number((hard.length / content.length * 100).toFixed(1)) : 0,
  };
}

const files = (await readdir(dir)).filter((f) => /\.(html|txt)$/.test(f));
const out = [];
for (const file of files) {
  const raw = await readFile(path.join(dir, file), 'utf8');
  let text;
  if (file.endsWith('.html')) {
    const dom = new JSDOM(raw);
    text = mainRegion(dom.window.document).textContent ?? '';
  } else text = raw;
  const sentences = extractSentences(text);
  for (const sentence of sentences) {
    const stat = analyze(sentence);
    if (stat.hard === 0 || stat.total < 10) continue;
    out.push({ word: stat.words[0], sentence, level: 'cet4', source: `real:${file}`,
      hardWords: stat.words, total: stat.total, hard: stat.hard, density: stat.density });
  }
  console.log(`${file}: ${sentences.length} 句 → ${out.filter((r) => r.source === `real:${file}`).length} 句含生词`);
}

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, `${out.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
const inBand = out.filter((r) => r.density >= 3 && r.density <= 8).length;
const coverage = new Set(out.flatMap((r) => r.hardWords));
console.log(`✓ ${out.length} 句 → ${path.relative(ROOT, OUT)}`);
console.log(`  密度 3-8 的句子 ${inBand} 条；覆盖生词 ${coverage.size} 个`);
