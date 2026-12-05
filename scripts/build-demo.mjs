/**
 * 生成「打开即见释义」的静态示范页。
 *
 * 复用构建产物 dist/content.js 的标注链路（JSDOM 里注入同样的 chrome.storage
 * 桩），把脚本渲染出来的释义节点连同 content.css 一起固化进单个 HTML 文件，
 * 不依赖扩展、不依赖网络。一个档位一页，避免把互斥的标注结果混在一页。
 *
 * 用法：node scripts/build-demo.mjs [--senses]
 *   --senses  连接本机语境义打分服务（npm run sense:serve，127.0.0.1:8317），
 *             把释义替换成按句子挑出的义项；服务没起则静默保持词典义。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SOURCE = path.join(ROOT, '.tmp-articles', 'demo-all-levels.html');
const INDEX = path.join(DIST, 'demo.html');
// 语境义：--senses 打开后，标注链路会把「句子 + 生词」发给本机打分服务
// （npm run sense:serve），把释义换成最合语境的义项。服务没起则静默退回词典义。
const SENSE = process.argv.includes('--senses');
const SENSE_ENDPOINT = 'http://127.0.0.1:8317';
const PAGES = [
  { level: 'basic', label: '基础（basic）', desc: '全部词都标注，含基础档词——用来看整表覆盖' },
  { level: 'cet4', label: '四级（cet4）', desc: '默认档：跳过基础词，只标四级及以上' },
  { level: 'cet6', label: '六级（cet6）', desc: '只标六级及以上' },
  { level: 'ielts', label: '雅思（ielts）', desc: '只标雅思及以上' },
  { level: 'gre', label: 'GRE（gre）', desc: '只标最高难度档' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function render(page, contentScript, template, css) {
  const { level, label } = page;
  const dom = new JSDOM(template, {
    url: 'https://example.com/demo',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { document } = dom.window;
  const store = {
    'wordmark:settings': {
      annotateFrom: level,
      showPos: false,
      glossStyle: 'underline',
      densityPer100: 100,
      maxGlossesPerPage: 5000,
      sense: { enabled: SENSE, endpoint: SENSE_ENDPOINT },
    },
    'wordmark:knownWords': [],
  };
  const pick = (keys) => {
    if (keys === undefined || keys === null) return { ...store };
    const list = Array.isArray(keys) ? keys : [keys];
    const out = {};
    for (const key of list) if (key in store) out[key] = store[key];
    return out;
  };
  dom.window.chrome = {
    storage: {
      sync: { get: async (keys) => pick(keys), set: async () => {} },
      local: {
        get: async (keys) => pick(keys),
        set: async (items) => Object.assign(store, items),
        remove: async () => {},
      },
      onChanged: { addListener: () => {}, removeListener: () => {} },
    },
    runtime: {
      // 语境义请求走 service worker 转发；这里直接转发给本机打分服务。
      sendMessage: async (message) => {
        if (
          typeof message !== 'object' ||
          message === null ||
          (message).type !== 'wordmark:sense'
        ) {
          return { ok: false, error: 'unsupported' };
        }
        const body = message;
        const endpoint = store['wordmark:settings']?.sense?.endpoint ?? 'http://127.0.0.1:8317';
        const response = await fetch(`${endpoint}/select`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ protocolVersion: 1, items: body.items }),
        });
        if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
        return { ok: true, data: await response.json() };
      },
    },
  };

  const errors = [];
  dom.window.addEventListener('error', (event) => errors.push(String(event.message)));
  dom.window.eval(contentScript);

  // 词典义数量稳定后，语境义替换还在路上（不改变数量）。
  // 语境义批次全部回来可能要 ~2 分钟（225 词 × 每批 32 × 逐题前向），
  // 所以「释义文本 90 秒无变化」才算固化完成；上限 8 分钟兜底。
  let last = -1;
  let lastText = '';
  let textStableFor = 0;
  const deadline = Date.now() + 480_000;
  const QUIET_TICKS = SENSE ? 1800 : 40;
  while (Date.now() < deadline) {
    await sleep(50);
    const text = [...document.querySelectorAll('.wordmark-def')]
      .map((d) => d.textContent)
      .join('\u0000');
    const current = document.querySelectorAll('[data-wordmark-lemma]').length;
    if (current === last && text === lastText) {
      textStableFor += 1;
      // 词典义稳定 + 语境义批次留 2s 缓冲后仍未变，即视为完成
      if (textStableFor >= QUIET_TICKS && (current > 0 || Date.now() - deadline < -478_000)) break;
    } else {
      textStableFor = 0;
      last = current;
      lastText = text;
    }
  }

  const marks = [...document.querySelectorAll('[data-wordmark-lemma]')];
  const counts = new Map();
  for (const mark of marks) {
    const lemma = mark.getAttribute('data-wordmark-lemma');
    counts.set(lemma, (counts.get(lemma) ?? 0) + 1);
  }
  for (const mark of marks) {
    for (const attr of [...mark.attributes]) {
      if (attr.name.startsWith('data-wordmark')) mark.removeAttribute(attr.name);
    }
  }
  for (const def of document.querySelectorAll('.wordmark-def')) def.removeAttribute('data-wordmark');
  document.documentElement.classList.remove('wordmark-active');
  document.documentElement.classList.add('wordmark-style-underline');

  const style = document.createElement('style');
  style.textContent = `${css}\nhtml.wordmark-style-underline .wordmark-gloss { border-bottom: 1px dashed rgba(11,114,133,.55); }`;
  document.head.appendChild(style);

  const banner = document.createElement('div');
  banner.className = 'demo-banner';
  banner.innerHTML = `<strong>wordmark 成品示范</strong> · 生词线 ${label} · 本页共 <b>${marks.length}</b> 处释义 / <b>${counts.size}</b> 个词 · 释义已固化，无需安装扩展 · <a href="demo.html">切换档位</a>`;
  const nav = document.createElement('div');
  nav.className = 'demo-nav';
  nav.innerHTML = PAGES.map(
    ({ level: lv, label: lvLabel }) =>
      `<a href="demo-${lv}.html"${lv === level ? ' aria-current="page"' : ''}>${lvLabel}</a>`,
  ).join('');
  document.body.insertBefore(nav, document.body.firstChild);
  document.body.insertBefore(banner, nav);

  const extra = document.createElement('style');
  extra.textContent = `
    .demo-banner,.demo-nav{font:500 13px/1.6 system-ui,-apple-system,"PingFang SC",sans-serif;margin:0 auto 12px;max-width:720px}
    .demo-banner{padding:10px 14px;background:#e7f5f8;color:#0b7285;border-radius:6px}
    .demo-nav{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:28px}
    .demo-nav a{padding:4px 10px;border:1px solid #ced4da;border-radius:99px;color:#495057;text-decoration:none}
    .demo-nav a[aria-current="page"]{background:#0b7285;border-color:#0b7285;color:#fff}
    .demo-banner a{color:inherit}
    h1{margin-top:8px}
  `;
  document.head.appendChild(extra);

  const html = dom.serialize();
  dom.window.close();
  if (errors.length > 0) throw new Error(`${level}: ${errors.join(' | ')}`);
  return { html, marks: marks.length, unique: counts.size };
}

const [contentScript, template, css] = await Promise.all([
  readFile(path.join(DIST, 'content.js'), 'utf8'),
  readFile(SOURCE, 'utf8'),
  readFile(path.join(DIST, 'content.css'), 'utf8'),
]);

const index = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>wordmark 全词示范 · 选择生词线</title>
<style>body{font:500 15px/1.8 system-ui,-apple-system,"PingFang SC",sans-serif;max-width:600px;margin:80px auto;color:#222}h1{font-size:28px}a{display:block;padding:12px 16px;margin:10px 0;border:1px solid #ced4da;border-radius:8px;color:#0b7285;text-decoration:none}a:hover{background:#e7f5f8}a small{color:#666;font-weight:400}p{color:#666}</style></head><body>
<h1>wordmark 全词示范</h1>
<p>选一个生词线档位，打开后直接看到该档位下的真实标注效果（释义已固化在页面里，无需安装扩展）。</p>
${PAGES.map(({ level, label, desc }) => `<a href="demo-${level}.html"><b>${label}</b><br><small>${desc}</small></a>`).join('\n')}
</body></html>\n`;
await writeFile(INDEX, index, 'utf8');
console.log('demo.html  档位索引');

for (const page of PAGES) {
  const { html, marks, unique } = await render(page, contentScript, template, css);
  await writeFile(path.join(DIST, `demo-${page.level}.html`), html, 'utf8');
  console.log(`demo-${page.level}.html  ${marks} 处 / ${unique} 词`);
}
console.log(SENSE ? '语境义：已启用（连接本机打分服务）' : '语境义：未启用（词典义）');
