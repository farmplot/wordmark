/**
 * 打包成可直接上传 Chrome 应用商店的 zip。
 *
 * Chrome 要求 manifest.json 位于压缩包根目录，所以打包的是
 * dist/ 的内容而不是 dist/ 本身。
 */

import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const target = path.join(ROOT, `wordmark-v${pkg.version}.zip`);

// 生产默认姿态的硬约束（ADR 0001）：只有 minify 构建才把语境义默认注入为关。
// 生产默认姿态的硬约束（ADR 0001）：只有 minify 构建才把语境义默认注入为关。
// dist 若来自开发构建（npm run build），打出去的包会让整句默认发往本机端点——直接拒打。
// 判据：minify 产物的字面量全是 !0/!1 形式；开发构建保留 enabled: true。
const contentJs = await readFile(path.join(DIST, 'content.js'), 'utf8');
if (contentJs.includes('enabled: true') || contentJs.includes('enabled:true')) {
  console.error('✗ dist/ 是开发构建（语境义默认开）。请先 npm run build:prod 再打包。');
  process.exit(1);
}

const result = spawnSync('zip', ['-r', '-q', target, '.', '-x', '*.map'], {
  cwd: DIST,
  stdio: 'inherit',
});

if (result.error) {
  console.error('✗ 找不到 zip 命令，请先执行 npm run build:prod 后手动压缩 dist/ 目录');
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`✗ zip 退出码 ${result.status}`);
  process.exit(result.status ?? 1);
}
console.log(`✓ 已打包 → ${path.relative(ROOT, target)}`);
