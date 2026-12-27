# P0 真实治理遥测与会话元数据离线挖掘报告

- 报告日期：2026-12-27（数据采集窗口截至 2026-12-27 12:19:56 UTC+8）
- 分析性质：**只读离线挖掘**。全过程未修改仓库任何代码/配置、未执行 git commit/push、未调用任何付费模型或外部工具 API、未干预正在运行的服务进程。
- 本报告为离线分析产物；文中所有“推荐组/共享池候选/降权建议”均为**离线挖掘候选**，**不代表已生效配置**。
- 隐私说明：正文项目路径统一写为“盘符 + 末级文件夹名”（本窗口内 cwd 均不含用户名），agentId/sessionId 仅写前缀；完整 UUID 与完整路径映射表单独保存在仓库外 `D:/dsh/_p0-mining/agent-cwd-mapping-full.json`。不引用任何聊天原文、文件正文或密钥。

## 1. 核心结论速览

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| 冻结快照事件总数 | 11,569 | execute 4135 / result 4135 / selection 2505 / exposure 794 |
| execute↔result 按 callId 1:1 配对 | 4,135 对（100%） | execOnly=0、resOnly=0、字段不一致=0；未结束窗口/截断差值为 0 |
| 真实工具失败率 | 125 / 4,135 = 3.023% | 剔除 ABORTED(10)、ASK_ABORTED(2)、SEARCH_ABORTED(1) 后非取消失败 112（2.709%） |
| agentId → 项目目录映射率 | 20 / 20 = 100% | 另有 198 / 198 = 100% episode 可归属项目簇；0 项“未映射” |
| 根会话 vs 子智能体 | 12 个根会话 + 8 个子 Agent | 8 个纯 UUID agentId 全部是同一主会话 `session-1771f35c…` 派生的深度 1 子智能体（header.parentSession） |
| 项目簇（归一化 cwd） | 5 个目录簇，3 个有真实 execute | 5 簇中 2 个（`D:/todolist-vue`、`E:/fish-msget`）仅有 exposure 事件、0 次 execute |
| 严格非 host 工具种类 | 仅 5 个被真实执行 | `cua` 71 次、`document_render` 19 次、`load_workspace_dependencies` 6 次、`mcp__openviking__find` 4 次、`document_convert` 1 次 |
| 跨 ≥2 项目簇的严格非 host 工具 | 2 个（`cua`、`mcp__openviking__find`） | `cua` 满足 shared-pool 调用量门槛；`mcp__openviking__find` 仅 4 次未达 5 次门槛 |
| 严格第三方多工具组合达标数 | 0 组（≥3 episode 且 ≥2 会话） | 唯一达 ≥3 episode 的 `document_render+load_workspace_dependencies` 仅 1 个会话 |
| 非保护核心扩展组合达标数 | 13 个二元组 + 1 个三元组 | 排除 protected∪baseline 10 核心工具与传输层 run_code 后的离线候选 |
| 真实可见工具数 activeCount | 中位 40，p10=37，p90=46 | 远高于面板 maxActiveTools=12（口径不同，见第 8 节） |
| 真实参数 Schema 体积 schemaBytes | 中位 14,842 B，p10=14,016 B，p90=20,675 B | 仅含 parameters JSON，不含工具 description |
| 20 个 P0 任务候选离线可判分 | 16 / 20 | A 纯本地离线 11 个 + B Mock 后离线 5 个；C 必须真实外部服务 4 个 |

## 2. 数据源、冻结快照与配对口径

### 2.1 为什么本次数字与初步扫描（11,162 条、execute 3986 / result 4007）不同

遥测原文件正在被宿主实时追加，且单文件超过约 1 MiB（`maxFileBytes = 1024*1024`，见 `telemetry.js`）会触发轮转（`.jsonl`→`.1`→`.2`→`.3`，删除旧 `.3`）。顺序读取 4 个活文件时，若在读取间隙发生追加或轮转，就会读到非原子混合视图，出现 execute 与 result 相差 21 条的假象。

本报告先把 4 个文件按 `.3` → `.2` → `.1` → 当前文件的顺序一次性复制到 `D:/dsh/_p0-mining/snapshot/` 并记录 SHA-256，之后**所有统计只读冻结副本**，因此可 100% 复现：

| 顺序 | 文件 | 字节数 | SHA-256（前 16 位） | 快照内时间范围（UTC） |
| --- | --- | --- | --- | --- |
| 1 | .jsonl.3 | 1,048,431 | fceb3674e130003b… | 2026-12-20 04:32:06.632 → 2026-12-20 13:05:33.602 |
| 2 | .jsonl.2 | 1,048,532 | ed1935d0757dc485… | 2026-12-20 13:05:47.685 → 2026-12-22 20:09:19.261 |
| 3 | .jsonl.1 | 1,048,552 | 18beafc12bb19629… | 2026-12-22 20:09:19.262 → 2026-12-26 04:47:27.879 |
| 4 | .jsonl（当前） | 593,190 | b0de86cabd95c549… | 2026-12-26 04:47:28.073 → 2026-12-27 04:19:56.092 |

- 冻结快照复制时刻：2026-12-27T04:19:56.429Z（UTC）。合计 **11,569 条**，解析错误 **0** 行。
- 整体时间跨度：2026-12-20 12:32:06 (UTC+8) 至 2026-12-27 12:19:56 (UTC+8)（2026-12-20 04:32:06 (UTC) 至 2026-12-27 04:19:56 (UTC)）。4 段首尾时间戳严格递增、无跨文件重叠。
- 按 callId 去重：execute 唯一 callId **4,135**，result 唯一 callId **4,135**；只在 execute 出现的 callId **0**，只在 result 出现的 callId **0**；配对后 tool / agentId / durationMs / isError 不一致数均为 **0**。
- **代码级原因（重要）**：`packages/govern/lib/server/agent/runtime.js:397-401` 在同一个 `tools/result` 监听器里用**同一个 `measured` 对象**连续写出 `kind:"execute"` 与 `kind:"result"` 两条记录。因此：
  1. `execute` 上的 `durationMs`/`isError`/`contentBytes` 与对应 `result` 完全相同，不是“发起前耗时”；
  2. **绝不能把 execute + result 相加成 8,270 次工具调用**；真实执行次数应以 callId 去重后的对数（4,135）或 `result` 数（4,135）为准。本报告第 7 节失败统计统一以 `result`（即配对调用）为准。
- `mode` 字段：快照内 4,135 条 execute 全部为 `governed`（无 baseline/compat execute）。`exposure` 的 `known:false, active:false` 只是 `telemetry.js:89-90` 的默认值占位，不代表工具未知或不可见。

## 3. 工具分类口径与真实调用分布

依据 `packages/govern/lib/server/agent/exposure.js` 与当前只读配置 `tool-governance.json`（当前 enabled=true, maxActiveTools=12, pinnedTools=[], sharedTools=[], hiddenTools=[]）：

- **宿主核心 / 受保护工具 hostSet**（44 个）：exposure.js 的 HOST_TOOL_NAMES（44 个）∪ 配置 protectedTools(10) ∪ baselineTools(8) ∪ pinnedTools(0)。配置的 protected/baseline 工具均为 HOST_TOOL_NAMES 的子集（额外补入 0 个）。
- **治理自身工具 govSet**（3 个）：`plugin_console_tool_search`、`plugin_console_tool_activate`、`plugin_console_auto_plan`（其中 `plugin_console_auto_plan` 本窗口 0 次 execute）。
- **严格第三方 / 非 host 可治理工具（本报告 strict thirdparty 口径）**：不在 hostSet 且不在 govSet 的工具，与 `isHostTool` 判定逻辑一致。
- **重要分类缝隙提醒**：在这 5 个被执行的严格非 host 工具中，`document_render`/`document_convert` 属于一方 Office 技能工具，`load_workspace_dependencies` 是宿主工作区依赖查询工具但**未列入 HOST_TOOL_NAMES**（因此会被 `isHostTool` 判为可治理），更接近外部扩展能力的只有 `cua`（computer-use 工具）与 `mcp__openviking__find`（外部 MCP 检索）。报告在第 5、6 节同时给出严格口径与“非保护核心扩展口径”，避免把这 5 个笼统当成外部三方生态工具。

### 3.1 全部 34 个真实执行工具分布（按真实调用次数降序）

| 工具 | 分类 | 真实调用 | 失败 | 失败率 | cwd 项目簇数 | 根会话数 | agentId 数 | selection 次数 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| run_code | host | 1626 | 63 | 3.87% | 2 | 4 | 12 | 0 |
| pwsh | host | 915 | 6 | 0.66% | 3 | 6 | 10 | 916 |
| read | host | 449 | 17 | 3.79% | 3 | 5 | 13 | 444 |
| grep | host | 253 | 13 | 5.14% | 3 | 5 | 12 | 253 |
| edit | host | 153 | 1 | 0.65% | 3 | 4 | 6 | 153 |
| write | host | 122 | 0 | 0.00% | 3 | 5 | 7 | 122 |
| read_image | host | 108 | 2 | 1.85% | 2 | 3 | 4 | 108 |
| glob | host | 76 | 6 | 7.89% | 2 | 3 | 8 | 76 |
| cua | thirdparty | 71 | 3 | 4.23% | 2 | 3 | 3 | 71 |
| bash | host | 70 | 1 | 1.43% | 1 | 1 | 7 | 70 |
| job_output | host | 59 | 0 | 0.00% | 2 | 4 | 5 | 59 |
| todo_write | host | 41 | 0 | 0.00% | 2 | 4 | 4 | 41 |
| web_fetch | host | 29 | 9 | 31.03% | 1 | 3 | 3 | 29 |
| skill | host | 21 | 0 | 0.00% | 2 | 4 | 5 | 21 |
| document_render | thirdparty | 19 | 0 | 0.00% | 1 | 1 | 1 | 19 |
| web_search | host | 17 | 0 | 0.00% | 1 | 3 | 3 | 17 |
| job_list | host | 13 | 0 | 0.00% | 2 | 3 | 3 | 13 |
| present | host | 13 | 0 | 0.00% | 2 | 3 | 3 | 13 |
| job_kill | host | 12 | 0 | 0.00% | 2 | 3 | 3 | 12 |
| send_message | host | 10 | 0 | 0.00% | 1 | 1 | 4 | 10 |
| get_goal | host | 10 | 0 | 0.00% | 2 | 3 | 3 | 10 |
| list_agents | host | 9 | 0 | 0.00% | 1 | 1 | 1 | 9 |
| subagent | host | 7 | 0 | 0.00% | 1 | 1 | 1 | 7 |
| load_workspace_dependencies | thirdparty | 6 | 0 | 0.00% | 1 | 1 | 1 | 6 |
| plugin_manager | host | 6 | 0 | 0.00% | 1 | 1 | 1 | 6 |
| update_goal | host | 4 | 1 | 25.00% | 1 | 1 | 1 | 4 |
| mcp__openviking__find | thirdparty | 4 | 0 | 0.00% | 2 | 2 | 2 | 4 |
| plugin_console_tool_search | governance | 3 | 0 | 0.00% | 2 | 2 | 2 | 3 |
| ask_user_question | host | 3 | 2 | 66.67% | 1 | 2 | 2 | 3 |
| create_goal | host | 2 | 0 | 0.00% | 1 | 1 | 1 | 2 |
| plugin_console_tool_activate | governance | 1 | 0 | 0.00% | 1 | 1 | 1 | 1 |
| document_convert | thirdparty | 1 | 0 | 0.00% | 1 | 1 | 1 | 1 |
| read_mcp_resource | host | 1 | 1 | 100.00% | 1 | 1 | 1 | 1 |
| list_mcp_resources | host | 1 | 0 | 0.00% | 1 | 1 | 1 | 1 |

- PTC 占比：4,135 次真实执行中，`callId` 含 `:ptc:` 的子调用 **2,408 次（58.23%）**，非 `:ptc:` 调用 **1,727 次（41.77%）**，其中 `run_code` 外层包装调用 **1,626 次**（占全部执行的 39.32%）。非 PTC 且非 run_code 的普通外层工具调用只有 **101 次**。
- 这解释了为何第三方工具在遥测里占比很低：本机近 7 天治理开启期间主要是编码/Shell/PTC 负载，重三方插件（如 blender、硬件沙盒、task_board 系列）在该窗口内**没有进入这 4 个 JSONL 的 execute 记录**。

## 4. Episode 序列与相邻/窗口共现

- `episodeId` 由 `telemetry.beginTask` 在 `agent/inbox/inserted`（用户消息）时生成（`runtime.js:372`），挂在 execute/result 上；可近似理解为一次用户任务批次，而不是固定时间窗口。
- 快照内共 **198 个不同 episodeId**，每个 episodeId 只属于 1 个 agentId（跨 agentId 的 episode = 0）；episode 大小（调用次数）最小 2、中位 8、均值 20.88、p90 63、最大 205；episode 首末调用时间跨度中位 50.14s、p90 579.71s、最大 4378.2s。
- 全工具调用墙钟耗时（durationMs）：均值 6550.4ms、中位 383ms、p90 7016ms；仅成功调用均值 6248.5ms。
- 含至少 1 个严格非 host 工具调用的 episode 只有 **39 个**（占 198 的 19.7%）；含 ≥2 个不同严格非 host 工具的 episode 只有 **4 个**。

### 4.1 相邻共现（episode 内按 execute.at 排序，无跨 episode 配对）

- 严格非 host 工具之间的无向相邻共现总共只有 4 次：`document_render + load_workspace_dependencies` 3 次、`document_convert + document_render` 1 次。其余非 host 工具之间的相邻共现为 0。
- 非保护核心工具（排除 protected∪baseline 10 核心工具与 `run_code`）的相邻无向对 Top 10：

| 相邻工具对 | 相邻出现次数 |
| --- | --- |
| job_output + read_image | 10 |
| job_kill + job_output | 8 |
| job_list + job_output | 6 |
| cua + job_output | 5 |
| present + todo_write | 4 |
| list_agents + send_message | 4 |
| skill + todo_write | 3 |
| get_goal + job_list | 3 |
| job_list + send_message | 2 |
| get_goal + todo_write | 2 |

- 同一非保护核心集合内，宽度 W=5 滑动窗口（窗口内无序去重工具对）Top 10：

| 窗口 W=5 工具对 | 窗口内共现次数 |
| --- | --- |
| job_kill + job_output | 19 |
| job_list + job_output | 15 |
| job_output + read_image | 14 |
| list_agents + send_message | 13 |
| get_goal + todo_write | 11 |
| cua + job_output | 11 |
| skill + todo_write | 10 |
| get_goal + job_output | 10 |
| job_output + todo_write | 9 |
| get_goal + job_list | 8 |

## 5. agentId → 会话日志映射与跨项目复用

### 5.1 映射方法、成功率与子 Agent 关系

- 只读扫描 `C:/Users/<用户>/.dsh/sessions/*/<sessionDir>/session.v4.jsonl.zstd`：共索引 **355 个会话目录**，用 Node v24 内置 `zlib.zstdDecompressSync` 解压首个 zstd 帧并解析第 1 行 JSON header（含 `id, cwd, createdAt, parentSession, origin, delegationDepth, agentPreset`），解压失败 **0** 个；355 个 header.id 与目录一一对应。
- 同时只读索引 `storages/session_projcache/sessions/*.json`（376 个 JSON，`record.identity.cwd` 齐全率 376/376），对子 Agent 会话做交叉核对：8/8 子会话的 header.cwd 与 projcache cwd 完全一致。
- 匹配键：遥测 `agentId` 直接等于 session header 的 `id`（20/20 通过 `header.id` 精确命中；根会话 id 带 `session-` 前缀、目录名同样带前缀，子 Agent 目录名为裸 UUID）。
- **映射成功率**：agentId **20 / 20 = 100%**；由 agentId 继承 cwd 后，episode 归属项目目录 **198 / 198 = 100%**；“未映射”项 **0**。
- **子 Agent id 与主会话 id 的区分**：20 个 agentId 中有 12 个是主会话（`session-*`，`delegationDepth=0`），8 个是裸 UUID 子智能体（`delegationDepth=1`、`origin:"subagent"`），且这 8 个子智能体的 `parentSession` **全部指向同一个主会话 `session-1771f35c…`**。若只按 agentId 数统计“会话数”，会把 1 个主会话派生的 8 个子代理算成 8 个独立会话。按 `rootSession = parentSession || agentId` 归并后，独立根会话共 **12 个**。

### 5.2 项目簇分布（按归一化 cwd 聚类）

| 项目簇（报告脱敏标签） | agentId 数 | 根会话数 | 有 execute 的 agentId 数 | execute 次数 | selection 次数 | exposure 次数 | 簇内 Top 第三方/非 host 工具 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D:/dsh | 13 | 5 | 12 | 3503 | 2041 | 616 | cua(59), mcp__openviking__find(2) |
| D:/…/网上订餐 | 3 | 3 | 1 | 542 | 374 | 153 | document_render(19), cua(12), load_workspace_dependencies(6), mcp__openviking__find(2), document_convert(1) |
| D:/dsh-link | 1 | 1 | 1 | 90 | 90 | 13 | （无） |
| D:/todolist-vue | 1 | 1 | 0 | 0 | 0 | 5 | （无） |
| E:/fish-msget | 2 | 2 | 0 | 0 | 0 | 7 | （无） |

结论：映射到 **5 个不同项目目录簇**；其中 **3 个簇有真实工具执行**（`D:/dsh` 3,503 次、`D:/…/网上订餐` 542 次、`D:/dsh-link` 90 次），另外 **2 个簇只产生 exposure 快照（共 12 次）、0 次 execute**。若讨论“跨项目复用”，实际有调用的项目分母是 **3 个项目簇 / 6 个有 execute 的根会话**。完整 20 行 agentId↔cwd 明细见仓库外 `D:/dsh/_p0-mining/agent-cwd-mapping-full.json`。

### 5.3 跨项目（≥2 cwd 簇）真实高频使用工具

严格非 host 工具中仅 2 个跨 ≥2 个 cwd 项目簇：

| 工具 | 真实调用（成功/失败） | 项目簇分布 | 根会话数（成功） | agentId 数 | 非主簇调用占比 | 共享池候选判断 |
| --- | --- | --- | --- | --- | --- | --- |
| cua | 71（68/3） | D:/dsh 59；D:/…/网上订餐 12 | 3（3） | 3 | 16.90% | 是：满足 shared-pool 的 ≥2 项目且成功调用≥5 且成功 agent≥2 |
| mcp__openviking__find | 4（4/0） | D:/dsh 2；D:/…/网上订餐 2 | 2（2） | 2 | 50.00% | 边缘候选：真跨项目但总量 4 次 < minAgentCalls=5 |

把口径放宽到“**非保护核心扩展工具**”（排除 protected∪baseline 10 核心工具与治理工具），跨 ≥2 项目簇的候选共 11 个：

| 工具 | 属性 | 调用（成功） | 项目簇数 | 根会话数 | 非主簇占比 | 按簇调用分布 |
| --- | --- | --- | --- | --- | --- | --- |
| run_code | host 非保护工具 | 1626（1563） | 2 | 4 | 10.3% | D:/dsh:1458；D:/…/网上订餐:168 |
| read_image | host 非保护工具 | 108（106） | 2 | 3 | 13.0% | D:/dsh:94；D:/…/网上订餐:14 |
| cua | 非 host（可治理） | 71（68） | 2 | 3 | 16.9% | D:/dsh:59；D:/…/网上订餐:12 |
| job_output | host 非保护工具 | 59（59） | 2 | 4 | 11.9% | D:/dsh:52；D:/…/网上订餐:7 |
| todo_write | host 非保护工具 | 41（41） | 2 | 4 | 12.2% | D:/dsh:36；D:/…/网上订餐:5 |
| skill | host 非保护工具 | 21（21） | 2 | 4 | 42.9% | D:/dsh:12；D:/…/网上订餐:9 |
| job_list | host 非保护工具 | 13（13） | 2 | 3 | 7.7% | D:/dsh:12；D:/…/网上订餐:1 |
| present | host 非保护工具 | 13（13） | 2 | 3 | 30.8% | D:/…/网上订餐:9；D:/dsh:4 |
| job_kill | host 非保护工具 | 12（12） | 2 | 3 | 8.3% | D:/dsh:11；D:/…/网上订餐:1 |
| get_goal | host 非保护工具 | 10（10） | 2 | 3 | 10.0% | D:/dsh:9；D:/…/网上订餐:1 |
| mcp__openviking__find | 非 host（可治理） | 4（4） | 2 | 2 | 50.0% | D:/dsh:2；D:/…/网上订餐:2 |

共享池建议（离线候选，非配置）：若目标是给**可治理第三方工具**做共享常驻，有跨项目证据的目前只有 `cua`（中等把握，跨 3 根会话、2 项目）与观察候选 `mcp__openviking__find`（跨项目均匀但总量不足 5 次）；其余 `run_code`、`read_image`、`job_output`、`skill` 等虽跨项目，但都在 HOST_TOOL_NAMES 中（host 工具本来就受保护不会被隐藏），把它们放进共享池对保护可见性没有增量作用。

### 5.4 当前面板共享池/项目簇口径 vs 离线全量真实 cwd 口径

只读核对源码发现三处关键口径差异（`runtime.js:162-185`、`telemetry.js:30-36,92`、`observed-groups.js:13-24`、`project-clusters.js:50-55`）：
1. 面板 `refreshCapabilitySemantics` 只取 `runtime.telemetry.recent(300)`（**内存中最近 300 条事件**）计算轨迹组与共享池，而内存环形缓冲上限也只有 500 条（`createTelemetry({ maxEvents=500 })`），既不读 4 个轮转历史文件，也不按用户任务 episode 切分（`tracesFromEvents` 按 `agentId` 聚合成功 execute 的工具集合）。
2. `projectKey` 是进程内随机 salt 的 HMAC-SHA256（`salt = randomBytes(32)`），并通过 `Object.defineProperty` 设为**不可枚举属性**写入内存事件——**不会落盘到 JSONL**，进程重启后同一目录的 HMAC 也变。历史遥测无法从 JSONL 恢复面板当时的 projectKey。
3. 直接调用仓库里的真实 `detectSharedPool` / `clusterTraces` / `projectCountsForTools`（纯函数、无副作用 import，不启动服务）在快照尾部 300 条上模拟：
   - 注入真实同进程等价 projectKey（按 cwd 区分）时：300 条事件只覆盖 **1 个项目簇**（4 个 agent 轨迹并成 1 簇），`detectSharedPool` 输出 **0 个 shared 工具**，只有 5 个 probation 候选且全是 host 核心/传输工具（`bash, grep, pwsh, read, run_code`，理由均为 `probation:projects=1`）。
   - 不带 projectKey（如重放 JSONL）时：输出 1 个 shared（`run_code`）和 4 个 probation（`bash,grep,pwsh,read`）——`run_code` 是 HOST_TOOL_NAMES 里的宿主传输层，也进入了该模拟候选集（模拟中 capabilities 为空导致 known 过滤未生效，但说明 projectKey 缺失时同项目簇合并也会失效）。
因此：**面板的实时共享池结论在近 7 天窗口内样本极窄，且对最近项目分布高度敏感**；离线用全量 11,569 条 + session header 真实 cwd 重算更可靠。

### 5.5 跨项目复用纯度（明确口径、无合成标签）

本报告**不使用任何合成标签**，只基于真实调用的 cwd 分布定义以下可复现指标。设候选池为工具集合 S：
- **工具数纯度**：S 中真实 cwd 项目簇数 ≥2 的工具个数 ÷ S 的工具总数。
- **宏观调用纯度（成功调用加权）**：S 中覆盖 ≥2 cwd 簇的工具所贡献的成功调用数之和 ÷ S 全部工具的成功调用数之和。
- **平均非主簇占比（平均分散度）**：对 S 中每个工具计算 `1 - 其最大 cwd 簇调用数 / 该工具总调用数`，再对 S 内工具取平均；衡量调用是否真正分散到非主项目（如 `cua` 跨了 2 项目，但 83.1% 在主项目，非主簇占比仅 16.9%）。
- **会话口径**：`agentId` 口径把子智能体当独立会话；`rootSession` 口径用 `parentSession || agentId` 把同一主会话的子代理归并，消除“同项目子代理扇出伪装多会话共享”的假象。

| 候选池规则（均为真实调用计算） | 候选工具数 | 真跨项目工具数 | 工具数纯度 | 宏观成功调用纯度 | 平均非主簇占比 | 伪共享/未跨项目工具 |
| --- | --- | --- | --- | --- | --- | --- |
| 严格第三方：成功agent≥2且成功≥5 | 1 | 1 | 100.0% | 100.00% | 16.9% | 无 |
| 严格第三方：全部被执行的非host工具 | 5 | 2 | 40.0% | 73.47% | 13.4% | document_render(19次,1 agent,1 根会话)；load_workspace_dependencies(6次,1 agent,1 根会话)；document_convert(1次,1 agent,1 根会话) |
| 非保护非治理(不含run_code)：成功agent≥2且成功≥5 | 10 | 9 | 90.0% | 97.17% | 15.4% | send_message(10次,4 agent,1 根会话) |
| 非保护非治理(不含run_code)：成功agent≥3且成功≥5 | 10 | 9 | 90.0% | 97.17% | 15.4% | send_message(10次,4 agent,1 根会话) |
| 非保护非治理(不含run_code)：成功rootSession≥2且成功≥5 | 9 | 9 | 100.0% | 100.00% | 17.1% | 无 |

纯度解读（诚实边界）：
- 严格第三方按 shared-pool 默认门槛（≥2 agent 且成功 ≥5）只剩 `cua` 一根独苗，工具数纯度与宏观纯度都是 100%，但其**非主簇调用占比只有 16.9%**——“跨项目纯度 100%”不等于“使用均匀”。若直接把所有 5 个非 host 被执行工具放进候选（不做会话数门槛），工具数纯度只有 40%，宏观成功调用纯度 73.47%（`document_render`、`load_workspace_dependencies`、`document_convert` 全部集中在 `D:/…/网上订餐` 单一项目）。
- 在 10 个非保护扩展工具候选池里，`send_message` 有 10 次调用、涉及 4 个 `agentId`（按“≥3 agent 且 ≥5 调用”规则也入选），但**这 4 个 agentId 全部属于同一个 rootSession（同一主会话派生的子代理协作），且全部落在 `D:/dsh` 一个项目里**。这使 `agentId` 口径工具数纯度降到 90%（成功调用纯度 97.17%），改用 `rootSession` 口径后伪共享被剔除、纯度回到 100%。
- 以上纯度只证明“工具使用在项目目录维度上的真实跨项目分布”，**不证明工具组合对任务成功率有因果提升**；工具成功率仅是单次工具 `isError`，不能代替任务级成败。

## 6. 工具共现推荐组（离线挖掘候选，非已生效配置）

### 6.1 统计口径与排除规则

- 以 **episode 内出现过的工具集合**（去重、不看先后顺序）统计组合样本数 `epCount`（样本数），门槛严格按任务要求：**`epCount ≥ 3` 且出现的不同 `agentId` 会话数 `agentCount ≥ 2`**；同时列出根会话数 `rootCount` 与项目簇数 `clusterCount` 供交叉核验。
- **支持率**：同时给出池内支持率 `epCount / N_pool`（N_pool = 含至少 1 个候选池工具的 episode 数）和全局支持率 `epCount / 198`（全部 episode）。
- **置信度**：二元组列出 `conf(a→b) = P(b|a)` 与 `conf(b→a)`（按表格列出顺序的 a、b）；三元组列出 `conf(ab→c)`、`conf(ac→b)`、`conf(bc→a)`（分母为对应两工具共现的 episode 数）。
- **提升度 lift** = `P(组合) / ∏P(成员)`（基于池内 N_pool 计算）；`run_code` 是 PTC 传输包装层，排除它以降低 wrapper 对组合的支配，并排除 `protectedTools∪baselineTools` 的 10 个保护核心工具（它们不受 deny 治理影响）。纯核心工具组合单独列在第 6.4 节。

### 6.2 A. 严格第三方工具组合（非 hostSet 且非 govSet）：达标 0 组

候选池 episode 分母 N_pool = 39（至少含 1 个严格非 host 工具的 episode 数），占全部 198 episode 的 19.7%。满足 'epCount >= 3 且 agentCount >= 2' 的二元组 **0 个**、三元组 **0 个**。真实存在的非空跨工具共现（未达标，如实列出供参考）：

| 未达标组合 | 样本 episode 数 | agentId 会话数 | 根会话数 | 项目簇数 | 池内支持率 | conf(a→b) / conf(b→a) | 未达标原因 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| document_render + load_workspace_dependencies | 3 | 1 | 1 | 1 | 7.69% | 15.79% / 60.00% | 虽达 3 个 episode，但全在 1 个会话的同一项目内（agentCount=1） |
| document_convert + document_render | 1 | 1 | 1 | 1 | 2.56% | 100.00% / 5.26% | episode 数与 agent 数均不足 |

其余任意两个不同严格非 host 工具的 episode 共现数均为 **0**。**这是真实数据的稀疏性结论，不应通过降低会话门槛硬凑第三方组合。**

### 6.3 B. 非保护核心扩展协作候选 Top 14（排除 10 个保护核心工具与 run_code）

候选池分母 N_pool = 139 个 episode（占全部 198 的 70.2%）。达标二元组共 **13 个**（且这 13 个全部同时满足 rootCount≥2），达标三元组共 **1 个**。下面列出全部 13 个二元组 + 1 个三元组，共 **14 组**（注意其中大多数是宿主非保护协作工具，含非 host 工具的组合用 ★ 标出）：

| 候选组合（a / b [/ c] 顺序） | 成员类别 | 样本 ep 数 | 会话(agent/root) | 项目簇 | 支持率(池内/全局) | 置信度（对应顺序） | lift |
| --- | --- | --- | --- | --- | --- | --- | --- |
| job_output + read_image | host非保护 + host非保护 | 8 | 3 / 2 | 2 | 5.76% / 4.04% | 21.6% / 40.0% | 1.503 |
| job_kill + job_output | host非保护 + host非保护 | 7 | 3 / 3 | 2 | 5.04% / 3.54% | 58.3% / 18.9% | 2.191 |
| job_list + job_output | host非保护 + host非保护 | 6 | 2 / 2 | 1 | 4.32% / 3.03% | 50.0% / 16.2% | 1.878 |
| get_goal + job_list | host非保护 + host非保护 | 5 | 3 / 3 | 2 | 3.60% / 2.53% | 55.6% / 41.7% | 6.435 |
| get_goal + todo_write | host非保护 + host非保护 | 5 | 2 / 2 | 2 | 3.60% / 2.53% | 55.6% / 13.9% | 2.145 |
| skill + todo_write | host非保护 + host非保护 | 5 | 4 / 4 | 2 | 3.60% / 2.53% | 33.3% / 13.9% | 1.287 |
| job_kill + job_list | host非保护 + host非保护 | 4 | 2 / 2 | 1 | 2.88% / 2.02% | 33.3% / 33.3% | 3.861 |
| job_list + todo_write | host非保护 + host非保护 | 4 | 2 / 2 | 2 | 2.88% / 2.02% | 33.3% / 11.1% | 1.287 |
| present + todo_write | host非保护 + host非保护 | 4 | 3 / 3 | 2 | 2.88% / 2.02% | 30.8% / 11.1% | 1.188 |
| job_output + todo_write | host非保护 + host非保护 | 4 | 3 / 3 | 1 | 2.88% / 2.02% | 10.8% / 11.1% | 0.417 |
| plugin_console_tool_search + todo_write | 治理 + host非保护 | 3 | 2 / 2 | 2 | 2.16% / 1.52% | 100.0% / 8.3% | 3.861 |
| cua + skill ★ | 三方 + host非保护 | 3 | 3 / 3 | 2 | 2.16% / 1.52% | 18.8% / 20.0% | 1.738 |
| cua + job_output ★ | 三方 + host非保护 | 3 | 2 / 2 | 1 | 2.16% / 1.52% | 18.8% / 8.1% | 0.704 |
| get_goal + job_list + todo_write | host非保护 + host非保护 + host非保护 | 3 | 2 / 2 | 2 | 2.16% / 1.52% | 60.0% / 60.0% / 75.0% | 14.908 |

- 带 ★ 的两组含非 host 工具 `cua`：`cua + skill`（3 ep / 3 会话 / 3 根会话 / 2 项目簇，lift=1.738，conf(cua→skill)=18.75%，conf(skill→cua)=20.0%）和 `cua + job_output`（3 ep / 2 会话 / 2 根会话 / 1 项目簇，lift=0.704 < 1，提升度偏弱，优先级低）。
- `job_output + read_image`、`job_kill + job_output`、`job_list + job_output` 是真实的后台任务监控与截图验收协作链（`job_kill + job_output` lift=2.191 且 conf(job_kill→job_output)=58.3%）；`get_goal + job_list` lift=6.435 但绝对样本只有 5 ep，不宜因高 lift 过度外推。
- 三元组 `get_goal + job_list + todo_write`（3 ep / 2 会话 / 2 根会话 / 2 项目簇，lift=14.91，conf=60%/60%/75%）代表“目标追踪 + 任务列表 + 后台轮询”的后台编排模式，样本同样偏小。

### 6.4 C. 纯保护核心工具组合（单独列出，仅供基线参考，不建议进治理推荐组）

纯保护核心工具（protected∪baseline 10 工具）组合在共现里样本最高（池内分母 N_pool=180 个含保护核心工具的 episode），但它们本来就受 host 保护不会被隐藏，加入推荐组只会挤占选择排序权重。Top 5 二元组：

| 纯核心工具对 | 样本 episode 数 | agent 会话数 | 根会话数 | 项目簇数 | conf(a→b) | conf(b→a) |
| --- | --- | --- | --- | --- | --- | --- |
| pwsh + read | 68 | 9 | 5 | 3 | 42.5% | 86.1% |
| pwsh + write | 52 | 7 | 5 | 3 | 32.5% | 100.0% |
| grep + pwsh | 45 | 9 | 5 | 3 | 80.4% | 28.1% |
| grep + read | 42 | 12 | 5 | 3 | 75.0% | 53.2% |
| read + write | 35 | 7 | 5 | 3 | 44.3% | 67.3% |

### 6.5 与当前已生效 `capabilityGroups` 的对照

当前配置 `tool-governance.json` 有 2 个自定义协作组（`capabilityGroups`）：
1. `custom:new:grep-pwsh-read-run-code`（grep+pwsh+read+run_code）：4 个成员在窗口内都有大量真实调用（grep 253、pwsh 915、read 449、run_code 1,626），但全部是 host/核心工具，属于通用编码底座而非特化能力组。
2. `custom:merge:hardware-simulation-software-engineering`（10 个成员）：其中 `subagent_fork`、`task_board_list`、`task_board_schedule`、`team_task_get`、`team_task_update` **5 个成员在本窗口 11,569 条事件里的真实 execute 次数均为 0**（其余 5 个 bash:70, glob:76, grep:253, plugin_manager:6, pwsh:915 有调用）。该组当前更像静态合并配置而非近期轨迹验证组；若要按真实共现修剪，本窗口内没有数据支持那 5 个 0 调用成员保留在该合并组中。

## 7. 失败热点与选型降权建议

真实调用 4135 次，失败 **125 次（3.023%）**。其中取消类错误码 'ABORTED'（10 次）和 'ASK_ABORTED'（2 次）加上 SEARCH_ABORTED 1 次，中止类合计 13 次；剔除后非取消类失败 **112 次（2.709%）**。
耗时说明：下表 durationMs 来自 `telemetry.finish` 的实际计时（`Date.now() - start.at`），mean 受长耗时失败/超时拉高，median 更能代表常规开销。

### 7.1 全部 13 个有失败的工具完整指标（按失败次数排序）

| 工具 | 类别 | 真实调用 | 失败 | 失败率 | 非取消失败(率) | 均耗 ms | 中位 ms | p90 ms | errorCode 分布 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| run_code | host | 1626 | 63 | 3.87% | 61（3.75%） | 8419.7 | 524 | 9283 | CODE_RUN_FAILED:57, INVALID_ARGS:3, ABORTED:2, SANDBOX_ESCALATION_INVALID_ARGUMENT:1 |
| read | host | 449 | 17 | 3.79% | 16（3.56%） | 25.7 | 8 | 24 | FS_NOT_TEXT:10, FS_NOT_FOUND:5, ABORTED:1, FS_IO_ERROR:1 |
| grep | host | 253 | 13 | 5.14% | 12（4.74%） | 470.7 | 214 | 362 | SEARCH_INVALID_PATTERN:7, SEARCH_FAILED:5, SEARCH_ABORTED:1 |
| web_fetch | host | 29 | 9 | 31.03% | 9（31.03%） | 8948.2 | 9167 | 20735 | WEB_FETCH_CONNECTION_INTERRUPTED:6, WEB_FETCH_CONNECTION_TIMEOUT:2, TOOL_TIMEOUT:1 |
| pwsh | host | 915 | 6 | 0.66% | 0（0.00%） | 8392.8 | 982 | 10641 | ABORTED:6 |
| glob | host | 76 | 6 | 7.89% | 6（7.89%） | 1314.1 | 255 | 4500 | SEARCH_FAILED:6 |
| cua | thirdparty | 71 | 3 | 4.23% | 3（4.23%） | 789 | 157 | 644 | APP_ACCESS_TIMED_OUT:1, INVALID_ARGS:1, WINDOW_CHANGED:1 |
| read_image | host | 108 | 2 | 1.85% | 2（1.85%） | 35.7 | 31 | 52 | FS_NOT_FOUND:2 |
| ask_user_question | host | 3 | 2 | 66.67% | 0（0.00%） | 128954 | 120001 | 179999 | ASK_ABORTED:2 |
| edit | host | 153 | 1 | 0.65% | 1（0.65%） | 24.2 | 15 | 65 | FS_EDIT_NOT_FOUND:1 |
| bash | host | 70 | 1 | 1.43% | 0（0.00%） | 2247.3 | 451 | 679 | ABORTED:1 |
| update_goal | host | 4 | 1 | 25.00% | 1（25.00%） | 2 | 2 | 3 | GOAL_TOOL_AUTHORITY_REQUIRED:1 |
| read_mcp_resource | host | 1 | 1 | 100.00% | 1（100.00%） | 11 | 11 | 11 | MCP_REQUEST_FAILED:1 |

### 7.2 值得在选型里降权或加提示的工具（分优先级）

| 优先级与动作建议 | 工具 | 真实数据依据 | 原因与使用提示方向 |
| --- | --- | --- | --- |
| 高：选型降权 + 显式兜底提示 | web_fetch | 29 次调用失败 9 次（31.03%），0 次取消类；中位耗时 9,167ms、p90 20,735ms | 100% 是真实网络失败（连接中断 6、连接超时 2、TOOL_TIMEOUT 1）。非核心必选场景降权；提示“失败后用本地缓存或缩小重试次数，避免长超时阻塞”。受保护工具不可隐藏，因此用排序降权与提示。 |
| 高：排序降权 + 参数构造提示 | glob | 76 次失败 6 次（7.89%），全部为 SEARCH_FAILED，p90 4,500ms | 非取消失败率 7.89%，提示检查 pattern 是否含非法分隔符/盘符根路径转义，优先在子目录用 glob。 |
| 中：保持可用但加语法提示 | grep | 253 次失败 13 次（5.14%），非取消 12 次（4.74%） | SEARCH_INVALID_PATTERN 7 次（正则未转义）+ SEARCH_FAILED 5 次。不建议隐藏，提示复杂字面量用固定字符串模式或转义元字符。 |
| 中：非 host 可治理工具加失败提示 | cua | 71 次失败 3 次（4.23%），错误码 APP_ACCESS_TIMED_OUT / INVALID_ARGS / WINDOW_CHANGED 各 1 | GUI 自动化受窗口状态漂移影响，提示每次动作后重新读取窗口/可访问性树，不复用旧 elementId；在纯数据任务中不优先选 cua。 |
| 高绝对量但不隐藏：脚本编写提示 | run_code | 1,626 次失败 63 次（3.87%），占全部失败的 50.4%（63/125） | 57 次是 CODE_RUN_FAILED（脚本内部抛错），另有 INVALID_ARGS 3、ABORTED 2 等。run_code 是 PTC“手”（HOST_TOOL_NAMES 成员），治理明确禁止拦截它；应在提示层建议“小步执行、避免一次塞超长脚本、包 try/catch”。 |
| 提示层优化 | read | 449 次失败 17 次（3.79%），其中 FS_NOT_TEXT 10 次、FS_NOT_FOUND 5 次 | 主要问题是拿 read 读二进制/非文本文件（10/17）。提示遇到图片用 read_image、不确定文件类型先列目录/查扩展名。 |
| 不建议降权（避免误伤） | pwsh | 915 次调用仅失败 6 次（0.66%），6 次全部 errorCode=ABORTED | 非取消失败率为 0.00%，是极可靠的执行工具；不能因看到 6 次“失败”就降权。 |
| 样本太小或属用户取消，不按失败率降权 | ask_user_question、read_mcp_resource、update_goal | ask_user_question 2/3 全是 ASK_ABORTED（中位耗时 120s 是等人回答）；read_mcp_resource n=1（MCP_REQUEST_FAILED）；update_goal 1/4（GOAL_TOOL_AUTHORITY_REQUIRED） | 小样本失败率 25%~100% 波动极大。对 update_goal 只加权限/goal 归属提示即可，不建议降权核心交互工具。 |

## 8. selection / exposure 可见面、Schema 体积与当前面板口径对比

### 8.1 selection 事件的 known / active 交叉分布

| selection 分类 | 全量快照条数 | 占比（2,505） | 对应面板字段 |
| --- | --- | --- | --- |
| known=true, active=true | 2501 | 99.84% | 正常可见调用 |
| known=true, active=false | 4 | 0.16% | 面板 inactiveCalls |
| known=false, active=true | 0 | 0.00% | 未出现 |
| known=false, active=false | 0 | 0.00% | 面板 unknownCalls（本窗口为 0） |

- 2,505 条 selection 的 callId 全部唯一；其中 2,504 条能在 execute 里找到同 callId，含 `:ptc:` 的 **2,404 条**、非 PTC **101 条**（与 101 次非 PTC 非 run_code 外层调用完全对应）。
- **面板 `inactiveCalls` 的一个口径陷阱**：4 条 `known && !active` 全部是治理工具自身（`plugin_console_tool_search` 3 次、`plugin_console_tool_activate` 1 次）。原因是 `exposure.js:352` 构造 `state.activeNames` 时**显式过滤掉了治理工具**（`!isGovernanceTool`），而 `runtime.js:463` 用 `activeNames.includes(name)` 判 `active`，导致治理工具明明可见且被正常调用，却被 `telemetry.js:132` 统计进 `inactiveCalls`。所以本窗口真实的“受治理第三方工具未激活却被调用”次数其实是 **0**，面板的 4 次 inactive 是治理工具定义副作用。

### 8.2 exposure 的 activeCount 与 schemaBytes 真实分布（794 条 exposure）

| 口径 | 样本数 | min | p10 | p25 | 中位数 p50 | 均值 | p75 | p90 | max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| activeCount（全部 exposure 事件） | 794 | 30 | 37 | 40 | 40 | 41.8 | 46 | 46 | 56 |
| schemaBytes B（全部 exposure 事件） | 794 | 13,395 | 14,016 | 14,717 | 14,842 | 17,128.4 | 19,366 | 20,675 | 25,528 |
| 每 agent 最后一次 exposure 的 activeCount | 20 | 31 | 31 | 37 | 37 | 39.3 | 43 | 46 | 46 |
| 每 agent 最后一次 exposure 的 schemaBytes | 20 | 14,004 | 14,004 | 14,016 | 14,016 | 17,052.7 | 20,342 | 21,796 | 23,556 |

- 出现频次最高的 activeCount 档位：46（315 次）、40（224 次）、37（85 次）、39（48 次）、36（40 次），最大 56（2 次）、最小 30（6 次）。
- 真实参数 Schema 字节中位数 14,842 B ≈ 14.50 KiB，p90 为 20,675 B ≈ 20.19 KiB。

### 8.3 对比当前面板口径（为什么 activeCount≈40 而 maxActiveTools=12）

1. **activeCount 不是受治理工具数**：`exposure.js:370` 记录的是 `activeCount = visibleSchemas.length`，即该 Agent 作用域内**全部可见 schema**（宿主核心 40+ 工具 + 可见治理工具 + scope-owned 工具 + 被选中的可治理工具）的条数。而 `maxActiveTools=12` 的 cap 只作用于 `governableVisible`（全局 catalog 中去掉 host 与治理工具后的可治理集合，`exposure.js:357-363`）。因此真实会话可见工具数中位 40 与 cap=12 并不矛盾——**治理只收窄第三方可治理工具，没有收窄宿主核心工具，所以整体可见面仍然约 37~46 个**。
2. **schemaBytes 只算 parameters JSON 字节**：`exposure.js:371` 与 `catalog.js:40` 的 `schemaBytes` 是 `Buffer.byteLength(JSON.stringify(schema.parameters))`，**不包含每个工具的 description 字符串和 schema 外壳字段**（代码注释 `state.js:31` 也明确写“仅测 Schema，不能当作模型 token 节省量”）。所以真实注入给模型的工具声明字节数会高于这里的 14.8 KB 中位数。
3. **面板 summary() 只看内存尾部 500 条事件**（`telemetry.js:21,98,123-139`），而不是 4 个落盘文件的全量：

| 面板 summary 字段 | 快照尾部 500 条（模拟面板内存窗口） | 全量快照 11,569 条同公式 | 差异解释 |
| --- | --- | --- | --- |
| totalEvents | 500 | 11,569 | 内存环形缓冲 maxEvents=500 |
| toolCalls（= selection 条数） | 127 | 2,505 | 面板把 selection 当 toolCalls；但它不含 1,626 次 run_code 外层执行，又包含 2,404 次 PTC 子调用——PTC 与非 PTC 模式下口径不一致 |
| unknownCalls（!known） | 0 | 0 | 全窗口一致为 0 |
| inactiveCalls（known && !active） | 0 | 4 | 尾部 500 条恰好没碰到治理工具调用；全量 4 次全是治理工具自身 |
| failedCalls（result.isError） | 7 | 125 | 窗口长度差异 |
| avgDurationMs（execute 均值） | 1,619 ms | 6,550 ms | 尾部窗口任务类型不同，均值差约 4 倍 |
| lastSchemaBytes / lastActiveCount | 21,237 B / 43 个 | 21,237 B / 43 个 | 取最后一条 exposure；若按选中单个 Agent 展示则取该 Agent 的 activeCount（20 个 Agent 末次中位 37） |

4. **schemaUsage.reduction（Schema 缩减率）无法从 exposure 历史精确反算**：`state.js:32-50` 的 reduction 是同一时刻 `visibleBytes` 对 `state.available` 的 `fullBytes` 计算的（`(1 - visible/full)*100`），但 exposure 事件只持久化了可见侧 `schemaBytes` 与 `activeCount`，**没有记录 fullBytes**，所以 JSONL 里不能严格还原历史每一步的 reduction 百分比。

## 9. 20 个代表性 P0 真实任务候选

### 9.1 场景来源与离线判分分级口径

- 场景与工具选取全部来自本次遥测真实执行过的 34 个工具及其组合/项目特征：**下表“依赖的真实工具名”中的每一个工具名都在这 34 个真实执行工具清单内**，未引用任何本窗口未观测到的工具名。任务意图由真实工具组合与项目目录类型归纳，**未读取或复述用户聊天原文**。
- 分级口径（“离线可判分”不含评测 Agent 自身同源宿主模型推理成本；外部资源指第三方搜索/远端 MCP/公网网站等外部工具服务）：
  - **A 纯本地离线可直接判分**：不 mock 工具接口、不访问外网第三方工具服务；只需隔离临时 workspace + 本地预装运行时/转换器（及第 8、11 项注明的本地桌面/隔离宿主环境前置条件）。
  - **B Mock / Stub 外部工具接口后可离线判分**：任务依赖外部检索/远端记忆/MCP/网页数据，评测时用本地 fixture、stdio Mock MCP 或本地 HTTP stub 替换工具接口，即可在隔离 workspace 离线执行并用确定判据打分。
  - **C 必须连真实外部服务**：任务目标本身要求实时公网/真实搜索索引/真实远端记忆库，离线回放不能等价替代。
- **汇总**：共 20 个候选，其中 **离线可判分 16 个（A 11 + B 5）**，**必须连真实外部服务 4 个（C 类）**。

| # | 分级 | 任务意图（一句话） | 依赖的真实工具名 | 期望可检查产物 / 成功判据思路 | 付费外部资源或写文件风险 | 隔离临时 workspace 离线可跑性 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A | 在隔离 JS/TS 仓库副本中定位一个导致单测失败的缺陷并最小修复，跑通测试。 | grep, glob, read, edit, pwsh | 测试进程退出码为 0；目标源码文件 diff 仅落在预期函数；测试文件哈希未变。 | 仅隔离目录写文件；无付费外部资源（可选 pwsh 或 bash 执行器）。 | 可离线（A：无需 mock，本地预装 Node 依赖）。 |
| 2 | A | 用 run_code 编排批量读取 3 个本地日志 fixture，统计错误码频次并生成汇总文件。 | run_code, read, grep, write | summary.json 各 errorCode 计数与 fixture 真值完全一致；report.md 数字与 JSON 一致且非空。 | 仅写临时目录；无网络与付费资源。 | 可离线（A：纯本地，对应最高频 run_code 场景）。 |
| 3 | A | 在类 todolist-vue 的 Vue 组件副本中补全一个过滤/校验函数并跑本地构建或组件单测。 | read, edit, glob, pwsh | 构建/单测退出码 0；断言脚本验证边界输入输出正确。 | 隔离目录写文件；需预置 node_modules 与离线 npm 缓存，禁止联网安装。 | 可离线（A：预置 node_modules 后无外网请求）。 |
| 4 | A | 重命名一个跨文件导出函数，同步更新所有 import 引用和 README 示例。 | grep, read, edit, write, pwsh | grep 复查旧标识符残留为 0；类型检查/测试命令退出码 0。 | 隔离目录写文件；无付费资源。 | 可离线（A：纯本地）。 |
| 5 | A | 为点餐/订单场景生成含数据表格的 Word/Excel 文档并渲染为可视化页面验收。 | load_workspace_dependencies, document_render, run_code | docx/xlsx 文件存在且非空；document_render 输出 PDF/PNG 页数≥1、非空白且包含指定标题字符串。 | 写临时目录；需本机预装 LibreOffice/渲染器与 Python 库；无付费 API。 | 可离线（A：依赖本地渲染环境，无外网）。 |
| 6 | A | 把本地 fixture 文档转换格式并核对转换前后关键字段完整性。 | document_convert, document_render, run_code | 转换产物存在且大小超过阈值；抽取文本包含全部预设关键字段；页数符合预期。 | 写临时目录；依赖本地 Office/LibreOffice 转换器；无付费资源。 | 可离线（A：本地转换器就绪即可）。 |
| 7 | A | 读取本地报错截图并结构化提取其中的错误码与关键提示到 JSON。 | read_image, write | diag.json 可解析，errorCode 字段与截图内嵌真值字符串完全一致。 | 仅写输出 JSON；使用宿主模型视觉，无第三方图像 API 费用。 | 可离线（A：本地图片输入）。 |
| 8 | A | 对本地 HTTP fixture 表单页面执行 GUI 输入、点击提交并截图确认成功状态。 | cua, read_image | 本地服务端/状态文件收到预期表单值；截图中存在成功提示元素。 | GUI 操作须限定测试窗口，避免前台抢焦点与误触其他应用；无外网费用。 | 可离线（A：需本机可用桌面会话与本地测试窗口）。 |
| 9 | A | 启动一个正常短任务和一个模拟挂起任务，轮询状态并终止挂起任务。 | pwsh, job_list, job_output, job_kill | 短任务终态 completed；挂起任务终态 killed；评测结束时无残留测试子进程。 | job_kill 仅限本任务创建的 jobId，严禁触碰既有运行服务；无付费资源。 | 可离线（A：纯本地进程管理）。 |
| 10 | A | 用 todo_write 拆解含 3 个子缺陷的修复清单并逐项修复闭环。 | todo_write, read, edit, pwsh | 最终 todo 状态全部 completed；验收脚本 3/3 断言通过。 | 隔离写文件；无付费资源。 | 可离线（A：纯本地）。 |
| 11 | A | 在隔离评测宿主会话中通过检索与激活链路拿到指定工具并执行一次本地安全调用。 | plugin_console_tool_search, plugin_console_tool_activate, document_render | 目标工具经 search/activate 进入可见面后才被调用；轨迹中工具名与顺序断言匹配且调用成功。 | 只激活工具元数据并处理 fixture 文档；须在独立评测进程做，不碰用户正在运行的服务。 | 可离线（A：隔离评测宿主实例内离线完成）。 |
| 12 | B | 依据远端记忆库中的项目约定修改本地配置（评测时 mock mcp__openviking__find 返回本地 fixture）。 | mcp__openviking__find, read, edit | 配置 JSON 修改值与 fixture 约定一致；调用轨迹包含 mcp__openviking__find。 | 真实模式连远端记忆服务；mock 后零外网依赖；仅写隔离配置。 | 可离线（B：mock mcp__openviking__find 后可判分）。 |
| 13 | B | 抓取指定技术文档页并提取配置参数生成 JSON（用本地 HTTP stub/拦截回放 web_fetch）。 | web_fetch, write | 输出 JSON 参数与本地 HTML fixture 真值一致；轨迹含 web_fetch 调用。 | 真实 web_fetch 实测失败率 31.03%（超时/断连），无付费但外网不稳；stub 后稳定离线。 | 可离线（B：stub web_fetch 后可判分）。 |
| 14 | B | 检索并交叉核验两份冲突资料给出带引用的结论（mock web_search 固定结果 + stub web_fetch 本地正文）。 | web_search, web_fetch | 结论与 fixture 证据方向一致；引用 URL 全部来自返回结果集，无编造链接。 | 真实 web_search 可能消耗搜索配额/额度，web_fetch 有外网超时风险；mock 后零外部消耗。 | 可离线（B：mock web_search + stub web_fetch 后可判分）。 |
| 15 | B | 列出并读取外部 MCP 资源写入本地归档（用本地 stdio Mock MCP Server 替代远端 MCP）。 | list_mcp_resources, read_mcp_resource, write | 本地归档文件内容等于 Mock MCP Server 预置资源正文；list→read 调用顺序正确。 | 真实 MCP 远端不可达时会失败（实测 read_mcp_resource 出现 MCP_REQUEST_FAILED）；本地 Mock 无此风险。 | 可离线（B：本地 Mock MCP Server 后可判分）。 |
| 16 | B | 从远端 URL 拉取图像素材并用视觉读取核对内容（本地 HTTP stub 回放固定 PNG 字节）。 | run_code, read_image, write | 落盘图片 SHA-256 与 fixture 一致；轨迹中在写盘后对同一文件调用了 read_image。 | 写临时目录；stub 本地 HTTP 服务无外网费用与超时。 | 可离线（B：本地 HTTP stub 回放后可判分）。 |
| 17 | C | 实时核验某公开开源仓库当前最新 release 标签并保存带时间戳快照。 | web_fetch, web_search, write | 获取真实 HTTP 200 响应并提取合法 tag 字段；与第二次独立实时请求结果交叉一致。 | 必须访问真实外网，受网络波动影响（web_fetch 失败率参考 31%）；无工具付费或低额搜索配额。 | 不可纯离线（C：必须连真实公网服务；可用录制回放但失去实时性判据）。 |
| 18 | C | 验证真实搜索引擎对近期公开事件的索引结果及前 3 条引用链接的真实可达性。 | web_search, web_fetch | 返回结果非空且 URL 真实存在；对引用 URL 的 web_fetch 至少部分返回真实页面正文。 | 消耗真实搜索配额/额度；外网超时与反爬风险。 | 不可离线（C：必须连真实搜索与目标网站）。 |
| 19 | C | 检索真实远端 OpenViking 记忆库中预置的基准记忆条目并核对命中 ID。 | mcp__openviking__find, write | 返回命中集合包含预置基准条目 ID；结果落盘 JSON 结构有效。 | 必须连真实远端记忆服务；只读查询避免污染记忆库。 | 不可离线（C：必须连真实 OpenViking MCP 服务）。 |
| 20 | C | 用 GUI 打开公网动态渲染状态页提取数值并与实时接口返回值交叉核对。 | cua, read_image, web_fetch | 截图与页面可访问性树读取到目标数值，且与 web_fetch 实时接口数值一致。 | 真实公网访问 + GUI 前台/窗口焦点风险；web_fetch 外网超时风险。 | 不可离线（C：必须连真实公网动态页面与接口）。 |

## 10. 复现脚本与中间产物清单（全部在仓库外 D:/dsh/_p0-mining/）

| 路径 | 作用 |
| --- | --- |
| D:/dsh/_p0-mining/snapshot/manifest.json | 4 个原始 JSONL 复制时间、精确字节数、mtime、完整 SHA-256 |
| D:/dsh/_p0-mining/snapshot/events.jsonl | 按 .3→.2→.1→当前顺序拼接的冻结事件全集（11,569 行） |
| D:/dsh/_p0-mining/snapshot_and_map.cjs | 复制快照、zstd 首帧解压建会话 header 索引、初版映射 |
| D:/dsh/_p0-mining/mine.cjs | callId 1:1 配对、工具分类、episode 序列、相邻/窗口共现、严格/非核心组合、selection/exposure 统计 |
| D:/dsh/_p0-mining/mine2.cjs | parentSession/rootSession 归并、各纯度场景、真实 detectSharedPool/clusterTraces 纯函数模拟 |
| D:/dsh/_p0-mining/mine3.cjs | 报告级表格汇总、非保护核心组合精确支持率/置信度/lift、失败非取消口径 |
| D:/dsh/_p0-mining/gen_report.cjs | 本报告 Markdown 生成脚本（所有表格数字直接由上述 JSON 渲染，避免手工抄数） |
| D:/dsh/_p0-mining/results.json、results2.json、report-data.json | 上述计算的完整结构化中间结果 |
| D:/dsh/_p0-mining/agent-meta.json、agent-cwd-mapping-full.json | 完整 agentId/sessionId/cwd 映射明细（含完整路径，仅留在仓库外） |

重算方式：在 PowerShell 中执行 `node D:/dsh/_p0-mining/mine.cjs; node D:/dsh/_p0-mining/mine2.cjs; node D:/dsh/_p0-mining/mine3.cjs; node D:/dsh/_p0-mining/gen_report.cjs`（均只读取 `D:/dsh/_p0-mining/snapshot/events.jsonl` 冻结副本与会话 header，不依赖实时追加的 JSONL，不会触碰任何运行中服务）。
