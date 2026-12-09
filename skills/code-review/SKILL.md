---
name: code-review
description: Review GitLab merge requests for spec alignment and code quality, verify the exact MR diff in an isolated worktree, and report evidence-backed findings. Use for GitLab MR review, CR, or 审查 requests. Includes browser-based comment publishing when requested.
---

# GitLab MR code review

## Establish the review scope

- Read the MR's project, IID, source, target, head SHA, description and linked requirements. Match the project to a Git remote before fetching. Use the actual target branch for this MR.
- With existing Git access, fetch `refs/merge-requests/<IID>/head` from the target project remote. Capture its SHA from `FETCH_HEAD` before another fetch, then fetch the actual target branch. Compare against the MR's diff base SHA when available or compute the merge base with the fetched target. Confirm the head SHA and diff scope against GitLab. Resolve a failed fetch, mismatched SHA, or unexpected empty diff before reporting a verdict.
- Use a uniquely named detached worktree at the verified head for reads and checks. Follow the host's worktree location and attachment rules. Preserve the user's working tree. Remove review-owned temporary files and worktrees when done.
- Read the target repository's applicable guidance and verify commands against that checkout. For UniAgent Studio, also consult [the Studio checklist](references/uniagent-studio.md).

## Review on two axes

1. **Spec** — trace required behavior, missing cases, and scope changes to the MR description or linked requirements. Quote or cite each relevant requirement. Record when the spec is unavailable and continue the standards review.
2. **Standards** — trace changed behavior through callers, auth boundaries, error handling, persistence and tests as relevant. Check compatibility and deployment impact for contract, config or schema changes. Mention maintainability issues when the diff introduces a concrete cost.

Read the full diff and confirm each candidate against reachable code and repository rules. Run the smallest relevant verification first and expand with impact. Record the commands and whether each passed, failed, or could not run. Where a baseline failure could affect the verdict, compare against the target with the same check when practical.

## Report and audit

- Lead with the reviewed scope, head SHA, and a recommendation of `Approve`, `Approve with nits`, or `Request Changes`. Group findings by **Spec** and **Standards**, then by severity within each group.
- Put correctness, security, data-loss, contract gaps and broken required checks at blocking severity when supported by evidence. Use major for consequential improvements and minor for localized polish. A blocker requires `Request Changes`. Call out pre-existing issues only as context, unless the change makes them newly reachable or worse.
- Anchor each finding to the changed line that introduces or exposes it. Include the trigger, concrete impact, evidence from code or verification, and a fix direction.
- Before returning or publishing, verify the anchors against the diff, the spec citations against their sources, and the verdict against the findings. Include failed and unrun checks in the report.

## Publish a GitLab comment

Return the review to the user by default. When the user authorizes posting it, confirm the MR still has the reviewed head and check the discussion for an existing identical report before submitting or retrying.

Use a signed-in browser session or [the Playwright publisher](references/gitlab-publishing.md) to post the report as a regular MR comment. Verify that the comment is visible and link to it when possible. If submission times out or its result is unclear, inspect the MR discussion before attempting another submit.
