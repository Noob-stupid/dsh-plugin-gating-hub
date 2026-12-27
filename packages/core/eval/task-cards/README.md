# 任务卡与工具选择评测

## 离线验证

以下命令在源码仓库的 `packages/govern` 目录运行，任务卡和参考资料保存在相邻的 `packages/core`。参考答案自检只能说明执行链路和评分器能跑通。

```sh
node scripts/eval-task-cards.mjs --list
node scripts/eval-task-cards.mjs --reference
node scripts/eval-task-cards.mjs --task T05 --artifact <dir> --json
node scripts/eval-task-cards.mjs --all --artifact-root <dir> --json
node tests/test-task-evidence.mjs
node scripts/eval-agent-matrix.mjs
node scripts/eval-plugin-ab.mjs
node scripts/eval-plugin-ab.mjs --host
node scripts/eval-plugin-ab.mjs --catalog tools.json --tasks tasks.json
```

- T05/T09/T12 验证 JSON 或 Markdown 产物。简历用 Markdown 分页标记估算页数，未验证最终 PDF 排版。
- T15/T16/T18/T19/T20 验证仓库中的测试和文档。T15 和 `--host` 需要设置 `DSH_HOST_PACKAGE_JSON`，指向可信的 DSH 安装中能解析宿主工具模块的 package.json。缺失真实宿主时，T15 不计通过。
- 其余 12 张卡读取各自目录中的 `evidence.json` 与配套文件。外部证据由设备测试、平台导出或人工验收提供。缺证据的卡标为 blocked，整批返回非零。格式和阈值见 [判据](../../scripts/task-evidence.mjs)，字段示例见 [单元测试](../../tests/test-task-evidence.mjs)。示例中的合成数据仅用于测试评分器，不能作真实验收凭证。不要提交登录信息或隐私数据。
- 每个任务目录用编号命名。例如 T07 读取 `<dir>/T07/evidence.json`，要求固定时间戳和 20 条标签，分别验证 precision、recall、时效与通知。T10/T11 需要截图和审核或色差数据。评分器不启动外部 APK、登录、发布，也不代替视觉审核。
- 工具目录格式为 `[{ "name":"...", "description":"...", "parameters":{} }]`，任务为 `[{ "id":"...", "text":"...", "expected":["..."] }]`。默认模拟目录与宿主目录分开计算。宿主选项读取官方插件注册的真实工具说明，并保留受保护工具。真实目录若全部为核心工具，不能据此推算节省比例。

## 显式模型评测

默认离线。只有添加 `--live` 才会发起收费请求，密钥只从环境变量 `DEEPSEEK_API_KEY` 读取。请先确认预算。

1. `node scripts/eval-plugin-ab.mjs --models modelA,modelB --live` 对每个模型执行全量与筛选两组各三轮，区分第一轮命中和补搜成功，报告三轮实际成功率范围。外部任务和工具说明还须显式传入 `--share-catalog`。工具选择不会执行目标工具。
2. 设置 `EVAL_MODELS` 为逗号分隔的模型列表，再运行 `node scripts/eval-agent-matrix.mjs --live`。每个模型、每组、每张卡重复三次。可选 `EVAL_PRICES_PER_MILLION` 为按模型名索引的 JSON，值为 `{"input":数字,"output":数字}`，同一币种每百万 token 单价。没有价格时成本为 null。该脚本仅支持仓库公开的三张参考任务，使用固定资料工具和受限保存工具，不执行模型生成的命令。
3. 两类报告使用时间戳单独保存。每项成功以评分或命中结果为准，不能将模拟通过率视作生产成功率。重复运行同一输入不等同于新增独立样本。
