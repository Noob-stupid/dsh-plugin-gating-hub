# 来源与口径

- 收到时间：2026-12-13（同事通过微信发来 `DSH工具选择实验复现包(1).zip`）。
- 上游实验版本：`ace3b2bfd076aa9851fafe34f95e50bcb3364c70`（本仓库 v0.5.127 之前）。
- 原包 README：同目录 `README.md`（逐字保留）。
- 原包的输入与参考结果保持历史原样。本仓补充这份来源说明、隔离回归 worker 以及 `tests/test-routing-repro.mjs` 断言。

## 0.5.131 注记

`tests/test-routing-repro.mjs` 会设置 `PLUGIN_CONSOLE_STICKY_SELECTION=0`：0.5.131 起默认开启「工具集稳定模式」，本复现包测的是逐任务选型策略，必须关闭粘住选择才能与旧基准对比。默认策略和手动共享对照各用一个子进程和独立的临时 `DSH_HOME`。

## 用法

```sh
# 历史版本逐项对照（要求当前工作树仍是原策略；策略改动后会主动拒绝）
node eval/routing-repro/run.mjs --verify

# 只看当前工作树的策略（不依赖历史源码字符串，遵循当前稳定模式开关）
node eval/routing-repro/run.mjs --baseline

# 默认策略与手动共享对照的逐任务精确回归
node tests/test-routing-repro.mjs
```

## 2026-12-13 历史结果（当时 0.5.128 未发布）

按复现包的批评做了两处**不牺牲显式请求**的调整：

1. `activatedTools`（显式激活）先占位，任务匹配在 `recentTools` 之前保留最多 4 个名额；
2. `recentTools` 只取最近 2 个（复现包 `recent2` 对照组的结论）。

复跑结果（`--baseline`）：

```text
baseline original 13/13 paraphrase 7/13 requested 0/3/6/9 8/8 7/8 5/8 3/8 recent only 7/8
  hardware available immediately after each request: 3/3 6/6 9/9
  deferred on hardware re-request / memory request: [ [], [ 'mcp__openviking__find' ] ]
```

历史结论：显式激活保住 9/9，仅近期记录覆盖 3/8 → 7/8。9 档的 **3/8 是覆盖，不是剩 3 槽**：12 槽里有 3 个治理工具，9 个显式请求中有 1 个是当时免扣的 `hw_run_simulation`，实际剩 `12 - 3 - 8 = 1` 槽。该槽让 `mem-read`、`peer-msg`、`peer-status` 命中；反向记忆请求接受 `mcp__openviking__search`、延后 `mcp__openviking__find`。这些是工具可见性结果，不代表生产力。

## 共享池收紧后的回归口径

- **默认策略**（该夹具无手动配置或足够遥测）：共享池为空；改写「让电路模拟运行五秒」由任务意图匹配，不依赖共享；原句 13/13、改写 7/13、仅近期 7/8。9 个显式硬件工具仍全部可见，但 `3 + 9 = 12`，没有剩余槽，9 档覆盖 0/8，反向记忆请求的 `search` 与 `find` 都延后。
- **手动共享对照**：仅在隔离 worker 里显式共享 `hw_run_simulation`，保留历史 9/9 激活、9 档 3/8 覆盖和只延后 `find` 的精确断言。不为通过旧回归恢复按组/域自动常驻，也不提高默认上限。