# wordmark 语境义打分服务

随扩展交付的**自托管伴随服务**。扩展把「含生词的那一句 + 该词」发到这里，
服务在服务端持有的义项表里挑一个最合语境的义项返回。默认关闭；开启后也只走本机/局域网。

**只支持 Apple Silicon**（依赖 `mlx` / `mlx-lm`）。其它平台不承诺。

## 装什么

```bash
cd wordmark
python3 -m venv .venv-sense
. .venv-sense/bin/activate
pip install -r tools/sense-server/requirements.txt
```

把 `.venv-sense/` 加进 `.gitignore`（它不在仓库里）。

## 下模型

基座模型不入仓库。服务启动时从 Hugging Face 拉（首次会下载，需联网）：

- 模型 ID：`mlx-community/Qwen3-0.6B-bf16`（Qwen3-0.6B，留出集 71.6%，与 Qwen2.5-0.5B
  的 71.8% 基线持平，但更小更快：训练约 8 it/s，推理单次前向更短）

在这台机器上 Xet 后端被墙，下载前设 `HF_HUB_DISABLE_XET=1`，否则会卡在 0 字节；
大文件走 `HF_ENDPOINT=https://hf-mirror.com`。

## 适配器（版本化，只有一份）

- 适配器 ID：`xenc-lora-v2-20261204-qwen3`（dataset-v2 全量 2675 条、3 epoch、8 层 LoRA、
  lr 1e-5，验证集 287/401 = 71.6%）
- 文件：`tools/sense-server/adapter-v2.safetensors`（约 5.8MB，114 张量 / 1.44M 参数，入仓库）

适配器由仓库里的训练脚本产出，更新时必须**换版本号并同步改 `serve.py` 的 `ADAPTER_ID` 与文件名**，
不能就地覆盖——否则「71.6%」对应不上确定产物。生成方式见 `prototype/mt-align/README.md`
的「LoRA + 组内 softmax 打分目标」一节，最后一步用 `shrink_adapter.py` 过滤成真适配器：

```bash
python prototype/mt-align/xenc/train_scorer_lora.py prototype/mt-align/dataset-v2/items.jsonl \
  3 8 1e-5 --model=$BASE --out=/tmp/scorer.safetensors
python prototype/mt-align/xenc/shrink_adapter.py /tmp/scorer.safetensors tools/sense-server/adapter-v2.safetensors
```

## 义项表

服务端读 `data/senses/cet4.json`（3,039 词 / 11,916 条义项），这是源数据、随仓库入库。
它不进扩展包，所以更新义项表不用重新发版。词不在表里或只有一个义项时返回 `index: -1`，
扩展保持词典义——这是常态，不是错误。

表由两段合成：

1. **CET-4 档（2,602 词）**——TypeWords 的 `CET4_T.json`，`npm run import:senses`。
2. **人工分片缺口（437 词）**——`data/parts/` 里没有多义项条目的词（map.md「Not yet specified」
   那批），从 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT）的 `translation` 按词性
   分行拆义项，`npm run import:senses:ecdict`。这一步只补空，不改已有条目。

两条命令都需要各自的外部数据在 `.tmp-ref/` 下（TypeWords clone / ECDICT 的 `stardict.db`），
产物已入库，`git clone` 即可重建。

## 起服务

```bash
export HF_HUB_DISABLE_XET=1
.venv-sense/bin/python tools/sense-server/serve.py --port=8317
```

默认监听 `127.0.0.1:8317`。不要改成 `0.0.0.0` 并暴露到公网——扩展的端点白名单也只放行本机/局域网。

其它参数：`--adapter=PATH`、`--senses=PATH`、`--host=HOST`、`--port=PORT`。

## 自检

```bash
export HF_HUB_DISABLE_XET=1
.venv-sense/bin/python tools/sense-server/serve.py --self-test
```

跑内置的两条例句（隐喻义 `engine` 与字面义 `abstract`）加两次查表，不起 HTTP。

起服务后也可以直接看协议版本与健康状态：

```bash
curl -s http://127.0.0.1:8317/health
```

返回里 `protocolVersion` 必须与扩展 `src/core/sense-selector.ts` 的 `SENSE_PROTOCOL_VERSION` 一致；
对不上时扩展会把整批结果丢掉、静默保持词典义，页面上不会报错。

## 协议

- `POST /select`：入参 `{ "protocolVersion": 1, "items": [{ "id", "sentence", "word", "senses"? }] }`；
  出参 `{ "protocolVersion": 1, "results": [{ "id", "index", "selected", "senses", "scores", "ms" }] }`。
  `senses` 省略时服务端查表（推荐）。`index: -1` + `reason`（`unlisted` / `single-sense`）表示没得选。
  单请求超过 `maxItems`（默认 2048）即拒。
- `GET /health`：返回模型、适配器 ID、义项表来源、多义词数量、单请求上限与协议版本。

一题一次前向，不跨题合批：训练时按「本题最长」右填充、取最后一个位置的隐状态，
把不同题目混进同一矩形批次会让读出位置平移，结果与训练分布不一致。服务端有全局锁，
并发无意义，扩展侧按 32 题分片顺序发送。

## 已知缺口

- 437 个词没有多义项表条目（人工整理与基础档），这些词不会被挑选，保持词典义。
- 留出集 71.6%（Qwen3-0.6B）是同分布数字；真实文章上的绝对质量以人工义项小集为准（见 `scripts/sense-eval.mjs`）。
- 真浏览器 + 真模型的端到端链路不在 `npm run check` 里——它需要本机跑得起 mlx 服务。
