<sub>同时支持 <b>Web</b> 与 <b>Desktop</b> 两种形态。</sub>

> **English**: [README.md](README.md) | **中文**: [README.zh.md](README.zh.md)

---

# DSH 插件门控中心（dsh-plugin-gating-hub）

> **0.5.135 拆分后的更新：** 本仓库现已拆成 monorepo：插件控制台核心在 `packages/core`，可选工具治理包在 `packages/govern`。下面完整保留原 README 正文，仅更新了随拆包搬家的相对链接。当前包结构、可选扩展安装、升级说明和社区扩展目录见文末 **Monorepo 拆分与可选工具治理（0.5.135+）**。原文中有些表述（例如工具治理原先内置）属于拆包前的情况。

*原名 `dsh-plugin-hub`，已改名；旧链接 301 跳转有效。*

**DSH 的框架升级安全 + 插件升级门控 + 按会话的工具治理/协作。** 升级失败自动回滚。**别的通道**改了框架也照样守门。
宿主带不动的插件版本直接拒绝，不会装上。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)
[![GitHub stars](https://img.shields.io/github/stars/Noob-stupid/dsh-plugin-gating-hub?style=flat-square&logo=github)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/stargazers)
[![License](https://img.shields.io/github/license/Noob-stupid/dsh-plugin-gating-hub?style=flat-square)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/Noob-stupid/dsh-plugin-gating-hub?style=flat-square)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/commits/main)
[![Registry CI](https://img.shields.io/github/actions/workflow/status/Noob-stupid/dsh-plugin-gating-hub/registry.yml?label=registry%20CI&style=flat-square)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/actions/workflows/registry.yml)
[![topic: dsh-plugin](https://img.shields.io/badge/topic-dsh_plugin-4D6BFE?style=flat-square)](https://github.com/topics/dsh-plugin)
[![npm version](https://img.shields.io/npm/v/@noob-stupid/dsh-plugin-console?style=flat-square)](https://www.npmjs.com/package/@noob-stupid/dsh-plugin-console)
[![npm downloads](https://img.shields.io/npm/dw/@noob-stupid/dsh-plugin-console?label=npm%20downloads%20week&style=flat-square)](https://www.npmjs.com/package/@noob-stupid/dsh-plugin-console) [![npm downloads total](https://img.shields.io/npm/dt/@noob-stupid/dsh-plugin-console?label=npm%20downloads%20total&style=flat-square)](https://www.npmjs.com/package/@noob-stupid/dsh-plugin-console)
[![GitHub Release](https://img.shields.io/github/v/release/Noob-stupid/dsh-plugin-gating-hub?style=flat-square)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/releases)[![dsh.so security](https://www.dsh.so/badge/dsh-plugin-hub.svg)](https://www.dsh.so/artifact/dsh-plugin-hub)
[![dsh.so install · dsh 0.3.0-rc.1](https://www.dsh.so/badge/install/dsh-plugin-hub@0.3.0-rc.1.svg)](https://www.dsh.so/artifact/dsh-plugin-hub/)

**安装（npm，一行）**

```sh
dsh plugin --profile web add @noob-stupid/dsh-plugin-console
```

然后重启 dsh 服务 → 刷新页面 → **设置 → 插件 → 插件控制台**。

![「升级安全」面板（就地展开）](packages/core/docs/images/upgrade-safety-panel.png)

## 演示视频

中文 / English 两版面板与工具治理走查：

[中文演示](packages/core/docs/videos/demo.zh.mp4) · [English walkthrough](packages/core/docs/videos/demo.en.mp4)

[![观看演示](packages/core/docs/images/tool-governance-ui-20261201.png)](packages/core/docs/videos/demo.zh.mp4)


**三条最硬的能力**

- 🛡️ **升级前契约预检 → 回滚点 → 失败自动回滚。** 先跑数据化的**契约预检**（消息契约 /
  依赖 API / 配置 schema / 被删 API / 装载器契约），再做配置备份 + 全树**回滚点**；
  安装或拉起失败即**全树自动回滚**，升级成功后还有「回滚到上一版」按钮，
  新框架带不动的插件**自动禁用** —— 版本校验防假成功，15 分钟硬超时 + 卡死检测。
- 👁️ **别的更新通道改了框架，也守门。** **环境指纹**能发现官方桌面端更新器或手动 `pnpm`
  造成的框架变更：变化即自动跑一次**只读预检**，且**有确证证据才**禁用某行
  （包确证解析不到 / `file://` 目标确实不存在 / 启动失败日志点名）；`@deepseek-ai/*`（框架自带）
  与**受保护 / 核心行永不禁用**，每次自动禁用都留一条可读的恢复命令。
- 🔒 **插件安装与升级门控。** 版本/声明门控（`dsh.engines.framework` / `engines.dsh` /
  `@deepseek-ai/*` 范围，内置零依赖 semver）+ 源码通道的**体积门禁** + **非 registry 来源**的
  显式处理（只有在 registry 真能解析到该版本时才写回裸版本号，否则物化成 `link:`）；
  安装脚本**绝不自动放行**，pnpm 的供应链闸**绝不绕过**。

<img width="1170" height="609" alt="DSH 插件门控中心" src="https://github.com/user-attachments/assets/b802d606-14ba-4151-9956-ff642ed12b0a" />

> **上层还带一个发现层**：**内置多源插件市场与自定义索引**（500+ 插件 / 300+ 技能，零 GitHub API 调用）——
> 而且**每一条源都能换成你自己的**：安装源（含内网私有 registry）、搜索源（URL 模板 + 请求头）、
> 索引源（内网自建索引）、Git 源（含 `file://` 本地裸仓库），**纯内网 / 断网也能装插件**。

## 为什么是 DSH 插件门控中心

- 🛡️ **一键框架升级，失败自动回滚** — 备份配置 + 升级前全树 checkpoint（回滚点）→ 在线安装
  （服务不中断、页面不断开）→ 版本校验 → 自动重启生效；安装失败**自动全树回滚**，
  版本校验防假成功，15 分钟硬超时 + 卡死检测——框架绝不处于损坏状态。
  → [详见](packages/core/docs/upgrade-safety-adapt-gate.zh.md)
- ↩️ **升级后一键回滚到上一版** — 升级成功后框架卡片保留「回滚到上一版」：停服 → 全树恢复 →
  自动拉起 → 健康检测，全程状态可见。
- 🚫 **旧插件不适配自动禁用** — 适配门把新框架加载不了的插件**强制禁用**（启用按钮锁定，
  服务端 `/toggle` 直接 409、无法绕过）；「检测更新 → 更新并适配」自动校验后解锁。
- 🔒 **插件升级门控** — 按 `dsh.engines.framework` / `engines.dsh` 声明与 `@deepseek-ai/*`
  依赖范围（内置零依赖 semver 判定器）判定插件版本能否在本宿主运行，
  避免框架升级把插件悄悄带下线。
- 🧩 **内置发现层：多源插件市场** — GitHub / Gitee / 自定义源，外加静态索引（按 star 收录
  `dsh-plugin` 仓库 **500+**）与技能 tab（最多 300）；浏览、搜索、一键安装，
  **零 GitHub API 调用**（CDN 分发，秒开零限流）。
  **每条源都能换成你自己的** —— 内网私有 npm registry、自定义搜索源（URL 模板 + 请求头）、
  内网自建索引源、Git 源（含 `file://` 本地裸仓库），**纯内网 / 断网环境照样浏览与安装**。
- 🤖 **AI 赋能** — 输入 npm 包名或 GitHub 仓库，本地 AI 读文档生成**部署计划**
  （安装/写配置/启动服务/健康检查），你确认后安全执行；服务器组件自动生成控制卡片。
  → [详见](packages/core/docs/ai-empower.zh.md)

<details>
<summary><b>一键部署</b></summary>

## 一键部署

```bash
# npm 发布版（推荐：预构建产物，无需 git / 构建授权）
dsh plugin --profile web add @noob-stupid/dsh-plugin-console

# 或直接装 GitHub 源码（需 git，首次需 allowBuilds 授权）
dsh plugin --profile web add github:Noob-stupid/dsh-plugin-gating-hub
```

然后重启 dsh 服务 → 刷新页面 → **设置 → 插件 → 插件控制台**。

<details><summary><b>更多部署方式</b>（部署脚本 / 一句话交给 AI）</summary>

### 方式二：部署脚本（网络受限时的兜底）

Windows（PowerShell）：

```powershell
git clone https://github.com/Noob-stupid/dsh-plugin-gating-hub "$env:TEMP\dsh-plugin-console" 2>$null; & "$env:TEMP\dsh-plugin-console\deploy.ps1"
```

Linux / macOS：

```bash
git clone https://github.com/Noob-stupid/dsh-plugin-gating-hub /tmp/dsh-plugin-console 2>/dev/null; bash /tmp/dsh-plugin-console/deploy.sh
```

脚本会做两件事：把插件包拷进 `$DSH_HOME/profiles/<profile>/node_modules/`，
并在 `cordis.patch.yml` 幂等追加启用条目。完成后：

1. 重启 dsh 服务（宿主代码变更需要重启进程；命令行方式重启进程，桌面客户端退出重开）；
2. 刷新页面 → 设置 → 插件 → **插件管理**。

### 方式三：一句话交给 AI

> 安装 DSH 插件中心（dsh-plugin-hub）：运行 `dsh plugin --profile web add @noob-stupid/dsh-plugin-console`（npm 发布版）；若没有 dsh CLI，则克隆 https://github.com/Noob-stupid/dsh-plugin-gating-hub 到 `~/.dsh/profiles/web/node_modules/`，在 `cordis.patch.yml` 注册（id: plugin-console，name: @noob-stupid/dsh-plugin-console）。完成后重启 dsh web。

要求：DSH ≥ 0.1.0-rc.6（web profile，含 `dsh-client-modules` / `dsh-host-plugin-inventory`）。

</details>

---

</details>

<details>
<summary><b>📑 目录</b></summary>

- [演示视频](#演示视频)
- [核心优势](#核心优势)
- [AI 赋能与服务器组件控制](#ai-赋能与服务器组件控制)
- [工具治理 [tool govern]](#工具治理-tool-govern)
- [一键部署](#一键部署)
- [使用方法](#使用方法)
- [功能](#功能)
- [原理](#原理)
- [兼容性策略](#兼容性策略)
- [项目结构](#项目结构)
- [HTTP 接口](#http-接口)
- [安全说明](#安全说明)
- [已知限制](#已知限制)
- [帮助 / Help](#帮助--help)
- [生态与收录](#生态与收录)
- [参与贡献](#参与贡献)
- [后续计划](#后续计划)
- [许可证](#许可证)
</details>

<details>
<summary><b>核心优势</b></summary>

## 核心优势

| | 优势 | 说明 |
|---|---|---|
| 🤖 | **AI 赋能** | 输入 npm 包名 / GitHub 仓库，本地 AI 读文档生成**部署计划**（安装/写配置/启动服务/健康检查），你确认后安全执行；服务器类组件自动生成控制卡片 |
| 🧠 | **工具治理 [tool govern]** | 右侧“功能包”内默认开启：按任务做能力准入，自动识别同系列能力并智能选择，通过声明式 DAG 与 artifact 协作调用插件工具；可随时停用恢复宿主原始工具视图 |
| 🛡️ | **框架升级适配门与安全** | 升级后不兼容插件强制禁用（适配门锁定，「检测更新 → 更新并适配 → 自动校验解锁」）；升级前全树 checkpoint、拉起失败自动全树回滚、框架卡片一键回滚到上一版 |
| 🏠 | **全家桶分组卡片与安全** | 同根包子路径导出自动聚合为一张全家桶卡片（收起/展开、批量检测更新、一键启用已适配、已知校验预览）；永不崩安全（启用前导入探针 + 补丁自愈 + exports 回退）；适配门源码扫描硬判据与迁移检测；删除聚合包子行仅停用该行 |
| 🚀 | **服务器组件卡片** | 左侧浮卡与主面板顶边对齐：启动 / 停止 / 状态 / 【打开】直达 Web UI，多服务器下拉、可折叠（状态记忆） |
| 🧩 | **插件 + 技能双市场** | 自动收录 `dsh-plugin` topic 仓库（按 star **500+**），另有**技能 tab**（`agent-skills` ∪ `claude-skills` ∪ `dsh-skill`，最多 300）——浏览、搜索、一键安装，零 GitHub API 调用；插件自带技能（如 openviking-memory）只读展示 |
| 🤖 | **自动收录 CI** | GitHub Actions 每 6 小时自动重跑 `build-index`（也支持手动触发）；作者只需给自己的仓库打 `dsh-plugin` / `agent-skills` / `claude-skills` / `dsh-skill` 标签，**无需申请、无需审核** |
| ⚡ | **秒开、零限流** | 索引以静态 `marketplace/index.json` 提交仓库，经 jsDelivr CDN 分发（宿主 10 分钟缓存）——终端用户**零 GitHub API 调用、零限流** |
| 🔄 | **版本检测与一键更新** | semver 比较 + beta/next 识别（本地已是测试版最新时不误报）；已安装条目自动比对 npm `dist-tags`，聚合包子包版本不配套时给出 depsOutdated 提示 |
| 🔀 | **多源检索** | GitHub / Gitee（仓库直装模式）/ 自定义搜索源（URL 模板 + 请求头认证 + 私网 http）；「⊞」并行合并 GitHub + 全部自定义源 |
| 🔒 | **安全默认** | 全部路由仅环回；AI 兜底置于明确费用授权弹窗之后；AI 赋能执行器命令/路径白名单；基础设施行禁止开关（受保护） |


---

</details>

## 使用方法

1. 重启 DSH → 打开 Web GUI → **设置 → 插件 → 插件管理**。
2. **已安装列表**：一键开关（HMR 约 1 秒生效）、按名称/id 搜索、展开详情（版本、仓库、README 摘要）。
3. **插件市场**：GitHub 源空查询直接打开静态索引（秒开）；输入关键词实时搜索。顶部登录标切换
   搜索源（GitHub / Gitee / 自定义）；「⊞」多源合并；「★」只看可 `dsh plugin add` 直装。
4. **技能 tab**：搜索框旁切换「插件 / 技能」，浏览并一键安装技能（克隆到 `~/.dsh/skills/<名称>/`）。
5. **安装**：点「添加到本地」→ 后台安装链自动执行（可放心离开页面）；已安装条目自动出现
   「检测更新」/「更新 → vX」。

---

<details>
<summary><b>功能</b></summary>

## 功能

### 工具治理 [tool govern]

- 右侧 **“功能包”** 菜单新增 **`[tool govern]`** 开关，默认开启；
- 按当前任务动态限制模型可见工具，减少 Schema 和上下文膨胀；
- 工具总数少于 10 时直接跳过限制（这个规模下 search/activate 的额外往返不值得）；
- 模型可通过 `plugin_console_tool_search` 搜索完整工具目录，并用 `plugin_console_tool_activate` 在下一步激活隐藏工具；
- **DSH 0.3 工具 API 适配**：0.3 移除了 `ctx.tools.schemas()` 与 `register(tool,{when})`，治理改用 `getAll()` + `names(agent).known` + 条件 `include()` 注册表；设置入口从已删除的 `settings.plugins.tab` 迁到 `settings.section`「插件管理」。
- 治理工具统一使用 `plugin_console_` 命名空间，注册前检测重名，绝不覆盖已有工具；
- 在官方插件详情页的原生配置卡中查看**当前会话**的状态：可见 / 可用工具数（例如 `42 / 71`）、可治理数量、Schema 大小、失败调用和策略设置；面板通过 `GET /tool-governance/state?sessionId=...` 跟随当前打开的会话，并显示会话短 id；
- 内置**检索层 golden task 评测**（10 条任务，baseline vs 治理后，合成目录），显示 recall、precision、活跃数和 Schema 降幅；这不是模型端到端 A/B；
- 内置可复现的**真实模型工具选择 A/B**（`packages/govern/scripts/eval-model-ab.mjs`，20 任务 × 3 次、3 个臂）：baseline 成功率 91.7% / 1.083 轮 / 567 prompt tokens；governed 95.0% / 1.05 / 279 tokens（−50.8%）。样本仍小、任务为合成，**不是完整 Agent E2E**，报告里按此口径写；
- 停用只释放治理限制并恢复宿主原始工具视图，不卸载包、不修改第三方工具。
- 遥测事件脱敏落盘并自动轮转，不记录原始参数和输出。
- Schema 优化工作室提供问题报告、描述预览和已批准的描述覆盖。
- 能力语义根据工具名、描述、参数和领域词生成确定性能力卡：种子词表处理已知领域，共享特征聚类自动发现未知能力组；一个能力可属于多个组，一个任务可交叉组合多个组。
- M1 分组是确定性的，不调用 LLM 或 embedding；低置信度分组不会自动扩展，本地语义向量与任务到 DAG 的自动规划属于后续工作。
- 智能选择综合任务意图、别名、协作组凝聚度和现有策略优先级；自动分组与智能选择可在原生 `[tool govern]` 卡片配置。
- 任务模板可预览跨组协作 DAG、检查输入输出兼容性，只有在用户明确应用后才写入生成的 composite。
- 新增 `plugin_console_auto_plan` 与 suggest/auto-read/auto-safe 模式：默认**跟随宿主权限档位**——只读 → auto-read，workspace-write / danger-full-access → auto-safe；宿主审批策略为 `never` 时插件不再加一道询问。关闭跟随时默认 `auto-safe`。auto-read 拒绝写能力；持续失败的工具会自动降权。
- 自动计划失败后会排除出错工具重新规划，最多 `maxReplans` 次（默认 3）；原生卡片支持按 Agent 稳定灰度和失败率自动回滚。
- 支持声明式组合工具：输入校验、参数映射、确认点、并行分组、嵌套原生执行和失败停止。
- 显式 `mode: "dag"` 组合新增能力绑定、依赖调度、并行安全执行、通过 `${steps.<id>.<artifact>}` 做结构化 artifact 交接、单步超时，以及仅限 `retrySafe: true` 的重试；旧 sequence 组合保持原行为。
- **面板交互**：功能包里的 `[tool govern]` 只负责**打开面板**，开关在面板里；首屏保留开关、效果数字、任务试跑和协作组，高级设置 / Schema 工作室 / 自定义组默认折叠且都有展开入口；同一面板也可从「设置 → 插件管理」或「插件页 → plugin-console 详情 → 升级安全」打开。
- **会话模式可继承 + 按会话权限**：按框架版本记住每个会话是 full 还是 compat；插件重载不再把打开着的会话打回 compat，compat 会话可在面板里「升级本会话」（只影响当前会话）。绑定跟随官方 `uiSession.current`，沙箱/审批/预设按会话单独解析；标签显示「会话 短id · 权限」，并新增「宿主权限」统计卡。
- **语义学习**：成功/显式使用会自动把「任务实词 ↔ 工具」记成本地别名（实时生效、无需确认、30 天衰减、上限封顶），`tool_search` 与选型都直接受益。
- **本地语义桥**：默认关闭；开启后在本机 `127.0.0.1:17890` 暴露只读事件流与占位解释接口，供后续本地小模型接入（当前不做处理）。
- **工具集稳定模式（长会话推荐）**：默认开启；首次任务选出可见工具集后，任务措辞与 recent 变化不再触发重算，避免每步改写工具面导致 prompt cache 整段失效。显式激活、配置变化或点「重新选择工具」时才更新；面板在可见集变化 ≥3 次时给出长会话提示，可在高级设置关闭稳定模式。
- **选型优先级 + 回归**：显式激活先占位；有余量时，当前任务匹配在近期记录之前最多取 4 个工具；近期成功记录只取最近 2 个。同事复现包保住显式硬件 3/3·6/6·9/9 和仅近期记录覆盖 7/8。历史共享对照中一个硬件工具免占槽，9 档只剩 1 个任务槽、覆盖 3/8；默认无共享时 3 个治理工具与 9 个硬件工具占满 12 槽，9 档覆盖 0/8，反向请求如实报 `deferred`。详见 [复现口径](packages/govern/eval/routing-repro/SOURCE.md)，覆盖率不等于生产力。
- **树状 TODO 联动**：读会话里的 `todo_write` 清单（与对话面板同一份 `todos` 投影），未完成项参与任务匹配；面板可「用清单当任务」、每条任务单独「选工具」。计划步骤写成中文动作（协作组 label / capability / 工具前缀，认不出就“第 N 步”）；「写进任务清单」显式确认，写入后给模型一次性提醒（不是静默写）；工具成功后只给“建议标记完成”，点击才改那一条。可见工具按核心 / 治理 / MCP / 第三方分组（每组默认 6 个），支持复制名单与对比上次。
- **真实宿主只读冒烟**：`packages/govern/scripts/real-host-governance-smoke.mjs` 对运行中的 DSH 只发两个 GET（治理状态 / 控制台状态）；无凭据时如实 `SKIP`，不把没验到说成通过。
- **能力协作组**：自动分组按“同包家族”做纯度闸门（不会把不同插件的工具凑成假组合）；同一工具可同时属于多个组；自定义组允许跨插件导入（JSON）。
- **反思建议**：从脱敏遥测推导 new / merge / remove 三类候选变更（带次数/重叠率/样本量证据），**只在用户采纳后**才写入配置；采纳时可改名，自定义组可改名或删除，采纳 / 导入的组会保留 `origin` / `evidence` 并在面板标注来源。
- **缺失插件直达市场**：导入自定义组时，缺失成员会列出所属包名，并带「去市场」按钮——切到插件市场并预填搜索词。
- **核心行版本对齐（beta 预览）**：框架升级后，只读列出 profile 依赖与补丁里的官方核心行，对比当前框架自带版本；本版不写文件，执行能力待真机实测后开放。
- **共享池**：经真实跨会话/跨项目使用证据（或手动配置 `sharedTools`）常驻可见、不占 active 名额，避免被藏进某个特化组后反复补搜；显式 hidden 仍优先。`groups` / `domains` 只作已入选工具的佐证与排序加分，默认不单独让工具常驻（2026-12-16 收紧，防 blender_rt_* 这类专业工具误入无关会话）。
- **轨迹协作组**：同一会话里反复一起出现的工具会生成 `observed` 组，可与既有组重叠（多对多），作为共享池的佐证来源之一（不单独触发常驻）。
- **观察区（缓冲池）**：单项目的多个会话只进 `candidate` 观察区，不占名额；跨 ≥2 个项目簇才晋升共享池；超期未用回收。
- **旧会话只观测**：compat 统一进入观测模式，不再 deny 任何工具（含 `run_code`），旧会话不会被治理锁死。
- **共享池上限与回收**：默认上限 8（0–32），按 manual > 跨组 > 跨领域 > 跨会话打分截断；自动常驻只认真实使用证据（跨 ≥2 项目簇，或 ≥3 会话且 ≥5 次调用）；非 manual 工具超过 `sharedDecayDays`（默认 14 天）未使用会被回收回特化组。可用 `packages/govern/scripts/trace-stats.mjs` 查看轨迹是否够评估。
- **分享协作组**：组就是一段 JSON（`{ id, label, members }`），可直接贴给别人导入；建议同时附上用途说明与已验证的任务。
- **实测（2026-12-02）**：80 工具基线 vs 治理——recall 100%、precision 1.4%→15.5%（11.3×）、每任务 Schema 19,040B→1,690B（−91.1%）、策略 p95 0.40ms；组合/DAG 在真实 ToolRuntime 下 22/22（100%）。口径见 `packages/core/docs/tool-governance-eval-20261202.zh.md`。
- **真实会话的降幅更小是结构性的**：宿主始终暴露约 30 个受保护核心工具（read / write / pwsh / schedule / subagent …），治理不会隐藏它们，所以 live 的 Schema 降幅约 35%（例如 19,230 B vs 估算全量 29,708 B），不是“只选几个插件工具”时的 90%。要补这个差距，需要核心行对齐或把更多原生工具搬到 `run_code` 后面。


#### 分享协作组

协作组就是一段 JSON，可以直接贴给别人导入（功能包 → `[tool govern]` → 能力协作组 → 导入）：

```json
{
  "id": "my-research-flow",
  "label": "调研 → 归档",
  "members": ["web_search", "web_fetch", "mcp__openviking__write"]
}
```

- 成员名用工具真实名字（工具目录里能搜到的那个）；缺失的成员导入时会列出包名并可「去市场」；
- 建议同时写清这个组的用途、验证过的任务、以及成员的版本要求；
- 欢迎把好用的组以 issue / PR 形式提交（见 [参与贡献](#参与贡献)），我们会收进社区示例。

### 已安装插件（一键开关 + 详情）

- **默认只显示第三方插件**（后装/非 dsh 自带），带「第三方」标签与删除入口；点「全部」切换查看完整列表（1.5s 亮框反馈）；
- 列出全部插件条目（名称、加载状态、启用状态）；支持按名称/id 搜索；
- 点「停用」= 在用户补丁层写入 `- id: X` + `disabled: true`，HMR 立即生效；
- 点「启用」= 移除该停用条目；bundle 层本就停用的行用 `disabled: false` 覆盖；
- 打标「补丁停用 / 补丁强制启用」区分用户补丁状态；
- **基础设施保护**：host 传输/热加载/存储/设置链上的插件（timer、hmr、webserver 等
  70+ 行）标记「受保护」，禁止开关——误停用会破坏热加载本身；
- **详情面板**：每个插件可点「详情」，展开简介、版本、仓库/主页链接与 README 摘要；
- **版本检测**：「检测更新」走 curl 读 npm `dist-tags.latest`（node 网络黑洞时也可用），
  并提示需要同步的子包版本（depsOutdated），避免半更新混搭导致启动冲突。

### 框架一键升级（deepseek-harness 卡片）

- **deepseek-harness 卡片**在检测到框架新版本时显示「框架升级 → vX」（稳定版 latest 优先；
  latest 与当前相同时取 next 预发布渠道）；点击一键完成：备份配置与框架本体（回滚点）→
  **在线安装**（服务保持运行、页面不断开）→ 版本校验 → **自动重启生效**；
- **实时进度**：升级时弹出 `DSH-Upgrade` 窗口，实时显示 pnpm 下载进度；面板内进度卡片
  同步显示等待时长；
- **升级保护**：失败**自动回滚**（robocopy，升级前校验回滚点有效）、版本校验防假成功、
  15 分钟硬超时、卡死检测（debug 日志无更新自动切换 registry）、全局异常兜底、
  15 分钟残留状态清理——框架绝不处于损坏状态；
- **pnpm 通道**：npm-cli.js 在 schtasks 任务环境启动即卡死（debug 日志 0 字节、网络请求
  都发不出）；升级改用 `corepack pnpm`（实测 0.4s 秒启动、11.5s 装完 rc.8）+ **国内源
  npmmirror**，并带 `dangerouslyAllowAllBuilds` 让 node-pty/koffi 等原生模块正常编译；
- **运行时解析 bin.js**：pnpm 布局下 `@deepseek-ai/dsh` 是 Junction——拉起服务在运行时
  解析（跟随 Junction 到当前版本），而非使用脚本生成时固化的路径；
- **卡片关闭语义**：终态（成功/失败）点叉号永久关闭（持久化）；进行中点叉号仅本次会话
  隐藏，刷新后恢复显示。

### 插件市场（多搜索源）

- **搜索源切换**：点击顶部登录态标识弹出菜单，在 **GitHub / Gitee / 自定义源** 间切换（选择持久化）；
  市场标题、加载提示、搜索框占位符、说明行全部随源切换；
- **GitHub 源**：默认搜索 `dsh-plugin`，浏览器直连（失败自动回退服务端通道）；
- **Gitee 源**：Gitee 官方搜索 API 已停用，采用**仓库直装模式**——输入 `owner/repo`
  （支持中文路径与完整 URL）精确查找仓库并安装；
- **自定义搜索源**：软件源管理中添加（URL 模板含 `{q}`/`{page}` 占位符），支持
  **请求头认证**（如 `Authorization: Bearer ...`）与**本机/私网 http 地址**；
- **多源汇总**：搜索框旁「⊞」开启——GitHub + 全部自定义源并行检索，结果合并并标注来源；
- **★ 官方筛选**：只筛**可 `dsh plugin add` 直装**的插件——根包带 `dsh.bundle` 清单（官方）
  或聚合仓库中**子包带 `dsh.bundle`**（子包可直装）；标记由服务端 curl 双通道 + 客户端兜底补全，
  搜索结果与筛选即时可用；
- **类型徽标**：官方 / 聚合 / 技能（仓库含 SKILL.md）自动识别；
- 「添加到本地」= 按当前源安装（registry 失败自动回退 git 通道）+ 写入启用条目，HMR 生效。

> **网络环境提醒（多源为什么有时"看起来都失效"）**
> - **加速器/代理改 hosts 会让"直连源"失效**：Steam++ 这类工具常把 `github.com` 指到 `127.0.0.1`，
>   于是 GitHub 直连源、`raw.githubusercontent.com`、`api.github.com` 全部不可达 —— 这不是插件坏了。
>   本控制台会把这类失败**如实报成**「本地代理/证书拦截（…）—— 检测到本机加速器/代理，建议关闭后重试」，
>   而不是笼统的"网络不可达"。
> - **免费镜像的 git 协议对大 pack 不可靠，archive / raw 通常很快**：真机实测同一个 ghproxy.net 域名下
>   archive（普通 HTTP 下载）**4 MB/s**、git 协议 **0 B/s**。所以本版起 git 通道有停滞判据
>   （连续 20 秒 <1 B/s 就换源）与独立预算，并在 git 全部失败后**自动改走 archive 通道**
>   （下载压缩包再解压建仓，结果与 clone 等价）—— 你不需要手动换源。
> - 想让某条通道优先，去「软件源」里调整顺序：**Git 源**、**archive 源**、**索引源** 都支持主→备与
>   自建镜像（内网 Gitea/GitLab、本地 `file://` 裸仓库均可）。

#### 下载安装通道与依赖形态

走哪条通道，取决于**这个包到底是什么**，而不是某个开关：

| 通道 | 目标 | 何时使用 | 清单里写成 | 需要 plugin-src |
|---|---|---|---|---|
| ① pnpm（registry） | npm registry | **registry 上有该包就走它**（主通道） | `<name>: <version>` | 否 |
| ② curl tarball（registry） | npm registry tarball | 与 ① **并行竞速**（pnpm 被拦/卡住时顶上） | 同上 | 否 |
| ③ GitHub Release 资产 | 上游 release 的预构建 tgz | registry **双源 404** 时 | `link:<绝对路径>` | 是 |
| ④ git 克隆 | 仓库源码 | 无 npm 包 / 无 release 资产 | `link:…` | 是 |
| ⑤ archive（tar.gz） | codeload / 镜像 | git 协议拉不动时 | `link:…` | 是 |

一句话结论：**有 npm 包 → 走 ①/②，写版本号、lock 干净；没有 npm 包 → 降级 ③/④/⑤，物化到
`~/.dsh/plugin-src/<pkg>` 并写 `link:`。**

环境提醒：加速器/代理改 hosts 会让**直连源**失效（见上）；免费镜像的 **git 协议**对大 pack 不可靠，
而 **archive/raw 通常更快** —— 控制台已按这两条自行切换，不用手动换源。

#### 开发式安装（`link:`）

普通安装走包管理器（`pnpm add`）—— 那是基线，不是这里的卖点。

`link:` 是**显式**的另一条路：把**本地目录 / 正在开发的插件**直接挂进 profile。

- **改源码即时生效**：profile 里的 `node_modules/<包名>` 是一条指向本地目录的**链接**，不是副本 ——
  改完源码刷新页面即可，无需重装、无需重新打包。
- **适合谁**：插件作者，或想直接改某个插件源码的人。只想"装个插件来用"的话，普通安装更省心。
- **它钉住什么**：本地那份物会被写进 profile 清单的 `dependencies`（`link:<绝对路径>`），并在
  `pnpm-lock.yaml` 里留下对应条目 —— 所以「依赖锁体检 / 重建」不会把它当多余项清掉，
  **重启与实例更新后依然在**。
- **控制台会为它自动补齐**（否则常见结果是"装好了却加载不起来"）：
  - **目标目录自己的 `dependencies`**：在这个目录里执行一次安装，把本地目录缺的依赖补上；
  - **框架 peer 垫片根**：本地目录位于 profile 树**之外**时，Node 的解析链走不到 profile 的
    `node_modules`。控制台会为它**声明过、且当前解析不到**的框架 peer（`@deepseek-ai/*`）
    在**插件根**建链接，指向 `~/.dsh/profiles/node_modules/@deepseek-ai/<包>`。
    是**链接**而非复制 —— 两侧 realpath 相同，Cordis 服务类 / LLM 错误类的**模块身份与宿主共享**。
- **边界**（都会如实报告，不会假装成功）：
  - 本地目录被**移动或删除** ⇒ 链接即断（清单里的 `link:` 指向已不存在的位置）；
  - 垫片**只补**它声明过、且当前确实缺失的 peer；框架侧本来就没有的包不会被凭空造出来；
  - 目标位置上**已经有的任何东西**（含悬空链接）**绝不覆盖**，只跳过并说明；
  - **卸载会清掉控制台造的垫片**（只清它自己造的那些；你手工放的链接一律不碰）；
  - 补齐失败（目标目录不可写、装依赖失败等）⇒ **安装照常完成**，结果里如实写"未就绪 + 缺什么"，
    并给出可直接执行的动作。

### 静态索引市场（插件 / 技能双 tab）

> **混合架构**：浏览走静态索引（秒开、零 API 调用），搜索走实时通道（GitHub 搜索 API / 多源并行）——
> 两者互补：新仓库即使还没进索引，也能被实时搜索找到。

- GitHub 源空查询展示**静态索引**（`marketplace/index.json`，jsDelivr CDN + 宿主 10 分钟缓存）：
  按 star 排序 500+ 插件，秒开、**零 GitHub API 调用**；
- 搜索框旁**「插件 / 技能」tab**：技能 tab 列出自动收录的 `agent-skills` ∪ `claude-skills` ∪
  `dsh-skill` 仓库（最多 300）；
- **自动版本比对**：市场中已安装的条目后台自动查 npm `dist-tags.latest`，卡片变「更新 → vX」；
- **技能安装**：技能条目一键安装 = git clone → 复制 SKILL.md 及同目录资源到
  `~/.dsh/skills/<名称>/`（frontmatter 的 name 优先于仓库名；SKILL.md 位于仓库根或第一层
  子目录均可识别）；已装技能显示灰色「已装」徽标。

### 软件源管理

市场标题行右侧悬浮「软件源」按钮（半透明、颜色加深），弹出管理模态框：

![软件源管理](https://github.com/user-attachments/assets/ef712900-65ae-4f6f-9584-bacdd8d34ea1)

- **安装源（registry）**：添加 / 行内编辑 / 设为主源 / 恢复默认；支持私有源与内网地址；
  **删除已保护**（插件安装依赖的 npm 源，避免误删）；
- **搜索源**：内置 GitHub、Gitee + 自定义搜索源（增删、🔒 显示请求头数量）；
- **Gitee 登录（可选）**：直装模式无需登录；登录仅提高接口限额——创建第三方应用
  （gitee.com → 数据管理 → 第三方应用，权限勾选 user_info、projects）后填入
  client_id / client_secret → 保存 → 授权登录。

<img width="393" height="525" alt="image" src="https://github.com/user-attachments/assets/caacbe78-034b-4151-b1d1-2b67b73a5de6" />


---

### 运行模式（托管 / 观察者）

模式只决定**谁来主导框架升级**，别的都不变：

- **观察者（默认）**：只做预检、门控与回滚点守护，不接管框架升级。
- **托管**：框架升级与回滚由本控制台负责。**走本控制台升级时会自动切到托管**并记下原因。
- **自动切回观察者（0.5.32）**：检测到**桌面端宿主形态**（复用既有 `detectHostShape()` 判据）时，
  若当前模式**不是用户手动设定的**（`compat-mode.json` 的 `source` 为 `auto:*`；缺字段按 `manual` 兼容），
  启动/首次状态查询会把它自动拨回观察者并给一行提示。**你手动拨过一次之后，它永不自动改**；
  已经是观察者时零写盘。

**启动失败隔离不受模式影响。** 服务起不来时，控制台会从启动日志定位肇事插件并禁用它（预设文件改名 `.broken-*`；找不到明确肇事者则进安全模式先让服务起来）。**起不来的控制台什么都门控不了** —— 所以这条救火链路永远生效。

**有确证证据时会自动禁用（0.5.32）**：环境指纹变化触发的自动预检、或启动失败记录给出**确证证据**时
（行引用的包**在所有解析基准上都解析不到**、`file://` 目标确实不存在、启动失败日志**点名**该行），
控制台会**自动**给这些行写 `disabled: true`（不再等你点）。安全栏：**只禁有证据的行**；
`@deepseek-ai/*`（框架自带）与受保护/核心行**永不自动禁用**；**禁前先写一份"安全启动快照"**，
所以任何一次自动禁用都能一条命令回滚；没有可写内容时**一个字节都不写**；每次自动禁用都在
`dshHome()/plugin-console/auto-disable.log` 留一条记录（时间 / 行 id / 证据 / 恢复命令）。

想改成"只报告、等我自己点"（默认启用）—— `<host:port>` 换成你实例的地址
（默认 `dsh web` profile 监听 `127.0.0.1:3080`）：

```bash
curl -X POST http://<host:port>/plugin-console/compat-ack \
  -H 'Content-Type: application/json' -d '{"autoDisableOnEvidence":false}'
```

**怎么恢复（把自动禁用回滚）**：接口 `POST /plugin-console/safe-boot` + `{"action":"restore-last-good"}`
（改前会再备份一份当前状态）；或服务打不开时，在插件目录下跑：

```bash
node packages/core/scripts/safe-boot.mjs --list                 # 先看清有哪些快照
node packages/core/scripts/safe-boot.mjs --restore-last-good    # 整份逐字节恢复到最近的良好快照
node packages/core/scripts/safe-boot.mjs --disable-suspects     # 或：只给点名的可疑行追加 disabled: true（不删任何行）
node packages/core/scripts/safe-boot.mjs --mark-good            # 把某份快照标记为"良好"（永不随保留策略删除）
```

安全启动快照落在 `dshHome()/plugin-console/safe-boot/`（**不在** profile 目录里），保留最近 3 份 +
永不删你标记为"良好"的那份。

### 运行期卡顿守护（观察者模式）

**「运行模式」开关是唯一总开关**：观察者下守护生效；托管下只记录、不拦连接。

- **WebSocket 空转**：按 URL 统计失败。同一 URL **30 秒内失败 20 次** → 熔断 **120 秒**；
  冷却期内调用方拿到的是不触网的占位 socket，失控端点不会再全速空转；冷却后放行一次真实重连。
- **短轮询空转**：按调用点统计 `setInterval`。间隔 **≤500ms** 的，**60 秒 120 次**即熔断；
  **≤1s** 的仍按 **60 秒 300 次**。观察者下清掉该 interval 并上报原因；托管下只记录。
- **放行名单**：DSH 自己的连接永不误伤——同源 WebSocket、桌面宿主端口 `19387`、独立 web 端口
  `3080` 一律直连。
- **归因**：优先从调用栈取 `/plugins/<包>/` 或 `/node_modules/<包>/`；没有栈时只在已装包里
  只读搜索 URL/端口。官方与第三方插件走同一条路。
- **事件循环采样**：1 秒心跳，漂移超过 50ms 记一笔；超过 60s 的跳变按系统睡眠/时钟跳变记
  `clockJumps`，不污染面板显示的最大漂移；最新样本随 `GET /plugin-console/state` 的
  `runtimeHealth` 下发。
- **门控面板**：门控模态里显示**最多 10 条**运行守护记录（类型、归属包、URL 或轮询间隔/次数、
  事件循环漂移），并给「清除守护记录」。记录落在
  `dshHome()/plugin-console/runtime-health.json`（上限 50 条）。
- **接口**：`GET /plugin-console/runtime-guard` 返回当前模式与阈值；
  `POST /plugin-console/runtime-health` 接受 `report` / `config` / `clear`。
- 守护不改别的插件代码、不杀进程、不把异常抛给页面。

### 增长采样（增长型卡顿）

每 30 秒采一次 DOM 节点数、JS heap（浏览器暴露 `performance.memory` 时）和活动动画数；
样本保留 10 分钟。节点数在窗口内增长 ≥5000 且 ≥25%，或 heap 到 1.2GB，就：

1. 记一条 `renderer-growth`（门控显示增长量 / heap / 动画数）；
2. 观察者下只暂停**无限循环**的 CSS 动画；有限的入场/退场动画不碰，搜索卡片和菜单仍能正常打开。

它**不删消息、不刷新页面、不重启 host**。大会话仍需要 `/compact`、归档或新会话；采样只是把
“越来越卡”变成可归因的数据，而不是继续猜插件。清除记录或切到托管模式会清空增长样本并恢复动画。

### 启动恢复（host 外）

host 起不来时门控没有运行机会，所以包内提供 host 外的 `packages/core/scripts/boot-recover.mjs`：

```bash
node packages/core/scripts/boot-recover.mjs --profile <profile-dir> --dry-run
node packages/core/scripts/boot-recover.mjs --profile <profile-dir> --launch
```

它读最新 crash log，点名失败行（如 `tool-executor-ptc`、`pwsh-sandbox`、`tool-workflow`），
只给这些行追加 `disabled: true`；**不碰 `plugin-console`、框架自带、受保护与核心行**，改前备份为
`cordis.patch.yml.bak-safe-boot-*`。`--dry-run` 只打印计划。

第一轮仍起不来，再走完整安全启动：

```bash
node packages/core/scripts/safe-boot.mjs --disable-suspects
```

这条也会跳过 `plugin-console` 自身。目标是 **正常启动 → 点名行恢复 → 保留控制台的安全启动**，
并把原因记录下来，而不是无限循环。

### 核心行被版本闸禁用的诊断（issue #28）

桌面端官方更新器绕过本插件升级、而 profile 里 `@deepseek-ai/*` 还指向本地 `file:`/`link:`
补丁包时，DSH 自己的版本闸可能禁用这条核心行：host 还活着，但 `sessionController` 等服务
消失，UI 白屏。

`/state.frameworkDiagnosis` 只读报告这个形态：

- 版本与当前框架不一致、且 disabled/failed/pending 的核心行；
- `file:`/`link:` 的 `@deepseek-ai/*` 依赖及其 peer 版本；
- 落 `plugin-console/diagnosis-<ts>.json`，并给出“换到当前框架版本 / 回滚框架”两条命令。

它不会自动重启用核心行、不改 profile、不执行命令。`safe-boot.mjs --diagnosis` 可离线打印
最新诊断。一键换包没有做成自动执行：诊断只给准确的 `dsh plugin … add` 命令，保留现有的
两段式安装/确认路径。

### 服务打不开、且原因是**框架包被掏空**时

### 版本变更自动拦截

任何来源的框架版本变化（桌面端更新器、手动安装、npx 缓存变化）都会跑一次与升级前相同的
兼容预检：判为 `fail` 的行写 `disabled: true`，并记入 `compat-pending` 的 `pending`；
框架自带、受保护、核心行与控制台自己永不禁用。门控列表会自动刷新，被拦下的行以「待适配」
出现，不会出现"拦截了但面板不显示"。

上一次跑过的版本记在 `compat-gate.json` 的 `version` / `gatedAt`；只有成功扫描才推进，
失败会在下一次状态查询重试。`autoDisable` 默认开；关掉后只记版本、不写补丁。
扫描后门控为空是正常的：那表示当前行是 `pass` 或 `unknown`，不是 `fail`。

### 会话预设契约

`GET /plugin-console/preset-contract` 每天只读检查一次已装的
`@deepseek-ai/dsh-agent-preset`：包版本 + 入口文件 sha、profile 补丁里的 `preset-*` 声明行数，
以及既有的声明行 ↔ 磁盘预设对账（`stale` / `missing` / `orphan` / `targetMissing`）。
结果缓存 24 小时，`?force=1` 强制重算。

检查**不写 `.agent-presets/**`、不改 profile 补丁**。安全页显示契约版本、声明行数与漂移数，
并给「检查」按钮。两次检查之间契约 sha 变化会标为 `contractChanged`——表示官方预设包变了，
声明行值得复核。

### 服务打不开、且原因是**框架包被掏空**时

上面那套恢复的是**配置层**（`cordis.patch.yml`）。另有一类事故坏的是**包实体**——
框架包被清空或删除，此时补丁好端端的，恢复补丁没有任何用，而**控制台自己也是跑在 dsh 里的**，
dsh 起不来它就从未加载（真机停机事故 2026-10-14：`cordis` 实体被掏空 +
`dsh-llm`/`dsh-tools`/`dsh-web` 成了空目录 ⇒ `54 个插件 failed to import` ⇒ `exit code=1`）。

这类事故要用**进程外**的闭包预检（同样不需要服务在跑）：

```bash
node packages/core/scripts/fw-preflight.mjs --check     # 只诊断：列出解析不了的包，一个字节都不写
node packages/core/scripts/fw-preflight.mjs --repair    # 按 lock 的 integrity 从**本地 npm 缓存**装回，再复验
```

判据是"**依赖闭包能不能解析**"，不是"目录空不空"—— 后者对"目录壳还在、里面被掏空"这种形态
完全免疫（真机实测：按"目录空不空"粗扫会误报 237 个；按闭包判据 287 个包精准通过）。
`--repair` **不联网、不猜版本**（lock 里没有的包如实报 `no-lock-entry`），
也**绝不 kill / spawn 进程或抢端口**（那正是「应用无法启动或已意外停止」的来源）——
修完请自己重启服务。

</details>

<details>
<summary><b>框架兼容性</b></summary>

## 框架兼容性

在隔离实例（全新 `DSH_HOME` + 真实 HTTP 探针）实测：**支持框架 ≥ `0.1.5-rc.2`**；0.3.0 起已按新工具 API 与设置页结构适配，无需变通。

| | 0.3.0-rc.1（当前） | 0.2.2-rc.2 及更早 |
|---|---|---|
| 工具治理（host tools API） | 正常：`getAll()/names()` + `include()` 条件注册表 | 正常：`schemas()` + `register(tool,{when})` |
| 控制台入口 | **设置左侧独立一栏「插件管理」**（`settings.section`） | 设置 → 内置插件 tab（`settings.plugins.tab`） |
| 官方风格「升级安全」入口 | 显示（`plugins.bundle.config`） | 显示（同一插槽） |
| 树状 TODO 联动 | 支持：读 `todo_write` / `todos` 投影，面板展示并可载入任务 | — |
| 服务端功能（升级 / 回滚 / 门控 / 市场） | 全有 | 全有（矩阵里每条路由都返回 200） |
| 报错 | 无 | 无（插槽注册静默降级） |

也就是说：老框架上就是**老界面 + 完整功能**；新框架上换到新入口，功能不减，不会白屏、不会抛错。

验证矩阵、原始日志，以及一个**框架自身的坑**（`0.1.2-rc.1` 给没有 HMR 服务的 web 树配了 `patchReload: "live"` → 启动约 10 秒后 exit 1，与本插件无关）都记录在 `.testdir/fw-old-matrix/report.md`。

</details>

<details>
<summary><b>文档</b></summary>

## 文档

- [AI 赋能与服务器组件控制](packages/core/docs/ai-empower.zh.md)
- [框架升级适配门与升级安全](packages/core/docs/upgrade-safety-adapt-gate.zh.md)
- [原理](packages/core/docs/how-it-works.zh.md) · [兼容性策略](packages/core/docs/compatibility.zh.md) · [项目结构](packages/core/docs/project-layout.zh.md)
- [HTTP 接口](packages/core/docs/http-endpoints.zh.md) · [AI 兜底安装与授权弹窗](packages/core/docs/ai-fallback.zh.md)
- [安全说明与免责声明](packages/core/docs/security-disclaimer.zh.md)
- [讨论记录（滚动：问题 / 方法 / 结论）](packages/core/docs/discussions.zh.md)
- [工具治理评测](packages/core/docs/tool-governance-eval-20261202.zh.md) · [路由训练数据计划](packages/core/docs/routing-training-data-plan-20261203.zh.md)

---

</details>

<details>
<summary><b>已知限制</b></summary>

## 已知限制

- 启动不再遍历系统 `TEMP` 目录找 `.trash-*` 残留（issue #29）；只扫 profile `node_modules`、
  repos、skills 根。手动放在 `%TEMP%` 下的 `.trash-*` 不会被自动清理。
- 宿主代码变更需要**重启服务**：面板的重启按钮只指向**官方路径**（在桌面端客户端里重启；
  控制台绝不 kill / 拉起任何进程——手动拉起会与宿主争端口，并产生
  「应用无法启动或已意外停止」）；客户端变更只需刷新页面；
- 实时 GitHub 搜索依赖 GitHub 可达性（浏览器直连 + 服务端兜底；网络黑洞期请稍后重试）；
- 版本检测只对已发布到 npm 的包生效；技能类仓库没有版本概念；
- 静态索引有上限（每次构建 500 插件 / 300 技能）；新仓库靠 star 爬升或等下一轮 6 小时 CI 进入索引；
- 技能由 `dsh-skill-filesystem` 扫描发现——若当前 profile 未启用该插件，装好的技能会休眠，启用并重启后生效。
- 运行守护只覆盖 **WebSocket 重试** 与 **短 `setInterval` 轮询**；1s 以上的长轮询、
  `requestAnimationFrame` 循环、renderer 长任务、worker 内部的工作不在它的拦截范围；
  事件循环采样只报服务端漂移，不会取消任意工作。
- 版本变更门只能禁用"能解析到包且可开关"的行；受保护行与框架自带行保持启用，靠回滚兜底。
  扫描结果 `0 fail` 时待适配列表为空是正确结果。
- 会话预设契约检查的是**已安装**的官方包，不是 registry 最新版；它不会自动改写预设。
- DAG 组合是声明式调度，不是自主任务规划器。并行仍要求宿主判定该能力可并行；artifact 只在一次组合调用期间驻留内存；重试必须显式设置 `retrySafe: true`。
- artifact 被引用时会进入下游工具参数，受宿主日志规则约束。完整 result 标为 `sensitive`，禁止交接。指定的非敏感字段支持[本机单次交接](packages/core/docs/local-handoff.zh.md)，默认关闭。DAG 配置不能安全降级到只理解 sequence 组合的旧构建。

---

</details>

## 帮助 / Help

遇到问题先看这里；仍有疑问请到 [议题](https://github.com/Noob-stupid/dsh-plugin-gating-hub/issues) 提问。

- **面板没出现**：重启 dsh 服务 → 刷新页面 → 设置 → 插件 → 插件管理。
- **点开关没反应**：基础设施行带"受保护"标签（禁止开关，这是保护机制）；普通插件开关经
  HMR 生效，约 1-3 秒，可点刷新查看。
- **顶部出现兼容性警告**：官方发布了破坏性更新，请到本仓库获取适配版本（见兼容性策略）。
- **市场搜索没结果/报错**：GitHub 源走浏览器直连（与浏览器可用性一致），失败自动回退
  服务端通道；Gitee 源为仓库直装模式（输入 `owner/repo`）；自定义源检查地址与请求头配置；
  网络黑洞期请稍后重试。
- **★ 筛选为空**：★ 只筛可 `dsh plugin add` 直装（官方 + 子包带 bundle 的聚合）；
  标记 1-3 秒后台补全后自动出现，不会误报"没有"。
- **安装失败**：确认仓库有 package.json 且包名已发布到 npm；npm 装不了的会回退
  `github:owner/repo` 安装（需要 git）；可在软件源管理中换主源（如 npmmirror 网络波动时）。
- **装好的技能 DSH 不识别**：在 profile 的 `cordis.yml` 启用 `@deepseek-ai/dsh-skill-filesystem`
  并重启；技能位于 `~/.dsh/skills/<名称>/`。

---

## 生态与收录

- 已被 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)（社区主精选列表）与 [DSH Directory](https://dsh.directory) 收录；
- 本中心的自动收录索引（500+ 插件 / 300 技能，CI 每 6 小时刷新）会收录**任何**打了 `dsh-plugin` / `agent-skills` / `claude-skills` / `dsh-skill` 标签的仓库——作者打上标签即可自动出现在市场，无需申请；
- 如果你在开发 DSH 插件，本面板就是你的分发渠道：所有使用本面板的用户都能一键安装你的插件。

## 支持

如果这个面板帮你省了时间、让 DSH 更好用：

- ⭐ **给本仓库点个 Star**——直接帮助更多 DSH 用户发现它；
- 分享给身边的 DSH 用户或社区；
- 提交你自己的插件（打上 `dsh-plugin` 标签）一起壮大生态；
- 发现 bug 或有新需求？[开一个 Issue](https://github.com/Noob-stupid/dsh-plugin-gating-hub/issues)。

---

## 参与贡献

欢迎各种形式的贡献——Issue、PR、文档、翻译：

- **贡献指南**：[CONTRIBUTING.md](CONTRIBUTING.md)
- **行为准则**：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **安全政策**：[SECURITY.md](SECURITY.md)（漏洞私下报告）
- **Issue 模板**：从 [新建 Issue](https://github.com/Noob-stupid/dsh-plugin-gating-hub/issues/new/choose) 页面选择 Bug / 功能建议

### 贡献者

[![Contributors](https://contrib.rocks/image?repo=Noob-stupid/dsh-plugin-gating-hub&max=100)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/graphs/contributors)

感谢每一位提 issue、发 PR、分享任务轨迹或改进文档的人。

### 后续计划

参见[公开计划](packages/core/docs/roadmap.zh.md)和[开发分支的实现、验证与剩余工作](packages/core/docs/roadmap-progress-20261213.zh.md)。

| 优先级 | 事项 | 验收标准 |
| --- | --- | --- |
| P0 | 真实任务集 + 完整 Agent E2E（20–50 个任务） | 逐任务成功率 / 轮数 / token / 成本表 |
| P0 | 固定任务首次覆盖已达 20/20 | 继续验证真实模型选用率 |
| P0 | 多模型 × 3 次 | 无成功率回退；token 降幅按模型报告 |
| P1 | 真实轨迹 ≥200 条，聚类纯度 52.9% → ≥70% | 可复现的聚类报告 |
| P1 | teacher–student 排序（统计 → LTR） | 相对启发式路由的离线增益 |
| P1 | 核心行对齐写入路径 + PTC | live Schema 降幅 ≥70% |
| P2 | 切换会话自动刷新；Schema 卡片显示全量 vs 实际 | 面板无需手动刷新即跟随当前会话 |


---

## 更新日志

版本记录见 [packages/core/CHANGELOG.md](packages/core/CHANGELOG.md)。

---

## License

MIT

---

---

## 预览版（实验性 · 请勿用于生产）

分层重构预览线在**独立仓库**：[**`Noob-stupid/dsh-plugin-hub-refactor`**](https://github.com/Noob-stupid/dsh-plugin-hub-refactor)

- **它是什么**：把单体 `packages/core/lib/index.js`（8547 行）拆成分层结构 —— `packages/core/lib/index.js` **141 行** + `packages/core/lib/server/**` **38 个模块**，**功能与 `0.3.57` 等价**，只为可维护性；
- **已验证**：19 套测试全绿 · 8 条架构守卫断言 · 与稳定版逐条对打**路由清单一致**（`status` + 响应字段）；
- **已实测**（2026-09-20 真装真卸演练）：普通插件 / bundle 插件 / 无 npm 仓库 / 套装 / 技能 / 聚合仓库子包 / 仓库落地 / 服务器组件启停；
- **尚未实测**：真框架升级 / 真回滚、重启守护链路、AI 真跑、Gitee OAuth 回调（长尾风险主观估计 **10%~25%**）；
- **日常使用请继续用**：npm `@noob-stupid/dsh-plugin-console` 的**最新发布版**（`npm view @noob-stupid/dsh-plugin-console version`），或本仓库 `main`。
- 请多反馈问题

---

## Monorepo 拆分与可选工具治理（0.5.135+）

> 本节为拆包后的补充；上面的原 README 正文完整保留。

本仓库包含插件控制台核心，以及可从「功能包 → ＋ 添加 / 管理」按需挂载的官方工具治理扩展。

| 包 | npm / 插件名 | 作用 |
| --- | --- | --- |
| `packages/core` | `@noob-stupid/dsh-plugin-console` | 原插件控制台：框架升级安全、插件门控、运行守护、插件市场、`＋` 扩展管理。 |
| `packages/govern` | `@noob-stupid/dsh-plugin-tool-govern` | 可选扩展：按任务选择可见工具、能力协作组、显式激活及工具治理面板。 |

### 安装与按需添加

```sh
dsh plugin --profile web add @noob-stupid/dsh-plugin-console
```

在 **设置 → 插件 → 插件控制台 → 功能包** 展开工具栏，点最下方的 **＋ 添加 / 管理**，选择「工具治理」并添加。包由 DSH 原生插件管理器安装；添加后 `[tool govern]` 出现在功能包以及升级安全页中，无需另外打开第二个控制台。

可在同一处「停用 / 启用」扩展，或「移除」（需确认）卸载其依赖；治理面板里的开关只控制治理行为，不是卸载。

#### 从 0.5.134 及更早的一体化版本升级

core 的 npm 包名和 `plugin-console` 挂载行不变，更新 core 后「＋ 添加 / 管理」仍在，已装的其它扩展不受影响。工具治理不在新 core 内：升级后在「功能包 → ＋ 添加 / 管理」中安装一次「工具治理」即可恢复面板；`DSH_HOME/plugin-console` 里的既有配置、会话模式、学习记录、审计和事件数据会继续使用，不会迁移或丢失。本地 `link:` 安装的开发者需把链接从仓库根改到 `packages/core`（以及按需的 `packages/govern`）。

### 第三方扩展：PR 审核收录

「＋」只展示已在仓库中收录的第三方扩展，不允许在界面里自填任意 URL、路径或安装命令。

1. 扩展作者向本仓库提 PR，在 [社区扩展目录](packages/core/community-extensions.json) 增加条目，并在本 README 的「已收录的社区扩展」表增加相同名称的一行。PR 还须提供源码仓库、发布包、兼容版本、声明的访问能力与测试说明。
2. 维护者审核并合并后才收录。发布目录不采信条目自报的「官方」；社区条目在控制台显示「社区收录 · 第三方」，首次安装要求确认。
3. 第三方扩展作为 DSH 插件在本机 Host 内运行，和宿主共用权限，没有沙箱。审核是目录准入，不代表逐行安全审计或担保。

字段、完整规则及客户端接入契约见 [社区扩展提交说明](packages/core/docs/COMMUNITY_EXTENSIONS.md)。当前社区目录为空，欢迎提交第一个符合标准的 PR。

#### 已收录的社区扩展

目前暂无已审核收录的第三方扩展。

| 名称 | 作者 | 简介 | 源码仓库 | 声明的访问能力 |
| --- | --- | --- | --- | --- |

### 仓库结构

- `packages/core/lib`：核心服务端与客户端；`packages/core/tests`：核心和协议回归。
- `packages/govern/lib`：独立治理运行时、路由、工具治理客户端；`packages/govern/tests`：治理回归。
- `packages/core/extensions.json`：本仓官方子包清单；`packages/core/community-extensions.json`：审核收录的第三方清单。
- `scripts/build-index.cjs` 与 `marketplace/` 留在仓库根，保持已发布版本的静态市场索引 URL 可用。
- 旧版详细说明保留在 [核心 README](packages/core/README.zh.md) 与 [English core README](packages/core/README.md)（其中仍包含已拆分前的大量治理说明，迁移中以本页和子包文档为准）。

### 开发与测试

没有第三方 npm 依赖，根 `pnpm-lock.yaml` 由 workspace 生成。

```sh
corepack pnpm install
node packages/core/tests/run-all.mjs
node packages/govern/tests/run-all.mjs
```

发布前必须完成两包门禁、打包清单与版本检查；版本号、tag、GitHub Release 和 npm 发布由维护者确认。
