# 在线服务真实联调

WarmSip 分别显示基础服务、DeepSeek、高德地点搜索、地理编码、天气与 JS 底图的状态。「已配置」表示服务端具备配置。设置页显示服务端报告的调用时间或最近错误。连接检查只读取健康和配置，可取消，对提供方的真实业务请求需要单独操作。切换地址后，旧连接结果和旧地址的天气缓存不用于新服务。

填写服务地址和 WarmSip 服务访问令牌，选择「保存并检查连接」。打开「AI 模型与连接」查看选礼默认模型，或前往「任务路由」调整。读取配置无需生成推荐。「测试（少量用量）」会联系提供方，使用前请核对额度。切换服务地址后需为新地址重新输入令牌。

在线选礼会显示待发送字段。口味、过敏和饮食需求只有在设置允许且当次确认后才发送。服务休眠或不可用时，可选择「改用本地灵感」。

自定义 OpenAI 兼容模型需由服务管理员开启 `ALLOW_LOCAL_AI_ENDPOINTS`，并在 `AI_ALLOWED_LOCAL_ENDPOINTS` 填写完整、可信的基础地址。已保存的自定义连接也会在测试或生成时重新检查。请求只发往该地址的 `/chat/completions`，拒绝重定向。请使用受控 DNS 或固定内网地址，并避免将模型服务暴露到公网。

## 能力矩阵

| 能力                | 环境变量                                | 客户端可见数据                           | 真实成功标准                                                 |
| ------------------- | --------------------------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| DeepSeek 选礼与文案 | `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY` | Provider、模型、流事件、usage、软预算    | `/api/v1/ai/stream` 返回 start、结构化 result、usage 和 done |
| 高德 POI            | `AMAP_WEB_SERVICE_KEY`                  | POI ID、名称、地址、城市、GCJ-02 坐标    | `status=1` 且返回非空地点                                    |
| 高德地理编码        | `AMAP_WEB_SERVICE_KEY`                  | 地址、城市和坐标                         | `status=1` 且坐标有效                                        |
| 高德实时天气        | `AMAP_WEB_SERVICE_KEY`                  | adcode、天气、温度、reporttime、缓存状态 | `status=1` 且天气数组非空                                    |
| 高德交互底图        | `AMAP_JS_KEY`、`AMAP_SECURITY_CODE`     | JS Key 与签名代理地址                    | JS SDK 加载、地图瓦片/代理请求成功                           |
| WarmSip 基础服务（可部署在 Render） | 服务地址与访问令牌 | 健康、鉴权和能力读取状态 | 目标实例的 `/healthz` 与鉴权后能力接口成功 |

当前候选仅使用本地模拟验证服务边界。DeepSeek、高德各能力及 Render 公网真实联调均待单独授权。模拟结果只作为开发验收证据。天气卡片标出缓存或可能过期的缓存，离线时继续提供本地功能。

Web 服务 Key 不能代替 JS API Key。JS Key 可以在限制来源后下发；安全密钥只留在服务端代理。评分、价格、营业状态和距离只在提供方实际返回时展示。

## 环境配置

```dotenv
AI_BASE_URL=https://api.deepseek.com
AI_MODEL=deepseek-flash
AI_API_KEY=仅由用户填写
AMAP_WEB_SERVICE_KEY=仅由用户填写
AMAP_JS_KEY=按来源限制配置
AMAP_SECURITY_CODE=仅由用户填写
```

DeepSeek 密钥只进入服务端进程内存。Render Free 重启后会重新从环境变量读取；不会从客户端、备份或日志恢复。`AI_MODEL` 只能是 `deepseek-flash` 或 `deepseek-v4-pro`，前者是默认低成本选择。

## 受控联调

用户在本机安全设置：

```powershell
$env:WARMSIP_BASE_URL = "https://实际服务地址"
$env:WARMSIP_ACCESS_TOKEN = "与 Render 一致的服务访问令牌"
npm run live:check -- --confirm-live
```

默认只发起一次 DeepSeek 业务流请求，并执行北京、上海 POI、详情、正/逆地理编码和一次天气查询。需要验证取消体验时，用户明确添加 `--cancel-check`；这会多一次可能计费的短 AI 请求。证据写入 `artifacts/live-validation-*.json`，不包含 Key、完整 Prompt 或生成正文。

## 错误状态

- `INVALID_CREDENTIAL`：DeepSeek 认证失败。
- `INSUFFICIENT_BALANCE`：DeepSeek 余额或额度不足，不自动重试。
- `RATE_LIMITED` / `AI_CONCURRENCY_LIMITED`：上游限流或同时有两个 AI 请求。
- `UPSTREAM_TIMEOUT`：生成超过服务端等待上限。
- `AMAP_INVALID_KEY`、`AMAP_QUOTA_EXCEEDED`、`AMAP_RATE_LIMITED`：高德 Key、配额或频率问题。
- `AMAP_CITY_NOT_FOUND`、`AMAP_WEATHER_EMPTY`：城市或天气没有结果。
- `NOT_CONFIGURED`：对应提供方尚未配置。

地图 SDK 或网络失败时，私人地图、照片、地点编辑、列表和已保存快照继续可用。
