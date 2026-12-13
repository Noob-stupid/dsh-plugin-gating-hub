# 本地语义桥（占位）

> 模块：`lib/server/agent/semantic-bridge.js`　测试：`tests/test-semantic-bridge.mjs`
> 当前状态：**只预留本地端口与接口，不做任何理解/推理**；工具选择的解释能力等本地小模型接入后再开。

## 用途

给「本地小模型实时解释工具选择」预留一个本机端口：控制台把每次工具选择（`taskText` / `tools` / `learnedAliases`）通过事件流推给本地模型，模型侧自己订阅、自己推理，以后再用 `/explain` 返回解释。现阶段：

- `/explain` 只把请求登记进内存 ring（最多 50 条），不解析、不调用模型、不落盘，固定返回 501；
- `/events` 只做转发，`bridge.publish(event)` 推什么就发什么（字段已脱敏）；
- 没有引入任何模型依赖，不主动联网，只监听 `127.0.0.1`。

## 启动方式与端口

```js
import { createSemanticBridge } from './lib/server/agent/semantic-bridge.js'

const bridge = await createSemanticBridge()                          // 默认 127.0.0.1:17890
// const bridge = await createSemanticBridge({ port: 0 })           // 系统分配端口，bridge.port 是实际端口
// const bridge = await createSemanticBridge({ port: 17890, token: '本机口令' })
console.log(bridge.port)
bridge.publish({ taskText: '为什么选 A 工具', tools: ['A'], learnedAliases: [] })
await bridge.close()
```

`createSemanticBridge` 是 async：await 返回时 server 已 listen，`bridge.port` 是实际端口。返回 `{ server, host, port, status(), publish(event), close() }`；`close()` 会先断开所有 SSE 连接，再 await `server.close()`。

| 选项 | 默认 | 说明 |
|---|---|---|
| `host` | `127.0.0.1` | 默认只听本机；**不建议改** |
| `port` | `17890` | 传 `0` 由系统分配 |
| `token` | `''` | 空 = 不校验；非空 = 所有接口都要 Bearer |
| `version` | 读本包 `package.json` | `/health` 回报的版本 |
| `heartbeatMs` | `15000` | SSE 心跳间隔 |

已接入 `runtime.js`：配置 `semanticBridge.enabled=true` 时随治理启动，停止时关闭；不经过 `routes/index.js`（独立端口），面板只显示状态。默认关闭（避免无意开端口），开启后只绑 `127.0.0.1`。

## 接口契约

所有接口都在 `http://127.0.0.1:<port>`；除 `/events` 外响应均为 JSON。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 200：`{ ok, service:'plugin-console-semantic', status:'placeholder', version, uptimeMs, events, clients }` |
| POST | `/explain` | 请求体 JSON（上限 64KB）：把 `{ taskText, tools, at }` 记进内存 ring；固定返回 501 `{ ok:false, code:'semantic-model-not-connected', note:'本地小模型尚未接入；接口已预留' }` |
| GET | `/events` | SSE：先发 `retry: 2000`，每 15s 发 `: ping` 心跳；publish 时推 `data: {"type":"selection","at","taskText","tools","learnedAliases"}` |

- 方法/路径不匹配 → 404 `{ ok:false, code:'not-found' }`；
- 请求体不是 JSON / 超过 64KB → 400 `{ ok:false, code:'invalid-body' }`；
- 处理中抛异常 → 500 `{ ok:false, code:'internal-error' }`，不会 crash 进程；
- ring 最多 50 条，满了丢最旧；`/health.events` 就是当前 ring 条数，`clients` 是 SSE 连接数；
- event 固定只有 5 个字段；工具/别名里的对象只保留一层字符串/数字/布尔值，键名命中 token/secret/password/authorization/cookie/apikey 的值替换为 `[redacted]`。

## 安全边界

- **默认只绑 `127.0.0.1`**。没有鉴权时这个端口只给本机用：**不要改成 `0.0.0.0`**，也不要把端口转发到局域网/公网。
- `token` 非空时所有接口（含 SSE）都要求 `Authorization: Bearer <token>`，否则 401；token 用定长比较，不做子串判断。它是本机进程间的简单门槛，不是用户级强鉴权，不能替代系统权限。
- **不落盘**：ring 只在内存，服务退出即丢；不写日志文件、不建缓存目录。
- **不做处理**：`/explain` 不解析语义、不调用任何模型、不对外发请求；SSE 事件只含调用方 publish 的字段。
- event 里不带密钥：publish 只接受 5 个固定字段，敏感键名会被替换；配置的 token 不会出现在任何响应里。

## 手动 curl 验证

先起一个进程拿到端口（下面假设 17890；`port:0` 时看打印出来的实际端口）：

```sh
node -e "import('./lib/server/agent/semantic-bridge.js').then(async ({ createSemanticBridge }) => { const b = await createSemanticBridge(); console.log('port', b.port); setTimeout(() => b.close(), 60000) })"
```

```sh
curl -s http://127.0.0.1:17890/health
curl -s -X POST http://127.0.0.1:17890/explain -H 'content-type: application/json' -d '{"taskText":"为什么选 A 工具","tools":["A"]}'
curl -N http://127.0.0.1:17890/events     # 连上后不退出，等 publish 或 15s 心跳
```

带 token 时：

```sh
curl -s -H "Authorization: Bearer 你的口令" http://127.0.0.1:17890/health
```

## 后续接入建议

1. **控制台侧**：在进程启动处创建 bridge 并挂生命周期（退出时 `await bridge.close()`）；工具选择完成后调用 `bridge.publish({ taskText, tools, learnedAliases })`。注意 bridge 是 async 返回值，不要当同步对象用。
2. **模型侧**：维持一条 `GET /events` 长连接消费 selection 事件即可，不需要轮询；断线按 `retry: 2000` 自动重连，服务端 15s 心跳可用于判活。
3. **解释回传**：现在的 `POST /explain` 是预留位（固定 501）。模型接入后由宿主改为真正调用本地模型、返回解释文本；接口路径与既有 501 语义保持不变，新增字段只加不改。
4. **仍然只给本机**：模型进程与控制台在同一台机器上；跨机需求不要靠改 host 解决，应另设带强鉴权的网关。

## 测试

```sh
node tests/test-semantic-bridge.mjs
```

覆盖：port=0 实际端口、默认绑 127.0.0.1、`/health` 200 且 status=placeholder、`/explain` 501 + ring 增长 + 50 上限、方法/路径 404、token 401/200、SSE 收到 selection 且 close 断开、不落盘（临时工作目录为空）。
