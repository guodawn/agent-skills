---
name: unicagent-release
description: "通过 GitLab REST API 为 UniAgent 跨多仓库准备源码发布（预检基线、创建或同步 release 分支、打附注版本标签并回读核验），在飞书知识库登记发布日志并生成置顶发布公告卡片，并支持在显式授权后通过 Jenkins API 触发 UnicAgent 生产环境 8 个服务的参数化构建与状态跟进。不负责集成环境 SSH 部署、远程配置同步或数据库迁移。"
---

# UniAgent 多仓库源码发布

通过 GitLab REST API 准备可追溯的 UniAgent 多仓库源码发布：确保范围内每个仓库的 `release/<version>` 分支与 `<version>` 标签都精确指向已确认的发布提交，并基于用户提供的发布素材在飞书知识库登记发布日志与置顶公告卡片。

- **职责边界**：本技能负责多仓库源码发布准备、飞书发布日志与公告卡片登记，以及按需/显式授权触发的 **UnicAgent 生产环境 Jenkins 构建**。不执行本地 Docker 构建、集成环境 SSH 部署、远程 `.env.apps` 配置变更或数据库迁移（这些由 `deploy-uniagent-apps` 负责）。
- **GitLab 访问方式**：所有 GitLab 读/写/核验均通过本技能内置脚本 `scripts/gitlab-release.js` 调用 GitLab REST API v4 完成，凭据来自环境变量或 `~/.config/gitlab/uwf.env`（详见 [references/gitlab-api.md](references/gitlab-api.md)），无需本地仓库 checkout、切换分支或临时 worktree。
- **Jenkins 访问方式**：触发生产环境构建优先通过本技能内置脚本 `scripts/jenkins-build.js` 调用 Jenkins REST API（读取受保护凭据 `~/.config/jenkins/uwf-devops.env`，详见 [references/jenkins-build.md](references/jenkins-build.md)），仅在 API 不可用时回退浏览器操作。
- **飞书参考模板**：[UniAgent 发布日志模板](https://rza5o4tc9h.feishu.cn/wiki/ShCNwPlaziD5ArkURl7cA9QcnKc)（只读参考，严禁直接编辑模板本身）。

## 发布范围与仓库映射

默认发布范围遵循 `deploy-uniagent-apps` 定义的应用角色（6 个仓库覆盖 7 个角色；AI Gateway 自 2026-10-17 起默认纳入，仅在用户明确要求时排除）。多个角色落在同一仓库时合并准备一套共享发布分支与标签，并在证据中列出全部覆盖角色。

| Key | 角色 | GitLab 项目（`192.168.1.185`） | 说明 |
|---|---|---|---|
| `studio` | UniAgent Studio（server + studio-web） | `unic-ai/unicagent-studio` | `frontend/` 按 TLD-0014 留在此仓 |
| `portal` | Portal（重写版门户） | `unic-ai/unicagent-portal-web` | 独立重写门户，绝不从 `unicagent-frontend/apps/portal` 解析 |
| `frontend` | Account（`apps/account`）+ Operations Admin（`apps/admin`） | `unic-ai/unicagent-frontend` | 单仓覆盖双角色，共享同一发布分支与标签 |
| `ops` | Operations backend | `unic-ai/unicagent-ops-platform` | 主线 `main` |
| `iam` | IAM | `unic-ai/unicagent-iam` | 固定以 `main` 为主线（忽略可能滞后的远端 `default_branch`），勿与第三方 `marmotedu/iam` 混淆 |
| `ai-gateway` | AI Gateway | `unic-ai/unicagent-ai-gateway` | 默认纳入源码发布；部署期在目标宿主机本地构建 |

> `unic-ai/unicagent-design` 为前端 vendored 依赖库，不作为发布角色。若需核实某角色归属，先查 `deploy-uniagent-apps` 并用 `scripts/gitlab-release.js file` 核验目标仓 `main` 上的构建入口或迁移账本（如 `Dockerfile`、`atlas.sum`）；排除角色须记录原因，无法证明的必需仓库应先向用户确认。

## 确定版本、基线与输入

1. **版本校验**：版本号必须严格为带 `v` 前缀的三段语义化版本 `vMAJOR.MINOR.PATCH`（如 `v0.4.1`）。拒绝残缺、四段或非数字版本，不要静默改写。
2. **只读预检**：运行 `node <skill-dir>/scripts/gitlab-release.js preflight <version>`（可按需加 `--until <YYYY-MM-DD|ISO8601>`、`--projects`、`--exclude`），一次获取各仓的 `main` 基线提交、已有 `release/<version>` 状态与相对关系、已有 `<version>` 标签状态及同主版本前序标签。
3. **截止时间与排除项核查**：
   - 用户给出截止日期时，按用户时区解析；包含当日时默认取当日 `23:59:59+08:00`，通过 API `first_parent=true` 取主线第一父链上的最后一次提交，并核对提交时间与相邻提交。
   - 用户指定排除某项改动时，用 `compare` 核对相关提交是否已包含在基线中；若已包含，先与用户确认调整基线或处理方案，绝不通过变更日志漏写来掩盖代码范围。
4. **复用与分歧判断**：若远端已存在 `release/<version>` 或 `<version>`，先核对其 SHA 与当前基线关系。符合本次发布范围（如重试或补登）时直接复用；存在分歧或属于已冻结分支时保留现状并向用户说明，避免重试时误将更晚的 `main` 合入冻结分支。
5. **变更日志素材**：写日志前向用户收集人工提供的发布素材（若尚未提供），至少包含：发布日期或状态、发布类型、按「新增 / 改进 / 修复」分组的变更要点、兼容性与已知问题、验证结果、回滚说明及发布负责人。绝不凭提交记录杜撰发布事实。

## 通过 GitLab API 准备发布分支与标签

1. **审批前计划表**：输出逐仓计划表（角色、GitLab 项目、基线 SHA、已有分支状态、已有标签状态、拟执行操作）。在执行任何 GitLab 写 API 前，必须先获得用户**明确授权**。
   - 对“仅补登飞书”的请求，直接执行 `verify <version>` 核对已有远端分支与标签，跳过写操作直接进入飞书登记。
2. **创建或同步发布分支**：逐仓调用 `prepare-branch <version> --project <key> --ref <baseline_sha>`：
   - 分支不存在：通过 API 从 `<baseline_sha>` 创建 `release/<version>` 并回读验证 SHA 一致。
   - 分支已存在且 SHA 一致：幂等复用。
   - 分支已存在且用户明确授权将当前 `main` 合入：追加 `--sync-from-main`，脚本通过 GitLab MR API 创建并合并 `main -> release/<version>`（固定 `remove_source_branch=false`）。若检测到合并冲突（退出码 `2`），立即停止该仓库并报告 MR 链接，绝不猜测解决冲突，也不创建或更新其标签。绝不强推或静默删建发布分支。
3. **创建或重建版本标签**：逐仓调用 `tag <version> --project <key> --sha <release_sha>`，创建附注标签（默认消息 `Release <version>`），并自动回读校验 `commit.id`（解引用后的提交 SHA）等于 `<release_sha>`。
   - 若 `<version>` 标签已指向不同提交，属于改写共享引用：必须先展示新旧目标 SHA 并获得**单独明确确认**，再传 `--replace-existing --expected-old-sha <old_sha>` 删除并重建。
   - 绝不移动或删除 `<version>` 以外的任何标签。
4. **统一核验与容错**：全部写入完成后运行 `verify <version>` 确认所有仓库的分支存在、标签存在且 `branch_sha === tag_commit_sha`。任何仓库失败或部分完成时，保留现有远端引用以便排查，绝不自动删除分支或标签做清理。

## 登记飞书发布日志

读取 `lark-wiki`、`lark-doc` 及其认证参考，显式使用 `--as user` 身份操作用户知识库与文档：

1. **解析目标位置并查重**：
   - 用 `wiki +node-get` 解析模板链接，记录其 `space_id`、对象类型与父节点 token（若遇到 Sheet 等非 Docx 资源，按对象类型路由到对应 Lark skill）。严禁修改模板文档本身。
   - 用 `wiki +node-list` 列出父节点下现有子文档，按标题 `UnicAgent <version> 发布日志` 核对是否已有同版记录：若已存在，在原文档定向更新并保留其他内容与评论；若不存在，直接以 `--parent-token` 在该父节点下新建 Docx（与模板同级）。
2. **编写与佐证**：
   - 沿用最新正式发布日志的结构（发布信息 / 新增 / 改进 / 修复 / 兼容性与已知问题 / 验证与回滚 / 源码发布引用，以 `UnicAgent v0.1.0 发布日志` 为范例），将本次记录置于顶部并保留已有条目与评论。
   - 用 `scripts/gitlab-release.js compare --project <key> --from <prev_tag> --to <release_ref>` 获取各仓变更提交，仅用于归类、佐证用户提供的素材及补充引用证据，严禁编造未提供的发布事实。
   - 明确写明发布状态（如「内部源码发布」或用户指定的其他状态），并显式注明「源码发布准备不包含镜像部署」（除非另行提供部署证据）。素材不完整时不得编造终稿，按用户意愿保留明确标注的草稿段或等待补齐。
   - 在「源码发布引用」中给出各仓 GitLab 分支链接、标签链接与发布 SHA。
3. **回读确认**：写入完成后通过 `docs +fetch` 回读关键段落与标题，确认无误并返回文档链接。若接口超时或局部失败，先查父节点下已有同版记录再修复，避免重复建档。

### 面向客户的公告措辞规范（2026-10-20 裁定）

发布日志中的「新增 / 改进 / 修复」同时作为对外客户公告文案，须满足产品发布口径：

- **写用户价值而非实现细节**：说明用户现在能做什么、获得了什么变化（如「支持为智能体商品配置可用模型」），每条以功能或结果开头，必要时补一句简短的用户收益。
- **禁止开发态标记**：面向客户的段落中不得出现「开发完成」「开发中」「待上线」等词，统一表述为「本次上线」或省略状态词。
- **剔除研发过程词**：不写代码评审 / CR、重构、合入 / squash、部署配置杂项或仅研发内部使用的工具名。
- **内部标识隔离**：仓库名、commit SHA、分支/标签名、Atlas 迁移编号、特性分支标题仅放在「源码发布引用」（以及部署人员必需时放在「兼容性与已知问题」），绝不出现在「新增 / 改进 / 修复」的标题或正文中。
- **统一使用产品面名称**：称呼为「门户、控制台、运营管理后台、账户中心、UnicAgent Studio、IAM、AI 网关」，不使用仓库简称。
- **提交日志只作证据不作原文**：将 commit 主题翻译为用户可见结果，无用户可见变化的纯工程提交不写入对外亮点。
- **对外分发边界**：制作公告卡片或群消息时仅从面向客户段落提炼，「发布信息 / 验证与回滚 / 源码发布引用」仅保留在发布日志内部。

## 生成并置顶发布公告卡片

飞书发布日志创建完成后，生成一张竖版发布公告卡片图并置顶放在文档标题下方、导语引用块之前（作为封面，而非文末附件）：

1. **内容口径**：仅从面向客户段落提炼，包含版本大号主标题、发布类型胶囊标签、日期、「新增」亮点、改进/修复摘要、按产品名列出的覆盖模块及「内部源码发布，未包含镜像部署」状态行；卡片中绝不放仓库名、commit SHA、分支名或源码引用表。
2. **视觉规范**：白色背景、`1080px` 宽竖版、左对齐中文排版、单一品牌色 `#1664ff`（顶部细色条、版本号、列表项左侧竖条、胶囊标签），采用「左侧竖条 + 标题/说明」列表结构（避免卡片网格、全大写英文眉标、中点拼接元信息、装饰性序号等模板味）。
3. **渲染与置顶流水线**：
   - 在工作区保存独立 `card.html`（如 `<version>-announce-card/card.html`，保留源码便于后续微调复渲染），通过本地临时 HTTP 服务加载（避免浏览器拦截 `file://`），用 Playwright 技能对 `#card` 以 2 倍像素比（`--hires` / `scale=2`）精准截屏生成 `card.png`，随后关闭临时服务与浏览器。
   - 先用 `lark-cli docs +media-insert --doc <document_id> --file ./card.png --align center --width 780 --caption "UnicAgent <version> 发布公告卡片" --as user` 上传（注意 `--file` 须为 cwd 相对路径且 `--doc` 传 `document_id`），再执行 `lark-cli docs +update --doc <document_id> --command block_move_after --block-id 0 --src-block-ids <image_block_id> --as user` 将图片块移至文档顶部，最后用 `docs +fetch` 回读确认图片位于标题与导语之间。

## UnicAgent 生产环境 Jenkins 构建（按需 / 显式授权执行）

生产环境 Jenkins 构建属于高影响操作：**默认不自动触发**，仅在目标版本的 GitLab 发布分支与 `<version>` 标签均已核验通过（或用户单独请求仅触发已有 `<version>` 标签的生产构建），且用户明确授权目标服务列表、版本号 `<version>` 与 `adminUser` 后执行。

1. **只读预检**：先运行 `node <skill-dir>/scripts/jenkins-build.js preflight` 验证 Jenkins API 连通性、CSRF Crumb、8 个 Job 可构建状态及 `adminUser` / `tag` 参数定义，向用户展示待触发清单与参数并获取显式授权。
2. **依次触发 8 个服务参数化构建**：优先通过 Jenkins API（`POST http://192.168.1.42:8080/job/<pipelinename>/buildWithParameters`，读取本机受保护凭据 `~/.config/jenkins/uwf-devops.env`）按以下顺序触发，每次传入 `adminUser=gongjinxiang`（用户另指定时覆盖）与 `tag=<version>`（如 `v0.1.0`）：
   1. `prod-account-web`（回退 URL：`http://192.168.1.42:8080/job/prod-account-web/build?delay=0sec`）
   2. `prod-iam-gateway`（回退 URL：`http://192.168.1.42:8080/job/prod-iam-gateway/build?delay=0sec`）
   3. `prod-agentstudio-server`（回退 URL：`http://192.168.1.42:8080/job/prod-agentstudio-server/build?delay=0sec`）
   4. `prod-agentstudio-web`（回退 URL：`http://192.168.1.42:8080/job/prod-agentstudio-web/build?delay=0sec`）
   5. `prod-ai-gateway`（回退 URL：`http://192.168.1.42:8080/job/prod-ai-gateway/build?delay=0sec`）
   6. `prod-ops-admin-web`（回退 URL：`http://192.168.1.42:8080/job/prod-ops-admin-web/build?delay=0sec`）
   7. `prod-uniagent-ops-platform`（回退 URL：`http://192.168.1.42:8080/job/prod-uniagent-ops-platform/build?delay=0sec`）
   8. `prod-portal-web`（回退 URL：`http://192.168.1.42:8080/job/prod-portal-web/build?delay=0sec`）
   - 推荐执行：`node <skill-dir>/scripts/jenkins-build.js trigger <version> --admin-user gongjinxiang`（或追加 `--wait` 轮询至结束；详解见 [references/jenkins-build.md](references/jenkins-build.md)）。
   - 仅在 Jenkins API 不可用或鉴权不可达时，按相同顺序与参数回退到浏览器打开上述 URL 触发。
   - 触发若遇超时或响应不明确，先执行 `status` 查明最新构建号与参数，切勿盲目重复触发。
3. **跟进构建状态与结果**：通过 `node <skill-dir>/scripts/jenkins-build.js status --tag <version> [--builds <job=num,...>] [--wait]` 跟进每个服务的构建号、执行状态与最终结果（`SUCCESS` / `FAILURE` / `ABORTED` / 等待审批 `PAUSED_PENDING_INPUT`）。若某个服务进入人工审批阶段，明确提示联系 `adminUser` 审批；若失败，使用 `console --job <name> --build <num>` 拉取末尾日志汇报失败原因。

## 完成证据

发布完成后按表格汇报：
- **GitLab 源码发布**：每个仓库的角色、GitLab 项目链接、基线 SHA、发布分支及链接、最终发布 SHA、标签及链接、GitLab API 核验结果；以及排除/阻塞角色、合并冲突、是否执行了标签重写确认。
- **飞书记录与公告卡片**：飞书发布日志链接、公告卡片文件路径与文档置顶块验证结果。
- **生产环境 Jenkins 构建（如本次已触发）**：每个服务的 Job 名、构建号、传入参数（`adminUser`、`tag`）、最终结果、耗时与构建链接（以及审批等待或失败摘要）。若本次未触发生产构建，明确说明仅完成源码发布准备，不包含镜像构建与部署。
