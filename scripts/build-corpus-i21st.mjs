/**
 * 从抓取的双语/英文文章提取句子，统计 CET-4 生词密度。
 *
 * 输入：文章 JSONL（{id, title, paragraphs}，id 为 i21st 的通道/编号或 chinadaily 的完整 URL）
 * 输出：data/corpus/i21st-sentences.jsonl
 *
 * 密度口径与 build-corpus-real.mjs 一致：hard / total * 100。
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORDS = path.join(ROOT, 'data', 'corpus', 'words.jsonl');
const INPUT = process.argv[2] ?? '/tmp/wm-corpus/i21st-articles.jsonl';
const OUT_BASE = process.argv[3] ?? (path.basename(INPUT).replace(/-articles\.jsonl$/, '') || 'articles');
const OUT = path.join(ROOT, 'data', 'corpus', `${OUT_BASE}-sentences.jsonl`);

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

function extractSentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40 && s.length <= 400 && /[a-zA-Z]/.test(s));
}

function analyze(sentence) {
  const tokens = sentence.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? [];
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

const articles = (await readFile(INPUT, 'utf8'))
  .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
const unique = new Map(articles.map((a) => [a.id, a]));
const articleList = [...unique.values()];
if (unique.size !== articles.length) console.log(`去重：${articles.length} → ${unique.size} 篇`);

const sourceTag = (id) => `real:${id.startsWith('http') ? `chinadaily:${id}` : `i21st:${id}`}`;

const out = [];
let sentenceCount = 0;
for (const article of articleList) {
  const before = out.length;
  for (const para of article.paragraphs) {
    sentenceCount += extractSentences(para).length;
    for (const sentence of extractSentences(para)) {
      const stat = analyze(sentence);
      if (stat.hard === 0 || stat.total < 10) continue;
      out.push({
        word: stat.words[0],
        sentence,
        level: 'cet4',
        source: sourceTag(article.id),
        articleTitle: article.title,
        hardWords: stat.words,
        total: stat.total,
        hard: stat.hard,
        density: stat.density,
      });
    }
  }
  if (out.length > before) {
    console.log(`${article.id}: ${article.title.slice(0, 30)} → ${out.length - before} 句含生词`);
  }
}

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, `${out.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
const inBand = out.filter((r) => r.density >= 3 && r.density <= 8).length;
const coverage = new Set(out.flatMap((r) => r.hardWords));
console.log(`✓ ${out.length} 句（共扫 ${sentenceCount} 句）→ ${path.relative(ROOT, OUT)}`);
console.log(`  密度 3-8 的句子 ${inBand} 条；覆盖生词 ${coverage.size} 个`);
