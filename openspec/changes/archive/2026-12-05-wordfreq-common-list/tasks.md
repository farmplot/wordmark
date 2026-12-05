# Tasks：换真实词频表

- [x] 1.1 选型：COCA 官方完整表付费、样本仅 1/10；wordfreq 免费全量（MIT/CC-BY-SA），选定
- [x] 1.2 规模校准：top2200 使 basic 规模对齐原表（434 → 380），bench 密度几乎不变
- [x] 1.3 导出 `data/reference/common-words-{a,b}.json`
- [x] 1.4 重跑 TypeWords 导入 + `npm run dict`，难度分布 basic 380 / cet4 2114 / 其余不变
- [x] 1.5 bench 对比：旧表与换表后 6 篇文章生词线曲线一致（差 ≤3 词）
- [x] 1.6 文档对齐（data/reference/README.md、主 README、Roadmap 打勾）
- [x] 1.7 `npm run check` 全绿
