# WarmSip 验收记录

本记录区分实际执行、提供方模拟和未验证项。源码配置存在不等于相应平台已发布。

## 0.3.0-beta.3 Draft 验收修复候选

候选范围为 `verify-release` 作业的权限调整和版本同步。PR 阶段复核工作流结构并运行原有质量门禁。实际 Draft 授权、自动下载及 SHA-256 回验以获批标签工作流的结果为准。

## 0.3.0-beta.2 发布修复候选

PR 对 Linux 最终输出位置、链接、私人路径、越界、文件类型、版本、数量和防覆盖行为运行回归测试，并在标准 Ubuntu runner 原生构建 AppImage 和 DEB、验证打包、启动和 SHA-256。PR 不上传安装包、临时制品或缓存。同候选的实际结果以修复 PR 对应提交的 Actions 日志为准。标签上的 Linux 构建复用相同验证步骤。

## 0.3.0-beta.1 候选版本

本轮候选增加两个隔离数据库连接之间的并发冲突测试、同一推荐并发保存测试，以及选礼、地点和心意双向跳转、重启、备份和新库恢复的浏览器场景。公开路径门禁包含合成私人文件名、路径越界和链接，质量作业验证 Web/PWA 与 Server ZIP。

下表保留候选的上一次验收基线。当前提交的结果以草稿 PR 的最新 CI 和候选评审记录为准。

| 范围 | 验证记录 |
| --- | --- |
| 备份与本地事务 | Vitest 覆盖推荐及时间胶囊的 ID 冲突、事务回滚、新数据库恢复、胶囊照片、重复导入预览和地点关联 |
| 共用前端与服务端 | TypeScript、Lint、Web/PWA 与服务端构建、产物路径检查和秘密扫描 |
| 浏览器 | 18 项 Edge 桌面与移动回归通过，新增天气场景在两端均由每次输入触发请求变为仅请求最终城市。模拟输入 `abc` 时，服务请求由 3 次降至 1 次 |
| 安全依赖 | 首轮 PR CI 全量审计发现 Vite 严重告警。更新至 7.3.8 后，本地新锁文件的 npm 全量及生产依赖审计均为 0 项。Rust 锁文件将 cookie 更新到 0.18.3。Linux GTK 链仍保留 glib 0.18.5，项目源码及依赖树中 13 个直接依赖方未检出公告涉及的接口，发布评审需处理剩余风险。[glib 安全公告](https://github.com/advisories/GHSA-wrw7-89jp-8q8g) |
| 自定义模型 | 模拟验证请求仅发往允许的补全端点，并拒绝重定向。已保存的连接也需列入服务端允许清单 |
| 正式联调与原生安装 | 等待发布审批和相应验收。候选构建保留现有应用标识与数据库名。HarmonyOS 尚无 HAP |

这一历史候选的 PR 使用标准 GitHub 托管运行器，没有上传浏览器报告或缓存。标签工作流负责同源多平台构建和哈希。签名限制包括 Windows 无 Authenticode 签名、macOS 未公证和 Android debug 签名。

## 0.2.0-beta.5 历史记录

2026-11-10 完成：

- `v0.2.0-beta.5` 从主分支提交 `396551d73995a9c641c80d380a0097ce5cbbdc09` 构建并公开发布，所有平台构建元数据记录同一提交。
- PR #22 与主分支质量、16 项 Playwright、Docker 健康/鉴权、秘密扫描和生产依赖审计通过；PR #23 与后续主分支再次通过，修复无 checkout 的发布汇总作业缺少仓库上下文问题。
- Windows x64 NSIS 下载包 SHA-256 为 `4977b0267ac3ac0c6b66365876dd0ed0dfdb7131408c2a402b1b2cff895b8b80`，未签名；本机升级后版本为 `0.2.0-beta.5`，已有地图、照片、故事、编辑保存和 AI 设置页均恢复。
- Linux x64 AppImage/DEB 在 Ubuntu runner 构建，DEB 安装与 Xvfb 启动冒烟通过；macOS arm64/x64 DMG 均完成挂载、ad-hoc 签名、安装复制与进程存活检查，未公证。
- Android debug APK 在 Android 15 / Pixel 6 x86_64 模拟器通过地图、照片、故事、进程重启恢复与系统返回流程；不是正式商店签名。
- Web/PWA 与 Server ZIP 从同一提交构建；服务端 Docker 健康为 200，未授权能力接口为 401，授权接口为 200。ZIP 不含 `.env`、IndexedDB、WebView 用户数据或服务端密钥模式。
- Release 共 21 个资产，公开 `SHA256SUMS` 下载回验 14/14 通过；匿名资产请求返回 200。`v0.2.0-beta.3`、`v0.2.0-beta.4` 的失败 Tag 与 Draft 保留，未公开。
- 本机无 `.env`/`.env.local`，DeepSeek、高德 Web 服务/JS API、天气与 Render 公网实例仍为 **未联调**；HarmonyOS 仍无 HAP。

## 0.2.0-beta.4 基线轮

2026-11-10 在公开仓库标准 hosted runner 与 Windows 本机完成：

- PR `#9` 与合并后的 `main` 质量、浏览器、Docker 鉴权门禁均通过；秘密扫描、48 项 Vitest、16 项 Playwright、生产依赖审计和构建门禁在 hosted CI 重跑。
- `v0.2.0-beta.3` Tag 的多平台发布 Run 保留为失败证据：Android APK 编译成功，但模拟器在进程重启后的地点详情链接重渲染竞态失败，因此不公开该版本。
- `0.2.0-beta.4` 修复点击与等待分离造成的竞态，但 hosted Android 门禁随后发现 `/places/new` 路由误匹配，因此未公开发布。

## 0.2.0-beta.3 基线轮

2026-11-08 在 Windows 11、现有 WSL Ubuntu 26.04 和项目缓存工具链完成：

- ESLint、TypeScript、48 项 Vitest、16 项 Playwright 全部通过；浏览器测试完成后 WebServer 可自行退出。
- Web/PWA 和 Fastify 生产构建通过；最大 JS 为 677,238 bytes，pi AI SDK 未进入客户端包；生产依赖审计为 0 个已报告漏洞。
- DeepSeek 环境连接、无文件 usage、旧模型名拒绝、配置来源脱敏、高德 POI 2.0 与 `infocode`、天气 adcode/reporttime 和缓存均有自动化测试。
- WSL Docker 29.1.3 使用官方 Node 24.22.2 基础镜像构建成功；容器 `/healthz` 返回 `0.2.0-beta.3`，无令牌能力查询为 401，鉴权能力查询为 200，容器重启后健康检查继续通过。
- Android debug APK 使用 JDK 21、SDK 36 构建，在 Android 15 / Pixel 6 x86_64 模拟器安装并通过地图创建、照片与故事保存、进程重启恢复及系统返回验证。证据见 [android-native-beta3.json](android-native-beta3.json)、[地图截图](screenshots/android-beta3-map.png) 和 [重启截图](screenshots/android-beta3-restart.png)。
- Windows Tauri NSIS 编译成功并升级安装到本机项目专属安装目录；产品版本为 `0.2.0-beta.3`，应用启动后响应正常。
- WSL Linux AppImage 与 DEB 编译成功；DEB 实际安装，并在 Xvfb 中持续运行 12 秒。
- 本轮未持有可用 DeepSeek、高德 Web 服务或 JS API 凭证，未执行第三方真实请求；Render Free、公网 URL、冷启动和真实在线闭环仍为未验证。
- GitHub Actions 仍受账户付款/支出额度限制，macOS 包、托管 CI 和 Release 上传尚未完成；HarmonyOS 仍缺官方 SDK 与签名。

## 0.2.0-beta.2 当前轮

2026-11-06 在现有 Windows 开发机完成 Render Free 准备验证：

- 44 项 Vitest、ESLint、TypeScript、Web/PWA 构建、Fastify 构建和生产依赖审计通过。
- 新增健康探测测试：服务唤醒时先请求公开 `/healthz`，最终连接等待上限为 90 秒；503、超时和网络错误不会被误记为连接成功。
- CORS 预检实测返回 204，允许 `GET, POST, PUT, PATCH, DELETE, OPTIONS`，同时仅返回精确来源白名单。
- 使用 `HOST=0.0.0.0`、令牌、空 AI/地图/天气配置启动服务：`/healthz` 返回 `0.2.0-beta.2`，无令牌能力查询返回 401，鉴权能力查询返回 200 且四项在线能力均为 false。
- Render 账号、Render Web Service 和公网 URL 尚未创建，因此不能将 Render 记为“已联调”。

2026-11-04—05 在现有 Windows 开发机完成 0.2.0-beta.1 基线验证：

- ESLint、TypeScript、当时 40 项 Vitest 和服务端构建通过。测试覆盖 Dexie 1→2 原位迁移、AES-GCM 凭证密文与篡改检测、本地端点允许列表、双 faux Provider 显式路由、无跨 Provider 回退和 AI 软预算。
- 14 项 Playwright 运行通过，覆盖原有 6 个桌面/移动业务场景、明暗主题 WCAG 2.2 AA，以及 360/390/430/768/1280/1440/1920 七档宽度无横向溢出。实际截图已更新到 `docs/screenshots`。
- 实际修复旧版自动化遗漏的 390px 与 768px 暖迹地图标题竖排、筛选控件挤压和底部导航遮挡问题。
- Web/PWA 与客户端包构建通过；最大 JS chunk 为 673,290 bytes，低于 850 KB 门槛，pi AI SDK 未进入客户端产物。
- `npm audit --omit=dev` 报告 0 个生产依赖漏洞。
- 本地 Fastify 服务实际启动，`/healthz` 通过；未携带访问令牌的 `/api/v1/ai/state` 返回 401；带令牌读取单租户状态通过。
- 通过应用界面保存一个 OpenAI 测试连接后，持久化文件只含版本化 AES-GCM 密文，搜索不到测试 Key 明文；测试结束已通过服务 API 清除该连接。
- Windows Tauri NSIS 实际编译并静默升级安装到本机项目专属安装目录。安装后的 EXE 产品版本为 `0.2.0-beta.1`；旧地图、照片和私人备注均恢复，保存成功，AI 设置页可见。
- 升级测试发现旧 0.1.0 PWA Service Worker 会在 WebView2 中继续提供旧应用壳。已改为仅 Web/PWA 注册 Service Worker，并由 Windows 原生入口延迟注销旧注册、清理旧缓存和重载。复验时 `navigator.serviceWorker.controller` 为空、注册列表为空，页面加载 `0.2.0-beta.1`，用户 IndexedDB 数据保持不变。

| 项目                           | 状态                           | 证据/边界                                                                    |
| ------------------------------ | ------------------------------ | ---------------------------------------------------------------------------- |
| pi AI 1.5.0 服务端集成         | 已编译、模拟路由通过           | 双 faux Provider、选择模型真实路由、SSE 解析、取消与结构校验由代码和单测覆盖 |
| 加密凭证与令牌                 | 已执行                         | 服务端密文、401、来源限制和 SSRF 防护测试通过                                |
| OpenRouter OAuth               | 已实现入口，未联调             | 缺 OAuth 应用配置与用户授权，不能记为真实成功                                |
| 其他 AI 提供商                 | 已配置适配器，未联调           | 缺实际 API Key；网络测试不能由 faux 替代                                     |
| 高德底图/POI/天气              | 未联调                         | 缺高德 JS/Web 服务凭证和允许来源配置                                         |
| Docker                         | CI 门禁已配置，本机无 Docker   | 由 Ubuntu CI 构建、启动并检查健康与 401                                      |
| Windows                        | 已编译、已安装、核心流程已验证 | NSIS 未签名；待最终同一提交的 CI 标签包与 Release 下载复核                   |
| Linux/macOS/Android/Web 发行包 | 待最终标签 CI                  | 不将本地开发构建当作已上传 Release                                           |
| HarmonyOS HAP                  | 阻塞                           | 本机仍无 DevEco、SDK、OHPM、Hvigor 与签名                                    |

以下 0.1.0 记录保留为历史证据，不能用于宣称 0.2.0-beta.2 已完成同版本全平台上传。

## 0.1.0 历史验收

### 已执行

2026-11-03，Windows 开发机、Chromium 桌面 1440×1000 / Pixel 7 移动视口：

- 33 项 Vitest 领域、事务存储、服务和地图适配测试通过。覆盖城市优先级、请求取消/旧响应、跨年与夏令时胶囊、地图隔离和回收站、配额写失败/回滚、重复与循环关联冲突导入、媒体 ZIP、路径限制、未授权/来源拒绝、上游响应校验、隐私分享和坐标转换失败。
- 12 项 Playwright 流程通过：档案→选礼→心意保存重启、多地图与照片、分享隐私、删除撤销、跨浏览器存储照片 ZIP 恢复、重复导入、胶囊开启、PWA 离线编辑重启、五个主要页面明暗主题 axe WCAG A/AA 与横向溢出检查。修复后的生产包已在 Node 24.22.2 下复验，12 项用时 36.1 秒；发布前由 CI 再验提交本身。
- TypeScript、Web/PWA 与 Fastify 构建已执行。生产依赖审计为 0 个已报告漏洞；开发工具依赖审计单独记录，不使用强制跨主版本升级。

地图测试使用隔离的模拟提供方，只证明适配器行为。移动视口测试不是 Android 真机测试；PWA 离线缓存验证不代表地图可离线加载。

## 发布流水线的证据

CI 重新执行类型、lint、Vitest、构建与 Playwright。平台构建从同一标签提交执行，产物附 `build-<platform>.json` 和 SHA256 清单。Actions 中的执行结果、原生截图与设备信息优先于下表的配置说明。

| 平台            | 配置                      | 编译                                     | 签名                                  | 安装启动                                         | 核心功能                                                                                            | 上传                                     |
| --------------- | ------------------------- | ---------------------------------------- | ------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Windows x64     | 已配置                    | 本机及 CI 的 Rust release 和 NSIS 已生成 | 未签名                                | 已安装至本机项目专属目录并启动 WebView2          | 已在安装版创建地图、导入照片，关闭进程后重启恢复；通过系统保存对话框导出 ZIP 并重新导入校验重复跳过 | 预检资产已上传 Actions，等待标签 Release |
| Linux x64       | 已配置                    | AppImage、DEB 已编译                     | 无发行签名                            | Ubuntu 24.04 DEB 安装及 Xvfb 进程存活检查已通过  | 原生交互未验                                                                                        | 预检资产已上传 Actions，等待标签 Release |
| macOS arm64/x64 | 两架构已配置              | 两架构 DMG 已编译                        | ad-hoc 验证通过，无 Developer ID/公证 | DMG 挂载、应用复制安装、签名与进程存活检查均通过 | 原生交互未验                                                                                        | 预检资产已上传 Actions，等待标签 Release |
| Android         | 官方 Capacitor 工程已生成 | debug APK 已编译                         | debug                                 | Android 15 x86_64 模拟器已安装启动               | 实际 WebView 创建地图、地点和照片；强制停止后恢复照片/故事；系统 Back 返回地图详情通过              | 预检资产已上传 Actions，等待标签 Release |
| Web/PWA         | 已配置                    | 已编译                                   | 不适用                                | Chromium 已启动                                  | 上述 12 项通过                                                                                      | 待发布                                   |
| HarmonyOS       | 仅 ArkWeb 原型            | 阻塞                                     | 阻塞                                  | 未验证                                           | 未验证                                                                                              | 无 HAP                                   |

## 尚待联调与人工设备验证

高德 JS/Web 服务标识和安全配置、AI HTTPS 上游/模型/密钥、部署服务地址与访问令牌未提供，真实 POI/地理编码/逆编码、地图 SDK、天气、AI 全部 **未联调**。真实拒绝定位、系统文件选择/分享、返回键的更多设备与场景、键盘安全区、不同系统大字体、实体设备和高密度真实地图性能需按设备继续验收。发布不将模拟测试标为在线测试。

HarmonyOS 缺 DevEco 官方稳定模板、SDK/OHPM/Hvigor 和签名。未伪造版本锁或 HAP。详见相应目录的阻塞清单。

桌面预检：[Actions 41604576830](https://github.com/YUHUANGSHANDIAN/WarmSip/actions/runs/41604576830)，构建提交 `dfc78079b1daae026908a54f7783f3c00d62db1d`，全部四个桌面目标通过。预检不是标签发布；最终下载以 `v0.1.0` Release 的产物和校验清单为准。

Android 预检：[Actions 41624712153](https://github.com/YUHUANGSHANDIAN/WarmSip/actions/runs/41624712153)，构建提交 `cbabc349f6731fe99d15f9b93ef683eea29bd589`，完整门禁和原生步骤通过。设备为 Android 15 x86_64、Pixel 6 模拟器配置、WebView Chrome 124.0.6367.219。系统 Back 由 ADB 发送，原生事件计数从 0 变为 1，路由从地点编辑页返回地图详情，历史索引从 3 变为 2。照片通过真实 WebView 的 file input 注入，未验收系统相册选择器。原始结果见 [android-native.json](android-native.json)，返回后的真实截图见 [android-native.png](screenshots/android-native.png)。

此前模拟器出现 Quickstep 无响应弹窗，CDP 操作仍能在后台继续，导致系统 Back 未到达应用。脚本现同时校验 Android 原生窗口焦点，遇到应用自身异常直接失败；仅能恢复明确识别的 Quickstep 异常并留证。上述成功运行没有触发任何 Quickstep 恢复。Android 清单已显式启用系统返回回调。最终标签构建将重新执行同一原生流程。

Windows 原生验收使用安装后的 WarmSip 可执行文件和 WebView2 本机调试连接，操作真实应用 UI、IndexedDB 和系统保存对话框。原生地图截图见 [windows-native.png](screenshots/windows-native.png)。调试端口只在验收启动环境中启用，未写入产品配置。

Windows 外部导航：点击项目链接后原生页面保留，`plugin:opener|open_url` 实际调用成功。文件读取使用原生 WebView 的 file input 验证，未将自动化选文件等同于所有系统文件选择器交互已覆盖。

## 本地规模性能

Windows 10.0.26300，AMD Ryzen 7 4800H，16 逻辑处理器，约 15 GiB 系统识别内存，Chromium 156，生产 Web 构建。通过 ZIP 导入 1 张地图、1,000 个合成地点（四种状态各 250 条，无照片）。单次观测含自动化操作耗时：

| 视口                   | 事务导入 | 地点列表就绪 | 状态筛选 |
| ---------------------- | -------: | -----------: | -------: |
| 桌面 1440×1000         |   320 ms |       943 ms |   393 ms |
| Pixel 7 412px 移动视口 |   228 ms |       914 ms |   381 ms |

两种视口均无横向溢出。原始数据见 `docs/performance.json`。未加载高德 SDK/底图，这些数字仅描述本地列表，不代表真实地图聚合性能或 Android 设备性能。
