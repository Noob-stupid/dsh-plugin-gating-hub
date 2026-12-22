# 贡献指南 / Contributing

欢迎提 Issue 和 PR。本仓库是 pnpm workspace：

- `packages/core`：`@noob-stupid/dsh-plugin-console`，框架升级安全、插件门控、运行守护和市场。
- `packages/govern`：`@noob-stupid/dsh-plugin-tool-govern`，按需安装的工具治理扩展。
- 核心不能 import 治理包；两个包通过 `dsh.console.extensions.v1` 描述符和 `/plugin-console/extensions` 协作。

## 提 Issue

请写清 DSH 版本、核心与（若已装）治理版本、最小复现步骤、预期/实际结果；先脱敏密钥与日志。

## 开发与测试

```powershell
corepack pnpm install --offline
node packages/core/tests/run-all.mjs
node packages/govern/tests/run-all.mjs
```

改动所在包的 `CHANGELOG.md` 仍未拆分时，对核心变更先写根 README/PR 说明；发布由维护者确认，贡献者不要打 tag、发布 npm 或改别人的条目。

## 提交社区扩展收录 PR

只改本仓的收录资料，不修改控制台核心：

1. 在 `packages/core/community-extensions.json` 的 `entries` 增加一条；
2. 在根 `README.zh.md` 与 `README.md` 的「已收录的社区扩展 / Listed community extensions」表各加一行；
3. 附上公开源码仓库、许可证、精确版本、DSH 兼容版本、声明的权限与隔离环境验证记录。

字段与客户端接入契约见 [packages/core/docs/COMMUNITY_EXTENSIONS.md](packages/core/docs/COMMUNITY_EXTENSIONS.md)。收录代表通过目录准入，不是安全担保；第三方代码和 DSH 宿主同进程、同用户权限运行。

## 发布（仅维护者）

必须由用户明确确认。发布前完成双包门禁与打包检查；版本、tag、GitHub Release 和 npm 发布均不在普通 PR 范围内。
