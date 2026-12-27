# 待办与完成真相快照（2026-12-27）

> 基线（本批开工前）：core **0.5.136** / govern **0.1.1**（`c1007c0`）；本批已发布版本为 **core 0.5.137 / govern 0.1.2**（npm `latest` 已核对为 `0.5.137` / `0.1.2`，GitHub Release 标签 `v0.5.137` 为 Latest、`govern-v0.1.2` 为独立 Release；两者均经 GitHub Actions `publish-*.yml` 使用更新后的 `NPM_TOKEN` 发布成功）。
> 本文只汇总「截至 2026-12-27 已落地什么、正在做什么、还没做什么」，不改写 [ROADMAP.md](ROADMAP.md) / [roadmap.zh.md](roadmap.zh.md) 正文旧表；没有证据的项目一律写为未完成或未验证。
> 发布凭据背景：维护者已于 2026-12-27 更新 GitHub Actions secret `NPM_TOKEN`；两个 `publish-*.yml` 的 `dry_run=true` 已改为走 `npm publish --dry-run` 做 registry 认证/权限预检（仍不上传版本），非 dry-run 的 tag 与版本严格门禁不变。

## 1. 已完成（附代码 / 发布证据）

### 1.1 DSH 0.1.5+ ~ 0.3.x 兼容范围与 0.3 警告修复（0.5.136 / govern 0.1.1）
- **兼容范围**：core 与 govern 的 `engines.dsh` 均为 `>=0.1.5-rc.2 <0.4.0-0`，覆盖 README 已声明支持的 DSH `0.1.5-rc.2+`、`0.2.x`、`0.3.x`（含 `0.3.0-rc.1`）；修复 0.5.135 写成 `^0.3.0-rc.4` 误拒 Web 端 `0.3.0-rc.1` 的回归。
- **0.3 警告修复**：`SUPPORTED_WEB_APP_PATTERN` 从只认 0.1.x / 0.2.x 扩到 0.3.x，不再在 0.3.0-rc.1 上一直显示“不在受支持系列内”的过期文案；未验证的 1.x 等系列仍保留警告。
- **证据**：`packages/core/package.json`、`packages/govern/package.json` 的 `engines.dsh`；`packages/core/CHANGELOG.md`（0.5.136 节）与 `packages/govern/CHANGELOG.md`（0.1.1 节）；提交 `c0476c5`（`fix: restore DSH 0.1.5+ compatibility and web self-update regression`）；回归 `packages/core/tests/test-compat-notice.mjs`、`packages/core/tests/test-console-extensions.mjs`、`packages/core/tests/test-real-web-rc1-upgrade.mjs`。

### 1.2 2026-12-16 审计加固项（0.5.134 落地）
本轮按维护者归并口径确认以下 4 个核心数据安全 / 防护项已完成（审计原表把前两类标为 P1，`compat-pending` 与 `null` body 标为 P2；同一轮还修掉了审计表里的热路径 P1）：
1. **坏 JSON 拒写**：损坏的 `tool-governance.json` 下一次保存直接拒绝覆盖，不再静默回默认值把原配置冲掉。
2. **`capabilitySemantics` / `semanticBridge` 深合并**：局部更新不再用浅合并重置其它子字段，非法类型明确报错、数值强类型（`null` 不再被钳成最小值）。
3. **`compat-pending` 防护**：读取归一化，`{}`、`pending: null`、坏条目等合法 JSON 坏结构不再 throw，不再导致 `/state` 500。
4. **`null` body 归一**：路由中央入口把 `null` / 数组 / 原始值 JSON body 归一化为 `{}`，消除多处 `TypeError → 500`。
- **附带完成**：`applyExposure` 热路径异常捕获与隔离（记录 `runtime.lastError`、保留/重建上一份 restriction、不 rethrow），以及共享池自动常驻收紧（只认 manual 或真实跨会话/跨项目证据，防 Blender 工具误常驻）。
- **证据**：`docs/audit-20261216.zh.md`、`packages/core/CHANGELOG.md`（0.5.134 节）、提交 `6c2a2da`；回归 `packages/govern/tests/test-governance-data-safety.mjs`、`packages/govern/tests/test-exposure-isolation.mjs`（均已纳入两个 `publish-*.yml` 的发布前硬门槛）。

### 1.3 功能包可选扩展拆分与通用扩展机制（0.5.135）
- **monorepo 拆包**：`@noob-stupid/dsh-plugin-console` 只保留控制台核心（升级安全、插件门控、运行守护、市场与通用扩展管理）；原内置工具治理拆为可选官方扩展 `@noob-stupid/dsh-plugin-tool-govern`（0.5.135 首发 `0.1.0`，当前 `0.1.1`），从「功能包 → ＋ 添加 / 管理」按需安装。
- **数据连续与契约**：治理原有配置、学习记录、审计与事件数据继续读取原 `DSH_HOME/plugin-console` 路径；新增通用 `consoleExtension` API v1、官方/社区来源标签、安装后清单校验与失败撤回。
- **证据**：`packages/core/CHANGELOG.md`（0.5.135 节）、`packages/govern/CHANGELOG.md`（0.1.0 节）、提交 `8e338b4`、`0437744`、`packages/core/extensions.json`、`packages/core/tests/test-console-extensions.mjs`。

### 1.4 PR 审核社区目录机制
- **机制**：第三方扩展必须先向本仓提交 PR，维护者审核并合并后才进入目录；运行时只读本仓 `community-extensions.json` 和 `extensions.json`，不读作者仓库的动态清单，也不允许界面自填下载地址或安装命令。
- **把关边界**：社区条目分配 `community:<id>` 防冒充，固定显示「社区收录 · 第三方」，首次安装需用户确认；审核覆盖身份、固定版本、兼容范围、隔离环境装卸残留检查等，但不等于逐行安全审计或沙箱担保。
- **证据**：`packages/core/docs/COMMUNITY_EXTENSIONS.md`、`packages/core/community-extensions.json`、`packages/core/tests/test-console-extensions.mjs`。

### 1.5 核心依赖离线对齐 CLI（仅停机、单包、本地 link）
- **范围**：`packages/core/scripts/align-core.mjs` 提供已停止写入的独立 profile 上的**单个** `@deepseek-ai/dsh-*` 直接依赖版本对齐：先预览（版本、绝对路径、digest），确认后追加 `--confirm <digest>` 才执行，使用本地 `link:` 指向本机另一套可信框架安装，不下载新包。
- **安全网**：写前备份 `package.json`、`pnpm-lock.yaml` 和 `cordis.patch.yml`，原依赖移入备份目录，读回失败尝试恢复；网页预览仍保持只读。
- **证据**：`packages/core/docs/core-alignment.zh.md`、`packages/core/scripts/align-core.mjs`、`packages/core/tests/test-core-alignment.mjs`。注意这里的「核心依赖对齐」是对齐 profile 里的框架 npm 包版本，不同于下文未完成的「核心行工具写入路径」。

## 2. 用户口径（优先级取舍）
- 维护者判断现有数据已基本足够，随后明确「后续 P0 用现有数据推进」并授权完全权限；因此本轮先用本机已有 **11,569 条真实遥测事件**（冻结快照、4,135 次工具执行 1:1 配对）完成轨迹挖掘，再补零成本离线改写评测与小额真实模型验证，没有大规模重造数据。

## 3. 本轮已随 0.5.137 / 0.1.2 正式发布的项
1. **协作组插件组合分享闭环**：`group-export`（导出带 `plugins` 包声明的 JSON）、`group-import`（分级解析包名来源：`declared` / `runtime` / `hint` / `search`，存 `importManifest`）、`group-recheck`（补齐回流新装成员）；UI 一键复制导出、去市场预填、确认后安装缺失包（取消则不装、失败如实显示）、补齐按钮，以及 `{total} 个成员 · 当前可用 {available} 个` 诚实计数（区分不可用与治理内部工具）。证据：`packages/govern/lib/server/domain/group-manifest.js`、`agent/group-share.js`、`agent/group-import.js`、`tests/test-group-share.mjs`（17 项，已挂 `test.yml`）。
2. **模型起名面板集成（默认关闭）**：纯逻辑迁入 `lib/server/agent/group-naming.js`，`scripts/suggest-group-names.mjs` 变为薄封装；新增 `modelNaming` 配置（深合并保留兄弟开关）与 `POST /tool-governance/group-name-suggest`（`max_tokens=2000` 防推理截断，30s 超时；描述需双侧开关同时允许才发送；密钥只服务端读取）。面板只把建议填进 `groupLabelDrafts`，必须点原「采纳」或「改名」才落盘。
3. **面板最小收敛（非整体重设计）**：学习词条与语义桥占位状态移入高级折叠；去掉头部重复权限文字与重复「高级设置」标题（改 `toolGovernApiModeTitle`）；`proposal.kind` 本地化标签、4 个 Help 去 raw 配置字段名；修 `saveComposites` 冲掉未保存表单草稿；补回 `sharedDecayDays` 输入框。保持了 `test-governance-ui-polish.mjs` 与 `test-group-share.mjs` 全部原有测试钉点。
4. **子 Agent compat 继承与热路径写盘修复**：子 Agent 继承父会话 compat/full 模式；非根临时子会话 id 只写内存 `volatileModes`，不再同步读写 `session-modes.json` 挤占 500 条主会话记录（`tests/test-session-modes.mjs` 追加覆盖）。
5. **同 DSH_HOME 跨会话产物快照只读引用**：顶层 DAG 完成后把非敏感 `text/json/value` 落快照至 `plugin-console/artifacts/`（单项 ≤256KiB、单组合 ≤2MB、30 项上限、7 天 TTL、最多 500 文件）；`POST /artifacts-list` 只返 9 个元数据字段（不泄露 value/args），`POST /artifact-read` 非破坏读取并校验 sha256。原单次票据 handoff 语义未动。
6. **npm 包补 `scripts` 与评测脚本修复**：govern `files` 增加 `"scripts"`（已验证 tarball 内含全部脚本且无缺失相对 import）。`eval-plugin-ab.mjs` 新增 `--max-tokens`（默认 2000）与截断统计，修复推理模型 `max_tokens=400` 造成的假成功率回退；新增 `scripts/eval-e2e-paired.mjs`（支持 `--selfcheck` 离线自检，已挂 govern CI 硬门禁）。
7. **真实轨迹实证的两个治理 bug 修复**：`projectKey` 的 HMAC 盐持久化到 `plugin-console/project-salt`（跨重启项目身份稳定、不落明文路径，独立子进程测试验证）；`summary().inactiveCalls` 排除治理自身工具，消除虚计（`tests/test-shared-pool.mjs` 追加覆盖）。
8. **核心行版本对齐的非热写安全切片**：core 新增只读 `POST /plugin-console/framework-core-align-prepare` 与「离线对齐准备（不自动执行）」UI 块——服务端只预检并生成离线 CLI 命令供复制，绝不执行写入或杀进程（`test-core-alignment.mjs`、`test-route-inventory.mjs` 等有零写证明）。
9. **CI `dry_run` 真正预检 `NPM_TOKEN`**：`publish-npm.yml` / `publish-govern.yml` 的 `dry_run=true` 可在 main 分支跳过 tag 版本门并执行 `npm publish --dry-run` 做真实 registry 认证/权限预检；非 dry_run 的严格 tag 门禁不变。

## 4. P0 数据结论（已测到什么、边界在哪）
- **真实轨迹（现有数据直接够用）**：11,569 条冻结事件（4,135 次工具执行）、20/20 会话映射到 5 个项目目录簇（详见 [p0-trace-mining-20261227.zh.md](p0-trace-mining-20261227.zh.md)）。但窗口内真实执行的**非 host 第三方工具只有 5 种**（`cua`、`document_render`、`load_workspace_dependencies`、`mcp__openviking__find`、`document_convert`），严格第三方跨 ≥3 episode 且 ≥2 会话的共现组合为 0——所以「轨迹总条数」够了，「丰富第三方工具的真实共现样本」仍稀疏。
- **P0-2 改写覆盖**：复现包改写覆盖 **7/13 → 12/13**（目标 ≥10/13 达成），原句 13/13、recent 7/8 全保持；第 13 题 `mem-resource` 按 `test-learning.mjs` 的冷启动语义留给别名学习层。
- **P0-3 多模型（工具选择层）**：`deepseek-flash` 两臂成功率 100%/100%（prompt tokens −51.31%），`deepseek-v4-pro` 98.33%/100%（−44.67%），满足「≥2 模型 × 3 次且无成功率回退」；旧 `max_tokens=400` 造成的 v4-pro 假回退已在 [eval-p03-multimodel-20261227.zh.md](eval-p03-multimodel-20261227.zh.md) 中证实并修正。
- **P0-1 完整 Agent E2E（离线模拟工具域）**：`deepseek-flash` 20 题 × 3 × 两臂共 120/120 episode 全完成，成功率 **100% vs 100%**，prompt tokens **−52.89%**（[主报告](eval-p01-e2e-20261227.zh.md)，纯首轮召回口径、未挂 tool_search）；`deepseek-v4-pro` 生产挂载 tool_search 跑到 39 对严格有效样本时 **DeepSeek API 账户余额耗尽（HTTP 402）**，79 个非 402 样本业务判分全过（成对 39/39 vs 39/39，prompt tokens **−50.62%**，41 个计费中止项已单列剔除，[v4-pro 报告](eval-p01-e2e-v4pro-20261227.zh.md)）。另跑首轮召回压至 45% 的搜索找回压力对照：凡调用 `tool_search` 的 **31/31 全部成功**，prompt tokens 仍省 **36.07%**（[压力报告](eval-p01-stress-20261227.zh.md)）。

## 5. 仍未完成（保留明确边界，不夸大）
1. **P0-1 未完成的外部验证部分**：v4-pro 因账户余额耗尽只覆盖 39 对（4 个领域），剩余题组未在余额耗尽后重跑（充值后可用 `scripts/eval-e2e-paired.mjs --model deepseek-v4-pro --with-search --live` 续跑）。现有 E2E 全是**离线模拟工具环境**，尚未连真实外部硬件 / 远端记忆库 / 公网服务跑真实外部副作用 E2E；压力实验还揭示「同插件近义兄弟工具（如 `write` 替代 `append`）可见时模型不触发搜索」的行为边界。
2. **tool govern 整体 UI / 信息架构重设计**：本轮只做了最小降噪与保存陷阱修复，没有做整体视觉与交互重构（#31 的完整重设计诉求仍在）。
3. **模型起名的 20 组人工质量抽检**：面板集成已完成，但按 `reviewNames` 标准（≥20 组、人工认可率 ≥80%）的线下质量评测未执行；且受用户当前 API Key 余额为 0 影响，未做新的在线模型调用抽检。
4. **真实 embedding / LTR**：本地语义桥仍是占位端口（默认关闭），真实 LTR 权重训练与替换词法匹配仍未启用。
5. **跨机器 / 跨人的产物持久化交接与自动上下文注入**：本轮实现的是同机同 `DSH_HOME` 内非破坏只读列表与快照；跨人/跨机分享产物与自动注入模型上下文仍未做（原单次票据 handoff 亦仍需手动传递 ticket）。
6. **核心行在线热写与宿主核心工具核心行对齐写入路径**：面板热写因运行中宿主/Windows 锁/app.asar 风险**有意保持关闭**；本轮只提供停机离线命令准备。用于把真实会话 Schema 降幅推到 ≥70% 的宿主核心工具隐藏路径仍未开放。
7. **子 Agent 完整治理端到端**：本轮修了 compat 继承与写盘污染，但子 Agent 独立可见面面板、父子权限继承契约与真实 `subagent` 工具全链路验收仍未做完。
8. **社区目录当前为空**：`community-extensions.json` 仍为 `[]`，等首个审核合并的社区 PR。
