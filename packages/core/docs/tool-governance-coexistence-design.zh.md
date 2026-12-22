# 工具治理与 DSH 官方工具更新机制共存设计

> 状态：设计稿（2026-12-02）；§4.2 compat 已在真实 ToolRuntime 覆盖，live 未跑
>
> 目标：让工具治理既能在新会话提供完整能力，也能在**旧会话**里以“调用治理”形式工作；关闭治理时恢复官方原版工具面。
>
> 仓库：`Noob-stupid/dsh-plugin-gating-hub` / `D:\dsh\dsh-plugin-hub`

## 1. 先纠正一个错误假设

之前把治理实现成“注册一套治理工具 + `tools.restrict` 整体替换可见工具”，这与 DSH 官方的**中途工具更新**机制冲突。

官方机制不是“会话开始时固定工具，永不变化”。实际上：

- Agent Loop 每次请求会记录 `request/header`；
- 本轮 `assembly.tools` 与上一次 header 不同时，会产生 `developer/message`，内容为：
  - `tool-addition`（已添加工具）
  - `tool-removal`（已移除工具）
- UI 显示「已添加工具 / 已移除工具 / 工具已更新」；
- Provider 适配层按 `toolUpdate` 模式处理这些更新：
  - `in-history`
  - `addition-only`
  - `leading-only` / 不支持

这意味着：**旧会话是可以中途获得/失去工具的**，不需要换会话。

## 2. 为什么旧会话会报 `All tools cannot be deferred`

DSH 的 `dsh-llm` 在做 Provider 投影时，对：

> 不在会话 `history.tools` 中、但通过 developer update 新增的工具

自动标记：

```js
deferLoading: true
```

如果本次请求的**所有**工具都属于“新增、未在 history”：

```text
All tools cannot be deferred
```

所以根因不是“旧会话不能注入工具”，而是：

> **治理把旧会话原有工具全部移除，又把新工具全部作为 additions 注入，导致本次请求全部 deferred。**

正确做法是：**旧会话只做“减少/隐藏”，不做“整体替换”；并保留至少一个非 deferred 的原有工具。**

## 3. 官方可复用的四个扩展点

### 3.1 `system-prompt/assemble`

- 可拿到本轮 `assembly.tools`；
- 可以返回修改后的 assembly；
- 适合做“本轮模型能看到的工具 schema”过滤；
- 不改变 ToolRuntime registry，不改变已有工具执行能力。

### 3.2 `tools/pre-execute`

- 每次工具调用前触发；
- 可 `allow` / `deny` / `ask`；
- 适合做真正的执行前策略，防止“模型看不到但直接调用”的绕过。

### 3.3 ToolRuntime `restrict`

- 在 Agent 作用域内收窄可见工具；
- 适合**新会话**的完整模式；
- 旧会话全量替换会触发上面 all-deferred 问题。

### 3.4 Developer Tool Update

- Agent Loop 自己根据 `request/header` 差异生成 `tool-addition/removal`；
- 不需要插件自己写 developer message；
- 只要改变本轮 assembly 的 tools，DSH 会自动生成更新提示；
- 但新增工具会被标 `deferLoading`，因此不能把所有工具都变成 additions。

## 4. 两种运行模式

### 4.1 Full 模式（新会话）

用于插件启动后新建、history 完整包含治理工具的会话：

- `tools.restrict` 收紧可见工具；
- `plugin_console_tool_search` / `_activate` / `_auto_plan` 可用；
- DAG、artifact、auto-plan、完整遥测；
- 关闭治理：移除 restriction、注销治理工具、恢复原工具视图。

### 4.2 Compat 模式（旧会话）

用于插件启动前已存在、且 `agent.session` 已存在的会话：

- **不调用 `tools.restrict`**；
- 不注册新的模型工具（search/activate/auto-plan 不暴露）；
- `system-prompt/assemble` 按策略过滤可见 tools；
- `tools/pre-execute` 按同一策略执行 allow/deny/审批；
- 第三方插件工具照常留在 registry；
- 旧会话可以调用已有第三方工具，不会触发全量 deferred；
- UI 明确标注「兼容模式：只做调用治理」。

模式选择：

```text
agent.session 在插件启动前已存在 → compat
agent/created 之后新建 → full
```

## 5. 关闭治理：只停用策略，不卸载

“关闭治理”和“卸载插件”必须是两件事。

### 5.1 关闭治理（开关）

插件代码、工具注册、路由都保留，只做：

1. 释放 `tools.restrict`（full 模式）；
2. 停用 `tools/pre-execute` 策略（pass-through）；
3. 停用 `system-prompt/assemble` 过滤；
4. 让治理自身工具从模型可见面隐藏（通过过滤/参数，不注销）；
5. 不删除配置、不清 telemetry、不改 profile、不卸载包。

这样下一轮 tools 回到官方原始集合，但插件仍完整加载。

### 5.2 重新开启

- 恢复 policy/filter/restriction；
- 不重新注册工具；
- 不产生不必要的 `tool-addition/removal`；
- 旧会话继续走 compat，新会话走 full。

### 5.3 卸载

只有用户停用/卸载 `@noob-stupid/dsh-plugin-console` 时，才：

- 注销工具；
- 移除路由/钩子；
- 由 DSH 插件生命周期卸载代码。

### 5.4 验收判据

- 关闭前后同一条任务，`request/header` 的 `tools` 名称/参数 Schema 完全一致；
- 不残留 `plugin_console_*` 可见工具；
- 不出现多余的 `tool-addition/removal` 更新提示；
- 第三方插件仍能正常注册和执行；
- 插件包目录、版本、配置均未被改动。

## 6. 兼容模式的数据流

```text
上一轮 request/header
  ↓
本轮 catalog（全部工具）
  ↓
policy 计算 allowed（不注册、不 restrict）
  ↓
system-prompt/assemble 过滤 assembly.tools
  ↓
Agent Loop 生成 request/header
  ↓ 只有 removal，没有“全部工具变 additions”
Provider
  ↓
模型调用
  ↓
tools/pre-execute 再次校验 allowed
  ↓
执行 / 拒绝 / 审批
```

关键点：

- 过滤后的 tools 必须是**原有工具的子集**；
- 至少保留一个原有非 deferred 工具；
- 不新增模型可见工具；
- 真正的 deny 在 pre-execute，不在 assemble。

## 7. 可选：兼容模式下的“搜索/激活”

旧会话若也要 search/activate，只能通过官方 tool update 注入，但必须满足：

- 只注入**少量**控制工具；
- 不同时移除全部旧工具；
- 保留至少一个原有非 deferred 工具；
- 注入后验证 `request/header` 不含“全 deferred”；
- 失败则自动回退到无注入 compat 模式。

首版不建议默认开；先做无注入 compat，确认旧会话稳定。

## 8. 与第三方插件的关系

- 第三方插件注册工具仍走官方 ToolRuntime；
- 治理不修改第三方工具定义；
- compat 模式只过滤“可见性”并拦截调用；
- 第三方新装插件工具在旧会话中的可见性仍由官方 tool update 决定；
- 治理不能因为自己的工具注入把所有工具变成 deferred；
- 插件间 composite/DAG 只在 full 模式启用。

## 9. UI

- 开关仍是普通拉杆 +「启用工具治理」；
- 状态标签：
  - 新会话：`运行中（完整）`
  - 旧会话：`运行中（兼容）`
- 旧会话提示：
  - 「兼容模式：只对调用做治理；搜索/激活需新会话」
- 关闭后：
  - 不显示模式标签；
  - 不显示治理工具；
  - 工具面恢复官方原版。

## 10. 测试与验收

### 单元

- compat 模式不调用 restrict；
- assemble 过滤后是原工具子集；
- pre-execute 对隐藏工具 deny；
- 关闭后过滤/策略/工具全部移除；
- full 模式 regression 不变。

### 真实宿主

- 旧会话（先建会话、后加载插件）：
  - 能调用原有第三方工具；
  - 不出现 `All tools cannot be deferred`；
  - `request/header` 只出现 removal，不出现全量 additions；
- 新会话：
  - 完整 search/activate/DAG 正常；
- 关闭治理：
  - 下一轮 tools 与官方原版一致。

### 真实 UI

- 旧会话显示兼容模式；
- 新会话显示完整模式；
- 关闭后恢复原版提示。

## 11. 分阶段实施

### P0：compat 骨架

- Agent 标记 legacy；
- compat 模式不 restrict、不注册治理工具；
- 安装 assemble 过滤 + pre-execute 策略；
- 关闭时只停用策略/过滤，保留注册；
- 测试旧会话第三方工具调用。

### P1：UI 与可观测

- 模式标签、兼容提示；
- `/state` 暴露 mode；
- 关闭前后 schema 对比测试。

### P2：可选注入

- 只注入 search/activate（少量）；
- 保留非 deferred 基线；
- 失败回退。

### P3：完整 DAG/auto-plan

- 仅 full 模式；
- 旧会话保持 compat。

## 12. 待确认

1. `system-prompt/assemble` 过滤是否会让 Agent Loop 生成 removal developer message；如果是，需要确认不影响 provider `in-history` 模式。
2. 第三方工具在旧会话中的官方 `toolUpdate` 行为是否与 provider 能力一致。
3. 关闭治理后是否要等下一轮才完全恢复，还是立即重建 assembly。
4. 是否允许 compat 模式注入控制工具，默认建议否。
