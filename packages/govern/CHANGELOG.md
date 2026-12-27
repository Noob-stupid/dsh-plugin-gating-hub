# Changelog

## 0.1.3 — 2026-12-27

- **DSH 0.4 compatibility: upper bound removed** — `engines.dsh` widened from `>=0.1.5-rc.2 <0.4.0-0` to **`>=0.1.5-rc.2`** so the extension loads on DSH Desktop 0.4.0-rc.1. Reviewed all 0.4.0-alpha.1–alpha.3 upgrade guide items: this package does not use the changed/removed APIs (`webServer` and `loader.entries()` are unchanged).

## 0.1.2 — 2026-12-27

- **协作组组合分享闭环**：支持导出带 `plugins` 包声明的分享 JSON（`POST /tool-governance/group-export`）；缺失成员包名按声明 → 宿主运行时元数据 → 前缀提示分级标注来源，未知包不瞎编包名。UI 提供一键复制分享、去市场预填搜索、确认后安装缺失插件与「补齐/重新检查」（`group-recheck` 利用保存的完整 `importManifest` 把后装好的工具补回组内）。自定义组诚实显示成员总数与当前可用数，不再把内部工具计入差额静默吞掉。
- **模型起名建议（默认关闭）**：新增配置 `modelNaming: { enabled, shareDescriptions }` 与 `POST /tool-governance/group-name-suggest`；默认只发工具名不发描述，开启后也只返回建议并填入草稿输入框，必须再点现有的「采纳」或「改名」才写配置。密钥仅服务端读取，不落配置、不回传。
- **面板收敛与保存修复**：内部学习/语义桥状态移入高级折叠、消除重复「高级设置」标题与权限文本、`proposal.kind` 中文化、Help 文案去配置字段名；修 `saveComposites` 保存冲掉未保存勾选草稿的问题；补回 `sharedDecayDays` 输入框。
- **改写覆盖（P0-2）**：新增意图词表辅助（`task-lexicon.js`），复现包改写覆盖从 7/13 提升至 **12/13**（原句保持 13/13、recent 7/8 及全部负例/容量约束不变）。
- **子 Agent 小修**：子 Agent 继承父会话的 compat/full 模式（compat 父的子 Agent 进入观测模式）；非根 Agent 的临时会话 id 只写内存不读写 `session-modes.json`，避免热路径同步写盘与挤占持久化名额。
- **跨会话产物只读引用**：顶层组合 DAG 完成后把非敏感 `text/json/value`（单项 ≤256KiB、单组合 ≤2MB）快照至 `plugin-console/artifacts/`；提供 `artifacts-list`（只返回元数据）与 `artifact-read`（非破坏读取、校验 sha256）路由。原有单次票据 handoff 语义完全不变。
- **共享池与统计实证修复**：`projectKey` 的 HMAC 盐持久化到 `plugin-console/project-salt`，同一台机器跨重启的项目簇身份保持一致（仍不落明文路径）；`summary().inactiveCalls` 不再把治理自身工具误计为未激活调用。
- **npm 包完整性**：`files` 加入 `"scripts"`，让文档引用的 `agent-handoff.mjs`、`suggest-group-names.mjs` 等脚本真实随包发布；评测脚本 `eval-plugin-ab.mjs` 修复推理模型 `max_tokens=400` 截断问题并新增 `--max-tokens`；新增可离线自检的成对 E2E 复现脚本 `scripts/eval-e2e-paired.mjs`。

## 0.1.1 — 2026-12-22

- Fix `engines.dsh` to `>=0.1.5-rc.2 <0.4.0-0` to match the documented supported DSH lines (0.1.5-rc.2+, 0.2.x, 0.3.x); no runtime behavior changed.

## 0.1.0 — 2026-12-22

- First standalone release of the optional Tool Governance extension for DSH Plugin Console.
- Keeps the existing governance runtime, routes, session modes, learning data and `DSH_HOME/plugin-console` storage layout.
- Registers as the official extension `plugin-console-tool-govern` through the console extensions directory.
- Split out from `@noob-stupid/dsh-plugin-console`; existing users add it once from **Feature pack → + Add / manage**.
