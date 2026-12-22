# 工具治理与能力调度完整交接文档（2026-11-30）

> **状态更新（2026-12-02 18:20）**：本文档写作时「live 未验证 / 官方工具被裁」的阻塞**已解决**，
> 最新结论与证据见 `tool-governance-production-blockers-20261202.zh.md` 与
> `tool-governance-gap-analysis-20261202.zh.md`。本文保留当时视角，读进度请看那两份。

> 工作区：`D:\dsh\dsh-plugin-hub`
>
> 仓库：`Noob-stupid/dsh-plugin-gating-hub`
>
> 当前分支：`main`，`origin/main`  Ahead 1
>
> 最近本地提交：`b77b77d docs(tool-governance): add handoff and feedback/description plan`
>
> 上一个已推送提交：`1989d90 feat(tool-governance): real-model A/B, native tool protection, M3 evaluation`
>
> 当前插件版本：`0.5.116`（工具治理/能力调度尚未发版）
>
> 交接状态：**核心实现完成；真实 Agent 验收未完全闭环；所有功能改动仍未提交；live 环境已安全还原**
>
> 续修（2026-12-02）：定位 `All tools cannot be deferred` 根因：DSH 对“会话 history 里没有、通过 developer update 新增”的工具自动标 `defer_loading:true`；旧会话启用动态治理会把全部可见工具变成 additions。已加 legacy 会话守卫：启动时已有 `agent.session` 的会话跳过 restriction，只在 UI 提示新建会话；新会话正常治理。已加单测，11 套治理回归全过。web/desktop 已重新挂载本地代码（备份 `*.bak-tool-governance-20261201-230224`），配置仍为 disabled。

---

## 0. 给接盘同事的第一句话

这不是一个“少暴露工具”的功能，而是：

> **能力语义与自动分组 → 智能选择 → DAG 调度 → artifact 交接 → 自动规划执行 → 反馈与灰度回滚** 的插件协作层。

当前代码已经能跑通大部分链路，但**不能直接宣称验收完成**。最重要的事情是：

1. 修复 `tests/test-auto-plan.mjs:91` 的 fallback 测试夹具；
2. 重跑完整回归；
3. 临时切 live 到本地代码，重跑真实 Agent E2E；
4. 完成 `auto-safe` 批准后的真实写入；
5. 截取 `[tool govern]` 配置卡；
6. 再次还原 live；
7. 更新本交接文档后再提交/发版。

---

## 1. 产品目标与非目标

### 1.1 产品目标

让不同插件暴露的能力能够被：

- **理解**：这个工具/插件能做什么；
- **分组**：水建模、空间建模等自动归入同一协作族；
- **选择**：按任务只选需要的能力；
- **编排**：生成 DAG，处理依赖、并行、超时、重试、降级；
- **交接**：通过 artifact 把一个能力的输出交给另一个能力；
- **执行**：通过宿主 ToolRuntime / Agent 保留审批、guard、日志；
- **反馈**：根据成功率、失败率、耗时调整排序和灰度。

### 1.2 支撑层

以下已经实现，但不是最终卖点：

- 工具目录与 Schema 统计；
- 动态 restriction；
- `plugin_console_tool_search` / `plugin_console_tool_activate`；
- Schema 问题报告与描述覆盖；
- telemetry 与检索层 golden task。

### 1.3 非目标

- 不修改 DSH Agent Loop 或 ToolRuntime 内核；
- 不直接修改第三方插件文件；
- 不虚构插件进程之间的直接通信协议；
- 不自动安装、启用或升级插件；
- 不扩大工具权限；
- 不绕过宿主审批和 guard；
- 不把 artifact 值写进模型结果或治理 telemetry；
- 不在没有证据时宣称“更聪明”或“显著提速”。

---

## 2. 当前 Git 与工作区状态

### 2.1 分支

```text
main...origin/main [ahead 1]
```

### 2.2 最近提交

```text
b77b77d docs(tool-governance): add handoff and feedback/description plan
1989d90 feat(tool-governance): real-model A/B, native tool protection, M3 evaluation
df74c49 feat(tool-governance): M3 retrieval-level golden tasks and architecture diagram
6bcec50 fix(diagnosis): snapshot diff and watchdog UI-failure probe (#28)
396e0bc feat(tool-governance): production hardening for M1/M2 (unreleased)
```

### 2.3 未提交改动

以下文件已修改或新增，**尚未 commit**：

```text
.github/workflows/test.yml
CHANGELOG.md
README.md
README.zh.md
docs/roadmap.zh.md
docs/tool-governance-handoff.zh.md
docs/tool-governance-live-test.zh.md
docs/capability-semantic-design.zh.md
docs/tool-governance-acceptance-handoff-20261130.zh.md
lib/client.js
lib/server/agent/catalog.js
lib/server/agent/composite.js
lib/server/agent/policy.js
lib/server/agent/runtime.js
lib/server/agent/telemetry.js
lib/server/agent/auto-plan.js
lib/server/agent/capability.js
lib/server/agent/planner.js
lib/server/agent/rollout.js
lib/server/agent/state.js
lib/server/domain/tool-governance-store.js
lib/server/routes/index.js
lib/server/routes/tool-governance.js
tests/test-route-inventory.mjs
tests/test-tool-governance-composite.mjs
tests/test-tool-governance-host.mjs
tests/test-tool-governance-ui.mjs
tests/test-tool-governance.mjs
tests/test-auto-plan.mjs
tests/test-capability-semantics.mjs
tests/test-rollout.mjs
tests/test-tool-planner.mjs
```

### 2.4 未跟踪测试产物

`docs/images/` 下有多张 2026-11-30 截图，`.testdir/` 下有 E2E 脚本、结果和 live 备份。提交前需要决定哪些进入仓库，哪些只保留本地。

---

## 3. 总体架构

```text
用户任务
  ↓
能力语义层
  ├─ 工具目录 Catalog
  ├─ 能力卡 Capability Card
  ├─ 领域词表 / 共享特征聚类
  └─ 多组成员关系
  ↓
策略与规划层
  ├─ 任务模板匹配
  ├─ 组内智能选择
  ├─ 必填输入映射
  ├─ 输入输出兼容检查
  └─ DAG composite 草案
  ↓
调度与执行层
  ├─ sequence / DAG 调度
  ├─ 并行安全分类
  ├─ 超时、重试、fallback
  ├─ 有界取消 / quiescence
  └─ ToolRuntime / Agent
  ↓
交接层
  ├─ artifact 提取
  ├─ ${steps.<id>.<artifact>} 映射
  └─ 敏感 artifact 标记
  ↓
反馈与治理
  ├─ telemetry
  ├─ 工具成功奖励 / 失败降权
  ├─ Agent 灰度
  └─ 失败率自动回滚
```

### 3.1 关键设计决定

1. **工具收敛是支撑，不是主线**。
2. **分组只是候选池**，不会把同组工具全部暴露。
3. **一个能力可以属于多个组**，一个任务可以组合多个组。
4. **DAG 节点是能力绑定**，不是裸工具名。
5. **执行必须走宿主流水线**，不能直接调用第三方工具内部 `execute()` 绕过审批。
6. **auto-plan 的写操作必须先审批**。
7. **未知风险在 auto-read 下 fail-closed**。
8. **artifact 值只用于下游参数映射**，不进入模型结果和 telemetry。
9. **失败后的 fallback 只重规划一次**，避免无限重试。
10. **live 测试结束后必须还原插件目录和补丁**。

---

## 4. 核心模块说明

### 4.1 `lib/server/agent/catalog.js`

职责：

- 构建工具目录；
- Schema 字节统计；
- 来源推断；
- 风险提示；
- 中文别名；
- 工具搜索；
- Schema 问题报告。

关键点：

- `riskHintsOf()` 会拆分下划线/连字符，并识别中英文读写词；
- 无法判断风险时返回 `unknown`；
- `unknown` 在 auto-read 下会被拒绝。

### 4.2 `lib/server/agent/capability.js`

职责：

- 生成能力卡；
- 领域词表匹配；
- 共享特征 Jaccard 聚类；
- 多组成员关系；
- 跨组任务选择。

能力卡字段：

```text
capabilityId
name
sourceKind
description
inputs[]
outputs[]
domains[]
families[]
family
familyLabel
groups[]
aliases[]
features[]
riskHints[]
confidence
evidence[]
```

当前领域词表：

- `geoscience-modeling`：水文、空间、地理、地质、地球科学；
- `software-engineering`：仓库、代码、测试、构建；
- `data-analysis`：数据分析、统计、图表；
- `document-knowledge`：文档、知识、记忆；
- `web-research`：网页搜索、抓取；
- `hardware-simulation`：硬件、沙盒、装配、传感器；
- `automation-operations`：部署、安装、运维。

注意：

- 词表只是种子，不是最终边界；
- 未命中词表的工具仍可通过共享特征自动聚类；
- 自动组使用 `auto:<token>` 命名；
- 分组成员构建时最多保留 50 个，选择时再按任务限制。

### 4.3 `lib/server/agent/policy.js`

职责：

- 计算当前 Agent 的 active 工具集合；
- 保证 governance 工具可见；
- 保证 protected 工具优先；
- 保证 pinned / activated / recent 优先级；
- 预留 composite 依赖；
- 引入能力语义分和协作组奖励；
- 引入工具反馈分。

关键规则：

- `hiddenTools` 优先级最高；
- 小目录仅在**没有 hiddenTools**时 bypass restriction；
- 持续失败工具会被强降权；
- 零分工具不再按字母序填满上限。

### 4.4 `lib/server/agent/planner.js`

职责：

- 任务模板匹配；
- 能力组选择；
- 必填输入映射；
- 文档 sink 发现；
- DAG composite 生成；
- 配置 patch 生成。

当前模板：

| 模板 | 触发词 | 是否写文件 |
|---|---|---|
| `research_brief` | 快速调研、只读研究、研究简报、research brief | 否 |
| `research_to_doc` | 调研、研究、报告、文档、资料、整理、汇总 | 是 |
| `multi_source_compare` | 比较、对比、异同、compare | 是，至少两组 |

输入映射：

- `queries` → `[taskText]`
- `query/prompt/task/text/content/keyword/search` → `taskText`
- 其他 required 输入无法安全推断，跳过该能力

文档 sink 支持：

- `write`
- `content + file_path`
- `content + path`
- `content + uri`

### 4.5 `lib/server/agent/composite.js`

职责：

- sequence composite；
- DAG composite；
- artifact 提取与交接；
- 超时、重试、fallback；
- 并行安全调度；
- 有界取消。

artifact 来源：

```text
value
content
text
json
result
```

限制：

- 单 artifact 1MB；
- 单 composite artifact 总量 4MB；
- `result` 来源自动标记 `sensitive: true`；
- 重试必须 `retrySafe: true`；
- 并行兄弟失败后 abort，并有 1 秒 quiescence 上界；
- 迟到成功不会写入 artifact。

### 4.6 `lib/server/agent/auto-plan.js`

职责：

- 提供 `plugin_console_auto_plan` 工具；
- suggest / auto-read / auto-safe 模式；
- auto-safe 写操作审批；
- 首次失败后 fallback 重规划。

关键实现：

- `planningModeFor()`：结合 Agent 灰度和全局回滚状态；
- `installAutoPlanPolicy()`：auto-safe 写计划在 pre-execute 阶段 ask；
- `runPlan()`：应用计划后直接执行已注册的 composite definition；
- 嵌套工具仍走 `ctx.tools.execute()`，保留宿主审批和日志。

### 4.7 `lib/server/agent/rollout.js`

职责：

- 按 Agent 稳定灰度；
- 汇总语义失败统计；
- 失败率超阈值自动回滚；
- 配置更新时重算 Agent 灰度。

默认值：

- `rolloutPercent: 100`
- `autoRollback: false`
- 回滚阈值：至少 20 次样本，失败率 > 50%

### 4.8 `lib/server/agent/state.js`

职责：

- 统一生成 `/tool-governance/state` 响应；
- 输出能力组、回滚状态、Agent 语义开关；
- 输出 telemetry summary。

### 4.9 `lib/server/agent/runtime.js`

职责：

- 治理运行时生命周期；
- Agent attach/detach；
- restriction 原子替换；
- 配置热更新；
- telemetry；
- auto-plan 工具注册；
- 自动回滚触发；
- 系统提示词描述优化。

关键修复：

- restriction 刷新失败保留旧工具视图；
- 目录刷新不再先销毁旧 restriction；
- 新 restriction 注册成功后再释放旧 restriction；
- 读回可见工具失败时恢复旧 allow-list；
- hidden 工具在小目录下也不能绕过。

### 4.10 `lib/server/domain/tool-governance-store.js`

职责：

- 配置持久化；
- 配置规范化；
- DAG 步骤 ID、依赖、环、artifact 引用校验；
- 不安全 JSON 键拒绝；
- 步骤参数与 composite 大小上限；
- 审计日志。

### 4.11 UI 与路由

UI：

- 仍在现有“功能包” `[tool govern]`；
- 原生 `plugins.bundle.config` 插槽；
- 能力协作组；
- 任务规划输入、DAG 预览、应用按钮；
- auto-plan 模式选择；
- 灰度比例与自动回滚开关。

路由：

```text
GET  /plugin-console/tool-governance/state
POST /plugin-console/tool-governance/config
POST /plugin-console/tool-governance/plan
GET  /plugin-console/tool-governance/schema-report
POST /plugin-console/tool-governance/schema-preview
GET  /plugin-console/tool-governance/evaluation
POST /plugin-console/tool-governance/evaluation
```

`/plan` 默认只预览；`apply: true` 才写入 composite 配置。

---

## 5. 配置示例

### 5.1 能力语义配置

```json
{
  "capabilitySemantics": {
    "enabled": true,
    "autoGroup": true,
    "smartSelection": true,
    "planningMode": "suggest",
    "rolloutPercent": 100,
    "autoRollback": false,
    "minConfidence": 0.65,
    "maxGroupTools": 6
  }
}
```

模式说明：

- `suggest`：只预览，不执行；
- `auto-read`：只执行已知只读能力；
- `auto-safe`：可执行写计划，但必须经过宿主审批。

### 5.2 DAG composite 示例

```json
{
  "name": "plugin_console_research_to_doc",
  "description": "并行检索两类资料，再写入文档",
  "mode": "dag",
  "maxParallel": 2,
  "inputs": {
    "outputPath": {
      "type": "string",
      "description": "输出文档路径",
      "required": true
    }
  },
  "steps": [
    {
      "id": "architecture",
      "capability": "web.search",
      "tool": "web_search",
      "args": { "queries": ["DeepSeek Harness plugin architecture"] },
      "requires": [],
      "produces": { "text": "text" }
    },
    {
      "id": "handoff",
      "capability": "web.search",
      "tool": "web_search",
      "args": { "queries": ["DeepSeek Harness subagent handoff"] },
      "requires": [],
      "produces": { "text": "text" }
    },
    {
      "id": "write_document",
      "capability": "document.write",
      "tool": "write",
      "args": {
        "file_path": "${outputPath}",
        "content": "# Research\n\n${steps.architecture.text}\n\n${steps.handoff.text}\n"
      },
      "requires": ["architecture", "handoff"],
      "produces": {}
    }
  ],
  "requiresConfirmation": true
}
```

---

## 6. 当前验收状态

### 6.1 自动化回归

在最新 auto-plan“审批后直接执行计划定义”改动之前，以下全套回归通过：

```text
test-capability-semantics.mjs
test-tool-planner.mjs
test-auto-plan.mjs
test-rollout.mjs
test-tool-governance.mjs
test-tool-governance-composite.mjs
test-tool-governance-host.mjs
test-tool-governance-ui.mjs
test-route-inventory.mjs
test-architecture-guard.mjs
test-i18n-keys.mjs
test-tool-governance-scale.mjs
test-tool-governance-m3.mjs
test-tool-governance-bench.mjs
```

最新改动后：

- `test-auto-plan.mjs` 前 4 项通过；
- 第 5 项 fallback 断言失败，约在 `tests/test-auto-plan.mjs:91`；
- 需要在 fix 后重新跑完整回归，不能沿用上一轮全绿结论。

### 6.2 fallback 测试失败原因

测试夹具的 `applyPlan()` 没有把 `options.excludeTools` 传给 `previewRuntimePlan()`，因此 fallback 仍然注册初始计划名，`runPlan()` 找不到 fallback composite。

修复方向：

```js
const plan = previewRuntimePlan(runtime, taskText, {
  readOnly: runtime.config.capabilitySemantics.planningMode === 'auto-read',
  excludeTools: options.excludeTools ?? [],
})
```

这是**测试夹具问题**，不是生产 `applyToolGovernancePlan()` 的问题；生产代码已经把 options 传给 preview。

### 6.3 真实 Agent E2E

结果文件：

```text
.testdir/agent-e2e-results-20261130.json
```

| 场景 | 结果 | 说明 |
|---|---|---|
| `suggest` 预览 | ✅ | 生成 `research_to_doc`，未执行 |
| `auto-read` 真正执行 | ❌ | 当时失败于 `unknown tool plugin_console_auto_research_brief_*` |
| `auto-read` 拒绝写操作 | ✅ | 正确识别 `mcp__openviking__write` 并拒绝 |
| `auto-safe` 发起审批 | ✅ | 触发 `approval/asked`，未绕过确认 |
| Code Mode auto-read | ❌ | `Cannot read properties of undefined (reading 'filter')` |

重要说明：

- 普通场景均有 `request/header`、`tool/call`、`tool/result`；
- Code Mode 在**关闭治理后仍复现**，确认是宿主自身问题；
- `auto-safe` 目前只验证到“发起审批”，还没有验证批准后的实际写入；
- 最新 direct-execution 修复尚未重新跑 live E2E。

### 6.4 真实 ToolRuntime 基准

- 3 个并行安全能力，5 轮；
- 顺序中位 **788ms**；
- DAG 中位 **264ms**；
- 耗时下降 **66.5%**，成功率不变。

这是调度层基准，不是模型或网络搜索加速结论。此前 live 网页搜索因后端串行，只快约 2.4%。

### 6.5 UI 验收

已有截图：

```text
docs/images/dsh-self-screenshot-20261130.png
docs/images/tool-governance-ui-step3-20261130.png
docs/images/tool-governance-ui-user-provided-20261130.png
```

已确认：

- DSH 桌面进程可截图；
- 插件列表可见 `@noob-stupid/dsh-plugin-console`；
- 用户截图显示工具治理 UI 已渲染。

未完成：

- 未截到 `[tool govern]` 配置卡内部；
- Electron 可访问性树为空；
- 坐标导航不稳定；
- 治理开启时会收窄截图工具。

---

## 7. 当前最大技术阻塞

### 7.1 同一轮工具快照

问题：

```text
auto_plan 应用计划
 → 注册新 composite
 → 同一轮立即 ctx.tools.execute(composite)
 → 当前请求的工具快照里还没有这个 composite
 → unknown tool
```

最新修复：

- `auto_plan` 自身在 pre-execute 阶段完成 auto-safe 审批；
- 审批后直接执行 `runtime.compositeDefinitions.get(name).execute()`；
- 嵌套工具仍走 `ctx.tools.execute()`。

状态：

- 代码已改；
- `compositeDefinitions` 现在存的是带 `execute/output` 的可执行包装，不再只存裸配置；
- 单元测试与真实 host 测试均通过；
- 尚未重新跑 live E2E。

### 7.2 Code Mode 宿主错误

现象：

```text
Cannot read properties of undefined (reading 'filter')
```

复现条件：

- `agentPreset: router-standard`
- 关闭工具治理后仍复现

结论：

- 不是本插件引入；
- 作为宿主缺陷单独跟踪；
- 不要在插件里继续加兼容补丁掩盖。

### 7.3 UI 自动化

问题：

- Electron 可访问性树为空；
- 坐标点击容易受窗口缩放、侧栏折叠、页面滚动影响；
- 治理开启时截图工具被隐藏。

建议：

- UI 验收时临时关闭治理；
- 使用 DSH 子会话的 pwsh / 截图工具；
- 或给能力组、任务规划区域增加稳定 `data-*` 标识；
- 不要长期依赖坐标点击。

---

## 8. live 环境与还原记录

### 8.1 当前状态

**live 已安全还原：**

```text
插件版本：0.5.116
live /state：entries=239
cordis.patch.yml SHA-256：
53622ed41a36f9ee4dfa8bb97ffd4ec155a98d0002e54cfa97c65be346acb5af
```

- 临时 Junction 已删除；
- 原插件备份已还原回 live 路径；
- 本地一次性认证跳转服务已停止；
- 测试产生的 live 治理配置/遥测已改名为 `.agent-e2e-20261130` 备份；
- 产物复制目录：
  `.testdir/live-agent-e2e-artifacts-20261130/`

### 8.2 如果明天继续 live 测试

必须按顺序执行：

1. 备份当前 live 插件目录；
2. 备份 `cordis.patch.yml`；
3. 创建指向 `D:/dsh/dsh-plugin-hub` 的 Junction；
4. 修改补丁注释触发 HMR；
5. 验证 `/plugin-console/tool-governance/state` 为 `running`；
6. 运行 E2E；
7. 删除 Junction；
8. 还原插件目录和补丁；
9. 核对补丁 SHA-256；
10. 移出测试产生的 live 配置/遥测。

### 8.3 常用路径

```text
live 插件：
C:\Users\花火\.dsh\profiles\web\node_modules\@noob-stupid\dsh-plugin-console

live 补丁：
C:\Users\花火\.dsh\profiles\web\cordis.patch.yml

本地工作区：
D:\dsh\dsh-plugin-hub

测试前补丁备份：
D:\dsh\dsh-plugin-hub\.testdir\live-cordis-patch-before-agent-e2e.yml

live 测试产物：
D:\dsh\dsh-plugin-hub\.testdir\live-agent-e2e-artifacts-20261130
```

---

## 9. 运行与测试手册

### 9.1 单元与回归

```bash
node tests/test-auto-plan.mjs
node tests/test-rollout.mjs
node tests/test-tool-planner.mjs
node tests/test-capability-semantics.mjs
node tests/test-tool-governance.mjs
node tests/test-tool-governance-composite.mjs
node tests/test-tool-governance-host.mjs
node tests/test-tool-governance-ui.mjs
node tests/test-route-inventory.mjs
node tests/test-architecture-guard.mjs
node tests/test-i18n-keys.mjs
node tests/test-tool-governance-scale.mjs
node tests/test-tool-governance-m3.mjs
node tests/test-tool-governance-bench.mjs
```

### 9.2 真实 Agent E2E

```bash
# 需要先把 live 插件临时切到本地工作区
node .testdir/agent-e2e.mjs
```

当前 live 已还原，直接运行会找不到治理路由。

### 9.3 Code Mode 隔离探针

```bash
node .testdir/code-mode-probe.mjs
```

### 9.4 UI 截图辅助脚本

```text
.testdir/capture-dsh-window.ps1
.testdir/capture-dsh-browser-tab.ps1
.testdir/dsh-ui-click.ps1
.testdir/subagent-screenshot.mjs
```

### 9.5 真实宿主调度基准

```bash
node .testdir/dag-host-bench.mjs
```

---

## 10. 排障手册

### 10.1 `unknown tool plugin_console_auto_*`

原因：

- 同一轮新注册的 composite 不在当前工具快照里。

检查：

- `auto-plan.js` 是否使用 `definition.execute()`；
- 是否错误地又把 `toolSet` 传给 `ctx.tools.execute()`；
- 计划是否已经写入 `runtime.compositeDefinitions`。

### 10.2 `No visible document sink`

原因：

- 当前 live 环境没有 `write`；
- 或者唯一写入工具不是 `content + file_path/path/uri` 形态。

处理：

- 使用 `research_brief` 只读模板；
- 或适配新的 sink 参数名；
- 不要静默降级成任意写工具。

### 10.3 `auto-read cannot execute unknown-risk steps`

原因：

- 工具风险被识别为 `unknown`。

处理：

- 检查工具名称和描述；
- 如果是只读工具，补全风险词；
- 不要直接关闭 auto-read 安全拒绝。

### 10.4 Code Mode `undefined.filter`

处理：

- 先关闭治理复现；
- 确认宿主版本；
- 单独提宿主 issue；
- 不要把宿主错误算到插件验收失败里，也不要掩盖。

### 10.5 UI 截图失败

处理：

- 临时关闭治理；
- 使用 DSH 子会话完整工具权限；
- 先截插件列表，再截配置卡；
- 记录窗口尺寸和 DPI。

### 10.6 HMR 未加载新代码

处理：

- 修改 `cordis.patch.yml` 注释触发 HMR；
- 查询 `/tool-governance/state`；
- 确认 `catalogCount`、`capabilityGroupCount`、`compositeCount`；
- 必要时重启 web 服务。

---

## 11. 验收缺口清单

### P0：必须完成后才能宣称验收完成

- [x] 修复 `test-auto-plan.mjs:91` fallback 夹具；
- [x] 重跑完整治理回归（14 套全绿）；
- [x] 真实 host 80 工具在 rc.5 asar 下通过；
- [x] `npm pack` 后安装到干净 profile，治理路由 200；
- [x] 真实 UI 截图 + 开关点击验证（镜像环境）；
- [x] auto-read 文档场景 / auto-safe 审批后写入（镜像环境）；
- [ ] live 重跑 auto-read，确认真正执行只读 DAG；
- [ ] auto-safe 完成一次真实审批并验证写入产物；
- [ ] 截取 `[tool govern]` 配置卡内部；
- [ ] 再次还原 live 并核对补丁哈希；
- [ ] 更新本交接文档的验收状态。

### P1：产品增强

- [ ] artifact 持久化与跨会话 handoff；
- [ ] 用户对能力组的直接纠正界面；
- [ ] 真实多插件 A/B；
- [ ] 策略版本化与灰度发布；
- [ ] 更细粒度的局部重规划和降级；
- [ ] 子 Agent 作为一等调度节点。

### P2：宿主与工程

- [ ] Code Mode `undefined.filter` 宿主缺陷；
- [ ] UI 稳定选择器；
- [ ] 测试会话清理；
- [ ] 提交前 diff review；
- [ ] 版本 bump；
- [ ] 发布。

---

## 12. 发布前检查清单

- [ ] 所有单元测试通过；
- [ ] 真实 ToolRuntime host 测试通过；
- [ ] 真实 Agent E2E 5/5 或明确记录宿主阻塞；
- [ ] auto-safe 审批后写入验证通过；
- [ ] UI 截图验收完成；
- [ ] live 环境已还原；
- [ ] 测试 secret 未进入仓库；
- [ ] `.testdir/` 产物是否入库已有决定；
- [ ] README / CHANGELOG / 设计文档已同步；
- [ ] `git diff` 已 review；
- [ ] 提交信息清晰；
- [ ] 版本号已 bump；
- [ ] 发布后 smoke test。

---

## 13. 关键证据文件

| 文件 | 用途 |
|---|---|
| `.testdir/agent-e2e-results-20261130.json` | 真实 Agent E2E 结果 |
| `.testdir/agent-e2e.mjs` | E2E 驱动脚本 |
| `.testdir/code-mode-probe.mjs` | Code Mode 宿主问题隔离 |
| `.testdir/dag-host-bench.mjs` | 真实 ToolRuntime 调度基准 |
| `.testdir/live-agent-e2e-artifacts-20261130/` | live 治理配置/遥测备份 |
| `.testdir/live-cordis-patch-before-agent-e2e.yml` | 测试前补丁备份 |
| `docs/images/dsh-self-screenshot-20261130.png` | DSH 进程截图 |
| `docs/images/tool-governance-ui-step3-20261130.png` | 插件列表截图 |
| `docs/images/tool-governance-ui-user-provided-20261130.png` | 用户提供的 UI 截图 |
| `docs/tool-governance-live-test.zh.md` | DAG 真机留痕 |
| `docs/capability-semantic-design.zh.md` | 能力语义与调度设计 |
| `docs/tool-governance-design.zh.md` | 原始工具治理设计 |

---

## 14. 明确不能宣称的事情

在以下项目完成前，不要对外宣称：

- ❌ “auto-read 已真实执行通过”；
- ❌ “auto-safe 写入已验收”；
- ❌ “Code Mode 已支持”；
- ❌ “UI 已 live 验收”；
- ❌ “多插件任务已显著提速”；
- ❌ “已经可以发版”。

当前可以准确表述为：

> **核心治理、能力分组、DAG 调度、artifact 交接、auto-plan、反馈排序、灰度与回滚已实现；正在完成真实 Agent 和 UI 的最终验收。**

---

## 15. 明天开工顺序

### 前 30 分钟

1. 阅读本交接文档；
2. 打开 `tests/test-auto-plan.mjs:91`；
3. 修复测试夹具的 `excludeTools` 传递；
4. 跑 `node tests/test-auto-plan.mjs`。

### 第二个 30 分钟

1. 跑完整治理回归；
2. 检查 `git diff`；
3. 临时切 live 到本地代码；
4. 重跑 `.testdir/agent-e2e.mjs`。

### 接下来

1. 完成 auto-safe 审批后写入；
2. 截取 `[tool govern]` 配置卡；
3. 还原 live；
4. 更新交接文档；
5. 决定是否提交和发版。

---

## 16. 交接结论

当前代码已经不是“玩具底座”，但还差最后一段真实验收：

- 功能实现基本完整；
- 自动化回归大部分通过；
- 真实 Agent E2E 3/5；
- UI 截图部分完成；
- live 已安全还原；
- 所有改动未提交。

接盘同事最重要的任务不是继续加新功能，而是：

> **把 auto-read 执行、auto-safe 写入、UI 截图这三条验收链路闭环，然后再说发版。**
