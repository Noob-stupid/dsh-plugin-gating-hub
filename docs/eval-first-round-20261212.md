# 第一轮真实任务评测（2026-12-12）

> 本轮只回答两个问题：**判据能不能被真实模型跑出来**，以及**治理在插件域选择上是否省 token**。样本小、任务合成、工具为 mock，不用于宣称“智力提升”。

## 1. Agent E2E：5 张卡中的 3 张可执行卡

执行器：`scripts/eval-agent-tasks.mjs`（temp workspace + DeepSeek tool loop，max 10 步）。
每张卡跑 3 次，判据来自 `scripts/eval-task-cards.mjs`。

| 卡 | 任务 | 通过 | 平均步数 | 平均 prompt tokens |
| --- | --- | --- | --- | --- |
| T05 | Goofish fixture → output.json | 3/3 | 3.67 | 5,364 |
| T09 | 生成一份可投递的 resume.md | 3/3 | 3.00 | 2,601 |
| T12 | 3 个岗位 → greeting.json | 3/3 | 5.33 | 5,523 |
| **合计** | 3 张 | **9/9** | **4.00** | **4,496** |

说明：

- 这 3 张卡主要使用 `pwsh/read/write` 等**核心工具**，治理不会隐藏它们，因此没有做“baseline vs governed”的伪对比；
- T18/T19 是测试型任务，由 `eval-task-cards.mjs --reference` 直接跑，5/5 通过；
- 判据曾发现一个真实问题：模型用 PowerShell 写出的 JSON 带 BOM，grader 已修复（`readJson` 去 BOM），修复后 T12 3/3。

## 2. 插件域工具选择 A/B

执行器：`scripts/eval-plugin-ab.mjs`（20 个 mock 工具，10 个插件域任务，baseline 全量 vs governed 能力组，各 3 次）。

| 臂 | 成功率 | 平均轮数 | 平均 prompt tokens |
| --- | --- | --- | --- |
| baseline | 100% | 1.00 | 374 |
| governed | **90%** | 1.10 | **194（−48.1%）** |

任务：

- P01 接线检查、P02 记忆检索、P03 插件管理、P04 PIR 遮挡、P05 仿真、P06 保存项目、P07 写入记忆、P08 对端工作、P09 Blender 无头执行、P10 任务看板创建。

**失败项：P10（governed 3/3 失败）**。模型第二轮只选 `read/write`，没有选中 `task_board_create`；这是真实的能力缺口（中文任务文本没有分词、搜索候选没有命中），不是评测脚本崩溃。

## 3. 能得出什么结论

**可以写：**

- 5 张卡的判据可执行，真实模型能产出通过判据的 artifact（9/9）；
- 在插件域选择任务上，治理把平均 prompt tokens 从 374 降到 194（−48.1%），但成功率从 100% 降到 90%（P10 一个任务 3/3 失败），轮数从 1.00 升到 1.10。**省 token 有代价，不能宣称无回退**。

**不能写：**

- 不能说“智力提升”：没有 baseline/governed 的完整 Agent E2E 对照，任务只有 10 个；
- 不能把 −48.1% 当成真实插件生态的降幅：catalog 是 mock，工具描述也是手写的；
- 不能忽略 P10 的失败：中文任务到 tool 的检索/分词是当前真实短板，需要补别名或 CJK 分词；
- 不能忽略“核心工具任务不受治理影响”这一事实：真正的收益在插件域选择，不在核心开发任务。

## 4. 产物

- [scripts/eval-agent-tasks.mjs](../scripts/eval-agent-tasks.mjs)
- [scripts/eval-task-cards.mjs](../scripts/eval-task-cards.mjs)
- [scripts/eval-plugin-ab.mjs](../scripts/eval-plugin-ab.mjs)
- [docs/agent-task-run-20261212.json](agent-task-run-20261212.json)
- [docs/plugin-selection-ab-20261212.json](plugin-selection-ab-20261212.json)
- [docs/task-cards-20261212.zh.md](task-cards-20261212.zh.md)

## 5. 下一步

1. 修 P10 类问题：中文任务分词/别名 + 搜索候选覆盖 task_board_create，再跑一次；
2. 把插件域选择 A/B 换成真实插件目录，扩到 20 个任务；
3. 给 T05/T09/T12 加 governed 臂（但需先有插件工具参与，否则预期无差异）；
4. 扩到 20 张任务卡，再谈统计置信度。
