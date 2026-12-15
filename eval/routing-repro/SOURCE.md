# 来源与口径

- 收到时间：2026-12-13（同事通过微信发来 `DSH工具选择实验复现包(1).zip`）。
- 上游实验版本：`ace3b2bfd076aa9851fafe34f95e50bcb3364c70`（本仓库 v0.5.127 之前）。
- 原包 README：同目录 `README.md`（逐字保留）。
- 本目录只加了两样：这份来源说明 + `tests/test-routing-repro.mjs` 回归。

## 0.5.131 注记

`tests/test-routing-repro.mjs` 运行 `--worker baseline` 时会设置 `PLUGIN_CONSOLE_STICKY_SELECTION=0`：0.5.131 起默认开启「工具集稳定模式」，本复现包测的是逐任务选型策略，必须关闭粘住选择才能与旧基准对比。

## 用法

```sh
# 历史版本逐项对照（要求当前工作树仍是原策略；策略改动后会主动拒绝）
node eval/routing-repro/run.mjs --verify

# 只看当前工作树的策略（推荐；不依赖历史源码字符串）
node eval/routing-repro/run.mjs --baseline
```

## 2026-12-13 当前实现（0.5.128 未发布）

按复现包的批评做了两处**不牺牲显式请求**的调整：

1. `activatedTools`（显式激活）先占位，任务匹配在 `recentTools` 之前保留最多 4 个名额；
2. `recentTools` 只取最近 2 个（复现包 `recent2` 对照组的结论）。

复跑结果（`--baseline`）：

```text
baseline original 13/13 paraphrase 7/13 requested 0/3/6/9 8/8 7/8 5/8 3/8 recent only 7/8
  hardware available immediately after each request: 3/3 6/6 9/9
  deferred on hardware re-request / memory request: [ [], [ 'mcp__openviking__find' ] ]
```

结论：显式激活 9/9 保住、仅近期记录覆盖 3/8 → 7/8；9 个显式激活 + 12 上限只剩 3 个名额，所以 9 档覆盖仍 3/8（这是容量事实，不是排序 bug）。`mcp__openviking__find` 的 deferred 如实保留，不再声称“生产力提升”。