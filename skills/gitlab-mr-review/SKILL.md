---
name: gitlab-mr-review
description: Review and comment on a GitLab merge request of this repository. Use when the user asks to review, CR, or 审查 a merge request / MR / PR (typically a 192.168.1.185 GitLab URL), covering fetching the MR head without an API token, isolated verification in a throwaway worktree, two-axis review (spec alignment + standards), severity-calibrated reporting with evidence discipline, and posting the comment back to GitLab via the browser session.
---

# GitLab MR Code Review

Review a merge request end to end: fetch it without credentials, verify it in
isolation, review it along two axes, and post a severity-calibrated review
comment back to the MR.

Distilled from a full review of MR !2 (Feature/llm gateway) plus patterns from
the highest-installed review skills in the open ecosystem (mattpocock/skills
code-review, obra/superpowers requesting-code-review, warpdotdev/common-skills
review-pr); commands below are the ones that actually worked on this machine.

## Review axes

A change can pass one axis and fail the other — report them separately so
neither masks the other:

- **Spec**: does the code do what the MR description / linked issue claims,
  no more, no less?
- **Standards**: does the code conform to this repo's governance chain, the
  smell baseline below, and the repo-specific failure checklist?

## Workflow

### 1. Fetch the MR head without an API token — fail fast

This machine has no glab CLI and no GitLab API token for 192.168.1.185, but SSH
access to `origin` is enough — GitLab exposes every MR as a ref:

```bash
git fetch origin "refs/merge-requests/<N>/head:mr-<N>"   # must succeed first
git rev-parse mr-<N>                                     # ref resolves
git merge-base mr-<N> origin/main                        # MR target branch, usually main
git log --oneline <base>..mr-<N>
git diff --stat <base>..mr-<N>
```

A failed fetch, unresolvable ref, or empty diff must abort the review here —
not deep inside the workflow. Cross-check author, source/target branch, commit
count, and changed-file count against the MR web page (see step 8), so the
reviewed ref is really the MR head. While on the MR page, capture the title,
description, and linked issues — that is the **spec** for axis 1.

### 2. Isolate in a throwaway worktree — review read-only

The main worktree usually carries concurrent user work. Never check an MR ref
out over it, and never mutate the user's working tree during review.

```bash
git worktree add /tmp/mr<N>-review mr-<N>
# ... review and verify here; use git show / git diff for history, never move HEAD ...
git worktree remove --force /tmp/mr<N>-review && git branch -D mr-<N>
```

### 3. Load the governance chain for the touched areas

Root `AGENTS.md` → area `AGENTS.md` (e.g. `backend/AGENTS.md`, plus
`backend/modules/AGENTS.md` for module-boundary work). For backend changes these
rules are load-bearing for review:

- `backend/scripts/routes.baseline` and `backend/openapi.yaml` are reviewed
  contract artifacts. They must be regenerated with the owning command
  (`bash scripts/dump-routes.sh > scripts/routes.baseline`,
  `go run ./cmd/genopenapi openapi.yaml`), never hand-edited.
- A new public route ripples to: `routes.baseline` regen, the surface's
  `RegisterOpenAPI` seam (e.g. `bff/admin/openapi.go`), per-surface inventories
  (e.g. `bff/admin/routes.tsv`), `openapi.yaml`, and
  `frontend/packages/api` consumers. Missing any of these is a contract gap.
- New env vars follow the `STUDIO_` prefix convention and must land in
  `docker/.env*.example` plus `docs/operations/apps-environment-configuration.md`
  (the generated configuration catalog reads those files).
- "Add focused tests near behavior changes" — absent tests on new behavior is a
  review finding, not a nicety.

### 4. Review the diff — spec pass, then standards pass

Read the full diff file by file. Run the **spec pass** first: requirements the
MR description promises that are missing or partial; behavior that wasn't asked
for (scope creep); requirements that look implemented but are wrong. Quote the
description line for each finding. If the MR has no description, note
"no spec available" and review standards only.

Then the **standards pass**: the repo-specific checklist below, plus the
general dimensions and smell baseline. Verify each suspicion against real code
before reporting it (e.g. open `pkg/httpx/error_resp.go` before claiming error
leakage; confirm the auth middleware group covers new routes) — never report on
code you didn't actually read.

General dimensions (repo governance chain takes precedence on conflicts):

- **Correctness**: clear bugs, edge cases, off-by-one, nil/empty handling,
  concurrency.
- **Error handling**: errors wrapped/mapped, no swallowed or opaque failures.
- **Security**: injection, authz coverage, secret handling.
- **Tests**: tests verify real behavior, not mock round-trips; only ask for a
  new test when it exercises a distinct code path or edge case — not for
  trivially-varied inputs already covered.
- **Production readiness**: migration strategy for schema changes, backward
  compatibility, docs/env-var updates, observability.

Smell baseline (Fowler, condensed; applies even where the repo documents
nothing). Always judgement calls, never hard violations; a documented repo
standard overrides the baseline; skip anything tooling already enforces:

- **Duplicated Code** → extract the shared shape.
- **Speculative Generality** (abstraction/hooks for needs the spec doesn't
  have) → delete until a real need shows.
- **Primitive Obsession** (a string/primitive standing in for a domain
  concept) → give the concept its own type.
- **Data Clumps** (same fields travelling together) → bundle into one type.
- **Shotgun Surgery** (one change scattered across many files) → gather into
  one module; **Divergent Change** (one module edited for unrelated reasons) →
  split.
- **Mysterious Name** → rename; **Feature Envy** → move the method onto the
  data it envies; **Repeated Switches** → polymorphism or one shared map.

Recurring failure modes seen in this repository:

- **Hand-edited `routes.baseline`**: `dump-routes.sh` sorts with `LC_ALL=C`, so
  entries must sit in sorted position; hand-inserting a block under its path
  group fails the `diff scripts/routes.baseline -` gate. Always ask for a
  regen.
- **Opaque 500s**: only `errorx.StatusError` carries a business code through
  `httpx.InternalError`; any raw error (e.g. an outbound `*APIError`) becomes a
  generic 500 with no detail logged. Outbound adapters must map upstream status
  codes and log the detail server-side.
- **Go conversion bugs**: `string(intVar)` / `string(rune(intVar))` produce
  control characters, not digits — require `strconv.Itoa` or `fmt.Sprintf`.
- **Unencoded query concatenation** (`"?key=" + key`): require `url.Values`.
- **Dead code**: unwired API wrappers, unused exported types, and
  non-conventional files (e.g. `package.info`) are change-discipline findings;
  ask to drop them until a consumer exists.
- **Auth coverage**: admin routes must mount under `adminAuthMW()` groups
  (`bff/admin/routes.go`), same as existing admin surfaces.
- **Bootstrap config**: `os.Getenv` at bootstrap is the accepted pattern; flag
  empty-value behavior that yields confusing runtime errors (e.g. missing base
  URL → `unsupported protocol scheme`) instead of failing fast or warning.

### 5. Verify in the worktree

Run the smallest relevant check first, expand by blast radius
(`backend/AGENTS.md`):

```bash
cd /tmp/mr<N>-review/backend
"$(go env GOROOT)/bin/gofmt" -l <changed dirs>   # gofmt is not on PATH here
go build ./...
go vet ./<affected>/...
go test -gcflags="all=-N -l" ./<affected>/...    # Mockey tests need disabled inlining
bash scripts/dump-routes.sh | diff scripts/routes.baseline -   # route changes
go run ./cmd/genopenapi /tmp/regen.yaml && diff openapi.yaml /tmp/regen.yaml
```

Report every check that could not be run; never present an unrun or partial
check as passing.

### 6. Report format

Calibration first — not everything is critical:

- 🔴 must fix = broken gates, contract gaps, clear bugs, security or data-loss
  risk. 🟠 strongly suggested = architecture problems, missing error handling,
  test gaps. 🟡 minor = style, polish, opportunistic improvements. Never mark a
  nitpick 🔴; never pad severity.
- For a clearly-v0 / first-cut implementation, frame robustness suggestions
  (timeouts, retries, lifecycle) as optional follow-ups, not blockers — unless
  they risk correctness, security, or data loss.
- A finding the diff doesn't introduce (untouched pre-existing code) goes in
  the summary paragraph, not as a numbered finding.

Structure:

1. Verdict (`Approve` / `Approve with nits` / `Request Changes`) + one-line
   rationale + scope sentence (commits, files, insertions). Any 🔴 finding
   forces `Request Changes` — verdict and findings must agree.
2. ✅ Strengths: 2–4 specific things done well (file:line). Accurate praise
   makes the rest of the report trusted.
3. Findings grouped by severity under `## Spec` and `## Standards` headings.
   Each finding: `file:line` **must be a line that exists in the MR diff**, the
   evidence (ideally a reproduced command and its output), why it matters, and
   a concrete fix suggestion.
4. ✅ Passed checks with the commands that were run.
5. Write the report to a temp `.md` file first (e.g. `/tmp/cr-report-mr<N>.md`);
   it doubles as the comment body.

Do: give a clear verdict; be specific (file:line); explain why each issue
matters. Don't: say "looks good" without checking; review code you didn't read;
be vague ("improve error handling"); hedge the verdict.

### 7. Pre-post audit

Before posting, re-check as a list, not by feel: every finding's file:line
appears in the MR diff; every 🔴/🟠 finding has reproduced evidence or verified
code reading; the verdict matches the severity counts; spec findings quote the
description. Fix the report, not just notice the error.

### 8. Post the comment without an API token

agent-browser can reuse the user's Chrome login state. A plain named session
starts a fresh profile and lands on the GitLab sign-in page; only
`--profile Default` carries the session cookie.

```bash
npx -y agent-browser skills get core          # load the command reference first
export AGENT_BROWSER_SESSION="mr<N>-cr"
npx -y agent-browser --profile Default open "<MR URL>"
npx -y agent-browser get title                # confirm logged in and on the MR
npx -y agent-browser press End && npx -y agent-browser scroll down 800
npx -y agent-browser snapshot -i | grep -i textbox   # get the comment box ref
npx -y agent-browser fill @<ref> "$(cat /tmp/cr-report-mr<N>.md)"
npx -y agent-browser snapshot -i              # re-snapshot; find the "Comment" submit button
npx -y agent-browser click @<submit-ref>
```

Verify the post succeeded before cleanup: a fresh snapshot must show the report
rendered as a posted note (section headings plus "Edit comment" /
"Reply to comment" buttons) and an emptied textbox. Then close every session you
opened (`agent-browser close` under each `AGENT_BROWSER_SESSION`) and remove
temp files.

## Done when

The review comment is visibly posted on the MR; findings are severity-graded
with reproduced evidence, split by spec/standards axis; the verdict is
consistent with the findings; verification results are reported faithfully,
both passed and failed; and all throwaway worktrees, MR refs, temp files, and
browser sessions are cleaned up.
