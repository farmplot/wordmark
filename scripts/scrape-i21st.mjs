import { writeFile, readFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const OUT = process.argv[2] ?? '/tmp/articles.jsonl';
const IDX = '/tmp/wm-corpus/i21st-index-ids.json';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
const CJK = /[\u4e00-\u9fff]/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, attempts = 4) {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) return { status: r.status, text: null };
      return { status: 200, text: await r.text() };
    } catch (e) {
      if (i === attempts - 1) return { status: 0, text: null, err: e.message };
      await sleep(1500 * (i + 1));
    }
  }
}

function decode(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&ldquo;/g, '\u201c')
    .replace(/&rdquo;/g, '\u201d')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#?\w+;/g, ' ');
}

function extractEnglish(html) {
  const title = (html.match(/<span class="TitleCn_1">([\s\S]*?)<\/span>/)?.[1] ?? '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
  const m = html.match(/<div class='artcontent[^']*'>([\s\S]*?)<!--\s*正文结束\s*-->/)
    ?? html.match(/<div class='artcontent[^']*'>([\s\S]*?)<\/div>\s*<div/);
  if (!m) return { title, paragraphs: [] };
  const body = m[1].replace(/<script[\s\S]*?<\/script>/g, '').replace(/<audio[^>]*><\/audio>/g, '');
  const paras = [];
  for (const p of body.split(/<\/p>/)) {
    const text = decode(p.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const stripped = text
      .replace(/\([^)]*[\u4e00-\u9fff][^)]*\)|（[^）]*[\u4e00-\u9fff][^）]*）/g, '')
      .replace(/[\u4e00-\u9fff][\u4e00-\u9fff\w\s]{0,6}(?=\s|$|,|\.)/g, ' ');
    if (text.length < 40 || CJK.test(stripped)) continue;
    if (!/[a-zA-Z]{3}/.test(text)) continue;
    paras.push(text);
  }
  return { title, paragraphs: paras };
}

let indexIds = existsSync(IDX) ? JSON.parse(await readFile(IDX, 'utf8')) : {};
const channels = ['shuangyu', 'story', 'info'];
for (const ch of channels) {
  const max = indexIds[ch]?.maxPage ?? 1;
  for (let p = 1; p <= max + 2; p++) {
    const key = `${ch}:${p}`;
    if (indexIds[key]) continue;
    const { status, text } = await fetchText(`https://www.i21st.cn/article/${ch}/index_${p}.html`);
    if (status !== 200) {
      if (!indexIds[ch]) indexIds[ch] = { maxPage: p - 1 };
      break;
    }
    const ids = [...new Set([...text.matchAll(new RegExp(`/article/${ch}/(\\d+)_1\\.html`, 'g'))].map((m) => m[1]))];
    indexIds[key] = ids;
    const pages = [...new Set([...text.matchAll(/index_(\d+)\.html/g)].map((m) => Number(m[1])))];
    indexIds[ch] = { maxPage: Math.max(indexIds[ch]?.maxPage ?? 0, ...pages) };
    await writeFile(IDX, JSON.stringify(indexIds));
    console.log(`index ${ch}/${p}: ${ids.length} articles, maxPage=${indexIds[ch].maxPage}`);
    await sleep(300);
  }
}
await writeFile(IDX, JSON.stringify(indexIds));

const seen = new Set();
if (existsSync(OUT)) {
  for (const line of (await readFile(OUT, 'utf8')).trim().split('\n')) {
    try { seen.add(JSON.parse(line).id); } catch { /* 跳过坏行 */ }
  }
}

const articles = [];
for (const ch of channels) {
  for (const [key, ids] of Object.entries(indexIds)) {
    if (!key.startsWith(`${ch}:`) || key === ch) continue;
    if (!Array.isArray(ids)) continue;
    for (const id of ids) {
      const k = `${ch}/${id}`;
      if (!seen.has(k)) articles.push(k);
    }
  }
}
console.log(`total articles to fetch: ${articles.length} (done: ${seen.size})`);

let done = 0, failed = 0, empty = 0;
for (const key of articles) {
  const [ch, id] = key.split('/');
  const { status, text } = await fetchText(`https://www.i21st.cn/article/${ch}/${id}_1.html`);
  done++;
  if (status !== 200 || !text) { failed++; continue; }
  const { title, paragraphs } = extractEnglish(text);
  if (paragraphs.length === 0) { empty++; continue; }
  const date = (text.match(/日期[:：]\s*([\d-]+)/) ?? [])[1] ?? '';
  await appendFile(OUT, JSON.stringify({ id: key, title, date, paragraphs }) + '\n');
  if (done % 20 === 0) console.log(`progress ${done}/${articles.length} failed=${failed} empty=${empty}`);
  await sleep(900);
}
console.log(`DONE fetched=${done - failed - empty} failed=${failed} empty=${empty} total_saved=${seen.size + done - failed - empty}`);
