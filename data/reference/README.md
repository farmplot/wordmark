# 参考词表

这里放的不是词库，而是给 `scripts/import-typewords.mjs` 做**分档判断**用的参考数据。

## common-words-a.json / common-words-b.json

- **内容**：wordfreq（`en` 大词表）按真实语料频率排出的前 **2,200** 个词元（小写 ASCII），
  按序切成两份各 1,100 条（A 前、B 后）。
- **来源**：[wordfreq](https://github.com/rspeer/wordfreq)（MIT，数据 CC-BY-SA），
  `top_n_list('en', 2200)` 导出，一行 Python 即可复现。
- **用途**：`--common=` 指定的词在导入时会被标成 `basic` 档（默认不标注），
  其余保留原难度。这样把整表 CET-4 并进来时，不会让 `ability`、`action`、`account`
  这类词把页面糊满中文。
- **为什么是 2,200**：规模对齐原模型生成表的档位（basic ≈ 380–430 条，标注密度基本不变）；
  换表前 basic 434 / 换表后 380，6 篇基准文章上阅读密度几乎不变。
- **换规模**：改 N 后重跑 `npm run import:dict`（需 TypeWords 源）→ `npm run dict` →
  `npm run bench -- --levels` 复核阅读密度即可。脚本只要求 `^[a-z]+$` 的字符串数组。
