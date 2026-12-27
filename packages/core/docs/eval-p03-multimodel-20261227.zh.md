# P0-3 多模型验证（工具选择层）— 2026-12-27

> 结论口径：本报告验证的是 **20 个插件域任务的“工具选择 / 补搜回退”层**，不是完整多步任务执行（完整 Agent E2E 对照见同日的 P0-1 报告）。不宣称“智力提升”。

## 1. 可复现命令与环境

- 脚本：`packages/govern/scripts/eval-plugin-ab.mjs`（2026-12-27 修复：新增 `--max-tokens` / `EVAL_MAX_TOKENS`，默认 `2000`，结果记录 `completionTokens`、`truncated`、`finishReason`）。
- 运行参数：`--live --models deepseek-flash,deepseek-v4-pro --max-tokens 2000`（模型 ID 来自当天 `GET https://api.deepseek.com/models` 实际返回的可用列表）。
- 固定目录：离线目录 20 个工具（含 4 个受保护核心工具 read/write/pwsh/grep），20 个插件域任务（P01–P20）；每模型每臂 20 × 3 = 60 个样本；governed 首轮用真实 `selectActiveTools`（maxActiveTools=6、autoGroup/smartSelection 开），首轮未全中时第 2 轮走真实 `searchCatalog` 补搜候选。
- 样本与轮数口径：重复跑同一任务不是独立样本，`successRange` 报告 3 次重复各自的成功率范围。
- 离线检索自检（模型调用前）：governed 可见集对 20/20 任务的 expected 工具 **20/20 覆盖（misses=[]）**。

## 2. 结果汇总

| 模型 | 臂 | 样本 n | 首轮命中率 firstPass | 最终成功率 | 三轮区间 | 平均轮数 | 平均 prompt tokens | 平均 completion tokens | 截断次数 |
|---|---|---|---|---|---|---|---|---|---|
| deepseek-flash | baseline | 60 | 100% | 100.0% | 100%–100% | 1.00 | 419 | 107 | 0 |
| deepseek-flash | governed | 60 | 100% | 100.0% | 100%–100% | 1.00 | **204（−51.31%）** | 100 | 0 |
| deepseek-v4-pro | baseline | 60 | 95.0% | 98.33% | 95%–100% | 1.05 | 497 | 261 | 0 |
| deepseek-v4-pro | governed | 60 | 95.0% | **100.0%** | 100%–100% | 1.05 | **275（−44.67%）** | 312 | 1（第 2 轮补搜已恢复成功） |

- `deepseek-v4-pro` baseline 唯一 1 次失败：`P02 run=2`，最终 chosen 只有 `mcp__openviking__search`，缺 `mcp__openviking__read`（baseline 全量可见，非截断；governed 同题 3/3 通过）。
- governed 在 `deepseek-v4-pro` 上有 1 次请求 `finish_reason=length`（2000 上限下首轮思考超预算触发第 2 轮补搜，第 2 轮成功），已用 `truncated` 字段单独标出，未隐瞒。

## 3. 验收对照与一次假阳性修正记录

- **验收线对照（ROADMAP P0-3）**：① 至少 2 个模型 × 3 次重复 → 满足（2 模型 × 各 3 轮）；② 报告均值与范围 → 上表给出；③ **无模型成功率回退** → 满足（flash 100%→100%；v4-pro 98.33%→100%）；④ 按模型报告 token 降幅 → flash −51.31%，v4-pro −44.67%（仅 prompt tokens，completion tokens 略升因补搜轮输出更长，已并列披露）。
- **假阳性修正记录（诚实披露）**：修复前旧脚本写死 `max_tokens=400` 的首轮 P0-3 跑过一次，当时 `deepseek-v4-pro` 报 baseline 93.3% vs governed 90.0%（脚本 exit 1）。逐条检查原始结果后发现所有失败均为 `chosen: []`（连第 2 轮补搜也是空），单独发请求验证：`max_tokens=400` 时 `finish_reason="length"`、`reasoning_tokens=400`、`content=""`（推理模型在 400 token 预算内尚未写出 JSON 即被截断，baseline 的 P04 也因此 3/3 全败）。同一批题把上限调至 `2000` 后全部 `finish_reason="stop"` 正常返回工具名。因此旧结果属于评测脚本预算截断假阳性，不能作为治理回退证据；本报告以修复后干净版为准。

## 4. 边界（不夸大）

- 工具描述是固定 fixture 描述、任务是单步“选工具 + 一次补搜”层，不是真实外部设备/账号的多步任务 E2E。
- 只测了当前 API 可用的两个模型；换模型或换任务池仍需按同样命令重跑（命令见第 1 节）。

## 5. 原始数据

- `eval-p03-flash-20261227.json`、`eval-p03-v4pro-20261227.json`：包含完整逐样本结果、chosen、token 用量、retrieval 覆盖与 summary。