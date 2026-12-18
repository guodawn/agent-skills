# skills

This repository stores reusable Codex skills tracked in git for review and sharing.

## Layout

- `skills/`: skill definitions copied into this repository.
- `skills/<skill-name>/SKILL.md`: the main instruction file for each skill.
- `AGENTS.md`: contributor guidance for updating this repository.

## Included Skills

- `awesome-design-md`: curated library of 84+ Stitch-format `DESIGN.md` design systems extracted from real websites (Linear, Vercel, Stripe, Apple, Claude, Notion, etc.) for applying brand visual identities to UI projects.
- `changelog-release-notes`: guidance for drafting changelogs and release notes from repository evidence.
- `create-github-issue`: guidance for creating a GitHub issue from conversation context and switching to a linked branch.
- `create-github-pull-request-from-specification`: guidance for creating a GitHub pull request from a written specification.
- `fireworks-tech-graph`: create precise SVG technical diagrams (architecture, UML, agent, cloud, workflow), export PNG or offline HTML, and animate semantic SVGs to GIF.
- `generate-implementation-design`: guidance for turning a PRD into a Chinese implementation design document using staged clarification, a fixed template, and C4-oriented HLD/LLD structure.
- `generate-prd`: guidance for turning rough product requests into complete Chinese PRD documents.
- `grill-me`: a relentless interview workflow to stress-test and sharpen a plan or design.
- `html-diagram`: self-contained interactive HTML diagrams whose layout, notation, and interaction clarify relationships, sequence, topology, state, hierarchy, or quantitative structure.
- `requirements-analysis`: end-to-end business analysis delivery for process-heavy, compliance-bound systems — baseline and unknowns, a BRD with same-source AS-IS/TO-BE swimlanes, feature-to-story slicing by process stage, story cards with six-category acceptance criteria, and low-fidelity wireframes.
- `ship`: run regression tests, commit all changes, and push to remote in one step.
- `tramstop-skill` (电车站): empirical de-AI writing methodology (4-layer diagnosis + structural surgery and real experience injection).

### GitLab 研发流程相关

- [`unicagent-release`](skills/unicagent-release/SKILL.md): prepare a coordinated UniAgent multi-repository source release via GitLab REST API (release branches, annotated version tags, Lark release log & pinned announcement card), with optional explicit-auth production Jenkins parameterized builds via API.
- [`unicagent-digital-employee-release`](skills/unicagent-digital-employee-release/SKILL.md): prepare a digital employee engine (`unic-ai/unicagent-digital-employee`) source release (release branch, version tag, Lark release log & pinned announcement card), with optional explicit-auth Jenkins parameterized build via API.
- [`code-review`](skills/code-review/SKILL.md) (formerly `gitlab-mr-review`) reviews GitLab merge requests in isolation for spec alignment and code quality, with optional browser-based comment publishing.

## Updating Skills

To add or refresh a skill, copy it from your local Codex skill directory into `skills/` and commit the result. Example:

```sh
cp -R ~/.codex/skills/<skill-name> skills/
git add skills/<skill-name>
git commit -m "Add <skill-name> skill"
```

Keep each skill in its own directory and avoid mixing unrelated changes in the same commit.

To verify the `code-review` publisher, run `node --test tests/code-review/post-comment.test.js` with Playwright and Chromium installed as described in the [publisher setup](skills/code-review/references/gitlab-publishing.md).
