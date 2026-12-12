# 任务卡 harness 首次自检（2026-12-12）

## 做了什么

- 从 20 张卡中选 5 张低成本、判据硬的卡：T05、T09、T12、T18、T19；
- 建立固定 fixture：Goofish 12 条、简历参考稿、3 个岗位 JD；
- 新增 `scripts/eval-task-cards.mjs`：按任务卡执行判据，支持单卡/全量/参考产物；
- 用参考产物跑 `--reference`：**5/5 PASS**；
- 负控：空输出、缺章节、1 条招呼 → 3/3 按预期 FAIL。

## 后续已补（2026-12-12）

- 已接最小 Agent runner（`scripts/eval-agent-tasks.mjs`），T05/T09/T12 各跑 3 次：**9/9 通过**；
- 另做了插件域**工具选择** A/B（`scripts/eval-plugin-ab.mjs`，10 个任务）：baseline 374 → governed 194 prompt tokens（−48.1%），但成功率 100% → 90%（P10 任务看板 3/3 失败），轮数 1.00 → 1.10；
- 完整结果见 [eval-first-round-20261212.md](eval-first-round-20261212.md)。

## 仍然没做

- T05/T09/T12 没有 governed 臂：它们是核心工具任务，治理不会隐藏这些工具，跑了也只是伪对比；
- 插件域 A/B 仍是 mock catalog / 3 个任务，不能当真实生态降幅；
- 20 张卡还没有全量执行。
