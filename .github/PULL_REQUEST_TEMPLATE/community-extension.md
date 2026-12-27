## 社区扩展收录申请

- 扩展 ID、npm 包名与精确版本
- 作者、公开源码及对应提交、许可证
- DSH 兼容范围、实测 DSH 版本、平台
- 用到的文件、网络、子进程与其他权限
- 发送哪些数据、发往哪里、何时征求同意
- 停用方式、卸载后的数据保留与清理办法

## 复核记录

- [ ] 仅更新社区目录和中英文 README 表格，未更改其他条目
- [ ] 在隔离环境审阅安装脚本、入口文件与发布内容，记录 tarball 完整性值
- [ ] 首次安装取消后未安装，确认后安装成功，面板可打开且核心仍可用
- [ ] 停用、启用、卸载和重启均已验证，记录剩余数据及原因
- [ ] 附上以下三次命令的输出，已删除本机路径、账号和凭据

在仓库根目录运行，替换示例 ID、版本与隔离环境目录。第二条在安装后运行，第三条在同一环境卸载后运行。

```sh
node packages/core/scripts/check-community.mjs
node packages/core/scripts/check-community.mjs --id word-count --dsh 0.3.0 --installed ./review-profile
node packages/core/scripts/check-community.mjs --id word-count --dsh 0.3.0 --removed ./review-profile
```

脚本只读。目录收录仍需维护者复核，应用本身与宿主拥有相同的用户权限。
