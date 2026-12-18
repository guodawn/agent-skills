# UnicAgent 生产环境 Jenkins 构建参考

`unicagent-release` 在完成源码发布（分支与标签校验）且获得用户显式授权后，优先通过同目录零依赖脚本 `scripts/jenkins-build.js` 调用 Jenkins REST API 依次触发生产环境 8 个服务的参数化构建，并持续跟进构建状态与结果；仅在 API 不可用时回退浏览器操作。

## 凭据与端点配置

按以下优先级解析 Jenkins 连接配置：

1. 环境变量：`JENKINS_URL`、`JENKINS_USER`、`JENKINS_API_TOKEN`
2. 本机受保护环境文件：`JENKINS_ENV_FILE` 或默认 `~/.config/jenkins/uwf-devops.env`（`chmod 600`），内容格式：
   ```sh
   JENKINS_URL=http://192.168.1.42:8080
   JENKINS_USER=<jenkins-user>
   JENKINS_API_TOKEN=<api-token>
   ```
3. 若未显式设置 `JENKINS_URL`，默认使用 `http://192.168.1.42:8080`。

严禁在命令行参数、日志输出、飞书文档或仓库文件中打印或保存 `JENKINS_API_TOKEN`。

## 生产环境 8 个构建服务清单（按触发顺序）

| 序号 | Jenkins Job（`<pipelinename>`） | 对应服务 | 浏览器回退入口 |
|---|---|---|---|
| 1 | `prod-account-web` | Account Web | `http://192.168.1.42:8080/job/prod-account-web/build?delay=0sec` |
| 2 | `prod-iam-gateway` | IAM Gateway | `http://192.168.1.42:8080/job/prod-iam-gateway/build?delay=0sec` |
| 3 | `prod-agentstudio-server` | AgentStudio Server | `http://192.168.1.42:8080/job/prod-agentstudio-server/build?delay=0sec` |
| 4 | `prod-agentstudio-web` | AgentStudio Web | `http://192.168.1.42:8080/job/prod-agentstudio-web/build?delay=0sec` |
| 5 | `prod-ai-gateway` | AI Gateway | `http://192.168.1.42:8080/job/prod-ai-gateway/build?delay=0sec` |
| 6 | `prod-ops-admin-web` | Ops Admin Web | `http://192.168.1.42:8080/job/prod-ops-admin-web/build?delay=0sec` |
| 7 | `prod-uniagent-ops-platform` | Operations Backend | `http://192.168.1.42:8080/job/prod-uniagent-ops-platform/build?delay=0sec` |
| 8 | `prod-portal-web` | Portal Web | `http://192.168.1.42:8080/job/prod-portal-web/build?delay=0sec` |

每次触发固定传入参数：
- `adminUser=gongjinxiang`（可通过 `--admin-user` 显式覆盖）
- `tag=<release 版本号>`（三段式，如 `v0.1.0`）

> 提示：这 8 个生产 Job 通常带有隐藏审批参数 `approve=Yes` 与 `approveinfo=申请生产发布`（API 仅传 `adminUser` 与 `tag` 时由 Jenkins 沿用默认值）。若流水线进入人工审批阶段（`pipeline_status=PAUSED_PENDING_INPUT`），须通知对应 `adminUser` 审批后才会继续执行。

## 常用命令

以下示例中的 `<skill-dir>` 为本技能所在目录（例如 `~/.gemini/config/skills/unicagent-release` 或 `~/.agents/skills/unicagent-release`）。

### 1. 只读预检（`preflight`）

校验 API 连通性、CSRF Crumb、全部 8 个 Job 是否可构建、参数 `adminUser` / `tag` 是否存在及最近一次构建记录：

```sh
node <skill-dir>/scripts/jenkins-build.js preflight
```

### 2. 触发参数化构建（`trigger`，须先获显式授权）

```sh
# 依次触发全部 8 个服务（默认 adminUser=gongjinxiang）并立即返回队列与构建号
node <skill-dir>/scripts/jenkins-build.js trigger v0.4.1

# 触发并持续轮询等待全部构建完成（默认每 10s 轮询，超时 2400s）
node <skill-dir>/scripts/jenkins-build.js trigger v0.4.1 --wait

# 仅触发部分服务或排除个别服务
node <skill-dir>/scripts/jenkins-build.js trigger v0.4.1 \
  --jobs prod-account-web,prod-portal-web --admin-user gongjinxiang --wait
```

防重与排障原则：
- 若触发阶段网络超时或响应不明确，先用 `status` 检查该 Job 的最新构建号与参数，确认未重复入队后再决定是否补触发。
- 前端构建通常耗时 15–25 分钟，后端构建通常耗时 3–12 分钟；建议先不带 `--wait` 触发获取各构建号，或结合 `status --builds <job=num,...> --wait` 分批跟进。

### 3. 查询与跟进构建状态（`status`）

```sh
# 查询全部 8 个服务最新构建状态并校验 tag 是否匹配本次版本
node <skill-dir>/scripts/jenkins-build.js status --tag v0.4.1

# 精准跟进指定构建号直至全部结束
node <skill-dir>/scripts/jenkins-build.js status \
  --builds prod-account-web=69,prod-iam-gateway=27 --tag v0.4.1 --wait
```

### 4. 查看构建控制台日志（`console`）

当某服务构建失败或停留在审批/卡顿阶段时，拉取末尾日志排查原因：

```sh
node <skill-dir>/scripts/jenkins-build.js console \
  --job prod-agentstudio-server --build 23 --tail 120
```

## 浏览器回退（仅 API 不可用时）

仅当 Jenkins API 不可达、返回鉴权/权限拒绝或缺少 `~/.config/jenkins/uwf-devops.env` 时，才回退浏览器操作：

1. 按清单顺序打开各服务的 `http://192.168.1.42:8080/job/<pipelinename>/build?delay=0sec`。
2. 确认/填写参数 `adminUser=gongjinxiang`、`tag=<release 版本号>`，提交构建并记录生成的构建号与页面链接。
3. 持续刷新或查看构建历史，记录每个服务的最终结果（`SUCCESS` / `FAILURE` / `ABORTED` / 等待审批）。

## 底层 Jenkins REST API 映射

| 操作 | API 端点 |
|---|---|
| 获取 CSRF Crumb | `GET /crumbIssuer/api/json` |
| 查询 Job 元数据与参数定义 | `GET /job/<pipelinename>/api/json` |
| 触发参数化构建 | `POST /job/<pipelinename>/buildWithParameters`（`application/x-www-form-urlencoded`：`adminUser`、`tag`） |
| 查询队列项解析构建号 | `GET <Location>/api/json` |
| 查询单次构建状态与参数 | `GET /job/<pipelinename>/<buildNumber>/api/json` |
| 查询 Pipeline 阶段/等待审批状态 | `GET /job/<pipelinename>/<buildNumber>/wfapi/describe` |
| 读取控制台输出 | `GET /job/<pipelinename>/<buildNumber>/consoleText` |
