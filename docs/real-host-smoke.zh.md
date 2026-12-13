# 真实宿主工具治理冒烟（只读）

`tests/test-tool-governance*.mjs` 全部跑在假 ctx / 0.3 伪宿主上：它们能证明“判定逻辑对不对”，但证明不了“真正在跑的 DSH 里，工具治理服务真的起来了、接口真的回得来”。本脚本补的就是这一层：只对运行中的宿主发两个 GET，读工具治理状态与插件控制台状态。

## 边界

- 只读：只请求 `GET /plugin-console/tool-governance/state` 与 `GET /plugin-console/state`；不发 POST、不写配置、不启停插件、不改 profile。
- 不碰凭据：不读取、不回显令牌或 Cookie 的值；只把环境变量 / 命令行参数原样放进请求头。
- 不装绿：鉴权失败（HTTP 401/403）打印 `SKIP`、退出码 0；断言不成立或连不上打印 `FAIL`、退出码 1。

## 前提

- 有一个正在运行的 DSH Web 宿主（桌面端或 `dsh web` 均适用）。
- 知道它的 HTTP 地址；默认按 `http://127.0.0.1:51152` 访问。
- DSH 0.3 的 Web 端口默认要求连接凭据；不带凭据时脚本会如实报 `SKIP`。

## 连接凭据

连接令牌由宿主提供，也可以从浏览器里已连接的页面复制。按拿到的凭据形态选一种传入：

| 凭据形态 | 传入方式 | 实际发送的请求头 |
|---|---|---|
| Bearer 令牌 | `PLUGIN_CONSOLE_TOKEN` 或 `--token=` | `Authorization: Bearer <令牌>` |
| Cookie 头（DSH 0.3 宿主 Web 鉴权用这种） | `PLUGIN_CONSOLE_COOKIE` 或 `--cookie=` | `Cookie: <原样>` |

凭据值只放本机环境变量或命令行参数，不要写进仓库、日志或工单。

## 运行

默认地址、不带凭据：

```sh
node scripts/real-host-governance-smoke.mjs
```

指定地址 + Bearer 令牌：

```sh
PLUGIN_CONSOLE_URL=http://127.0.0.1:3080 PLUGIN_CONSOLE_TOKEN=... node scripts/real-host-governance-smoke.mjs
```

按会话取治理状态（拼到 `?sessionId=`）：

```sh
node scripts/real-host-governance-smoke.mjs --session=<会话 id>
```

| 名称 | 命令行 | 默认 | 说明 |
|---|---|---|---|
| `PLUGIN_CONSOLE_URL` | — | `http://127.0.0.1:51152` | 宿主地址（脚本在其后拼 `/plugin-console/...`） |
| `PLUGIN_CONSOLE_TOKEN` | `--token=` | 空 | Bearer 令牌，非空才发送 |
| `PLUGIN_CONSOLE_COOKIE` | `--cookie=` | 空 | 原样 Cookie 请求头，非空才发送 |
| — | `--session=` | 空 | 拼成 `/plugin-console/tool-governance/state?sessionId=<id>` |

## 通过判据

`GET /plugin-console/tool-governance/state`：

- `ok === true`；
- `status` 是 `running` / `disabled` / `waiting` 之一；
- `catalogCount` 是数字。

`GET /plugin-console/state`：

- `ok === true`。

两个接口都满足才输出 `PASS`。

## 输出与退出码

| 输出 | 含义 | 退出码 |
|---|---|---|
| `PASS` | 两个只读接口都符合通过判据，并打印关键数字 | 0 |
| `SKIP` | 401/403：端口需要连接凭据，或提供的凭据未被接受 | 0 |
| `FAIL` | 连不上、非 200、响应不是 JSON，或断言不成立 | 1 |

## SKIP 的含义

`SKIP` 不是 `PASS`：它只说明本次没有真正验到治理状态，不能当成“治理没问题”的证据。它也不算失败：鉴权缺失是环境问题，不是治理回归。要拿到真正的结论，补上凭据再跑一次，直到出现 `PASS`。

## CI 里作为可选步骤

没有 live 宿主时不要无条件跑（连不上会 `FAIL`、退出码 1）。按“有地址才跑”或 `continue-on-error` 设为可选，例如：

```yaml
- name: 真实宿主工具治理冒烟（可选）
  if: ${{ vars.PLUGIN_CONSOLE_URL != '' }}
  continue-on-error: true
  env:
    PLUGIN_CONSOLE_URL: ${{ vars.PLUGIN_CONSOLE_URL }}
    PLUGIN_CONSOLE_TOKEN: ${{ secrets.PLUGIN_CONSOLE_TOKEN }}
    PLUGIN_CONSOLE_COOKIE: ${{ secrets.PLUGIN_CONSOLE_COOKIE }}
  run: node scripts/real-host-governance-smoke.mjs
```

`SKIP` 本身退出码 0，所以 secrets 没配置时这一步也不会因为鉴权缺失变红；`continue-on-error: true` 兜住的是“地址填了但宿主没起来”这类环境问题。

## 本机实测（2026-12-13，未带凭据）

命令：

```sh
node scripts/real-host-governance-smoke.mjs
```

实际输出（退出码 0）：

```text
SKIP  真实宿主工具治理冒烟（只读）
      base=http://127.0.0.1:51152
      /plugin-console/tool-governance/state 返回 HTTP 401：该端口需要连接凭据。
      本次没有携带连接凭据。SKIP 不算失败（退出码 0）；设置 PLUGIN_CONSOLE_TOKEN（Authorization: Bearer）
      或 PLUGIN_CONSOLE_COOKIE 后重试。
```

当前 Web 端口需要鉴权，所以未带凭据时如实 `SKIP`。在已连接的浏览器页面复制到 Cookie 后，可用 `PLUGIN_CONSOLE_COOKIE` 复跑；只有出现 `PASS` 才算真实宿主验收通过。

## 与硬门禁测试的关系

`tests/` 下的假宿主套件仍是硬门禁，每次提交都要跑；本脚本只在有真实宿主时跑（手工验收或 CI-live），不替代 `tests/`，也不要求每次提交都跑。
