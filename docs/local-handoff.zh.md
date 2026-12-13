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
