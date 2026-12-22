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
