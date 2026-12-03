# 路由训练数据与学习路线（2026-12-03）

> 结论先说：**我们不训练模型，最多训练一个“工具路由器”**。在拿到足够多真实 episode 之前，路由继续用规则 + 统计；数据只从**本机脱敏遥测**来，默认不上传。

## 1) 先厘清：训练什么、不训练什么

| 对象 | 是否训练 | 说明 |
| --- | --- | --- |
| 模型权重 | ❌ 不训练 | 我们没有、也不该动模型本体 |
| 工具/能力组 | ⚠️ 只做“提议 + 采纳” | 现在已有 new/merge/remove 提议，不自动生效 |
| 路由排序器 | ✅ 可以训练（轻量） | 输入：任务文本 + 工具描述/能力卡；输出：该放哪些工具。可以是 learn-to-rank 或 contextual bandit |
| 命名器 | ✅ 可以调用现成模型 | 只做“给组起名”的建议，不训练 |

## 2) 数据从哪来（默认本地、脱敏）

每次任务落一条 episode（JSONL，本机 `plugin-console/` 下）：

```json
{
  "episodeId": "...",
  "taskText": "用户任务（可哈希/脱敏）",
  "catalogHash": "工具目录快照 id",
  "selected": ["工具a", "工具b"],
  "mode": "governed | baseline | random",
  "calls": [{"tool": "...", "ok": true, "round": 1}],
  "activationRounds": 0,
  "outcome": "success | failed | unknown",
  "tokens": {"prompt": 0, "completion": 0},
  "wallMs": 0
}
```

- **默认只写本机**，不联网；分享需要用户显式导出；
- 不记录工具参数和输出（沿用现有遥测红线）；
- `outcome` 不能自动判定时写 unknown，不硬猜。

## 3) 训练信号（哪些字段真的有用）

1. **成败**：任务最终成功/失败（人工或可判定验收）；
2. **补搜序列**：`search → activate → 调用` 的次数，说明第一次选漏了；
3. **采纳**：反思提议被采纳/拒绝，是最干净的“人肉标签”；
4. **A/B 分配**：baseline/governed/random 臂，用于反事实估计。

## 4) 路线（按成本从低到高）

| 阶段 | 做什么 | 需要的量 | 验收 |
| --- | --- | --- | --- |
| 0 | 现有规则 + 别名（已上线） | 0 | 覆盖率 ≥ 80%（fixture 20 任务） |
| 1 | 统计排序：成功率/共现/组凝聚度加权 | ~200 episodes | 覆盖率 +5pp，precision 不降 |
| 2 | 词法 + embedding 混合召回 | ~1k episodes | 语义近义工具召回提升，误召回 ≤5% |
| 3 | learn-to-rank（LambdaMART/小型线性） | ~5k episodes | 离线 NDCG 提升 + 线上 A/B 胜出 |
| 4 | contextual bandit（Thompson） | 持续 | 探索成本可控，成功率不降 |

## 5) 训练/评测的硬约束

- **先有基准集再谈训练**：同一批 20–50 任务、三臂（baseline / governed / random）必须可复跑；
- 每次改动都要报：覆盖率、precision、schema、额外轮数、成功率（模型跑）；
- 数据不足时**不训练**，只做规则；避免用 50 条数据“训”出一个过拟合路由器；
- 任何上传/共享必须 opt-in，并写清字段。

## 6) 当前进展（2026-12-03）

- 三臂 harness 已落地：`scripts/eval-ab.mjs`（20 任务、fixture 37 工具）；
- 首轮 fixture 结果：baseline 覆盖 100% / schema 2362B；governed 覆盖 45% / 256B / 额外 1.1 轮；random 覆盖 5% / 268B；
- 结论：**选择信号真实（governed 覆盖率是 random 的 9 倍），但单靠规则选择不够**——45% 覆盖率意味着大半任务还要 search/activate，这正是下一步要补的；
- 下一步：接真实模型跑同一任务集，得到成功率/轮数/token，再决定是否进入阶段 1。
