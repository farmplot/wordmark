import { readFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const OUT = process.argv[2] ?? '/tmp/articles.jsonl';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, attempts = 4) {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) return { status: r.status, text: null };
      return { status: 200, text: await r.text() };
    } catch (e) {
      if (i === attempts - 1) return { status: 0, text: null, err: e.message };
      await sleep(2000 * (i + 1));
    }
  }
}

function extractArticle(html) {
  const title = (html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '').replace(/\s*-\s*Chinadaily\.com\.cn\s*$/, '').trim();
  const start = html.search(/<div[^>]*id="Content"[^>]*>/);
  if (start < 0) return { title, paragraphs: [] };
  const rest = html.slice(start);
  const scriptEnd = rest.search(/<script/);
  const body = (scriptEnd > 0 ? rest.slice(0, scriptEnd) : rest)
    .replace(/<style[\s\S]*?<\/style>/g, '');
  const paras = [];
  for (const p of body.split(/<\/p>/)) {
    const text = p
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&ldquo;/g, '\u201c').replace(/&rdquo;/g, '\u201d')
      .replace(/&rsquo;/g, '\u2019').replace(/&mdash;/g, '\u2014')
      .replace(/&#?\w+;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length < 60 || /[\u4e00-\u9fff]/.test(text)) continue;
    if (/\b(click|photo|tuchong|getty|CFP|Xinhua|AFP|Reuters|contributor|follow us)\b/i.test(text) && text.length < 120) continue;
    paras.push(text);
  }
  return { title, paragraphs: paras };
}

const SECTIONS = ['world', 'china', 'opinion', 'business', 'sports', 'travel', 'life', 'culture'];
const seen = new Set();
if (existsSync(OUT)) {
  for (const line of (await readFile(OUT, 'utf8')).trim().split('\n')) {
    try { seen.add(JSON.parse(line).id); } catch { /* 跳过坏行 */ }
  }
}

const urls = [];
for (const sec of SECTIONS) {
  for (let p = 1; p <= 16; p++) {
    const { status, text } = await fetchText(`https://www.chinadaily.com.cn/${sec}/page_${p}.html`);
    if (status !== 200 || !text) { console.log(`listing ${sec}/${p}: ${status}`); continue; }
    const found = [...new Set([...text.matchAll(/((?:https?:\/\/www\.chinadaily\.com\.cn)?\/a\/\d{6}\/\d{2}\/WS\w+\.html)/g)].map((m) => (m[1].startsWith('http') ? m[1] : `https://www.chinadaily.com.cn${m[1]}`)))];
    for (const u of found) if (!seen.has(u) && !urls.includes(u)) urls.push(u);
    console.log(`listing ${sec}/${p}: ${found.length} links`);
    await sleep(400);
  }
}
console.log(`articles to fetch: ${urls.length} (done: ${seen.size})`);

let ok = 0, fail = 0, empty = 0;
for (let i = 0; i < urls.length; i++) {
  const { status, text } = await fetchText(urls[i]);
  if (status !== 200 || !text) { fail++; continue; }
  const { title, paragraphs } = extractArticle(text);
  if (paragraphs.length === 0) { empty++; continue; }
  await appendFile(OUT, JSON.stringify({ id: urls[i], title, paragraphs }) + '\n');
  ok++;
  if ((i + 1) % 20 === 0) console.log(`progress ${i + 1}/${urls.length} ok=${ok} fail=${fail} empty=${empty}`);
  await sleep(800);
}
console.log(`DONE ok=${ok} fail=${fail} empty=${empty} total_saved=${seen.size + ok}`);
