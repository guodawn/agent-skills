---
name: unicagent-release
description: "Prepare a coordinated UniAgent code release: create or update release branches and version tags across the application repositories, then create or update the Lark release changelog. Use for version-release preparation, not image deployment."
---

# UniAgent Release

Prepare a traceable, multi-repository release for UniAgent. The release is ready only when every in-scope repository has the requested release branch and tag at its intended commit, and the corresponding Lark changelog has been updated from user-provided material.

Do not build, push images, deploy, change remote environments, or run database migrations. Those are handled by `deploy-uniagent-apps` after release preparation.

## Required inputs

- A version in exactly three-part semantic form with a `v` prefix: `vMAJOR.MINOR.PATCH` (for example, `v0.1.0`). Reject incomplete, four-part, or non-numeric versions rather than silently normalizing them.
- The target code repositories. Before resolving them, read the installed `deploy-uniagent-apps` skill completely. Its role-based repository-discovery rules are authoritative; do not infer a repository from its checkout directory name or sibling layout.
- Manually supplied changelog material. Ask for it before writing the changelog if it is not already provided. At minimum collect: release date or status, release type, changes grouped as Added / Changed / Fixed, compatibility or known issues, validation result, rollback notes, and release owner. Never invent release facts from commit messages.

The normal release scope is the application roles named by `deploy-uniagent-apps`: UniAgent Studio, Portal, Account, Operations Admin, Operations backend, IAM, and the AI Gateway repository (included by default per the 2026-10-17 ruling; exclude it only when the user explicitly asks). Resolve the actual repository for each role using that skill. If multiple roles resolve to one repository, group those roles and prepare one shared release branch and tag for that repository; show every covered role in the evidence. If a role is intentionally excluded, record it and the reason; if a required repository cannot be proved, stop and ask for its path or release artifact.

### Known repository mapping (verified 2026-10-31)

Re-resolve every checkout with `git -C <dir> rev-parse --show-toplevel` and confirm the origin URL before trusting this table; local paths may move. Verification evidence for each role lives in the repository itself (build entrypoint, Atlas `atlas.sum`, `docker/atlas/README.md`), never in the directory name. Check evidence paths on `origin/main` (`git ls-tree -r --name-only origin/main`), since they move between releases.

| Role(s) | Checkout (operator machine) | Origin (GitLab `192.168.1.185`) | Notes |
|---|---|---|---|
| UniAgent Studio (server + studio-web) | `~/project/uniagent-studio` | `unic-ai/unicagent-studio.git` | `frontend/` stays here by TLD-0014 ruling. Evidence: `backend/Dockerfile`, `backend/cmd/server/main.go`, Atlas ledger `backend/internal/migrations/sql/atlas.sum` (moved from `docker/atlas/studio/migrations/` by v0.3.4), `docker/atlas/README.md` |
| Portal (rewritten portal web) | `~/project/unicagent-portal-web` | `unic-ai/unicagent-portal-web.git` | Standalone rewrite of the portal (2026-10-16); default branch `main`. Evidence: root `Dockerfile` (added 2026-10-19 in `4c03c1e`; HTTPS-only nginx image, same deployment contract as the legacy portal). It has no build-and-push script yet, and the `deploy-uniagent-apps` runbook (as of 2026-10-31) still builds `portal-web` from the legacy frontend `apps/portal`; this does not affect source-release preparation |
| Account (`apps/account`) + Operations Admin (`apps/admin`) | `~/project/uni-frontend` | `unic-ai/unicagent-frontend.git` | One repository covering two roles: single shared release branch/tag. The legacy `apps/portal` directory still exists here but is superseded by `unicagent-portal-web`; never resolve the Portal role from it |
| Operations backend | `~/project/uniagent-ops-platform` | `unic-ai/unicagent-ops-platform.git` | Evidence: root `Dockerfile`, `cmd/server/main.go`, Atlas ledger `internal/migrations/sql/atlas.sum` (plus `internal/migrations/legacy-v1-upgrade/`; moved from root `migrations/` by v0.3.4), `docker/atlas/README.md` |
| IAM | `~/project/iam-gateway` | `unic-ai/unicagent-iam.git` | Do not confuse with the third-party `~/project/iam` (marmotedu/iam) |
| AI Gateway | `~/project/unicagent-ai-gateway` | `unic-ai/unicagent-ai-gateway.git` | Part of the normal release scope since the 2026-10-17 ruling; its image is built on the deployment host at deploy time, which does not affect source-release preparation |
| (vendored design library, never a release role) | `~/project/unicagent-design` | `unic-ai/unicagent-design.git` | Vendored into frontend builds |

## Release preparation

1. Preflight every resolved repository without changing it:
   - Read its applicable `AGENTS.md` files.
   - Inspect `git status --short --branch`; preserve user changes and never switch, merge, or write refs in an active checkout. When it is dirty, obtain remote evidence through `ls-remote` or a separate clean checkout rather than fetching into that checkout.
   - In a clean dedicated checkout, fetch `origin` with `main`, `release/<version>` when it exists, and tags. Treat the resulting remote `main` SHA as the starting mainline evidence.
   - Inspect whether `origin/release/<version>` and the local/remote `<version>` tag already exist.
2. Present a concise per-repository plan containing role, repository root, `origin/main` SHA, existing release-branch status, existing-tag status, and the action that will be taken. Obtain explicit approval immediately before making Git mutations or pushing them.
3. Use a temporary worktree or another clean, dedicated checkout for each unique repository; do not switch branches in a user's active working tree. A dedicated clone is suitable when the active checkout is dirty.
4. For each repository, prepare `release/<version>` from the current remote mainline:
   - If it does not exist remotely, create it from `origin/main`.
   - If it already exists, check it out from the remote branch and merge `origin/main` into it. If the merge conflicts, stop for that repository and report the conflict; do not guess a resolution or create/update its tag.
   - Record the resulting release commit SHA.
5. Push each prepared release branch and verify that its remote ref equals the recorded SHA.
6. Make the version tag point to that exact release commit. Use an annotated tag unless the repository documents a different tag convention.
   - A pre-existing tag must be deleted and recreated locally and remotely. This rewrites a shared ref: show the old and new targets and obtain a separate explicit confirmation immediately before deleting the remote tag or force-updating it.
   - Never move or delete tags other than the requested `<version>` tag. Do not force-push the release branch.
   - Push the recreated/new tag, then verify the remote tag resolves to the recorded release SHA. Account for annotated-tag dereferencing when checking the target.
7. Leave failed or partially prepared remote release refs intact for investigation. Do not automatically delete branches, tags, worktrees, or user files as cleanup.

## Lark changelog

Use the Lark Wiki and Lark Doc skills (and their required authentication/permission rules) to create or update the changelog. Prefer explicit `--as user` identity for the user's Wiki and document resources.

- The default template is https://rza5o4tc9h.feishu.cn/wiki/ShCNwPlaziD5ArkURl7cA9QcnKc. Resolve the supplied URL with the Wiki skill under `--as user`; record its object type and parent node instead of assuming its location. If the supplied resource is a Sheet or another non-Docx object, route reading to the matching Lark skill rather than forcing it through Docx APIs.
- Never edit the template document itself; it is a maintained reference only. Every release gets its own document: create a new Docx titled `UnicAgent <version> 发布日志` (for example `UnicAgent v0.1.1 发布日志`) with `--parent-token` set to the resolved template parent node, so it is a sibling of the template. Follow the structure of the most recent release log (发布信息 / 新增 / 改进 / 修复 / 兼容性与已知问题 / 验证与回滚 / 源码发布引用); `UnicAgent v0.1.0 发布日志` is the precedent.
- Compile the release announcement with reference to the git logs of the in-scope repositories (for example `git log <previous tag>..<release ref> --no-merges`): use them to group changes, corroborate the supplied material, and cite per-repository evidence. Supplied changelog material stays authoritative; never invent release facts from commit messages.
- Follow the customer-facing wording rules below; they apply to every release log and announcement derived from it (2026-10-20 user ruling: the announcement is read by customers).
- Add the release at the top of the release-record list, with the exact version and the per-repository commit/tag evidence. Preserve existing entries and comments.
- State whether the record is an internal release or another supplied status, and say explicitly that source-release preparation does not mean image deployment unless deployment evidence is separately provided.
- If the material is incomplete, create no fabricated final entry. Either leave a clearly marked draft section or ask the user for the missing content, according to their stated preference.
- Verify the resulting document by fetching the edited section and return its URL.

### Announcement wording (customer-facing, 2026-10-20 ruling)

The release log doubles as the customer-facing announcement. Treat the 新增 / 改进 / 修复 sections as announcement copy and hold them to product-marketing wording:

- Describe what the user can now do and what value changed ("支持为智能体商品配置可用模型"), not how it was built. Lead each bullet with the feature or outcome, then one short sentence of user benefit where needed.
- Never ship development-status markers such as「开发完成」「开发中」「待上线」in customer-facing sections. State availability as「本次上线」or omit status entirely.
- Keep engineering process out of announcement copy: no code review / CR, refactoring, branch or squash mechanics, deployment-file chores, or tool names that only developers know.
- Internal identifiers stay in internal sections only: repository names, commit hashes, branch/tag names, Atlas migration numbers, and feature-branch titles belong in 源码发布引用 (and, only where operationally required for deployers, in 兼容性与已知问题). Never use them as the headline or body of a 新增 / 改进 / 修复 bullet.
- Refer to surfaces by product name (门户、控制台、运营管理后台、账户中心、UnicAgent Studio、IAM、AI 网关), not by repository nickname.
- git log material is writing evidence, never copy: translate commit subjects into user-visible outcomes, or drop the item if no user-visible outcome exists. Pure process commits (config tweaks, docs-only, chores) either stay out of the announcement or appear only in the internal record.
- When sharing the announcement externally (card image, group message), derive it from the customer-facing sections only; the 发布信息 / 验证与回滚 / 源码发布引用 sections are internal traceability and stay in the log.

## Release announcement card

After the changelog document exists, generate a vertical announcement card image and place it at the top of that document's body, immediately after the title and before the intro blockquote (established with v0.3.2 on 2026-10-20; the card is the announcement's cover, not a footnote).

- Content compiles from the customer-facing changelog sections only: version hero, release-type badge, date, Added highlights, improvements/fixes, module coverage by product name, and the "内部源码发布，未包含镜像部署" status line. Never put repository names, commit hashes, or release-reference tables on the card.
- Visual conventions: white background; the single brand color `#1664ff` (the `--uni-brand` token from the `unicagent-design` checkout) used sparingly — top rule, version hero, item bars, badge; list-plus-bar structure instead of card grids; Chinese copy, left-aligned, 1080px-wide card; avoid template tells (ALL-CAPS eyebrows, middle-dot meta strings, decorative numbering).
- Pipeline: write a standalone HTML file kept in the workspace (for example `<version>-announce-card/card.html`), serve its directory over a local HTTP port (the browser tooling blocks `file://`), capture the `#card` element with the playwright skill wrapper (`screenshot "#card" --filename card.png --hires`), then stop the local server and close the browser.
- `docs +media-insert` always appends at the document end, so positioning needs two steps: first `lark-cli docs +media-insert --doc <document_id> --file ./card.png --align center --width 780 --caption "UnicAgent <version> 发布公告卡片"` (`--file` takes a cwd-relative path; `--as user`), then `lark-cli docs +update --doc <document_id> --command block_move_after --block-id 0 --src-block-ids <image_block_id>` to move the returned image block to the document top. Verify by fetching the document head. Keep the HTML source so future revisions are a re-render, not a redesign.

## Completion evidence

Report a table for every repository with role, repository root, `origin/main` SHA, release branch, resulting release SHA, tag, and remote verification result. Also report excluded/blocked roles, merge conflicts, whether any tag rewrite was approved, the changelog URL, and the announcement-card artifact path (plus its document block when inserted). Do not claim that the software is deployed; this skill prepares the source release only.
