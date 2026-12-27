# 本地单次产物交接

只在同一个操作系统用户、同一个 DSH_HOME 内使用。接收方自行读取文件，不会向其他人发消息或将内容加入模型上下文。会话编号用于防止串件，不能隔离同一系统账号下有读盘权限的程序。

默认关闭。只为非敏感数据预约，例如已公开的统计结果。文件以明文 JSON 保存，接收命令会把内容打印到当前终端。不要选择密钥、个人资料、私人会话或保密文档。请注意终端日志和备份软件。

1. 在控制台所在的插件目录，填写真实的来源会话、目标会话、组合工具、步骤和字段。每个来源会话与组合工具同时只能有一份预约。

```sh
node scripts/agent-handoff.mjs arm --from sessionA --to sessionB --composite plugin_console_report --step collect --field summary --confirmed
```

2. 保存返回的 ticket。15 分钟内由来源会话正常运行已配置的组合工具。仅成功且未取消的顶层 DAG 可交接，字段须为步骤定义的 text、json 或 value。拒绝 result、content、标记为敏感的值及超过 256 KiB 的封装。失败不会让已执行的工具重复运行，错误显示在治理状态 lastError。
3. 在接收会话的终端运行以下命令。首次成功读取即删除交接文件。接收期限为 24 小时，过期文件在尝试读取时删除，未读文件不会定时清除。

```sh
node scripts/agent-handoff.mjs receive --to sessionB --ticket <ticket>
```

取消预约或清除未接收文件：

```sh
node scripts/agent-handoff.mjs cancel --from sessionA --composite plugin_console_report --ticket <ticket>
```

目录为 DSH_HOME/plugin-console/handoffs。若手动切换了 DSH_HOME，请在两个会话中确认它们指向同一个可信目录。

## 跨机器交接公开产物

在两端的 `packages/govern` 目录运行。导出包是明文，包含来源会话、组合、步骤、字段、用途、时间、内容和两层 SHA-256 校验值。校验只验证内容一致性，无法证明发送者身份。仅处理已审阅、适合公开且允许交给目标模型的数据。标记为敏感的字段会被拒绝，脚本无法自动辨认所有机密。

发送方先在自己的可信 DSH_HOME 获取快照编号，确认来源和内容后导出。文件不能已存在，整个包上限 32 KiB，不延长原快照的有效期。

```sh
node scripts/transfer-artifact.mjs list
node scripts/transfer-artifact.mjs export --id SNAPSHOT_ID --purpose "复核测试结论" --sensitivity public --file report.json
```

通过双方认可的方式手动传递文件，并单独核对 checksum。接收方使用目标会话所在的 DSH_HOME，将下方 SESSION_ID 换成完整会话编号。

```sh
node scripts/transfer-artifact.mjs preview --file report.json --to SESSION_ID
node scripts/transfer-artifact.mjs stage --file report.json --to SESSION_ID --confirm PREVIEW_CONFIRM
```

1. 预览展示全部内容和目标会话。逐项审阅来源与内容，确认不会向模型泄露信息，再将输出的 confirm 值替换到第二条命令中。更换目标、用途或内容须重新预览。
2. 暂存命令生成新的单次引用。只有将返回的完整 `message` 作为单独一条用户消息发到指定的已开启治理的会话，才在下一次进入模型步骤时附加一份标记为不可信的参考资料。收到文件、预览、暂存都不会自动注入或启动模型。发送消息可能触发宿主的正常模型计费。
3. 引用最长有效 15 分钟，消费后删除。临时文件位于 `DSH_HOME/plugin-console/transfer-inbox`，过期文件在后续暂存时清理。过期、篡改、会话不符或重复引用均不附加内容。已送达的资料仍可能留在模型上下文或宿主历史中。原快照与手动传递的文件需要各自管理。
