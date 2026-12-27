# 本地路由实验与协作组建议

这些脚本用于离线实验，未接管生产工具可见性。真实任务成功与否仍需用户或独立验收程序确认。

## 采集和审核

- `node scripts/trace-stats.mjs` 统计本机最近四份轮转日志。新任务的工具调用以随机编号关联，不写任务文本、目录、工具参数或输出。重复同一条指令且未收到新消息事件时可能归到同一编号。
- `node scripts/trace-stats.mjs --review` 输出本地复核清单。保存在项目外的私有目录，人工填写脱敏的 text、项目代号 project 和 outcome。只有 baseline、success 且人工确认的必要工具才适合作 teacher 数据。初始 gold 仅列成功调用，需剔除试错、重复和非必要工具。
- 运行 `node scripts/routing-lab.mjs` 回放仓库的固定 teacher 样本。传入本地 JSON 路径时，以 train 和 test 数组分别提供训练集和留出项目。两边均包含 id、project、text、gold（工具名数组）。可提供 schemas 与 protectedTools 覆盖样例目录，二者应和实际采样环境匹配。
- 200 条合格数据后计算词与工具的条件频率。达到 1,000 条且提供 vectors 后，混合比较本地预计算向量的余弦相似度。vectors.queries 按测试任务 ID 索引，vectors.tools 按工具名索引。嵌入模型和维度须相同。不自动联网生成向量，不进入生产排序，不宣称已经完成 LTR。
- 指标为首次完整覆盖数和精确率。请按项目划分数据，勿将合成测试样本混入真实训练数据。

## 模型建议命名

输入是协作组数组，每个元素含 id 与 members。成员为工具名或带 name、description 的对象。

1. `node scripts/suggest-group-names.mjs --input groups.json` 只在本地查看将要处理的成员。移除机密名称及说明。
2. 经确认后追加 `--live --share-catalog`，以环境变量 DEEPSEEK_API_KEY 调用模型。每组调用一次，按服务商计费。模型只接收成员名和截断的描述，结果不会写入插件配置。
3. 独立抽检建议并将 accepted 填为 true 或 false。运行 `node scripts/suggest-group-names.mjs --review reviews.json` 核对至少 20 组、认可率不低于 80% 的目标。由用户在面板手动改名，不自动采纳。

## 可复现的本地向量对照

以下命令从源码仓库的 `packages/govern` 运行。实验脚本读取相邻的 core 评测记录，不接入在线策略，不需要密钥。

- `node scripts/eval-local-rerank.mjs` 对照现有规则、稀疏 TF-IDF 向量余弦、两者的倒数排名融合。加 `--details` 查看每题可见名单。向量仅取工具名称、描述和既有别名，以中文双字和英文单词为特征，不用任务答案建索引。规则输出按目录顺序返回，实验用逐级增加名额的方式还原优先次序。
- 固定 20 题在每题最多 8 个额外名额下，三种方法分别覆盖 20、12、20 题。改写 13 题分别覆盖 12、1、12 题。工具名及英文描述难以直接匹配中文改写。
- 对历史 v4-pro 报告中治理组有成功记录的 13 个不同题号，使用原题说明与工具目录，把域工具名额压到 3 个，分别覆盖 6、9、5 题。样本来自既有模拟域评测，压测预算不同于原模型运行。这里只检查工具可见性，没有重跑模型。融合出现退化，不能据此启用线上排序或声称已训练 LTR。
- `node scripts/routing-lab.mjs` 默认读取 core 中留存的教师标注。原有 200 / 1000 条真实训练样本门槛保持不变。

## 离线命名抽检

`node scripts/review-group-names.mjs --out review.html` 生成一份可离线打开的评审表。内置的 20 组由 Codex 根据仓库工具目录与真实遥测中出现的工具名拟定，均为待评的代表性候选。它们不代表面板当前配置的模型已通过验收。也可以用 `--input candidates.json` 传入待评数据，每行包含 id、members、suggestion 与值为 null 的 accepted。只使用可以公开给评审者的工具名。

导出后用 `node scripts/suggest-group-names.mjs --review reviews.json` 统计。页面不自动保存或上传。至少 20 个独立分组完成人工判断、认可率至少 80% 才达到抽检门槛。不要把程序自检填入的结果当成人工评价。
