/**
 * 语境义人工盲标工作台。
 *
 * 两步，中间必须由真人操作，脚本不替人判断义项：
 *   node scripts/sense-label.mjs              # 生成 data/eval/blind.html
 *   打开 blind.html，逐条点选，点「导出标注」下载 JSONL
 *   node scripts/sense-label.mjs --import=下载的.jsonl
 *
 * 盲标页不嵌 teacher 标签、不嵌打分器结果、不嵌各义项的得分；
 * 义项顺序按固定种子打乱，避免「首义项」位置形成锚定。
 * 导入只接受 goldSource=human 且 id 与骨架完全一致的条目，
 * 未标的条目保持 teacher 不动，绝不把 teacher 提升成人工标签。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GOLD_FILE = path.join(ROOT, 'data', 'eval', 'sense-gold.jsonl');
const SHEET_FILE = path.join(ROOT, 'data', 'eval', 'blind.html');

const args = process.argv.slice(2);
const importFlag = args.find((arg) => arg.startsWith('--import='));

async function readJsonl(file) {
  return (await readFile(file, 'utf8'))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line));
}

/** 固定种子洗牌，保证每次生成的盲标页顺序一致、可复现。 */
function shuffle(items, seed = 20261203) {
  const out = [...items];
  let state = seed >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function renderSheet(items) {
  const data = JSON.stringify(
    items.map((item) => ({
      id: item.id,
      word: item.word,
      sentence: item.sentence,
      senses: shuffle(item.senses, ...[...item.id].map((c) => c.charCodeAt(0))),
    })),
  );
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>语境义盲标 · wordmark</title>
<style>
  :root { color-scheme: light; font: 15px/1.6 -apple-system, "PingFang SC", sans-serif; }
  body { max-width: 720px; margin: 2rem auto; padding: 0 1.25rem 6rem; color: #16212b; }
  h1 { font-size: 1.35rem; margin-bottom: .25rem; }
  .hint { color: #5c6b79; font-size: .9rem; margin: 0 0 1rem; }
  .bar { position: sticky; top: 0; background: #fff; padding: .6rem 0; border-bottom: 1px solid #dde4ea; z-index: 2; }
  .count { font-variant-numeric: tabular-nums; font-weight: 600; }
  button { font: inherit; padding: .45rem .8rem; border: 1px solid #b6c3cd; border-radius: 6px; background: #fff; cursor: pointer; }
  button.primary { background: #0f6d77; border-color: #0f6d77; color: #fff; }
  .card { border: 1px solid #dde4ea; border-radius: 10px; padding: 1rem 1.1rem; margin: 1rem 0; }
  .card.done { border-color: #7fb7ac; background: #f4fbf8; }
  .meta { font-size: .82rem; color: #6b7884; }
  .sentence { font-size: 1.1rem; margin: .6rem 0 1rem; }
  .sentence b { color: #0f6d77; }
  .options label { display: block; padding: .45rem .6rem; border-radius: 6px; cursor: pointer; }
  .options label:hover { background: #f1f5f8; }
  .options input { margin-right: .55rem; }
  footer { position: fixed; bottom: 0; left: 0; right: 0; background: #fff; border-top: 1px solid #dde4ea; padding: .8rem; text-align: center; }
</style>
</head>
<body>
<h1>语境义盲标</h1>
<p class="hint">只看句子和义项，判断这个词在这句话里是哪个意思。首义项位置已打乱；页面不含 teacher 标签与打分器结果。进度自动存本机浏览器。</p>
<div class="bar">已标 <span class="count" id="done">0</span> / ${items.length} &nbsp;<button id="jump">跳到未标</button></div>
<div id="list"></div>
<footer><button class="primary" id="export">导出标注（JSONL）</button></footer>
<script>
const ITEMS = ${data};
const KEY = 'wordmark:sense-blind:v1';
const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
const answers = saved.answers || {};
function persist() { localStorage.setItem(KEY, JSON.stringify({ answers })); }
function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
function marked(text, word) {
  const i = text.toLowerCase().indexOf(word.toLowerCase());
  if (i < 0) return escapeHtml(text);
  return escapeHtml(text.slice(0, i)) + '<b>' + escapeHtml(text.slice(i, i + word.length)) + '</b>' + escapeHtml(text.slice(i + word.length));
}
function render() {
  document.getElementById('list').innerHTML = ITEMS.map((item, index) => {
    const chosen = answers[item.id];
    const options = item.senses.map((sense, i) =>
      '<label><input type="radio" name="' + item.id + '" value="' + i + '"' + (chosen === i ? ' checked' : '') + '>' + escapeHtml(sense) + '</label>'
    ).join('') + '<label><input type="radio" name="' + item.id + '" value="none"' + (chosen === 'none' ? ' checked' : '') + '>以上都不对 / 无合适义项</label>';
    return '<div class="card' + (chosen !== undefined ? ' done' : '') + '" id="card-' + index + '">' +
      '<div class="meta">#' + (index + 1) + ' · ' + escapeHtml(item.id) + '</div>' +
      '<div class="sentence">' + marked(item.sentence, item.word) + '</div>' +
      '<div class="options">' + options + '</div></div>';
  }).join('');
  document.querySelectorAll('.options input').forEach((input) => input.addEventListener('change', (e) => {
    const value = e.target.value === 'none' ? 'none' : Number(e.target.value);
    answers[e.target.name] = value;
    persist();
    e.target.closest('.card').classList.add('done');
    document.getElementById('done').textContent = Object.keys(answers).length;
  }));
  document.getElementById('done').textContent = Object.keys(answers).length;
}
document.getElementById('jump').onclick = () => {
  const index = ITEMS.findIndex((item) => answers[item.id] === undefined);
  if (index < 0) return alert('全部标完了');
  document.getElementById('card-' + index).scrollIntoView({ behavior: 'smooth', block: 'center' });
};
document.getElementById('export').onclick = () => {
  const missing = ITEMS.filter((item) => answers[item.id] === undefined).length;
  if (missing > 0 && !confirm('还有 ' + missing + ' 条未标，只导出已标部分？')) return;
  const lines = ITEMS.filter((item) => answers[item.id] !== undefined).map((item) => JSON.stringify({
    id: item.id, word: item.word, sentence: item.sentence, senses: item.senses,
    gold: answers[item.id], goldSource: 'human',
  }));
  if (lines.length === 0) return alert('没有可导出的标注');
  const url = URL.createObjectURL(new Blob([lines.join('\\n') + '\\n'], { type: 'application/x-ndjson' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'sense-human.jsonl'; a.click();
  URL.revokeObjectURL(url);
};
render();
</script>
</body>
</html>
`;
}

async function importLabels(file) {
  const base = await readJsonl(GOLD_FILE);
  const labels = await readJsonl(file);
  if (labels.length === 0) throw new Error('导入文件为空');

  const byId = new Map(base.map((item) => [item.id, item]));
  const seen = new Set();
  let changed = 0;
  for (const item of labels) {
    if (item.goldSource !== 'human') throw new Error(`${item.id}: goldSource 必须是 human`);
    if (seen.has(item.id)) throw new Error(`${item.id}: 标注重复`);
    seen.add(item.id);
    const target = byId.get(item.id);
    if (!target) throw new Error(`${item.id}: 不在标注骨架里`);
    if (item.gold !== 'none' && (!Number.isInteger(item.gold) || item.gold < 0 || item.gold >= target.senses.length)) {
      throw new Error(`${item.id}: gold 越界（应为 0..${target.senses.length - 1} 或 none）`);
    }
    if (JSON.stringify(item.senses) !== JSON.stringify(target.senses)) {
      throw new Error(`${item.id}: 义项列表与骨架不一致，可能是盲标页与数据不同步`);
    }
    target.gold = item.gold;
    target.goldSource = 'human';
    changed += 1;
  }
  await writeFile(GOLD_FILE, `${base.map((item) => JSON.stringify(item)).join('\n')}\n`, 'utf8');
  const human = base.filter((item) => item.goldSource === 'human').length;
  console.log(`✓ 导入 ${changed} 条人工标注 → ${path.relative(ROOT, GOLD_FILE)}`);
  console.log(`  当前人工集 ${human} / ${base.length} 条；teacher 条目保持不变。`);
  if (human < 20) console.log('  人工集不足 20 条，配对 bootstrap 仍不可作为上线依据。');
}

async function main() {
  if (importFlag) return importLabels(path.resolve(ROOT, importFlag.slice('--import='.length)));
  const gold = await readJsonl(GOLD_FILE);
  await writeFile(SHEET_FILE, renderSheet(gold), 'utf8');
  console.log(`✓ 盲标页已生成 → ${path.relative(ROOT, SHEET_FILE)}`);
  console.log('  在浏览器里打开逐条点选，导出 sense-human.jsonl 后跑：');
  console.log('  node scripts/sense-label.mjs --import=<下载文件>');
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
});
