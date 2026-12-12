# 任务卡判据 harness（v0）

这是 20 张任务卡里先落地的 5 张（T05/T09/T12/T18/T19）的**最小可执行判据**，不是完整 Agent E2E runner。

## 用法

```bash
node scripts/eval-task-cards.mjs --list
node scripts/eval-task-cards.mjs --reference          # 用参考产物自检判据
node scripts/eval-task-cards.mjs --task T05 --artifact <dir>
node scripts/eval-task-cards.mjs --all --artifact-root <dir>
```

产物约定：

- T05：`<dir>/output.json`，数组，至少 10 条，字段 id/title/price/location；
- T09：`<dir>/resume.md`，含教育/技能/项目/联系方式，页数代理 ≤2；
- T12：`<dir>/greeting.json`，3 条招呼，每条含对应 JD 关键词、8–120 字、不含联系方式；
- T18：直接跑 `tests/test-tool-governance.mjs`，要求会话选择断言通过；
- T19：直接跑 `tests/test-self-update-guard.mjs`，要求 ⑰c 与 ALL PASS。

## 已验证

`--reference` 5/5 通过；三个负控（空数组、缺章节、1 条招呼）均按预期失败。

## 执行器

- `scripts/eval-agent-tasks.mjs`：temp workspace + DeepSeek tool loop，跑 T05/T09/T12；
- `scripts/eval-plugin-ab.mjs`：插件域工具选择 A/B（mock catalog）；
- 结果见 `docs/eval-first-round-20261212.md`。

## 仍要注意

- T05/T09/T12 是核心工具任务，治理不会隐藏 pwsh/read/write，所以没有 governor 臂；它们只验证“判据可执行”；
- 插件域 A/B 仍是 3 个 mock 任务，不能当真实生态结论。
