# 工具治理生产化：阻塞点复盘与修复记录（2026-12-02）

> 状态：**根因已定位并修复，回归测试全绿；生产验收仍待一次宿主重启后的 live 复核。**
>
> 仓库：`D:\dsh\dsh-plugin-hub`（HEAD `b77b77d`，改动未 commit / 未 bump / 未发版）
>
> 本文回答对端会话总结的 8 条难点，并记录本轮的修复与证据。

## 1. 结论摘要

对端把最大阻塞归因为「官方/第三方归属没有可靠 API」。这个判断**不完整**：

- 归属 API 确实不存在，但**这个能力并不是必需的**；
- 两次 live 事故的真正根因是**可见面来源错了**：
  治理读的是 `tools.schemas()`（**全局视图**），而模型看到的工具面是 `tools.schemas(agent)`（**agent 视图**）。
- 实测 live：全局 catalog **41** 个，单会话可见 **72** 个；差的 31 个里包含
  `read / write / edit / pwsh / glob / grep / web_search / todo_write / ask_user_question / subagent / schedule_* / job_* / present / skill …`。
- 这些官方核心工具注册在 **preset 作用域**，不在全局层。旧实现用 `allow`（白名单）收窄，
  白名单由 41 个全局工具拼出来，于是 **31 个官方工具全部被裁掉**。
  这就是「移除 71 个、新增 3 个」「只剩治理工具」「read/write/pwsh 全消失」的机制。

因此修复方向不是「想办法识别官方工具」，而是：

> **永远不要用白名单去表达「保留什么」，只用黑名单表达「额外隐藏什么」。**
> 白名单漏一个就消失；黑名单漏一个只是少隐藏一个（fail-open）。

## 2. 代码修复

### 2.1 只用 deny，不再使用 allow

`lib/server/agent/exposure.js` 全量重写：

- 删除 `restrictVisibleTools()`（allow 语义）与 `state.restrictionAllow`；
- 新增 `restrictHiddenTools(state, hidden)`，只发 `restrict({ deny })`；
- 可治理集合 `governableCatalog(runtime)` 只取**全局 catalog** 中、且非 host / 非治理自身的工具。
  全局 catalog 之外的名字 `restrict()` 根本不能命名（会抛 unknown global tool），
  所以 preset 作用域里的官方工具在**结构上不可能**进入 deny 名单。

### 2.2 catalog 并上 agent 视图，且只增不减

`lib/server/agent/runtime.js` 的 `refreshAgent()`：

- `state.available` = 之前的 available ∪ 全局 `tools.schemas()` ∪ **`tools.schemas(agent)`**；
- 顺带修复了「restriction 反向污染 catalog」：available 只增不减，不会因为上一轮收窄而丢工具；
- attach 时记录 `hostBaseline`（当时可见的 host 工具快照），作为后续不变量校验的锚点。

### 2.3 应用顺序修复：先撤旧 restriction，再读可见集

旧代码「先加新 restriction → 读 schemas → 才释放旧 restriction」，
读到的仍是旧 deny 的结果，会把新放出来的工具误判成缺失（本地复现：激活 `tool_7` 却报告 deferred）。
现在顺序是：加新 → 撤旧 → 读 → 校验 → 提交；失败则回滚到上一份 deny，绝不放开更多。

### 2.4 应用后不变量校验（防御宿主语义漂移）

提交前检查 attach 时看到的 host 工具是否仍然可见；只要有任何一个丢失，
就释放本次 restriction、回滚到上一份 deny、标记 `bypassed` 并写入 `lastError`。
这样即使未来宿主改了作用域语义，最坏结果是「治理暂时不生效」，而不是「官方工具被裁」。

### 2.5 显式 hiddenTools 不再能隐藏 host 工具

`governancePreExecuteDecision()` 与 deny 计算都加了 `isHostTool()` 判据：
把 `read`/`pwsh` 写进 `hiddenTools` 也不会真的拦掉它（配置错误不再造成事故）。

### 2.6 组合工具依赖一致性

选择池 = 可治理工具 ∪ 组合工具；组合工具有依赖时会被一起放出。
反过来，若某个组合的（传递）依赖被隐藏，组合本身也一并 deny——避免模型调用一个注定失败的组合。

## 3. 验证证据

### 3.1 新增真实作用域拓扑回归测试（对端缺口 #3）

`tests/test-tool-governance-scope.mjs`（新文件）用真实 `@deepseek-ai/dsh-tools` + `dsh-scope`：

- 全局层：40 个「第三方插件」工具；
- preset 层（agent 的父作用域）：30 个官方工具（read/write/edit/pwsh/todo_write/…）；
- 断言：
  - 全局 catalog 只有 43 个（40 + 3 个治理工具），官方工具**不在**全局 catalog；
  - 开启治理后 30 个官方工具**一个不少**；第三方工具被压到 ≤12；
  - `hiddenTools: ['pwsh','read']` 也无法隐藏官方工具；
  - 关闭治理 → 40 个第三方工具全部回来；再开启 → 官方工具仍一个不少；
  - 卸载插件 → 全量恢复。

`node tests/test-tool-governance-scope.mjs` → PASS。

### 3.2 既有套件

15 套全部 exit=0：

```text
test-tool-governance                 ALL PASS
test-tool-governance-host            PASS（真实 80 工具宿主）
test-tool-governance-scope           PASS（新增，真实作用域拓扑）
test-tool-governance-composite       21 passed
test-tool-governance-ui              5 passed
test-tool-governance-scale           ALL PASS
test-tool-governance-m3              ALL PASS
test-tool-governance-bench          PASS
test-capability-semantics           PASS
test-auto-plan                      PASS
test-tool-planner                   PASS
test-rollout                        PASS
test-route-inventory                ALL PASS
test-architecture-guard             ALL PASS
test-i18n-keys                      ALL PASS
```

另：`lib/**/*.js` 全量 `node --check` 0 失败；`restrictVisibleTools` / `restrictionAllow` 无残留引用。

### 3.3 live 验收（2026-12-02 17:30，重启后新代码）

对照实验（同一宿主、同一会话 `session-374f2d82`）：

| 步骤 | 可见工具数 | `read/write/edit/pwsh` | 第三方工具 | lastError |
| --- | --- | --- | --- | --- |
| 关闭治理（基线） | 68 | 全有 | 33 个 mcp/hw/connection | null |
| 开启治理（新代码） | **37** | **全有 ✅** | 0（未 activate） | null |
| search `硬件 沙盒` | — | — | 命中 13 个 | — |
| activate `hw_get_assembly` + `mcp__openviking__health` | 39 | 全有 | 2（激活的） | null |
| 关闭治理 | 68 | 全有 | 33 个全回来 | null |

对照组（重启前旧代码）：开治理后 72 → 7～16，`read/write/pwsh` **消失**，关掉才恢复。
**新代码把这个不可接受的行为彻底消除了。**

另外在本轮执行中实测：治理开启状态下 `read`、`pwsh` 均正常执行；
搜索 → 激活 → 下一步可见的闭环 `effectiveNextStep: true`，且没有 `All tools cannot be deferred`。

> 说明：本轮 live 只有 full 模式（重启后所有会话都是新建的）。
> 兼容模式（`legacy:true`，只做 pre-execute、不缩小 schema）目前只有单元测试覆盖，
> 需要在「先有会话、后加载插件」的场景下才会出现。

## 4. 与对端 8 条难点的逐条对照

| # | 对端结论 | 本轮结论 |
| --- | --- | --- |
| 1 | 官方/第三方无归属 API，是最大阻塞 | **不阻塞**。归属问题只在「白名单」下才致命；改成 deny 后不再需要归属 API。剩下的判据是 host 名单 ∪ protected/baseline/pinned，且官方核心工具根本不在可命名范围 |
| 2 | catalog 被 restriction 反向污染 | 已修：available 只增不减 + 并上 agent 视图；且读可见集前先撤旧 restriction |
| 3 | fake host 与真实宿主不一致 | 已补：新增 preset 作用域的真实拓扑测试（40 第三方 + 30 官方） |
| 4 | deferred 机制 / 旧会话必须 compat | 结论不变。full 模式现在只做「移除」不做「新增」，不会制造「全部工具变 additions」；旧会话继续 compat（只做 pre-execute） |
| 5 | 子智能体造成代码污染 | 本轮未使用子智能体；全部改动手工落盘并逐套验证 |
| 6 | 当前会话工具不可用 | 这是**会话级工具面残留**，不是插件代码问题。处置见 §5 |
| 7 | live 未验证 / 未打包 / 未 commit | live 已在重启后验收通过（见 §3.3）；仍未打包 smoke / commit / bump / publish（等指令） |
| 8 | 未达生产级，不能默认开启 | 现在可以开启：live 验收通过，且官方工具少一个就会自动回滚本次收窄。当前 live 配置为 `enabled:true`，随时可一键关闭 |

## 5. 对「工具面已经坏掉」的会话

对端会话（`session-bb2af30a`）与 `session-486fcfd1` 的可见工具数明显低于同宿主其他会话
（72/70/67 vs 44），说明它们的**工具准入集合在事故轮里被固定成了收窄后的结果**：

- 插件侧：关闭治理 + 释放 restriction 只影响「下一轮 assembly」，不会重写已有会话的 history/tool 投影；
- 会话侧：开一个**新会话**最稳（新会话按当前工具面重新投影，不会触发 deferred 冲突）；
- 若必须在旧会话继续：保持治理关闭，等宿主重启后再试一轮；仍不恢复就归档该会话。

## 6. 上线前仍未完成（明确列出）

1. ~~重启宿主后的 live 复核~~ —— **已完成（§3.3）**；
2. 最新代码的打包 + 干净 profile 安装 smoke（`npm pack` → 临时 profile → 路由 200）；
3. UI 真机截图复核（模式标签「运行中（完整/兼容）」、关闭后标签消失）；
4. 兼容模式（legacy 会话）的 live 复现：需要「先建会话、再加载插件」，本轮重启后没有这种会话；
5. commit / version bump / tag / publish —— 本轮未做，等指令。

## 7. 已知限制（如实记录）

- **兼容模式不缩小 schema**：DSH 0.2.x 的 `system-prompt/assemble` 不能过滤 tools，
  旧会话只能做 `tools/pre-execute` 调用治理；想省 token 必须新会话（full）。
- **scope-owned 工具不受治理**：注册在 agent 自己作用域里的工具无法被 `restrict` 命名，
  `/state` 会以 `scopeOwnedCount` 报出来并置 `capEnforced:false`（live 当前为 0）。
- **治理只作用于全局 catalog**：这是安全边界，不是缺陷——它保证 preset 作用域的官方工具永远不受影响。
