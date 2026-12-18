---
name: unicagent-digital-employee-release
description: 为数字员工引擎 unic-ai/unicagent-digital-employee 准备源码发布，按 main 基线更新 VERSION 和 CHANGELOG.md，创建并推送 release 分支与版本标签，在指定飞书知识库登记发布记录并生成置顶发布公告卡片；支持在显式授权后可选通过 Jenkins API 触发 dev-unicagent-digital 的 4 个服务参数化构建与状态跟进。用于该仓库的版本发布、补登、核对发布记录或按需触发构建。
---

# 数字员工引擎源码发布

- GitLab 仓库为 [unic-ai/unicagent-digital-employee](http://192.168.1.185/unic-ai/unicagent-digital-employee)，默认主线为 `origin/main`。以远端的主机和项目路径确认当前 checkout，允许同一项目的 SSH 或 HTTP(S) 地址。先读仓库 `AGENTS.md`、`README.md` 和 dsh scorecard，再查对应设计与验收证据。
- 飞书目标为[项目知识库](https://rza5o4tc9h.feishu.cn/wiki/KQKAwpXYkip9PQkY4FPcQPOPnOe)的「05 交付与归档」节点 `EaRRwwScYiOVlokkfk0cFYFAnDE`。知识库首页用于定位空间。

## 确定版本和基线

1. 版本使用 `vMAJOR.MINOR.PATCH`，可从用户请求或已核实的发布分支和 `VERSION` 获得。默认使用已获取的 `origin/main`。用户给定截止日期时，按其时区解析，在 `origin/main` 第一父链上取截止时刻的最后一次提交。日期包含当日时，将截止时间设为当日最后一秒，例如 `git log --first-parent -1 --before='<YYYY-MM-DD 23:59:59 +0800>' --format=%H origin/main`，核对提交时间和相邻提交。
2. 用户指定排除某项改动时，核对相关提交的祖先关系以及基线中实际存在的实现。若截止基线已含该改动，先确定合适基线或向用户明确请求如何处理，避免通过变更日志遗漏来掩盖代码范围。
3. 检查远端同名发布分支与版本标签。已有分支先核对基线、版本文件和 SHA，符合本次发布范围便复用。出现分歧时保留已有引用并说明冲突，避免重试时把更晚的主线合入冻结分支。

## 准备 Git 发布

1. 保留活动工作区的改动。需要写入时，使用独立工作树从已核实基线创建 `release/<version>`。
2. 用 `changelog-release-notes` 整理仓库根目录的 `CHANGELOG.md`，同时写入根目录 `VERSION`，内容为带 `v` 的版本号及末尾换行。沿用现有 Changelog 风格和已有版本条目。结合上一可比版本、Git 记录、实现、迁移和验收资料，归纳用户可见变化。若上一标签与基线重合且当前文件是首份版本说明，以已交付的产品基线和部署变化为依据。区分发布记录日期和代码截止日期。
3. 按仓库规则验证拟发布版本并记录结果。提交范围为本次发布所需文件。获得提交和推送授权后推送明确的分支引用，用 `git ls-remote` 确认远端 SHA。用户要求打版本标签时，让标签指向已验证的发布提交并核对远端标签。若同名标签指向不同提交，保留现有标签并报告冲突。
4. 对仅补登飞书的请求，读取并核对已有远端发布分支及其版本说明，直接进入登记。默认授权范围是 Git 源码发布与指定飞书记录；Jenkins 构建为可选步骤，仅在用户显式授权后执行，数据库迁移另按用户指令处理。

## 登记飞书发布记录

1. 确认本次已获飞书登记授权。读取 `lark-wiki`、`lark-doc` 及其适用参考，显式使用 `--as user`。用 `wiki +node-get` 解析项目首页和归档节点，并确认两者的 `space_id` 一致。默认直接在「05 交付与归档」下登记，用户指定了更具体的位置时，先验证该节点。
2. 用 `wiki +node-list` 按父节点列出子文档，按标题「数字员工引擎 <version> 发布日志」和正文中的版本、仓库确认同版记录。已有记录时在原文档定向更新并保留其他内容与评论。查询结果不明确时先核实，避免重复创建或覆盖其他记录。
3. 从远端已验证的发布提交读取 `CHANGELOG.md` 的该版本段落，写明发布日期或状态、用户可见变化、适用的兼容或升级说明，以及本次实际验证结果。附 GitLab 分支链接、发布 SHA、基线 SHA 和已验证的标签（如有）。按实际状态写「源码发布」或填写另有证据支持的部署状态。
4. 新建记录时通过 `lark-doc` 将文档直接创建在已解析的父节点下。写入后回读标题、版本与 Git 引用，并核对文档父节点。响应超时或局部失败时先检查同版记录再修复。返回飞书文档链接、分支和 SHA，并指出仍待处理的步骤。

## 生成并置顶发布公告卡片

飞书发布日志创建完成后，默认生成一张竖版发布公告卡片图，并置顶放在文档标题下方、导语引用块之前（作为封面，而非文末附件）：

1. **内容口径**：仅从面向用户的发布亮点（新增、改进、修复）提炼，包含版本大号主标题（如 `v0.2.0`）、产品名（`数字员工引擎`）、发布类型胶囊标签（如 `功能发布`）、日期及底部状态说明（如 `内部源码发布，镜像构建与部署以流水线结果为准`）；卡片中不放仓库名、commit SHA、分支名或内部迁移编号。
2. **视觉规范**：白色背景、`1080px` 宽竖版、左对齐中文排版、单一品牌色 `#1664ff`（顶部细色条、胶囊边框与文字、大号版本号、列表项左侧竖条），采用「左侧竖条 + 标题/说明」列表结构，克制留白。
3. **渲染与置顶**：在临时目录编写独立 `card.html`，经本地临时 HTTP 服务以 2 倍像素比（`scale=2`）对 `#card` 精准截屏生成 `card.png` 后关闭服务与浏览器；使用 `lark-cli docs +media-insert --doc <document_id> --file ./card.png --align center --width 780 --caption "数字员工引擎 <version> 发布公告卡片" --as user` 上传（注意 `--file` 须为 cwd 相对路径且 `--doc` 传 `document_id`），再通过 `lark-cli docs +update --doc <document_id> --command block_move_after --block-id 0 --src-block-ids <image_block_id> --as user` 移至文档顶部，最后用 `docs +fetch` 回读确认图片位于标题与导语之间。

## 触发 Jenkins 构建（可选 / 显式授权执行）

Jenkins 构建为**可选步骤，默认不自动触发**。仅当用户明确要求执行构建，且目标版本的远端 `<version>` 标签已核验存在、并向用户确认【目标版本号 + 待触发的服务清单】获得显式授权后执行。

1. **只读预检**：先运行 `node <skill-dir>/scripts/jenkins-build.js preflight`，读取本机受保护凭据 `~/.config/jenkins/uwf-devops.env`（`chmod 600`，含 `JENKINS_URL`、`JENKINS_USER`、`JENKINS_API_TOKEN`；严禁将 Token 写入技能文件、仓库或记忆），验证 Jenkins API 连通性、鉴权状态及 `dev-unicagent-digital` 任务的 `demo` / `tag` 参数定义。
2. **按序触发参数化构建**：优先通过 Jenkins API（`POST http://192.168.1.42:8080/job/dev-unicagent-digital/buildWithParameters`）依次触发以下 4 个服务（用户可指定子集；任务已配置 `DisableConcurrentBuildsJobProperty` 禁止并发，触发后按序排队串行执行）：
   1. `connector-proxy`（注意参数值为 `connector-proxy`，非 `connect-proxy`）
   2. `web`
   3. `platform`
   4. `runner`
   - 推荐执行：`node <skill-dir>/scripts/jenkins-build.js trigger <version> [--services connector-proxy,web,platform,runner] [--wait]`，每次传入 `demo=<服务名>`、`tag=<version>`（如 `v0.2.0`）。
   - 仅在 Jenkins API 不可用或鉴权不可达时，回退至浏览器打开 `http://192.168.1.42:8080/job/dev-unicagent-digital/build?delay=0sec` 按相同顺序与参数手动触发。
   - 若触发请求超时或响应不明确，先执行 `status` 查明队列与最新构建号，切勿盲目重复触发。
3. **跟进状态与失败处理**：
   - 使用 `node <skill-dir>/scripts/jenkins-build.js status --tag <version> [--wait]` 跟进每个服务的构建号、执行状态与最终结果（`SUCCESS` / `FAILURE` / `ABORTED`）。
   - 任一服务构建或部署失败时，立即中止后续自动操作，使用 `node <skill-dir>/scripts/jenkins-build.js console <build_number> --tail 120` 拉取报错日志并在回执中附带完整失败摘要，**严禁在发版流程中顺手修改任何源码、Dockerfile 或部署清单**。
4. **回执补充**：本次若执行了 Jenkins 构建，结果回执须一并汇总每个服务的构建号、传入参数（`demo`、`tag`）、构建链接与最终结果；若未触发，明确说明本次仅完成源码发布与飞书登记。
