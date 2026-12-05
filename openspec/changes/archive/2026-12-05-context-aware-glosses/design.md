# 语境义挑选——实现决策

## 决策

- **运行态链路**：content script 不直接 fetch；经 service worker（`background/sense.ts` SenseProxy）转发到本机打分服务，与在线查词同路。
- **协议**：`POST {endpoint}/select`，入参 `{ protocolVersion, items: [{id, sentence, word}] }`，出参 `{ protocolVersion, results: [{id, index, selected, senses, scores, ms}] }`；版本不匹配静默回退词典义。`GET /health` 供弹窗探活。
- **端点白名单落代码**：`sanitizeEndpoint` 只接受 http/https、无凭据、host 为本机/局域网（IPv4 私有段、IPv6 ULA、localhost）；导入 JSON 同样过这道校验。
- **缓存语义**：`SenseSelector` 用 LRU（2000）按 `(word, sentence)` 缓存；**失败/超时/无候选一律不落缓存**——一次失败不永久禁掉一整批。
- **批次**：按 32 题分片顺序发，单批超时 3000ms，`maxPerPage` 上限 5000；候选按阅读顺序先到先得。
- **渲染**：先正常标注词典义，语境义到手后 `updateGlossText` 按处原地替换；语境义与词典义外观完全一致（无符号、无颜色差）。
- **UI**：正文不做视觉区分；弹窗聚合显示 `contextual` 计数与 `sense` 可达状态。
- **服务交付**：`tools/sense-server/` 自托管伴随服务，仅 Apple Silicon；基座不入仓库（HF ID），适配器唯一且版本化，义项表 `data/senses/cet4.json` 入仓库。
- **评测**：`data/eval/sense-gold.jsonl`（160 条人工盲标）管绝对质量，teacher 标签只作相对排序；上线门槛 = 人工集 top1 提升 95% CI 不含 0；评测与生产共用同一套切句。
- **默认值**：生产构建默认关（ADR 0001）；开发构建经构建期常量 `__WORDMARK_DEV_SENSE_DEFAULT__` 默认开；`package.mjs` 拒绝为开发构建出 zip。
