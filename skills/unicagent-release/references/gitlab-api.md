# GitLab REST API 发布操作参考

`unicagent-release` 默认通过同目录下的零依赖 Node.js 脚本 `scripts/gitlab-release.js`（使用 Node 内置 `fetch` 调用 GitLab REST API v4）完成全部 GitLab 读写与校验，无需本地仓库 checkout、无需切换分支或创建临时 worktree。

## 凭据与端点配置

按以下优先级解析 GitLab 连接配置：

1. 环境变量：`GITLAB_TOKEN`、`GITLAB_BASE_URL`
2. 受保护的本地环境文件：`GITLAB_ENV_FILE` 或默认 `~/.config/gitlab/uwf.env`（`chmod 600`），内容格式：
   ```sh
   GITLAB_BASE_URL=http://192.168.1.185
   GITLAB_TOKEN=<personal-access-token>
   ```
3. 若未显式设置 `GITLAB_BASE_URL`，默认使用 `http://192.168.1.185`。

权限要求：
- 只读预检、校验、比对、读文件：`read_api`
- 创建发布分支、通过 MR 同步主线、创建/重建标签：`api`

严禁将 Token 写入技能文档、代码仓库、日志输出或命令行参数中。

## 默认仓库清单（6 仓库 / 7 角色）

| Key | GitLab 项目路径 | 覆盖角色 | 备注 |
|---|---|---|---|
| `studio` | `unic-ai/unicagent-studio` | UniAgent Studio（server + studio-web） | `frontend/` 按 TLD-0014 留在此仓 |
| `portal` | `unic-ai/unicagent-portal-web` | Portal（重写版门户） | 绝不从 `unicagent-frontend/apps/portal` 解析 |
| `frontend` | `unic-ai/unicagent-frontend` | Account（`apps/account`）+ Operations Admin（`apps/admin`） | 单仓覆盖双角色，共享同一发布分支与标签 |
| `ops` | `unic-ai/unicagent-ops-platform` | Operations backend | 主线 `main` |
| `iam` | `unic-ai/unicagent-iam` | IAM | 注意远端 `default_branch` 可能滞后，脚本固定以 `main` 为主线 |
| `ai-gateway` | `unic-ai/unicagent-ai-gateway` | AI Gateway | 2026-10-17 起默认纳入范围，仅在用户明确要求时排除 |

> `unic-ai/unicagent-design` 是前端构建 vendored 依赖库，不作为独立发布角色。

## 常用命令

以下示例中的 `<skill-dir>` 为本技能所在目录（例如 `~/.gemini/config/skills/unicagent-release` 或 `~/.agents/skills/unicagent-release`）。

### 1. 只读预检（`preflight`）

检查全部（或指定）仓库的 `main` 基线（支持可选截止时间）、已有 `release/<version>` 分支状态与关系、已有 `<version>` 标签状态、上一同主版本标签及建议动作：

```sh
# 默认按各仓当前 main 最新提交预检
node <skill-dir>/scripts/gitlab-release.js preflight v0.4.1

# 按截止日期预检（YYYY-MM-DD 默认解析为当日 23:59:59+08:00，也可传完整 ISO-8601 时间戳）
node <skill-dir>/scripts/gitlab-release.js preflight v0.4.1 --until 2026-12-18

# 显式排除某个仓库（例如用户要求排除 AI Gateway）
node <skill-dir>/scripts/gitlab-release.js preflight v0.4.1 --exclude ai-gateway

# 仅检查指定子集（支持 key 或完整 namespace/project）
node <skill-dir>/scripts/gitlab-release.js preflight v0.4.1 --projects studio,portal,ops
```

### 2. 创建或同步发布分支（`prepare-branch`，需先获显式授权）

```sh
# 场景 A：release/<version> 不存在 -> 从已确认的 baseline_sha 创建并回读校验
node <skill-dir>/scripts/gitlab-release.js prepare-branch v0.4.1 \
  --project studio --ref <baseline_sha>

# 场景 B：release/<version> 已存在且落后于 main，用户明确授权将 main 合入 -> 通过 GitLab MR API 合并
# 注意：自动设置 remove_source_branch=false；检测到冲突时中止合并并返回 MR 链接（退出码 2）
node <skill-dir>/scripts/gitlab-release.js prepare-branch v0.4.1 \
  --project studio --ref <main_head_sha> --sync-from-main
```

安全护栏：
- 若 `release/<version>` 已指向 `--ref`，返回 `already_at_target`，幂等复用。
- 若 `release/<version>` 已存在但未传 `--sync-from-main`，脚本拒绝写入，避免误将更晚的 `main` 合入冻结分支。
- `--sync-from-main` 要求 `--ref` 严格等于当前 `main` HEAD，且分支不处于 `ahead` 状态；绝不执行强推或删建分支。

### 3. 创建或重建版本标签（`tag`，需先获显式授权）

```sh
# 场景 A：创建新的附注标签（默认 message 为 "Release <version>"）
node <skill-dir>/scripts/gitlab-release.js tag v0.4.1 \
  --project studio --sha <release_sha>

# 场景 B：同名标签已指向不同提交 -> 必须先展示新旧 SHA 并获单独确认，再传 --replace-existing 与 --expected-old-sha
node <skill-dir>/scripts/gitlab-release.js tag v0.4.1 \
  --project studio --sha <release_sha> \
  --replace-existing --expected-old-sha <old_tag_commit_sha>
```

安全护栏：
- 仅操作本次请求的 `<version>` 标签，绝不触碰其他标签。
- 创建/重建后自动通过 `GET /repository/tags/:tag` 回读 `commit.id`（自动解引用附注标签），确认与 `<release_sha>` 一致。

### 4. 全局只读核验（`verify`）

用于发布写入完成后统一回读，或“仅补登飞书”场景下核对远端分支与标签：

```sh
node <skill-dir>/scripts/gitlab-release.js verify v0.4.1
```

输出各仓的 `branch_exists`、`branch_sha`、`branch_url`、`tag_exists`、`tag_commit_sha`、`tag_annotated`、`tag_url` 及 `branch_tag_match`；若有任一仓库未对齐，退出码为 `1`。

### 5. 提交差异比对（`compare`）与单文件读取（`file`）

用于佐证变更日志、核查排除改动是否在基线内，或查看角色证明文件/迁移账本（无需本地克隆）：

```sh
# 查看上一版本标签到本次发布提交之间的提交与变更文件清单
node <skill-dir>/scripts/gitlab-release.js compare \
  --project studio --from v0.4.0 --to release/v0.4.1

# 读取指定 ref 下的单文件内容（如 Dockerfile、atlas.sum、VERSION、CHANGELOG.md）
node <skill-dir>/scripts/gitlab-release.js file \
  --project studio --path backend/internal/migrations/sql/atlas.sum --ref release/v0.4.1
```

## 底层 GitLab REST API v4 映射

| 操作 | API 端点 |
|---|---|
| 查询项目信息 | `GET /api/v4/projects/:id` |
| 查询分支 / 主线基线 | `GET /api/v4/projects/:id/repository/branches/:branch` |
| 按截止时间查第一父链提交 | `GET /api/v4/projects/:id/repository/commits?ref_name=main&until=<ISO>&first_parent=true` |
| 创建发布分支 | `POST /api/v4/projects/:id/repository/branches` |
| 同步主线到已有发布分支 | `POST /api/v4/projects/:id/merge_requests` + `PUT /api/v4/projects/:id/merge_requests/:iid/merge` |
| 查询 / 创建 / 删除标签 | `GET/POST/DELETE /api/v4/projects/:id/repository/tags[/:tag]` |
| 比对提交与变更文件 | `GET /api/v4/projects/:id/repository/compare?from=<from>&to=<to>&straight=false` |
| 读取单文件原始内容 | `GET /api/v4/projects/:id/repository/files/:file_path/raw?ref=<ref>` |
