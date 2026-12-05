# 补登：语境义标注（已在仓库实现完毕）

## Why

OpenSpec 于 2026-12-05 接入本仓库，主 specs 目录为空。语境义标注功能此前已按
`.scratch/context-aware-glosses/spec.md`（wayfinder 出的 spec）完整实现、双轴 code review
并推送上线（评测门槛：160 条人工盲标 top1 提升 95% CI 不含 0）。本 change 把该功能
**补登**为正式 OpenSpec 工件，让 `openspec/specs/sense-selection` 成为后续 delta 的基线。

## What Changes

- 新增 capability `sense-selection`：把标注展示的释义从「词典首义项」升级为「该词在这一句里的语境义」。
- 交付物（均已实现）：`core/sense-selector.ts`（批次/缓存/失败不落缓存）、`background/sense.ts`（页内代理）、
  `tools/sense-server/`（自托管打分服务，Qwen3-0.6B + v2 适配器）、`data/senses/cet4.json`（3,039 词义项表）、
  `scripts/sense-eval.mjs`（离线可复现评测台）、弹窗语境义聚合状态。
- 隐私姿态（ADR 0001）：生产构建默认关闭、端点仅本机/局域网、`package.mjs` 打包守卫；开发构建经
  `__WORDMARK_DEV_SENSE_DEFAULT__` 默认开启。

## Capabilities

### New

- `sense-selection`：语境义挑选——发整句给本机打分服务、按处回填释义、失败静默回退词典义。

## Impact

- `specs/sense-selection/spec.md`：新建（本 change 的 ADDED delta 即其全部内容）。
- 无代码改动；本 change 是纯留档补登，tasks 全部勾选。
