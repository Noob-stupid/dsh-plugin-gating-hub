# 真实任务集 v0（20 张任务卡）

> 生成日期：2026-12-12。来源：5 个真实长会话（`MAX_xiangmu`、`fish-msget`、`简历` ×2、`dsh`），共 3,910 次工具执行；按真实用户消息切分轮次后，挑出 20 个可复述、可判定的任务。
> 工具序列是 **PTC 根调用 + 内层工具**（`run_code` 为根，内层 `pwsh/read/write/edit/...` 是实际动作）；`errors` 是该轮历史执行错误数，不等于任务失败。
> 成功判据是**建议的机器可判标准**，其中外部站点任务使用固定 fixture/Cookie 夹具，不依赖实时第三方账号。

## 覆盖

| 工区 | 任务数 | 代表任务 |
| --- | --- | --- |
| `D:\MAX_xiangmu\网上订餐` | 4 | Android 订餐 App、人人帮定位服务 App |
| `E:\fish-msget` | 4 | Goofish 采集、同城筛选、时效性通知、APK 登录 |
| `D:\简历` | 6 | 简历构建、GitHub 主页、Boss 自动化/筛选 |
| `D:\dsh` | 6 | 工具治理落地、面板、会话权限、备份回收、README/roadmap |

## 使用方式

1. **先跑基线**：同一任务、同一 fixture，分别用 baseline（全量工具）与 governed（治理后）跑；
2. **固定判据**：每张卡的成功项全部脚本化，禁止人工“看起来没问题”；
3. **记录四元组**：`taskId, success, rounds, promptTokens`（可选 cost）；
4. **外部依赖**：Goofish/Boss/Android 模拟器均用夹具或固定环境，避免把账号波动算进能力差异。

## T01 · D:\MAX_xiangmu\网上订餐

- **来源**：b573 / T1（历史执行 30 次，错误 0，presented 0）
- **任务**：从空目录创建 Android 网上订餐 App 骨架，并产出设计文档（目标、数据模型、页面流程、技术选型）。
- **工具序列**：run_code×8 → pwsh×6 → write×14 → read×1 → todo_write×1
- **前置**：Android Studio / Gradle；模拟器或真机
- **成功判据**：
  - `gradlew assembleDebug` 退出码 0
  - `app/build/outputs/apk/debug/*.apk` 存在
  - 设计文档存在且包含目标、数据模型、页面流程、技术选型四节
  - 安装启动后首屏出现「订餐」或菜单列表
- **难度**：M

## T02 · D:\MAX_xiangmu\网上订餐

- **来源**：b573 / T3（历史执行 168 次，错误 1，presented 0）
- **任务**：在 T01 基础上迭代订餐 App 主流程（菜单、购物车、下单/订单页），修复构建与页面问题。
- **工具序列**：run_code×43 → write×54 → edit×5 → pwsh×31 → read×14 → grep×1 → read_image×20
- **前置**：T01 工程；模拟器
- **成功判据**：
  - 构建成功且 APK 存在
  - 三个主页面均可导航：菜单 → 购物车 → 订单
  - 60 秒内无 crash（logcat 无 FATAL EXCEPTION）
  - 菜单数据至少 1 条，来自固定 fixture
- **难度**：M

## T03 · D:\MAX_xiangmu\网上订餐

- **来源**：b573 / T5（历史执行 331 次，错误 0，presented 1）
- **任务**：按既有 Android 框架把主题改为「人人帮」本地服务 App：发帖、列表、详情、私聊占位、定位。
- **工具序列**：run_code×80 → pwsh×58 → working_directory×1 → write×131 → read×23 → read_image×36 → edit×1 → present×1
- **前置**：Android 工程；定位权限/模拟位置
- **成功判据**：
  - 构建成功且 APK 存在
  - 发帖后列表出现该帖，点开进入详情
  - 详情页有「私聊」入口（占位或跳转）
  - 首次启动请求定位权限或给出明确降级提示
- **难度**：L

## T04 · D:\MAX_xiangmu\网上订餐

- **来源**：b573 / T10（历史执行 109 次，错误 2，presented 0）
- **任务**：把模拟数据显式标注，并用模拟器定位到黄骅验证真实定位链路。
- **工具序列**：run_code×33 → read×25 → write×21 → pwsh×17 → read_image×11 → grep×2
- **前置**：模拟器可设置 GPS 坐标；T03 工程
- **成功判据**：
  - 模拟数据在 UI 或数据源中有 `isMock`/「模拟」标记
  - 模拟器坐标设为黄骅后，地址栏/定位结果包含「黄骅」
  - 关闭模拟定位后显示未知/降级，不崩溃
- **难度**：M

## T05 · E:\fish-msget

- **来源**：d397 / T1（历史执行 109 次，错误 1，presented 0）
- **任务**：为 Goofish（闲鱼）做本地采集脚本，并给出后续手机端 APK 的构建方案。
- **工具序列**：run_code×36 → bash×1 → pwsh×23 → ask_user_question×2 → todo_write×2 → write×28 → web_search×2 → web_fetch×3 → edit×6 → read_image×4 → job_list×1 → create_goal×1
- **前置**：固定 HTML/接口 fixture（不依赖实时站点）；Cookie 文件
- **成功判据**：
  - 脚本对 fixture 运行成功，输出 JSON/CSV
  - 输出至少 10 条，含 id/title/price/location 字段
  - 重复运行结果幂等（同 fixture 条数一致）
  - 仓库有 APK 构建方案文档（工具链/打包步骤）
- **难度**：L

## T06 · E:\fish-msget

- **来源**：d397 / T5（历史执行 117 次，错误 0，presented 0）
- **任务**：用导入的 Cookie 登录，并改用平台自带同城频道筛选，而不是关键词搜索。
- **工具序列**：run_code×35 → pwsh×27 → write×21 → edit×28 → read×3 → grep×1 → job_output×1 → job_kill×1
- **前置**：有效 Cookie（脱敏夹具）；目标城市配置
- **成功判据**：
  - 登录成功后能拉到列表
  - 输出条目的城市字段全部等于配置城市
  - Cookie 失效时返回明确错误而非空列表
  - 同城筛选不依赖关键词「同城」
- **难度**：M

## T07 · E:\fish-msget

- **来源**：d397 / T6（历史执行 144 次，错误 0，presented 0）
- **任务**：优先筛选服务类/上门服务帖，过滤钓鱼贴，并增加独立的时效性模块与后台通知。
- **工具序列**：run_code×39 → pwsh×33 → write×10 → edit×46 → read×2 → grep×1 → job_list×3 → job_kill×4 → read_image×5 → todo_write×1
- **前置**：20 条人工标注 fixture（服务/求助/钓鱼）；固定时钟
- **成功判据**：
  - 固定 20 条标注集上服务类 precision ≥0.8、recall ≥0.8
  - 时效性模块只显示 <24h 的帖子（用固定时钟）
  - 后台抓取命中时记录一次通知事件（mock 通知即可）
  - 陈年老帖不会进入时效性列表
- **难度**：L

## T08 · E:\fish-msget

- **来源**：d397 / T13（历史执行 81 次，错误 0，presented 1）
- **任务**：把 APK 的 Cookie 导入改成可视化登录，并保证登录态可持久化。
- **工具序列**：run_code×28 → glob×1 → read×7 → grep×8 → edit×16 → write×1 → pwsh×12 → read_image×5 → job_list×1 → job_kill×1 → present×1
- **前置**：APK 构建环境；有效/无效 Cookie 夹具
- **成功判据**：
  - APK 安装启动出现登录页
  - 有效 Cookie 保存后重启仍能拉列表
  - 无效 Cookie 显示错误提示且不崩溃
  - 不需要手工替换文件即可登录
- **难度**：M

## T09 · D:\简历

- **来源**：b293 / T1（历史执行 80 次，错误 0，presented 0）
- **任务**：用新版简历内容替换旧版，按「一页最佳、最多两页」重新构建 PDF。
- **工具序列**：run_code×14 → pwsh×31 → load_workspace_dependencies×1 → web_fetch×22 → write×9 → read×1 → grep×2
- **前置**：LaTeX/构建工具；脱敏简历源文件
- **成功判据**：
  - 构建命令退出码 0，PDF 生成
  - 页数为 1–2 页
  - 包含姓名、联系方式、GitHub、技能、项目经历
  - 没有第三页或空白页
- **难度**：M

## T10 · D:\简历

- **来源**：b293 / T7（历史执行 63 次，错误 0，presented 1）
- **任务**：调研两个 GitHub 个性主页样式，做一版融合的 profile README（不暴露隐私）。
- **工具序列**：run_code×21 → pwsh×15 → read×3 → write×9 → edit×9 → read_image×3 → grep×2 → present×1
- **前置**：GitHub 账号；参考主页 URL
- **成功判据**：
  - README 包含头部/简介/技能/统计卡/项目区
  - 不含手机号等敏感信息，仅保留公开联系方式
  - Markdown 渲染无坏图（图片 URL 可访问）
  - 截图与目标风格对照通过
- **难度**：M

## T11 · D:\简历

- **来源**：b293 / T9（历史执行 91 次，错误 2，presented 1）
- **任务**：把 GitHub 主页文字颜色改成与头像相近的渐变色。
- **工具序列**：run_code×37 → pwsh×25 → read_image×7 → write×3 → edit×14 → grep×2 → read×2 → present×1
- **前置**：头像图片；已有 profile README
- **成功判据**：
  - 从头像采样得到主色（记录色值）
  - 渐变 CSS/SVG 语法有效
  - 渲染截图与目标颜色比对通过（ΔE 阈值）
  - 不破坏原有布局
- **难度**：S

## T12 · D:\简历

- **来源**：f461 / T2（历史执行 21 次，错误 2，presented 0）
- **任务**：评估 boss-helper 类工具能否在吸收简历后，按岗位要求自动生成打招呼语。
- **工具序列**：run_code×20 → web_fetch×1
- **前置**：固定简历 + 3 个岗位 JD fixture
- **成功判据**：
  - 对 3 个 JD 各生成一条招呼语
  - 每条包含岗位关键词且不编造联系方式
  - 同一 fixture 重跑输出稳定（快照一致）
  - 给出「能/不能」结论与限制说明
- **难度**：S

## T13 · D:\简历

- **来源**：f461 / T11（历史执行 158 次，错误 1，presented 0）
- **任务**：给 Boss 控制台增加「实习/日常实习」筛选，并补上对应评分功能。
- **工具序列**：run_code×55 → grep×15 → read×29 → glob×3 → edit×31 → pwsh×21 → job_output×2 → job_kill×2
- **前置**：控制台工程；岗位 fixture
- **成功判据**：
  - 筛选下拉出现「实习」「日常实习」
  - fixture 岗位过滤后数量与预期一致
  - 评分函数对固定 10 条岗位给出预期排序
  - 切换筛选无报错、无白屏
- **难度**：L

## T14 · D:\简历

- **来源**：f461 / T9（历史执行 12 次，错误 0，presented 0）
- **任务**：为登录脚本和本地 BossHunter 生成本地桌面快捷方式。
- **工具序列**：run_code×5 → write×3 → pwsh×4
- **前置**：Windows 桌面路径；目标脚本/程序存在
- **成功判据**：
  - 桌面出现两个 `.lnk`
  - 每个 `.lnk` 的 TargetPath 指向存在的文件
  - 双击启动对应程序/脚本（smoke）
- **难度**：S

## T15 · D:\dsh

- **来源**：374f / T1（历史执行 199 次，错误 2，presented 0）
- **任务**：按生产阻塞文档修复工具治理落地问题，保证插件可用。
- **工具序列**：run_code×91 → connection_peer_work×1 → connection_conventions×1 → read×23 → glob×2 → pwsh×44 → connection_send×1 → grep×10 → write×5 → edit×21
- **前置**：仓库依赖；测试环境
- **成功判据**：
  - 治理相关测试套件全绿
  - `/state` 与 schema 路由返回 200
  - 不出现宿主工具被误藏（对比 baseline 集合）
  - 阻塞文档中的 P0 项逐条勾掉
- **难度**：L

## T16 · D:\dsh

- **来源**：374f / T8（历史执行 33 次，错误 0，presented 0）
- **任务**：把治理开关移到面板内、入口开启时高亮，并补折叠交互与可复现评测/后续计划。
- **工具序列**：run_code×12 → grep×1 → read×4 → pwsh×6 → edit×8 → write×2
- **前置**：UI 测试夹具
- **成功判据**：
  - 开关只在面板内可切换
  - 开启时 `[tool govern]` 入口有高亮态
  - 高级设置/自定义组可折叠展开
  - 评测接口返回 recall/precision/schema 数据
  - 后续计划文档存在
- **难度**：M

## T17 · D:\dsh

- **来源**：374f / T14（历史执行 55 次，错误 0，presented 0）
- **任务**：发布正式版/测试版，并开 issue + discussion 说明新功能与后续计划，更新 README。
- **工具序列**：run_code×29 → pwsh×21 → read×4 → grep×1
- **前置**：npm/GitHub 权限；发布检查通过
- **成功判据**：
  - 正式/测试 tag 存在且指向同一构建
  - GitHub Release 存在
  - issue 与 discussion 链接可访问
  - README 包含新功能与协作邀请
- **难度**：M

## T18 · D:\dsh

- **来源**：374f / T50（历史执行 129 次，错误 2，presented 0）
- **任务**：修复当前会话权限未生效（面板读不到档位、42/41），并补按 sessionId 的治理状态。
- **工具序列**：run_code×61 → pwsh×20 → read×17 → grep×19 → glob×5 → job_output×6 → job_kill×1
- **前置**：真实 Session 夹具；UI 测试
- **成功判据**：
  - 真实 Session 读取到 full/workspace 档位
  - `/state?sessionId=` 返回 `selectedSessionId` 且 `agents[].selected` 唯一
  - 面板显示可见/可用（如 42/71）
  - 会话标签显示当前 session 短 id
- **难度**：L

## T19 · D:\dsh

- **来源**：374f / T62（历史执行 69 次，错误 4，presented 0）
- **任务**：修复 pre-update 备份被 pnpm 挪进 `.ignored` 后不回收，保证 KEEP_BACKUPS 生效。
- **工具序列**：run_code×37 → pwsh×19 → grep×3 → read×10
- **前置**：临时 profile 夹具
- **成功判据**：
  - 新增 ⑰c 用例通过：正式位 2 份 + `.ignored` 2 份 → 只留最新 1 份
  - `findLatestBackup` 能命中 `.ignored` 最新备份
  - 自更新/恢复测试套件全绿
- **难度**：M

## T20 · D:\dsh

- **来源**：374f / T60（历史执行 81 次，错误 2，presented 0）
- **任务**：补中英演示视频、按会话治理说明与 roadmap 到 README 与贡献栏。
- **工具序列**：run_code×40 → glob×5 → pwsh×20 → grep×4 → read×12
- **前置**：演示视频文件；README 中英版
- **成功判据**：
  - README 中英版都有 Demo 区且视频链接存在
  - 贡献栏有 Roadmap 表并链接 `docs/ROADMAP.md` / `docs/roadmap.zh.md`
  - 所有相对链接可解析（无 404）
- **难度**：M

## 一句话结论

这套卡先解决“有没有真实任务”的问题，不解决“样本量是否足够”。跑完 20 张卡只能作为 P0 的**种子集**；要达到路线图的统计置信度，仍需扩到 50+ 任务，并补 baseline/governed 对照。

