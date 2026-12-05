# 换真实词频表：basic 档改用 wordfreq 前 2,200 词元

## Why

Roadmap 第二条：`basic` 档（默认不标注的「人人认识的词」）此前用的是**模型生成**的两份常用词表
（1,836 条，无来源依据）。实测它漏掉了 `effect`、`include`、`increase`、`explain`、`environment`、
`individual`、`influence` 这类 top-2200 高频词——这些词在用户页面上被无谓标注，正是「糊满页面」
缺陷的残留。换成权威词频数据后分档判断不再依赖模型生成内容。

## What Changes

- `data/reference/common-words-{a,b}.json`：由 wordfreq（`top_n_list('en', 2200)`）导出替换，
  规模对齐原档位（basic 434 → 380，阅读密度 6 篇基准文章上几乎不变）。
- 重跑 TypeWords 导入（`data/imported/cet4.json`）+ 词典合并，`src/data/dict.zh.json` 分档随之更新。
- 文档对齐：`data/reference/README.md`、主 README（Roadmap 打勾、来源说明）。

## Capabilities

### New

- `word-tiering`：词元难度分档——`basic` 档由真实词频表决定，默认不标注。

## Impact

- 无代码改动；数据 + 文档变更。
- 已知取舍：wordfreq 频率与「中文学习者语感」偶有出入（如 `tour`、`spider` 转入不标注档），
  成员判断单条误差影响很小（见主 README「按常用度分档」一节）。
