# 多义项表

打分服务（`tools/sense-server/serve.py`）做「义项选择题」时的候选来源。**不进扩展包**，
所以更新这张表不用重新发版。形状见 `scripts/senses-schema.mjs`，校验见 `tests/senses-table.test.ts`。

`cet4.json` 由两段合成，两段都只追加、不改已有条目：

| 段 | 词数 | 来源 | 生成命令 |
| --- | ---: | --- | --- |
| CET-4 档 | 2,602 | [TypeWords](https://github.com/zyronon/TypeWords) `CET4_T.json`（GPL-3.0） | `npm run import:senses` |
| 人工分片缺口 | 437 | [ECDICT](https://github.com/skywind3000/ECDICT) `stardict.db`（MIT） | `npm run import:senses:ecdict` |

合计 3,039 词 / 11,916 条义项，与 `src/data/dict.zh.json` 的词表头词一一对应。

补缺口那一步的取舍写在 `scripts/import-senses-ecdict.mjs` 的注释与
`tests/import-senses-ecdict.test.mjs` 里：ECDICT 的 `translation` 按词性分行，`vt./vi.` 常给同一组
同义词（合并）、领域限定行是噪声（丢弃，但整词只有领域义项时保留）、
`gloss` 对得上的义项排第一（对齐页内展示），**但不把 `gloss` 伪造成义项**——同义词不是新义项。

两条命令都需要各自的外部数据放在 `.tmp-ref/` 下（被 gitignore）。产物已入库，
`git clone` 即可重建整条链路，生成器只用于追溯与后续更新。
