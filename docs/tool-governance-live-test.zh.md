# 工具治理真实 DSH 测试留痕

> 日期：2026-11-27
>
> 状态：**已完成（rc.1 live）；rc.5 待复测**
>
> 测试方式：临时将 live DSH 的 `@noob-stupid/dsh-plugin-console` 切换到本地工作区，通过真实 HTTP RPC 驱动 Agent；测试后已还原。
>
> 生产化补强（2026-11-28）：小目录自动跳过（minCatalogTools=10）、零分工具不再填满上限、CI 门禁、80 工具 Schema 成本基准（35,440B → 2,658B，-92.5%）。真实 host 80 工具测试已在 Electron 下对 **rc.5 asar** 复跑通过（catalog/restrict/search/activate/deny/composite/restore）；rc.1 live E2E 仍不能替代 rc.5 的真实 Agent 会话复测。

## 1. 环境

- OS：Windows 10.0.26200
- DSH：`0.2.2-rc.1`，live Web 进程，`127.0.0.1:3080`
- 插件：`@noob-stupid/dsh-plugin-console 0.5.116` + 本地未提交的工具治理/M2 代码
- 测试会话：`session-tool-governance-e2e`
- 工作区：`D:/dsh/dsh-plugin-hub`
- 真实宿主工具测试：`tests/test-tool-governance-host.mjs`

## 2. 临时切换与还原

### 切换

- live 插件原目录改名为：
  `C:/Users/花火/.dsh/profiles/web/node_modules/@noob-stupid/dsh-plugin-console.bak-tool-governance-20261127`
- 原路径创建 Junction，指向 `D:/dsh/dsh-plugin-hub`
- `C:/Users/花火/.dsh/profiles/web/cordis.patch.yml` 追加临时注释触发 HMR
- 测试前补丁备份：
  `D:/dsh/dsh-plugin-hub/.testdir/live-cordis-patch-before-tool-governance.yml`

### 还原

- 已删除 Junction，恢复原插件目录
- 已恢复测试前 `cordis.patch.yml`
- 还原后补丁 SHA-256 与备份一致：
  `53622ed41a36f9ee4dfa8bb97ffd4ec155a98d0002e54cfa97c65be346acb5af`
- live `/state`：`selfVersion=0.5.116`，`entries=239`，`loadFailed=0`
- 工具治理路由已恢复为旧版行为（不存在）
- 测试产生的 live 配置/遥测已移出 live：
  `D:/dsh/dsh-plugin-hub/.testdir/live-tool-governance-artifacts-20261127/`

## 3. 测试结果

### 3.1 HMR 加载与目录

**通过**

- 本地代码通过 HMR 加载成功
- `catalogCount=40`
- 识别到真实活跃 Agent，包含测试会话
- 基础工具按策略收敛，`capEnforced=true`

### 3.2 提示词组装防护

**首次失败，已修复**

首次真实会话在模型请求前失败：

```text
Cannot read properties of undefined (reading 'map')
```

原因：`system-prompt/assemble` 监听器假设下游返回值一定包含 `tools` 数组。

修复：增加 `result.tools` 类型与数组检查；缺失时原样返回下游结果。

回归测试：`tests/test-tool-governance.mjs` 新增 `prompt assembly listener tolerates missing tools array`。

### 3.3 工具搜索

**通过**

真实 Agent 调用：

```text
plugin_console_tool_search {"query":"web search"}
```

返回 `web_search`、`web_fetch`、`grep`、OpenViking MCP 工具等目录结果。

### 3.4 工具激活与下一步调用

**首次失败，已修复**

首次真实会话中：

```text
plugin_console_tool_activate {"names":["web_search"]}
→ Activated: web_search
```

但下一步 `web_search` 仍未进入调用面。

原因：代码错误地只用根作用域 `ctx.tools.schemas()` 生成 allow-list，导致 Agent 预设祖先作用域中的工具被过滤。

修复：

- allow-list 使用完整选中工具集合；
- 对作用域自有工具导致的 `unknown global tool` 进行重试剥离；
- 作用域自有工具仍由宿主保持可见，并计入 `scopeOwnedCount` / `capEnforced` 指标。

修复后真实会话：

```text
plugin_console_tool_activate {"names":["web_search"]}
→ 下一步 web_search {"queries":["DeepSeek Harness"]}
→ 成功返回 8 条来源
```

### 3.5 隐藏工具直接调用

**live 未形成直接 registry 拒绝证据**

真实 Agent 被要求直接调用 `lsp`，模型报告 `lsp` 不在可调用工具集合中，未发出真实 `lsp` 调用；因此 live 只能证明“工具未暴露”，不能替代 registry 层拒绝证据。

registry 层拒绝由真实宿主测试覆盖：

- `tests/test-tool-governance-host.mjs`
- 80 工具场景下，未激活工具直接 `ctx.tools.execute()` 返回 `isError=true`

### 3.6 Schema 优化工作室

**代码与自动化测试通过，live UI 未单独验收**

- 问题报告：`tests/test-tool-governance.mjs`
- 描述预览：`tests/test-tool-governance.mjs`
- 真实宿主目录：`tests/test-tool-governance-host.mjs`
- 原生 UI 渲染：`tests/test-tool-governance-ui.mjs`

### 3.7 声明式组合工具

**激活与嵌套执行均通过**

通过 live 配置接口注册：

```text
plugin_console_live_catalog_probe
```

首次真实 Agent 调用失败：

```text
plugin_console_live_catalog_probe {"query":"composite live test"}
→ Error: Tool batch execution failed
```

原因：live DSH `0.2.2-rc.1` 的 `ctx.tools.execute()` 已改为批量调用 API，而组合工具仍按旧版单次调用 API 传参。

修复：通过 `selectExecutor` 能力检测兼容新旧 API：

- 旧版：传入单次 `ToolExecutionInput`
- 新版：传入 `{ calls: [{ id, name, arguments }], agent, signal }`
- 从批量结果中提取对应嵌套结果

修复后真实 Agent 复测：

```text
plugin_console_tool_activate {"names":["plugin_console_live_catalog_probe"]}
→ Activated

plugin_console_live_catalog_probe {"query":"composite live test"}
→ Composite completed (1/1)
→ plugin_console_tool_search — ok
```

结论：

- 组合工具注册与激活成功；
- 组合工具入口可被模型调用；
- 嵌套 `plugin_console_tool_search` 执行成功；
- 新旧 DSH ToolRuntime API 均有自动化测试覆盖。

## 4. 自动化回归

- `tests/test-tool-governance.mjs`：通过
- `tests/test-tool-governance-composite.mjs`：通过
- `tests/test-tool-governance-host.mjs`：通过
- `tests/test-tool-governance-ui.mjs`：通过
- 完整离线单元：139 套通过（排除 5 个已知网络/`tar` 环境测试）

## 5. 能力 DAG 与真实调度对比（2026-11-28）

### 5.1 实现

在现有声明式 composite 上新增显式 `mode: "dag"`：

- 能力绑定：`capability` + `tool`；
- 步骤依赖：`id` / `requires` / `maxParallel`；
- 并行安全调度、失败取消兄弟步骤、停止后续节点；
- artifact 交接：`produces` + `${steps.<id>.<artifact>}`；
- 单步超时、显式 `retrySafe` 重试；
- 单 artifact 1MB、组合 artifact 总量 4MB 上限；
- artifact 值不进入 composite 模型结果或治理 telemetry；
- 旧 sequence 模式保持兼容。

### 5.2 真实 ToolRuntime 五轮基准

脚本：`.testdir/dag-host-bench.mjs`

结果：`.testdir/dag-host-bench-results-20261128.json`

| 指标 | 顺序 composite | DAG composite |
|---|---:|---:|
| 轮数 | 5 | 5 |
| 成功 | 5/5 | 5/5 |
| 中位耗时 | 788ms | 264ms |
| 最大并发 | 1 | 3 |

结论：

> 三个宿主明确判定为 `isConcurrencySafe` 的能力，DAG 在成功率不变的情况下，中位耗时下降 **66.5%**。这是调度层收益，不是模型或网络搜索加速结论。

### 5.3 live 真实会话端到端

脚本：`.testdir/dsh-dag-live.mjs`

结果：`.testdir/dag-live-results-20261128.json`

- 顺序 composite：3/3 成功；
- DAG composite：3/3 成功；
- 一条无效参数调用按同一规则重试后成功，重试记录保留在结果文件中；
- artifact 链：两个 `web_search` 并行产出文本 artifact，再由 `write` 写入 `.testdir/dag-live-output.md`，成功；
- live 顺序中位 14,678ms，DAG 中位 14,332ms，仅下降 2.4%；
- `web_search` 虽声明并行安全，但真实搜索后端仍将请求串行化，因此 live 网络搜索不能作为调度加速证据；
- live 结果证明端到端正确性与 artifact 交接，调度加速以 5.2 的真实 ToolRuntime 受控基准为准。

---

## 6. 设计对照后的增强回归（2026-11-28）

对照全部设计文档后，补齐了以下 P0 缺口：

- `hiddenTools` 成为全局不变量，小目录与 protected 工具也不能绕过；
- restriction 刷新改为原子替换，失败保留旧工具视图；
- 能力卡保留 `required`，规划器映射 `query/queries/prompt/text` 等可推断输入；
- 不可安全推断的必填输入会跳过能力，纯只读任务使用 `research_brief`；
- `auto-read` 对写能力与未知风险 fail-closed；
- DAG/sequence 并行组失败后 abort 兄弟，并有 1 秒 quiescence 上界；
- 不响应取消的兄弟返回结构化错误，迟到成功不会写入 artifact；
- 自动回滚只统计 auto-plan 语义失败，普通配置保存不清除回滚；
- 回滚动作写入治理审计。

新增/增强测试：

- `tests/test-capability-semantics.mjs`；
- `tests/test-tool-planner.mjs`；
- `tests/test-auto-plan.mjs`；
- `tests/test-rollout.mjs`；
- `tests/test-tool-governance-composite.mjs`：21 项通过，含 never-settling 与迟到副作用；
- `tests/test-tool-governance.mjs`：hidden、protected、原子刷新回归通过；
- `tests/test-tool-governance-host.mjs`：真实 ToolRuntime auto-plan 必填参数与执行链路通过；
- 上述四个新核心测试已加入 `.github/workflows/test.yml`。

本轮未重新切换 live 插件；live 环境保持第 7 节的还原状态。

---

## 7. 最终状态

- live DSH 已还原，旧插件正常加载；
- live `/state`：`selfVersion=0.5.116`，`entries=239`；
- `cordis.patch.yml` 已恢复测试前备份，SHA-256：`8b67e1adc17ca22fc21df0da8287641fd1eae6d7f5926e618c75d7dc63e5203f`；
- 测试期间生成的 live 治理配置/遥测已可逆改名为 `.dag-test-20261128` 备份，并复制到 `.testdir/live-dag-artifacts-20261128/`；
- 本地代码保留在 `D:/dsh/dsh-plugin-hub`；
- 受控真实 ToolRuntime 五轮基准：顺序中位 788ms、DAG 264ms（-66.5%），成功率不变；
- live 端到端：顺序 3/3、DAG 3/3、artifact 写入成功；搜索后端串行导致 live 仅快 2.4%，不作为加速结论；
- 测试会话仍保留在 live 会话列表，包括协作会话 `session-bb2af30a-2160-42c3-9243-c39d4194837b` 和各轮 benchmark 会话；
- 当前未提交、未发版。
