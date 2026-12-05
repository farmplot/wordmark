# Tasks：补登语境义标注

> 本 change 为已交付功能的留档补登；所有任务在功能实现阶段已完成并验证。

## 1. 数据与词典

- [x] 1.1 多义项产物入库：`data/senses/cet4.json` 独立于词条分片，可从仓库复现（ECDICT 补齐 437 条缺口，3,039/3,039 头词对齐）
- [x] 1.2 义项先验覆盖范围外时回退 `senses[0]`，永不覆盖首义项

## 2. 扩展侧

- [x] 2.1 `SenseSelector`：32 题分片、LRU 缓存、失败不落缓存、按阅读顺序先到先得
- [x] 2.2 `SenseProxy`（service worker 转发 + 超时）与 `protocolVersion` 校验
- [x] 2.3 `sanitizeEndpoint` 本机/局域网白名单，覆盖导入 JSON 路径
- [x] 2.4 渲染回填：`updateGlossText` 按处原地替换，语境义与词典义外观一致（释义无括号，靠样式留白）
- [x] 2.5 弹窗聚合：`contextual` 计数 + `sense` 可达状态；正文零视觉区分

## 3. 服务交付

- [x] 3.1 `tools/sense-server/`：README、requirements、启动/自检脚本，仅 Apple Silicon
- [x] 3.2 基座不入仓库（HF ID）；适配器唯一且版本化；义项表入 `data/senses/`

## 4. 评测与门槛

- [x] 4.1 `data/eval/sense-gold.jsonl` 160 条人工盲标
- [x] 4.2 `scripts/sense-eval.mjs` 离线可复现（落盘缓存、默认重放），跑五个基线
- [x] 4.3 上线门槛达成：人工集 top1 提升 95% CI 不含 0

## 5. 隐私与工程

- [x] 5.1 ADR 0001：整句只发本机/局域网；README 隐私承诺收窄
- [x] 5.2 生产默认关；开发构建经 `__WORDMARK_DEV_SENSE_DEFAULT__` 默认开（ADR 0001 2026-12-04 修订）
- [x] 5.3 `package.mjs` 打包守卫：开发构建拒出 zip
- [x] 5.4 全量验证绿：typecheck、lint、254 测试、build:prod、validate、smoke、zip 守卫
