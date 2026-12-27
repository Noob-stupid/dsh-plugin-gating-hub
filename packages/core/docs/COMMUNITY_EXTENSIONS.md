# 社区扩展提交说明（扩展协议 v1）

复制[社区扩展 PR 模板](../../../.github/PULL_REQUEST_TEMPLATE/community-extension.md)，按模板在仓库根目录运行 `node packages/core/scripts/check-community.mjs`。CI 自动检查目录、名称冲突、权限声明与精确版本。若指定 tarball，自检接受文件名为 `<包短名>-<版本>.tgz` 的固定 HTTPS 地址。审核人仍需核对来源与文件完整性。

在隔离 profile 中分别用 `--id word-count --dsh 0.3.0 --installed ./review-profile` 和卸载后的 `--id word-count --dsh 0.3.0 --removed ./review-profile` 复查。换成实际 ID、宿主版本和目录。安装态要求包中提供 `license`、DSH 兼容范围（`dsh.engines.framework`、`dsh.compat.framework` 或 `engines.dsh`）、扩展声明、补丁和客户端入口。卸载态检查直接依赖、包目录、补丁和锁文件中的包名，名称相似的依赖可能需人工甄别。脚本不运行扩展代码，不能证明没有进程、缓存或业务数据残留。

第三方扩展先向本仓库提交 PR，维护者审核并合并后才出现在控制台「功能包 → ＋ 添加 / 管理」里。运行时只读取仓库内的 `community-extensions.json` 和本仓 `extensions.json`；不读取作者仓库里的动态清单，也不允许用户在界面里自填下载地址或安装命令。

## 一次提交只包含一份扩展的资料

在 `packages/core/community-extensions.json` 的 `entries` 里增加一项，并在根 `README.zh.md` 与 `README.md` 的「已收录的社区扩展 / Listed community extensions」表增加对应行。不要改本仓核心、其它扩展的条目或包管理文件。

```json
{
  "id": "word-count",
  "name": "@alice/dsh-plugin-word-count",
  "version": "1.0.0",
  "api": 1,
  "title": { "zh": "字数统计", "en": "Word count" },
  "description": { "zh": "统计选中文本的字数。", "en": "Counts words in selected text." },
  "author": "Alice",
  "repo": "https://github.com/alice/dsh-plugin-word-count",
  "spec": "@alice/dsh-plugin-word-count@1.0.0",
  "permissions": ["显示自己的统计面板", "发送文字到统计服务"]
}
```

- `id` 小写字母开头，仅含小写字母、数字、`-`；不能叫 `core`，也不能与内置或其它扩展重名。运行时给它分配 `community:<id>` 以避免冒充本仓条目。
- `name` 是 npm 包名，`version` 是 SemVer，`api` 当前只收 `1`；`title`、`description` 必须同时有中英文。
- `author` 和公开的 `https://` `repo` 必填。安装首选精确版本 `name@version`；确需 tarball 时在 `spec` 写明固定地址，仍会校验实际包装出的包名和版本。
- `permissions` 是给用户看的声明文字，不是可强制执行的能力白名单。DSH bundle 运行在本机 Host 的进程和用户权限中；这份目录没有沙箱。

## 可安装的包要满足什么

它是一个正常的 DSH bundle：`package.json` 声明 `dsh.bundle.patch`，有客户端 `dsh.client` 与 `exports["./client"]`，并声明控制台扩展 id 与扩展 API：

```json
{
  "name": "@alice/dsh-plugin-word-count",
  "version": "1.0.0",
  "type": "module",
  "consoleExtension": { "id": "word-count", "api": 1 },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "immediately": true }
  },
  "exports": { ".": "./index.js", "./client": "./client.js" }
}
```

`consoleExtension.id` 必须与目录条目的 `id` 一致，`api` 为 `1`。客户端导出通过全局模块加载器声明一个工厂；生命周期由宿主管理：

```js
// 只是说明控制台预览挂载面，不能代替可运行包。完整可运行示例：tests/fixtures/community-widget。
const key = Symbol.for("dsh.console.extensions.v1");
function apply(ctx) {
  ctx.effect(() => {
    const panels = window[key] ??= new Map();
    const descriptor = { id: "word-count", Toolbar, Inline };
    panels.set(descriptor.id, descriptor);
    window.dispatchEvent(new CustomEvent("pc-console-extensions-change"));
    return () => {
      if (panels.get(descriptor.id) === descriptor) {
        panels.delete(descriptor.id);
        window.dispatchEvent(new CustomEvent("pc-console-extensions-change"));
      }
    };
  });
}
```

- `Toolbar(props)` 在功能包展开时渲染；`Inline(props)` 在升级安全页挂载。两者都会收到 `t, styles, call, copyToClipboard, useSessions`；`Inline` 额外收到 `open, toggle, onMarketJump`。`props.styles` 是核心的共享样式映射，别依赖私有文件路径。
- 风格沿用 DSH token；自行注册的 CSS、事件、监听、路由、定时器和 DOM 必须在对应 `ctx.effect` 的清理函数中释放。
- `dsh.console.extensions.v1`、`pc-console-extensions-change` 和 `consoleExtension.api: 1` 是当前预览的接入契约，不是冻结的公共标准；正式合入前可能调整。
- 控制台按清单决定来源标签：`extensions.json` 是本仓库；`community-extensions.json` 一律显示「社区收录 · 第三方」，条目自报的 `official`/`trust` 字段不会被采信。首次安装第三方扩展会再次提示并需要确认。

## 审核与合入

1. 作者提 PR，维护者确认作者身份、公开仓库、许可证、固定版本、DSH 兼容范围和安装说明。
2. 检查它确实是可卸载的扩展，卸载后不留路由、监听或界面残留；审核截图/演示不虚构权限与能力。
3. 用一次性隔离 DSH 环境验收安装、停用、启用、移除；不能用对真实用户目录的写操作当作验收。
4. 合入后目录才有该条目。下架或发现严重问题时应能通过后续 PR 移除条目。审核是目录把关，不等于代码已被逐行审计或安全担保。

当前 `community-extensions.json` 为空，等第一份经过维护者审核的 PR。
