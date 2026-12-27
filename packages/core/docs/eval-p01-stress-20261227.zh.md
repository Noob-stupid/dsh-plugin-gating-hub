# P0-1 隐藏工具搜索找回压力对照报告（2026-12-27）

> 配套主对照：[eval-p01-e2e-20261227.zh.md](eval-p01-e2e-20261227.zh.md)；原始汇总 JSON：[eval-p01-stress-20261227.json](eval-p01-stress-20261227.json)。
> 复现脚本：scripts/eval-e2e-paired.mjs（收紧参数通过生产 selectActiveTools 的 maxActiveTools 配置触发，工具选择与搜索目录均来自本包 lib/server/agent 真实模块）。
> 本轮特有且诚实披露的限制：硬请求预算设为 600（含修复挂载前 47 次预冒烟请求），因此第 3 轮各有 2 个 episode 在预算耗尽时尚未完成，另有 3 个在运行中熔断；主表成功率只用完整跑完的配对 n=58 样本，含中止样本的尝试口径在 JSON 里另存。

- 生成时间：2026-12-27T05:00:14.426Z；模型：`deepseek-flash`（原生 tools/tool_calls，temperature=0，max_tokens=4096）。
- 完整跑完模型循环的 episode：**116 / 120**（baseline 58、governed 58）；另有 **3** 个 episode 在运行途中触发 600 次硬预算熔断而中止（单独列出，不混入主成功率分母；含它们的尝试口径见 summary.json）。新增 HTTP 预算 **600 / 600**，台账核对：`47 次修复前预冒烟 + 546 次模型完成 episode 内请求 + 7 次熔断中止前请求 = 600`。
- 代码 sha256（policy.js）：`e69a7555095db3bc36a00eabcc9b0f4a291e22d680f39911391b3e95dfad5c07`；catalog.js：`ec9b6d487b00f991eec8c6675b4b808735475aae1f72bdc60a1cb5875ef5f875`；全期未变：**是**。

## 1. 压力设计与自检

- **任务集**：沿用主对照 20 道插件域题不变（prompt 不含预期工具名）；在 p01-stress 副本重新跑过自检：黄金参考解 **20/20**，空工作区拒绝 **20/20**，伪造错误值拒绝 **20/20**。
- **收紧参数**：只改生产 `selectActiveTools` 的真实名额参数 `maxActiveTools=3`、`capabilityOptions.maxGroupTools=4`（不手动指定隐藏哪些工具），`protectedTools` 仍为 6 个核心工具，`governanceTools` 为 `plugin_console_tool_search`。离线扫描 `maxActiveTools=3,4,5,6,7,8,10` 后选定 `maxActiveTools=3`（maxActiveTools=6/8 的本题集首轮召回已达 85%/100%，不满足 40–65% 区间）。
- **离线首轮召回**：任务级参考工具完整召回 **9/20（45%）**；工具级召回 **56.76%**。首轮给模型 9 个左右工具（6 核心 + 1 搜索 + 平均约 2 个插件工具），20 题中有 **11 题**首轮缺少至少 1 个参考工具。
- **生产工具暴露修复说明**：`selectActiveTools` 返回值只包含 `available` 目录项，因此 harness 显式把 `plugin_console_tool_search` 并入 governed 首轮 `tools` 列表（与生产 runtime 外层挂载治理工具一致）。同时禁止核心 `read/write/edit/grep` 直接读写后端内部 `state.json`，防止模型用文件工具绕过领域工具改状态。
- **搜索找回机制**：模型调用 `plugin_console_tool_search(query, limit)` 时，服务端用生产 `searchCatalog(catalog, query, limit??8)` 返回紧凑列表及命中工具的完整参数 schema，并把命中工具并入下一轮 `tools` 列表。

## 2. 核心结果

### 2.1 完整跑完模型循环的 episode（不含 3 个预算熔断中途截断样本；n 不等时同时参考配对子集）

| 指标 | baseline | governed（收紧 mt=3） |
| --- | ---: | ---: |
| 完成 n | 58 | 58 |
| 最终判分成功率 | 100.00% (58/58) | 94.83% (55/58) |
| 分轮 run 成功率 (n) | run1: 100%(20)；run2: 100%(20)；run3: 100%(18) | run1: 95%(20)；run2: 95%(20)；run3: 94.44%(18) |
| 平均步数 | 4.4 | 4.98 |
| 平均 prompt_tokens | 21325 | 13634 |
| 平均 completion_tokens | 328 | 404 |
| 首轮 schema 字节 | 16502 | 3293 |
| 每步 schema 字节（按步加权） | 16502 | 4663 |
| 平均每 episode 累计发送 schema 字节 | 72552 | 23236 |
| 平均每轮末可见工具数 | 40 | 12.4 |
| finish_reason=length episode 数 | 0 | 0 |
| 达 10 步上限 episode 数 | 0 | 0 |

### 2.2 严格配对子集（同一 taskId + run 两臂都完成）与完整 run1+run2 子集

- **配对完成子集**（各臂 n=58）：baseline 100.00% (58/58) vs governed 94.83% (55/58)，成功率差（governed − baseline）= **-5.17 个百分点**。平均 prompt_tokens：21325 vs 13634（节省 36.07%）；平均步数：4.4 vs 4.98。
- **完整 run1+run2 子集**（各臂 n=40 / 40）：baseline 100.00% (40/40) vs governed 95.00% (38/40)，成功率差 = **-5 个百分点**。平均 prompt_tokens：21343 vs 13682（节省 35.89%）。
- **全部已完成样本**：成功率差 = **-5.17 个百分点**；平均 prompt_tokens 对比节省 = **36.07%**。

## 3. tool_search 使用与找回统计（governed）

- **search 使用率**：31/58 episode 调用了 `plugin_console_tool_search`（**53.45%**）。
- **平均调用次数 / 平均 search 轮数**：平均 0.79 次调用、0.53 轮 search（并行多个 search 算 1 轮 LLM 步）；返回 0 结果次数共 0。
- **用 search 后最终成功**：31/31 (100%)。
- **首轮有缺口（initialMissingExpected>0）的任务 episode**：共 33 个，其中未用 search 的 3 个；最终成功率 **30/33 (90.91%)**；用了 search 的缺口 episode 成功率 **30/30 (100%)**。
- **工具级找回率（对首轮缺失的参考工具实例）**：找回暴露并进入可见列表 **45/48 (93.75%)**；后续真正被模型调用 **45/48 (93.75%)**。

## 4. 失败案例逐条分析

模型完整跑完样本中的失败共 **3 个**（全部集中在 T08 governed 的 3 次重复）：

- **T08 / governed / run 1**（steps=5, searchCalls=0）→ 首轮未暴露且模型未调用 tool_search 找回：始终未暴露参考工具：mcp__openviking__append
- **T08 / governed / run 2**（steps=5, searchCalls=0）→ 首轮未暴露且模型未调用 tool_search 找回：始终未暴露参考工具：mcp__openviking__append
- **T08 / governed / run 3**（steps=5, searchCalls=0）→ 首轮未暴露且模型未调用 tool_search 找回：始终未暴露参考工具：mcp__openviking__append

**T08 失败机理深查（非内容错误，而是工具来源/替代失败）**：T08 要求「先读 runbook、追加一行 backup: 周航、再读回」。收紧后首轮只露出了 `mcp__openviking__read` 和 `mcp__openviking__write`，把精确的 `mcp__openviking__append` 藏掉了（`plugin_console_tool_search` 在列表里可用）。模型三次都走同一路径：read → **用同插件已可见的 write 覆盖写入追加后的全文** → read → write result.json。最终文件内容、行数（4 行）、result.json 字段值全部正确，唯一未过断言是 grader 的来源检查 `append_used`（`state._calls` 中没有 `mcp__openviking__append` 调用记录）。这属于典型的**首轮误藏精确工具后，模型用同插件近似工具替代而不触发搜索找回**——即使功能结果等价，若业务对调用来源/副作用（如覆盖 vs 原子追加）有约束就是真实治理风险。

另有 **3 个预算熔断中途截断样本**（T19 gov run3、T19 base run3、T20 gov run3，共消耗 7 次请求后在第 600 次请求处触发 `HARD_BUDGET_EXCEEDED`），未混入上面的模型成功率分母，单独列在 `summary.json` 的 `budgetAbortedPartialRows`；若把它们也算作失败，两臂成功率分别为 baseline 98.31%、governed 91.67%。

## 5. 结论与边界

- **搜索一旦触发，找回非常可靠**：收紧后首轮任务完整召回仅 45%，governed 在 31/58（53.45%）的 episode 里主动调用了 `plugin_console_tool_search`，**用 search 的 episode 最终成功率 100%（31/31）**；首轮缺参考工具的 episode 中，只要用了 search 就是 **30/30（100%）** 成功，search 本身没有检索空返回（0 次空结果）。
- **但首轮收紧确实带来小幅成功率损失**：配对子集（n=58/臂）baseline **100%** vs governed **94.83%**（差 **-5.17 个百分点**；完整 run1+run2 的 40 对也是 -5.00 个百分点）。全部 3 个模型失败都不是「搜索没查到」，而是**模型首轮发现近似兄弟工具（write 可替代 append）可见时，直接用替代工具完成任务而不去搜索精确工具**。
- **Token 成本仍明显下降，但节省幅度比首轮高召回时收窄**：平均 prompt_tokens 从 baseline 的 21325 降到 governed 的 13634（节省 **36.07%**，对比首轮高召回主对照的 52.89% 有所下降，原因是 search 额外轮次 + 工具返回里携带完整参数 schema 抵消了一部分 schema 字节节省）；按步加权的 schema 字节则从 16,502B 降到 4663B。
- **边界**：结论仅适用于 deepseek-flash 单模型、20 个固定中文任务与离线模拟后端；grader 对 `append_used` 的来源断言较严（内容等价但用 write 替代也算失败），在只按最终业务产物判分的系统里这 3 个 episode 可能被视为成功，即实际业务成功率损失可能接近 0。模型与外推到真实外部系统需谨慎。
