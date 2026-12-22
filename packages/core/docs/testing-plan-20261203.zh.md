# 测试与实验清单（2026-12-03）

> 状态：✅ 已覆盖 / 🟡 部分 / ⬜ 未做。每条都写“怎么测、看什么指标、什么时候算过”。

## A. 单元 / 集成（本地 171 套）

| # | 项 | 状态 | 方法 / 指标 |
| --- | --- | --- | --- |
| A1 | 共享池三态（shared/candidate/回收） | ✅ | `tests/test-shared-pool.mjs` ①–⑨；断言状态与 reasons |
| A2 | 项目簇纯度与阈值调参 | 🟡 | 合成 34 会话：自动聚类 2 簇、纯度 **52.9%**（`scripts/eval-replay.mjs`）；阈值 0.5 未调优 |
| A3 | observed 组与 taxonomy/custom 重叠 | ✅ | ⑥ 重叠喂共享池；缺 custom 冲突用例 |
| A4 | shared 与 hidden/pinned/activated 优先级 | 🟡 | ④ 覆盖 hidden vs shared；pinned/activated 组合未测 |
| A5 | 配置非法值（sharedTools/maxSharedTools/sharedDecayDays） | 🟡 | normalize 有 clamp；缺越界/类型错用例 |
| A6 | 大目录（500 工具）性能 p95 | ⬜ | 复用 bench 加 500 工具场景 |
| A7 | 长会话（100+ 轮）schema/内存/遥测增长 | ⬜ | 模拟 5k 事件 + 反复 refresh |
| A8 | 恶意组 JSON（原型污染、超大 members、重名） | ⬜ | normalizeCapabilityGroups / group-import 负向用例 |

## B. 真实宿主（Electron / CLI）

| # | 项 | 状态 | 方法 |
| --- | --- | --- | --- |
| B1 | 80 工具真实 host 回归 | ✅ | `test-tool-governance-host` 每版跑 |
| B2 | 官方更新器绕过 → vendored 包白屏复现 | 🟡 | 只有诊断/预览；缺“替换 core rows”实机（写入未开放） |
| B3 | 关闭治理后工具面完全恢复 | ✅ | scope/host 断言 |
| B4 | PTC/Code Mode 嵌套调用治理 | 🟡 | 只做遥测归因；可见面控制未测 |
| B5 | 子 Agent 治理 | 🟡 | reconcile 跳过 inactive；无 per-agent 状态 |

## C. 真实模型 A/B（未做，最大缺口）

| # | 项 | 状态 | 设计 |
| --- | --- | --- | --- |
| C1 | baseline vs governed 任务成功率 | ⬜ | 20–50 任务 × 2 模型 × 3 次；成功率/轮数/token/成本 |
| C2 | 共享池开/关 A/B | ⬜ | 同任务集，开/关 sharedPool |
| C3 | 观察区晋升前后 A/B | ⬜ | candidate → shared 后是否减少补搜 |
| C4 | 对照组 C（同数量随机） | ✅（检索层） | harness 已有；模型层未跑 |

## D. 数据与统计

| # | 项 | 状态 | 说明 |
| --- | --- | --- | --- |
| D1 | 真实轨迹 ≥200 条 | ⬜ | 当前 **1 条**（`scripts/trace-stats.mjs`）；不足以下结论 |
| D2 | 项目簇纯度/promotion precision | 🟡 | 合成 52.9%；真实数据未测 |
| D3 | 组配置准确率（teacher gold） | 🟡 | 20 任务 95%；样本小 |

## E. 发布与安全

| # | 项 | 状态 | 说明 |
| --- | --- | --- | --- |
| E1 | 干净 profile 安装 smoke | ⬜ | tarball 安装 + 路由 200 |
| E2 | CI 双 step 全绿 | 🟡 | 本地全量在跑；历史有 3 套环境漂移红 |
| E3 | 隐藏工具覆盖共享池 | ✅ | ④ |
| E4 | 配置损坏/回滚 | 🟡 | 有 normalize；缺损坏文件恢复用例 |

## 建议执行顺序

1. **A2/A4/A5/A8**（本地就能做，成本低）；
2. **C1/C2/C3**（需要模型预算，但这是“是否提效”的唯一凭证）；
3. **D1**（靠使用积累）+ B2（等 core-row 写入实测）；
4. E1/E2 发布前必跑。

## 已跑的合成回放（`scripts/eval-replay.mjs`）

- 34 会话 / 4 项目真值；
- 缓冲池逻辑 4/4 符合预期：`read`/`web_search` 晋升、`hw_edit_assembly`/`openviking_search` 留观察区；
- 自动聚类纯度 **52.9%**（2 簇 vs 真值 4 簇）→ **聚类还不够格用于生产晋升**，观察区保持保守是对的；下一步用路径/仓库指纹替代纯工具集。
