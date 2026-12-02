# 工具治理 · 设计对照与落地评估（2026-12-02）

> 对照对象：`docs/tool-governance-design.zh.md`（总设计）、`docs/capability-semantic-design.zh.md`（能力语义）、
> `docs/tool-governance-coexistence-design.zh.md`（与官方工具更新机制共存）、`docs/tool-governance-handoff.zh.md`、
> `docs/tool-governance-acceptance-handoff-20261130.zh.md`、`docs/roadmap.zh.md`。
>
> 评估口径：**只写有证据的**；证据分四级：单测/夹具 → 真实 ToolRuntime → live 3080 → 打包安装。

## 0. 一句话结论

**可以作为「默认开启的 Beta」落地；不能宣称「生产级 / 全能力」。**

- 治理的核心闭环与"绝不裁官方工具"这条硬约束，本轮已在 live 验收；
- 设计里的 M3 高级路由、M4 的跨插件交接只完成了一部分；
- 发布链路（commit / bump / pack 安装 / UI 截图）还没走完。

## 1. 设计承诺 → 现状

### 1.1 主设计 M1～M4

| 阶段 | 设计承诺 | 现状 | 证据 |
| --- | --- | --- | --- |
| M1 | 工具目录、Agent 作用域 restriction、search/activate、描述压缩、遥测、概览页、80 工具一致性 | **✅ 完成** | `catalog.js`/`policy.js`/`runtime.js`；`test-tool-governance-host.mjs`（真实 80 工具）；live 本轮 |
| M2 | 冲突检测、Schema 报告、优化预览、声明式 composite、并行/确认点、执行记录 | **✅ 完成**（执行记录只有结果+遥测，无版本/回放 UI） | `composite.js` 21 条测试；`test-tool-governance-ui.mjs` |
| M3 | Golden task、策略 A/B、灰度、回滚、embedding 路由、子 Agent 治理、会话推荐 composite | **🟡 前五项完成；embedding 未做**（会话推荐与子 Agent 于 18:30 补上，见 §9） | `evaluator.js` 实测 recall=1.0；`rollout.js`；`suggest.js` + `reconcileAgents`；无 embedding 代码；子 Agent 只有代码路径 |
| M4 | 能力契约、任务 DAG、调度、artifact 交接、多插件 E2E | **🟡 前四项完成，E2E 未做**；artifact 只在单次 DAG 内交接，不持久化 | `capability.js`/`planner.js`/`auto-plan.js`；`test-tool-governance-composite.mjs` DAG 用例 |

### 1.2 共存设计（compat / 关闭 / 重开）

| 设计承诺 | 现状 | 证据 |
| --- | --- | --- |
| full 模式：新会话完整治理 | ✅ | live 本轮 |
| compat 模式：旧会话只做调用治理、不缩 schema | 🟡 **仅单测**；本轮重启后没有 legacy 会话可复现 | `test-tool-governance.mjs` compat 断言 |
| 关闭治理：只停策略、不注销、工具面恢复 | ✅ | live 本轮（68 ↔ 37/39 往返） |
| 重新开启：不重复注册、不产生抖动 | ✅ | `test-tool-governance.mjs`；live 三次开关 |
| 关闭前后 schema 完全一致 | ✅（以可见集合核对） | live 关闭后 68 个工具全部回来 |

### 1.3 能力语义设计 M1～M4

| 承诺 | 现状 |
| --- | --- |
| 能力卡 + 共享特征自动分组 + 多组交叉 | ✅（live 实测 6 个组） |
| 智能选择 + 协作族证据 | ✅（`test-capability-semantics.mjs` 6 条） |
| 任务模板 → DAG、artifact、超时、重试、失败取消 | ✅（21 条组合测试） |
| auto-plan 三档（suggest / auto-read / auto-safe） | ✅（`test-auto-plan.mjs`） |
| 灰度 + 自动回滚 | ✅（`test-rollout.mjs`） |
| 本地语义增强（embedding） | ❌ 未做 |

## 2. 设计验收标准逐条核对（主设计 §18）

| 验收项 | 结果 |
| --- | --- |
| 主控制台现有功能全部回归通过 | **待本轮全量套件结果**（见 §3） |
| 无工具服务时页面显示不可用 | ✅ `status: waiting/unsupported` + UI 文案 |
| 功能包菜单默认显示 `[tool govern]` | ✅ UI 测试 + `client.js` 原生 slot |
| 默认开启、停用恢复、重开恢复 | ✅ `DEFAULT_CONFIG.enabled=true`；live 往返验证 |
| 不新增 bundle 行或独立插件 | ✅ 仍是单插件 |
| 80 工具下可见工具显著减少 | ✅ 80 → ≤12（host 测试）；live 72 → 37/39 |
| 隐藏工具不能原生/Code Mode 绕过 | ✅ 原生：宿主 `UNKNOWN_TOOL`；Code Mode：不在 toolSet 就没有绑定（未单独写 PTC 用例） |
| 搜索并激活可用 | ✅ live：search 命中 13，activate 2 个，`effectiveNextStep:true` |
| 每轮 Schema 可从会话日志核对 | 🟡 有 `lastSchemaBytes` 遥测与会话 `request/header`，但无"一键对照"UI |
| 选择/参数错误/失败/耗时可查看 | 🟡 执行与耗时 ✅；**PTC 下选择遥测失真**（见 §4） |
| 停用后完整恢复 | ✅ |
| 写配置/组合/回滚有审计 | ✅ `tool-governance-audit.jsonl` |

## 3. 验证矩阵

| 层级 | 覆盖 | 结论 |
| --- | --- | --- |
| 全量回归（`node tests/run-all.mjs`，169 套） | 4 组：unit 152 / real smoke 6 / env 10 / 真 registry 1 | **166 绿 / 3 红**（见下） |
| 治理相关 17 套 | catalog/policy/composite/DAG/auto-plan/rollout/capability/UI/路由/架构/i18n/scale/m3 | ✅ 全绿 |
| 真实 ToolRuntime（80 工具） | 搜索/激活/deny/composite/DAG/auto-plan/restore | ✅ PASS |
| 真实作用域拓扑（preset + 全局） | 40 第三方 + 30 官方；开启/关闭/重开/卸载 | ✅ PASS（本轮新增） |
| live 3080 · full 模式 | 开关、可见面、执行、激活 | ✅ 本轮 |
| live 3080 · compat 模式 | 旧会话只做 pre-execute | 🟡 无 live legacy 会话；已在**真实 ToolRuntime** 用"先建 agent、后启治理"复现并通过 |
| 打包（`npm pack` → 解包 → 入口 import） | 194 文件、含 `lib/server/agent/exposure.js`、入口可 import | ✅（非"装进干净 profile 起服务"；那一步仍缺） |
| UI 真机截图/交互 | 面板状态标签、开关、DAG 预览 | 🟡 旧版验过，本轮代码未重拍 |
| 真实模型 A/B | 6 任务 × 24 工具 | 🟡 首轮数据在交接文档，本轮未复跑 |
| 完整 Agent E2E（真模型跑完整轮次） | — | ❌ 从未完成 |

**全量 169 套里 3 套红（均为治理之外的旧套件）：**

| 套件 | 现象 | 判定 |
| --- | --- | --- |
| `test-failure-presence` | 断言 web profile 里 `ds-bot` 的已装版本是 v0.1.4，实测 `version:null` | 本机 profile 残留（`ds-bot` 指向 `tests/.testdir` 的 link），非治理 |
| `test-link-actions-routes` | `/links` 的 targetMtime、shim 垫片、unpin 只读计划等 6 条 | 同上：私有 DSH_HOME `tests/.testdir` 被历次实验污染 |
| `test-subdir-plugin` | 子目录安装 4 条（清单 link: 规格、bundle 注册、通道备注） | 同上；该套件自述"私有 DSH_HOME（tests/.testdir，已 gitignore）" |

- 这三套**都不 import 治理模块**，失败点全部落在安装/链接/失败可见性；
- 在 `b77b77d` 的干净 worktree 上无法复现同一结果（`.testdir` 被 gitignore，fixture 缺失 ⇒ 失败更多），
  所以不能据此判定"基线本来绿"；结论只能到"与本轮治理改动无交集"；
- 第一次全量还多 2 套网络相关偶发红，第二次复跑消失（real smoke 组不稳定）。
- **干净的 CI runner 才是这条验收项的真凭证**；本机这 3 红需要先清 `tests/.testdir` 与 web profile 的 `ds-bot` 残留（属于 live profile，需用户批准）。

## 4. 实测 vs 目标（成功指标）

| 指标 | 目标 | 实测 | 判定 |
| --- | --- | --- | --- |
| Schema 字节降幅（50+ 工具） | ≥ 50% | **89.5%**（35440 → 3721，80 工具 golden 集） | ✅ |
| 隐藏工具直接调用拒绝率 | 100% | 宿主测试 100%；live 未逐条 | ✅/🟡 |
| 搜索/激活后任务成功率 | ≥ 90% | 检索层 recall 1.0；**模型端到端未测** | 🟡 |
| 策略计算 p95 | < 20ms | **p50 0.15ms / p95 0.45ms**（80 工具 × 200 次，`test-tool-governance-bench.mjs`） | ✅ |
| 不降低 golden 基础完成率 | 不降低 | recall 1.0（precision 0.147，选择偏宽） | ✅/⚠️ |
| 遥测零敏感字段 | 0 | 单测覆盖（不落参数/输出） | ✅ |

## 5. 实测发现的三处「声称 vs 现实」

1. ~~**PTC/Code Mode 下选择遥测失真**~~（2026-12-02 18:1x **已修**：`tools/execute` 里按 `<callId>:ptc:N` 归因子调用，`session/event` 跳过 `run_code` 传输层；新增 3 条断言）。原现象：live 的 `summary.unknownCalls` 18/18——
   模型每步调用的是 `run_code`，nested 工具调用只在 `tools/execute` 里被记录，
   `session/event tool/call` 的 selection 事件抓不到它们，于是全部记成 unknown。
   执行耗时/结果是对的，**选择与"是否被治理"的判断不可信**。
   修法很小：selection 事件按 `callId:ptc` 归因到子调用，或直接以 `tools/execute` 为准。
2. **全局 catalog 41 ≠ 会话可见 72**：这是本轮事故的根因，已写进
   `tool-governance-production-blockers-20261202.zh.md`；任何后续改动都必须记住
   `restrict` 的 allow 白名单不能用来表达"保留什么"。
3. **交接文档状态过时**：`tool-governance-handoff.zh.md`、`tool-governance-acceptance-handoff-20261130.zh.md`
   仍写着「live 未验证 / 最大阻塞未解」，会误导下一位接手者。

## 6. 落地门槛（P0，建议按顺序）

1. 全量回归收口：治理相关 17 套已全绿；全量 169 套剩 3 红，需决定是"清 `tests/.testdir` + web profile 残留后复跑"还是"以 CI 干净 runner 为准"；
2. 更新三份文档状态（handoff / acceptance / coexistence）；
3. `npm pack` → 干净 profile 安装 → 治理路由 200；
4. UI 截图：模式标签「运行中（完整/兼容）」、关闭后标签消失；
5. commit + 版本 bump + tag（是否发版由用户拍板）。

## 6.5 全量回归的准确说法

> 169 套：166 绿、3 红（均为治理之外的安装/链接/失败可见性套件，且依赖本机被污染 fixture）。
> 不能写"全绿"；要写"治理相关 17 套全绿，全量 3 红已定位为环境漂移"。

## 7. 明确不能宣称的（写给自己人看）

- 不能宣称「完整 Agent E2E 通过」——只有评测层与真实 ToolRuntime 层；
- 不能宣称「模型任务成功率 90%」——recall 是检索层指标，不是任务成功率；
- 不能宣称「compat 模式已在 live 验证」；
- 不能宣称「p95 < 20ms」——没测；
- 不能宣称「M4 跨插件交接完成」——artifact 只在单次 DAG 内传递；
- 不能宣称「已发布」——还没 commit/bump/pack 安装。

## 8. 建议的下一步顺序

1. 修 §5.1 的 PTC 遥测归因（半天内，含一条测试）；
2. 更新文档状态 + commit；
3. pack 安装 smoke + UI 截图；
4. bump 0.5.117，按发布流程走（是否发版等用户拍板）；
5. 之后再做 M3 的 embedding / 子 Agent 实跑、M4 的 artifact 持久化。

## 9. 补齐记录（2026-12-02 18:10–18:45，提交 `93303e7` 之后）

| 缺口 | 处理 | 验证 |
| --- | --- | --- |
| PTC/Code Mode 下 selection 遥测把 run_code 记成 unknown、丢掉嵌套调用 | `tools/execute` 里按 `<callId>:ptc:N` 归因子调用；`session/event` 跳过 `run_code` 传输层 | `test-tool-governance.mjs` 新增 3 条断言（transport 不计、子调用归因、非 PTC 不重复计数） |
| 策略 p95 从未测量 | `test-tool-governance-bench.mjs` 增加 200 次采样 | **p50 0.15ms / p95 0.45ms**（目标 < 20ms） |
| compat（legacy）只有 fake host 覆盖 | `test-tool-governance-scope.mjs` 用真实 ToolRuntime 复现"先建 agent、后启治理" | 断言 `mode=compat`、`legacySession=true`、40 个第三方工具一个不少 |
| 子 Agent 不进治理（`agent/created` 收不到子上下文） | `reconcileAgents()`（按 agents 服务补挂）+ `tools/execute` 按 `exec.agent` 补挂；ctx 已销毁时静默跳过 | **live 复验后降级为部分完成**：子智能体确实执行了工具（`echo governed-child` 成功），但它的 ctx 在事件到达时已是 inactive，`ctx.inject` 抛 `cannot create effect on inactive context`，因此没有独立的 per-agent 状态；是否继承父作用域 restriction 尚未证明。要彻底解决需要宿主给子 Agent 稳定 ctx |
| M3"从会话推荐 composite"未做 | 新增 `lib/server/agent/suggest.js`：按"同一 Agent 内相邻的成功调用"统计工具对，输出可采纳的 composite 建议（不自动写配置） | `/state.compositeSuggestions` + `GET /tool-governance/suggestions`；4 条断言（阈值/失败打断/去重/state 暴露） |
| 打包只做过 dry-run | `npm pack` → 解包 → 入口 import | 194 文件、含 `exposure.js`、`exports: apply,inject,name` |

仍未补（如实记录）：embedding 路由、artifact 跨会话持久化/peer handoff、能力组纠正 UI、
完整 Agent E2E、UI 真机截图、干净 profile 起服务验证。
