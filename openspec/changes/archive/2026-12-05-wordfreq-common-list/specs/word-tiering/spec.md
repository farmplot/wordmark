# 词元难度分档（delta）

## ADDED Requirements

### Requirement: basic 档由真实词频决定

`basic` 档（默认不标注）**必须（MUST）**由大规模语料的真实词频数据划定，不得依赖模型生成或无来源的词表。

#### Scenario: 高频词不被标注

- **WHEN** 一个词落在词频表前 N（当前 2,200）内且在导入词库中
- **THEN** 该词条为 `basic` 档，默认生词线下不标注

#### Scenario: 换表可复现

- **WHEN** 更换词频来源或规模 N
- **THEN** 重新导入并重跑基准即可复核阅读密度，无需改代码
