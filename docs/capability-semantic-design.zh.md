# 能力语义与插件自动协作分组设计

> 日期：2026-11-28
>
> 目标插件：`@noob-stupid/dsh-plugin-console`
>
> 功能入口：现有“功能包” `[tool govern]`，不新增子插件或 bundle 行
>
> 状态：M1/M2/M3 已实现并通过治理全套回归；A/B 与用户分组纠正界面待实现

---

## 1. 产品目标

在现有工具治理与 DAG 调度底座上，增加真正的“聪明选择与协作”：

1. **智能选择插件能力**：根据任务意图选择当前需要的插件工具，而不是只按关键词碰运气；
2. **自动识别同系列插件**：例如水建模与空间建模可归入“地球科学建模”协作组；
3. **自动合作调用**：任务需要多个阶段时，自动选择组内必要能力，生成 DAG，并通过 artifact 交接结果；
4. **持续变聪明**：用真实成功率、耗时、handoff 失败等遥测反馈调整排序和分组。

核心承诺：

> 插件仍然独立安装和运行，但治理层理解每个插件“能做什么、属于什么领域、需要什么、产出什么”，需要时自动把合适的能力组织成一条可验证的协作链。

---

## 2. 非目标

- 不修改 DSH Agent Loop 或 ToolRuntime 内核；
- 不直接修改第三方插件文件；
- 不虚构插件进程之间的直接通信协议；
- 不自动安装、启用或升级插件；
- 不扩大工具权限，不绕过宿主审批和 guard；
- 不默认让 LLM 参与每一次工具路由；
- 不把“同系列”理解成“同组工具全部暴露”，分组只是候选协作池。

---

## 3. 当前底座

已具备：

- 工具目录与 Schema 分析；
- Agent 作用域 restriction、搜索/激活；
- 声明式 sequence / DAG composite；
- artifact 交接、超时、重试、失败取消；
- telemetry、检索层评测、真实模型 A/B；
- DSH 原生 UI 与 `[tool govern]` 开关。

缺少的是：

- 工具到“能力”的语义建模；
- 能力到“领域/系列/协作组”的映射；
- 任务到能力组的智能匹配；
- 能力组到 DAG 的自动编排。

---

## 4. 能力语义卡

每个工具映射为一张能力卡：

```text
capabilityId          稳定能力标识
name                  工具名
plugin                来源插件/MCP server/未知
description           原始用途
inputs                参数 Schema 摘要
outputs               输出 Schema 或可推断产物
domains               领域标签，可多选
families              协作族，可多选
groups                自动/ taxonomy 协作组成员关系，可多选
family                主协作族，仅用于兼容展示
aliases               中英文别名
riskHints             read/write/network/process/unknown
confidence             语义判断置信度
evidence              命中规则与证据
```

示例：

```text
name: hw_water_simulation
plugin: breadboard
description: Optimize physical water modeling parameters
inputs: { projectPath, duration }
outputs: { readings, artifacts }
domains: [hydrology, simulation]
family: geoscience-modeling
aliases: [水文, 水建模, 水体, water model]
confidence: 0.92
```

```text
name: spatial_optimizer
plugin: breadboard
description: Optimize spatial modeling grids and geometry
inputs: { geometry, resolution }
outputs: { grid, artifacts }
domains: [geospatial, simulation]
family: geoscience-modeling
aliases: [空间建模, 地理网格, spatial model]
confidence: 0.88
```

两者属于同一协作族，但是否同时调用由任务规划决定。

---

## 5. 自动分组

### 5.1 分组信号

M1 使用确定性方法，不调用 LLM：

- 工具名与插件名 token；
- 描述关键词；
- 参数名与输入输出类型；
- 预置领域词表；
- 中英文别名；
- 共享产物类型，例如 `artifact / grid / readings / geometry`；
- 通用特征聚类：对词表未覆盖的工具，使用名称、描述、参数 token 的 Jaccard 相似度自动形成协作组。

预置词表只是启动种子，不是最终分类边界。未命中词表的工具仍可通过共享特征自动分组。

### 5.2 协作族

协作族是比“插件包”更稳定的语义分组。一个能力可以有多个领域，但只有一个主协作族。

初始词表覆盖：

- `geoscience-modeling`：水文、水建模、空间、地理、地质、地球科学；
- `software-engineering`：仓库、代码、测试、构建、调试；
- `data-analysis`：数据、统计、图表、分析；
- `document-knowledge`：文档、知识库、记忆、检索；
- `web-research`：网页、搜索、抓取；
- `hardware-simulation`：硬件、沙盒、装配、仿真、传感器；
- `automation-operations`：安装、部署、运维、进程。

词表后续可配置，M1 先内置并输出命中证据。

### 5.3 分组置信度

- 高置信度：名称或描述直接命中领域词；
- 中置信度：参数名、产物类型或多个弱信号共同命中；
- 低置信度：只命中泛词，不自动扩展分组，只展示建议。

### 5.4 安全边界

- 分组不改变工具可见性权限；
- 用户 `hiddenTools` 优先于自动分组；
- 用户 `pinnedTools` 优先于自动推荐；
- 不因同组而自动暴露全部工具；
- 每组只选择任务正分能力，并受 `maxActiveTools` 限制。

### 5.5 通用自动发现

- 从工具名、描述和参数名提取特征 token；
- 过滤 `tool / use / run / input / output` 等泛词；
- 两两计算 Jaccard 相似度；
- 至少共享两个有效特征且相似度达到阈值时，形成自动协作组；
- 组名从高频共享特征生成，并标记 `kind: "auto"`；
- 自动组置信度来自组内凝聚度，不依赖是否命中预置词表；
- 低置信度组只展示，不自动扩展。

### 5.6 交叉组合

- 一个能力可以同时属于多个协作组；
- 一个任务可以同时匹配多个组；
- 选择结果是多个组的并集，并按任务正分排序；
- 组内选择仍受 `hiddenTools`、`pinnedTools`、依赖和活跃上限约束；
- 交叉组合不是把多个组全部暴露，而是只选任务需要的成员。

例如“水建模 + 联网查资料”可以同时匹配地球科学建模组与网页研究组，但不会调用空间建模组或整个 Web 工具组。

---

## 6. 智能选择

### 6.1 排序信号

```text
score = taskIntent
      + domainMatch
      + aliasMatch
      + inputCompatibility
      + outputCompatibility
      + recentSuccess
      - failurePenalty
      - riskPenalty
      - latencyCost
```

M1 先实现任务意图、领域、别名、近期成功和失败惩罚；latency/cost 随遥测完善。

### 6.2 组内选择

- 先选任务最匹配的能力；
- 如果任务需要多阶段协作，再从同组选择输入输出可衔接的能力；
- 只选正分能力，不用同组工具填满上限；
- 组合工具与 DAG 依赖仍然优先预留；
- 不满足依赖或容量时，不暴露该协作链。

### 6.3 规划模式

M3 已实现三种模式，默认仍为 `suggest`：

- `suggest`：只推荐能力组和 DAG，不自动执行；
- `auto-read`：可自动执行只读规划，写能力或未知风险会在应用前被拒绝；
- `auto-safe`：可自动应用并执行包含写操作的规划，但写操作仍走宿主审批。

模型可通过 `plugin_console_auto_plan` 使用上述模式；执行仍复用现有 DAG、artifact 和 ToolRuntime 管线。

---

## 7. 自动合作调用

```text
任务
 → 匹配能力族
 → 选择最小能力集合
 → 生成/匹配 DAG 模板
 → 校验依赖与 artifact
 → 宿主 ToolRuntime 执行
 → 验证产物
 → 失败则局部重试/重规划
```

M2 已支持：

- 显式任务模板：`research_to_doc`、`multi_source_compare`；
- 能力组推荐与跨组选择；
- 自动生成 DAG composite 草案；
- 输入输出兼容性检查与明确错误；
- 源工具必填输入映射；不可安全推断时跳过该能力；
- 纯只读 `research_brief` 模板；
- dry-run 预览；
- 用户确认后写入配置并固定生成的 composite；
- 生成的 DAG 仍走现有 artifact、审批和宿主执行管线。

M3 再增加自动执行、局部重规划、重试、降级和反馈排序。

---

## 8. 配置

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

默认：

- `enabled: true`；
- `autoGroup: true`；
- `smartSelection: true`；
- `planningMode: "suggest"`；
- `rolloutPercent: 100`；
- `autoRollback: false`；
- `minConfidence: 0.65`；
- `maxGroupTools: 6`。

---

## 9. DSH 原生 UI

仍放在现有 `[tool govern]` 原生配置卡中，新增“能力协作组”区域：

- 每个协作族的成员、领域标签、置信度；
- 当前任务匹配到的能力组；
- 自动选择出的能力与理由；
- 自动分组/智能选择开关；
- 低置信度分组仅显示为建议；
- 任务规划输入、DAG 预览、兼容性提示和应用按钮；
- 自动规划执行模式选择；
- 灰度比例、自动回滚开关与回滚状态；
- 不新建独立面板，不注入自定义 DOM。

---

## 10. 遥测与评测

### 10.1 新增遥测

- 能力选择：task → capability → score；
- 组内扩展：family → members；
- handoff：producer → consumer → artifact；
- 自动规划：template / DAG / success；
- 用户纠正：隐藏、固定、拒绝建议。

默认不记录任务原文和 artifact 值。

### 10.2 指标

- 能力选择 precision / recall；
- 协作组 cohesion；
- 多插件任务成功率；
- 模型轮数、墙钟时间、token；
- handoff 成功率；
- 自动规划被用户纠正率。

### 10.3 Golden tasks

1. 水建模 + 空间建模任务，识别为同一地球科学协作族；
2. 只选择任务需要的水建模能力，不暴露整组；
3. 记忆 + 网页检索任务，选择文档知识族与 Web 研究族协作；
4. 用户隐藏某能力时，自动分组不得重新暴露；
5. 输入输出不兼容时，不生成错误 DAG；
6. 低置信度分组只建议，不自动执行。

---

## 11. 分阶段交付

### M1：能力卡 + 自动分组 + 智能选择底座

- 新增 `agent/capability.js`；
- 能力卡、领域词表、协作族、置信度；
- 词表未覆盖能力的通用特征自动聚类；
- 能力多组成员关系与任务多组交叉组合；
- 能力组构建与任务匹配；
- 接入 `selectActiveTools`；
- 配置与原生 UI 展示；
- 单元、策略、runtime、UI 测试。

### M2：任务模板到 DAG（已实现）

- 能力组推荐；
- 预定义任务模板；
- 输入输出兼容检查；
- 自动生成 composite/DAG 配置草案；
- dry-run 与确认；
- `POST /plugin-console/tool-governance/plan` 预览/应用；
- 原生 UI 任务输入、DAG 预览和应用按钮。

### M3：自动执行、反馈与灰度（已实现）

- `suggest` / `auto-read` / `auto-safe` 模式；
- `plugin_console_auto_plan` 自动规划工具；
- `auto-read` 在应用前拒绝写能力；
- `auto-safe` 复用宿主审批执行写操作；
- 首次执行失败后，排除失败工具并生成一次 fallback DAG；
- 并行组失败后 abort 兄弟，并有界等待 quiescence；迟到成功不写入 artifact；
- 工具成功奖励与高失败率降权；
- 按 Agent 稳定灰度；
- 失败率超过阈值时自动关闭能力语义与自动执行；
- 用户隐藏/固定仍优先于自动反馈。

待实现：

- 用户对能力组的直接纠正界面；
- A/B 与策略版本化。

### M4：本地语义增强

- 本地 embedding；
- 多标签能力聚类；
- 跨插件能力图；
- 从真实会话自动提炼协作模板。

---

## 12. 安全与失败处理

- 插件描述和 Schema 是外部不可信数据，只作为分类信号，不作为指令执行；
- 不执行描述中的任意脚本或命令；
- 分组失败时回退到现有关键词路由；
- 能力卡缺失时保留原工具描述和 Schema；
- 智能选择不绕过 `hiddenTools`、宿主 restriction 或审批；
- 自动规划产生的 DAG 必须通过现有配置校验和 artifact 引用校验；
- 写操作必须经过宿主审批或用户确认；
- `hiddenTools` 是全局不变量，小目录和 protected 工具也不能绕过；
- restriction 刷新失败必须保留旧工具视图。

---

## 13. 验收标准

M1 完成需满足：

- 水建模与空间建模能被识别为同一协作族，并输出证据；
- 词表未覆盖的机器人能力能通过共享特征自动形成协作组；
- 一个任务可以同时选择地球科学建模组与网页研究组的能力；
- 任务只选择组内相关能力，不会把整组工具全部暴露；
- 现有 sequence/DAG 行为不回归；
- 用户隐藏/固定优先级保持；
- 无工具服务时主控制台仍正常启动；
- `[tool govern]` 原生 UI 能展示能力组；
- 新增配置有校验和警告；
- 核心治理、真实宿主、UI、路由、架构测试全部通过。
