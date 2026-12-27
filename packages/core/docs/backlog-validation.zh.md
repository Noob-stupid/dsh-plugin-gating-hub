# 六项待办的开发与验收记录

对应[计划书第 5 节](backlog-status-20261227.zh.md#5-剩余待办计划书2026-12-27-维护者确认版--共-6-项)，源码基线 `e1a9bec`。本文记录开发分支的实现和验证范围。已取消的付费重跑不在本轮范围内。

| 计划 | 已完成的工作 | 验收边界 |
| --- | --- | --- |
| 1 面板重构（未采用） | **维护者决定保留原版面板 UI**：本分支不合入 5 分区重构，`govern/lib/client.js`、对应 UI 测试与 README 描述已恢复为 main 原版 | 原版 UI 不变；如后续要重做面板再另开 PR |
| 2 模型命名抽检 | [20 组候选](../../govern/eval/naming-review/candidates.json)与[本地评审表](routing-lab.zh.md#离线命名抽检)，支持撤销、导出和计分 | Codex 提供的代表性示例，人工已评 0 组。配置模型的质量仍未证实，保留草稿和手动采纳 |
| 3 子任务 | 服务端：自动规划采用父链与当前会话中更严格的权限，异常父链仅预览；状态接口给出 `agents[].parentSessionId`。面板侧「查看后代只读 UI」随原版 UI 保留，未合入 | 官方 subagent 工具和 Cordis 作用域配合确定性测试提供方完成一次子任务调用，核对专属工具、无法保证硬上限的提示和释放。没有启动在线模型 |
| 4a 本地路由 | [离线 TF-IDF 与倒数排名融合](routing-lab.zh.md#可复现的本地向量对照)。固定集和改写集融合覆盖 20/20 和 12/13 | 限额历史子集规则 6/13、纯向量 9/13、融合 5/13。融合退化，未接入线上，未训练生产 LTR |
| 4b 产物交接 | [导出、预览、绑定会话确认、单次引用](local-handoff.zh.md#跨机器交接公开产物)。仅限明确声明为公开的明文产物 | 通过两套独立临时目录与 CLI 验证。实际跨机传递由用户自行选择可信渠道。校验值无法证明来源身份 |
| 5 宿主工具体积 | [隔离宿主实验](core-alignment.zh.md#隔离宿主的参数体积实验)保留全部 19 个原生工具，并验证按需找回插件工具 | 相对同一原始全量，参数字节降幅由 40.8% 至 53.6%。精简版相对自身全量降幅 46.8%。只测了隔离副本，未验证参数填写质量和 70% 目标，未开放热写 |
| 6 第三方扩展 | [收录模板和只读自检](COMMUNITY_EXTENSIONS.md)，检查目录、安装态与卸载残留。CI 逐项核对来源，允许合法的首个条目 | 当前目录无真实第三方申请。未代替作者提交、维护者审核或合并 |

## 复测

从源码仓库根目录运行。Node.js 24.19.0，Windows。治理宿主测试、完整参考任务和宿主体积实验需将 `DSH_HOST_PACKAGE_JSON` 指向本机可信的 DSH 安装清单。无宿主时可用 `--reference-offline` 代替 `--reference`，T15 将明确跳过。

```sh
node packages/govern/tests/run-all.mjs
node packages/govern/scripts/eval-task-cards.mjs --reference
node packages/govern/scripts/eval-agent-matrix.mjs
node packages/govern/scripts/eval-e2e-paired.mjs --selfcheck
node packages/govern/scripts/eval-local-rerank.mjs
node packages/govern/scripts/eval-host-budget.mjs
node packages/govern/scripts/review-group-names.mjs --out review.html
node packages/core/scripts/check-community.mjs
node packages/core/tests/test-console-extensions.mjs
node packages/core/tests/test-ci-coverage.mjs
```

本地治理包 28 套通过。核心包验证了目录、架构、CI 覆盖、兼容门控、路由、框架升级、自更新、服务端和兼容提示 9 套。CI 覆盖检查只核对工作流是否引用测试，不代表本机运行了全部核心测试。按 `DSH_TEST_SKIP_NETWORK=1` 跳过联网搜索。任务卡参考自检 8/8，双组离线产物判分 6/6，黄金解、空目录和伪造结果三组各 20/20。其余 12 张任务卡仍需外部证据。
