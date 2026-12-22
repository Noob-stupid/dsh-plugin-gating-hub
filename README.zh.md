# DSH 插件控制台（monorepo）

本仓库包含插件控制台核心，以及可从「功能包 → ＋ 添加 / 管理」按需挂载的官方工具治理扩展。

| 包 | npm / 插件名 | 作用 |
| --- | --- | --- |
| `packages/core` | `@noob-stupid/dsh-plugin-console` | 原插件控制台：框架升级安全、插件门控、运行守护、插件市场、`＋` 扩展管理。 |
| `packages/govern` | `@noob-stupid/dsh-plugin-tool-govern` | 可选扩展：按任务选择可见工具、能力协作组、显式激活及工具治理面板。 |

## 安装与按需添加

```sh
dsh plugin --profile web add @noob-stupid/dsh-plugin-console
```

在 **设置 → 插件 → 插件控制台 → 功能包** 展开工具栏，点最下方的 **＋ 添加 / 管理**，选择「工具治理」并添加。包由 DSH 原生插件管理器安装；添加后 `[tool govern]` 出现在功能包以及升级安全页中，无需另外打开第二个控制台。

可在同一处「停用 / 启用」扩展，或「移除」（需确认）卸载其依赖；治理面板里的开关只控制治理行为，不是卸载。

### 从 0.5.134 及更早的一体化版本升级

core 的 npm 包名和 `plugin-console` 挂载行不变，更新 core 后「＋ 添加 / 管理」仍在，已装的其它扩展不受影响。工具治理不在新 core 内：升级后在「功能包 → ＋ 添加 / 管理」中安装一次「工具治理」即可恢复面板；`DSH_HOME/plugin-console` 里的既有配置、会话模式、学习记录、审计和事件数据会继续使用，不会迁移或丢失。本地 `link:` 安装的开发者需把链接从仓库根改到 `packages/core`（以及按需的 `packages/govern`）。

## 第三方扩展：PR 审核收录

「＋」只展示已在仓库中收录的第三方扩展，不允许在界面里自填任意 URL、路径或安装命令。

1. 扩展作者向本仓库提 PR，在 [社区扩展目录](packages/core/community-extensions.json) 增加条目，并在本 README 的「已收录的社区扩展」表增加相同名称的一行。PR 还须提供源码仓库、发布包、兼容版本、声明的访问能力与测试说明。
2. 维护者审核并合并后才收录。发布目录不采信条目自报的「官方」；社区条目在控制台显示「社区收录 · 第三方」，首次安装要求确认。
3. 第三方扩展作为 DSH 插件在本机 Host 内运行，和宿主共用权限，没有沙箱。审核是目录准入，不代表逐行安全审计或担保。

字段、完整规则及客户端接入契约见 [社区扩展提交说明](packages/core/docs/COMMUNITY_EXTENSIONS.md)。当前社区目录为空，欢迎提交第一个符合标准的 PR。

### 已收录的社区扩展

目前暂无已审核收录的第三方扩展。

| 名称 | 作者 | 简介 | 源码仓库 | 声明的访问能力 |
| --- | --- | --- | --- | --- |

## 仓库结构

- `packages/core/lib`：核心服务端与客户端；`packages/core/tests`：核心和协议回归。
- `packages/govern/lib`：独立治理运行时、路由、工具治理客户端；`packages/govern/tests`：治理回归。
- `packages/core/extensions.json`：本仓官方子包清单；`packages/core/community-extensions.json`：审核收录的第三方清单。
- `scripts/build-index.cjs` 与 `marketplace/` 留在仓库根，保持已发布版本的静态市场索引 URL 可用。
- 旧版详细说明保留在 [核心 README](packages/core/README.zh.md) 与 [English core README](packages/core/README.md)（其中仍包含已拆分前的大量治理说明，迁移中以本页和子包文档为准）。

## 开发与测试

没有第三方 npm 依赖，根 `pnpm-lock.yaml` 由 workspace 生成。

```sh
corepack pnpm install
node packages/core/tests/run-all.mjs
node packages/govern/tests/run-all.mjs
```

发布前必须完成两包门禁、打包清单与版本检查；版本号、tag、GitHub Release 和 npm 发布由维护者确认。
