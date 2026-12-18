#!/usr/bin/env node

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_ENV_FILE = path.join(os.homedir(), '.config', 'gitlab', 'uwf.env');
const DEFAULT_BASE_URL = 'http://192.168.1.185';
const SEMVER_RE = /^v(\d+)\.(\d+)\.(\d+)$/;

const DEFAULT_REPOS = [
    {
        key: 'studio',
        project: 'unic-ai/unicagent-studio',
        roles: ['UniAgent Studio (server + studio-web)'],
        defaultBranch: 'main',
    },
    {
        key: 'portal',
        project: 'unic-ai/unicagent-portal-web',
        roles: ['Portal'],
        defaultBranch: 'main',
    },
    {
        key: 'frontend',
        project: 'unic-ai/unicagent-frontend',
        roles: ['Account (apps/account)', 'Operations Admin (apps/admin)'],
        defaultBranch: 'main',
    },
    {
        key: 'ops',
        project: 'unic-ai/unicagent-ops-platform',
        roles: ['Operations backend'],
        defaultBranch: 'main',
    },
    {
        key: 'iam',
        project: 'unic-ai/unicagent-iam',
        roles: ['IAM'],
        defaultBranch: 'main',
    },
    {
        key: 'ai-gateway',
        project: 'unic-ai/unicagent-ai-gateway',
        roles: ['AI Gateway'],
        defaultBranch: 'main',
    },
];

function usage() {
    return [
        'Usage:',
        '  node gitlab-release.js preflight <vMAJOR.MINOR.PATCH> [--until <ISO8601|YYYY-MM-DD>] [--projects <list>] [--exclude <list>] [--main-branch <branch>]',
        '  node gitlab-release.js prepare-branch <vMAJOR.MINOR.PATCH> --project <key|path> --ref <sha> [--sync-from-main] [--main-branch <branch>]',
        '  node gitlab-release.js tag <vMAJOR.MINOR.PATCH> --project <key|path> --sha <sha> [--message <text>] [--replace-existing --expected-old-sha <sha>]',
        '  node gitlab-release.js verify <vMAJOR.MINOR.PATCH> [--projects <list>] [--exclude <list>]',
        '  node gitlab-release.js compare --project <key|path> --from <ref> --to <ref>',
        '  node gitlab-release.js file --project <key|path> --path <repo-file-path> [--ref <ref>]',
        '  node gitlab-release.js list-repos',
    ].join('\n');
}

function assertSemver(version) {
    if (!version || !SEMVER_RE.test(version)) {
        throw new Error(
            `Invalid version "${version || ''}". Expected exact three-part semantic version with "v" prefix (vMAJOR.MINOR.PATCH, e.g. v0.3.5).`,
        );
    }
    return version;
}

function parseSemver(tag) {
    const match = SEMVER_RE.exec(tag || '');
    if (!match) return null;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemverAsc(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa && !pb) return 0;
    if (!pa) return 1;
    if (!pb) return -1;
    for (let i = 0; i < 3; i += 1) {
        if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
}

function compareSemverDesc(a, b) {
    return compareSemverAsc(b, a);
}

function parseEnvContent(content) {
    const result = {};
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
        let value = line.slice(eq + 1).trim();
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }
        result[key] = value;
    }
    return result;
}

async function resolveConfig() {
    const envFile = process.env.GITLAB_ENV_FILE || DEFAULT_ENV_FILE;
    let fileEnv = {};
    try {
        const content = await fs.readFile(envFile, 'utf8');
        fileEnv = parseEnvContent(content);
    } catch {
        // Optional when env vars are set directly.
    }

    const token = (process.env.GITLAB_TOKEN || fileEnv.GITLAB_TOKEN || '').trim();
    const rawBaseUrl = (
        process.env.GITLAB_BASE_URL ||
        fileEnv.GITLAB_BASE_URL ||
        DEFAULT_BASE_URL
    ).trim();

    if (!token) {
        throw new Error(
            `Missing GITLAB_TOKEN. Set GITLAB_TOKEN in the environment or store GITLAB_TOKEN=... in ${envFile} (chmod 600).`,
        );
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(rawBaseUrl);
    } catch {
        throw new Error(`Invalid GITLAB_BASE_URL "${rawBaseUrl}".`);
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
        throw new Error('GITLAB_BASE_URL must be an http(s) URL without embedded credentials.');
    }

    return {
        baseUrl: rawBaseUrl.replace(/\/+$/, ''),
        token,
    };
}

function parseFlags(args) {
    const positional = [];
    const flags = {};
    for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg.startsWith('--')) {
            const eq = arg.indexOf('=');
            if (eq !== -1) {
                flags[arg.slice(2, eq)] = arg.slice(eq + 1);
                continue;
            }
            const key = arg.slice(2);
            const next = args[i + 1];
            if (next === undefined || next.startsWith('--')) {
                flags[key] = true;
            } else {
                flags[key] = next;
                i += 1;
            }
        } else {
            positional.push(arg);
        }
    }
    return { positional, flags };
}

function resolveRepoEntry(spec) {
    const trimmed = String(spec || '').trim();
    const byKey = DEFAULT_REPOS.find(r => r.key === trimmed);
    if (byKey) return byKey;
    const byPath = DEFAULT_REPOS.find(r => r.project === trimmed);
    if (byPath) return byPath;
    if (trimmed.includes('/')) {
        return {
            key: trimmed.split('/').pop(),
            project: trimmed.replace(/^\/+|\/+$/g, '').replace(/\.git$/, ''),
            roles: ['Custom'],
            defaultBranch: 'main',
        };
    }
    throw new Error(
        `Unknown project "${trimmed}". Use a known key (${DEFAULT_REPOS.map(r => r.key).join(', ')}) or a GitLab namespace/project path.`,
    );
}

function selectRepos(flags) {
    let repos;
    if (flags.projects) {
        const items = String(flags.projects)
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);
        repos = items.map(resolveRepoEntry);
    } else {
        repos = [...DEFAULT_REPOS];
    }

    if (flags.exclude) {
        const excluded = new Set(
            String(flags.exclude)
                .split(',')
                .map(s => s.trim())
                .filter(Boolean),
        );
        repos = repos.filter(r => !excluded.has(r.key) && !excluded.has(r.project));
    }

    if (repos.length === 0) {
        throw new Error('No target repositories selected.');
    }
    return repos;
}

function encodeProject(projectPath) {
    return encodeURIComponent(projectPath);
}

function encodeRef(ref) {
    return encodeURIComponent(ref);
}

async function apiRequest(config, apiPath, { method = 'GET', body, allowNotFound = false, rawText = false } = {}) {
    const url = `${config.baseUrl}/api/v4${apiPath}`;
    const headers = {
        'PRIVATE-TOKEN': config.token,
        Accept: rawText ? 'text/plain' : 'application/json',
    };
    const options = { method, headers };
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(body);
    }

    const res = await fetch(url, options);
    if (allowNotFound && res.status === 404) {
        return { notFound: true, status: 404, data: null, headers: res.headers };
    }

    const text = await res.text();
    if (rawText) {
        if (!res.ok) {
            throw new Error(`GitLab API ${method} ${apiPath} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
        }
        return { notFound: false, status: res.status, data: text, headers: res.headers };
    }

    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = text;
        }
    }
    if (!res.ok) {
        const detail = typeof data === 'object' && data !== null ? JSON.stringify(data) : String(data || '');
        throw new Error(`GitLab API ${method} ${apiPath} failed (HTTP ${res.status}): ${detail.slice(0, 300)}`);
    }
    return { notFound: false, status: res.status, data, headers: res.headers };
}

function normalizeUntil(rawUntil) {
    if (!rawUntil) return null;
    const str = String(rawUntil).trim();
    // Accept YYYY-MM-DD (interpreted as end-of-day +08:00) or full timestamp.
    const dateOnly = /^(\d{4}-\d{2}-\d{2})$/.exec(str);
    const candidate = dateOnly ? `${dateOnly[1]}T23:59:59+08:00` : str;
    const d = new Date(candidate);
    if (Number.isNaN(d.getTime())) {
        throw new Error(
            `Invalid --until timestamp "${rawUntil}". Use ISO-8601 (e.g. "2026-12-18T23:59:59+08:00") or YYYY-MM-DD.`,
        );
    }
    return candidate;
}

async function getBranch(config, projectPath, branchName) {
    const res = await apiRequest(
        config,
        `/projects/${encodeProject(projectPath)}/repository/branches/${encodeRef(branchName)}`,
        { allowNotFound: true },
    );
    return res.notFound ? null : res.data;
}

async function getTag(config, projectPath, tagName) {
    const res = await apiRequest(
        config,
        `/projects/${encodeProject(projectPath)}/repository/tags/${encodeRef(tagName)}`,
        { allowNotFound: true },
    );
    return res.notFound ? null : res.data;
}

async function compareRefs(config, projectPath, fromRef, toRef) {
    const qs = new URLSearchParams({
        from: fromRef,
        to: toRef,
        straight: 'false',
    });
    const { data } = await apiRequest(
        config,
        `/projects/${encodeProject(projectPath)}/repository/compare?${qs.toString()}`,
    );
    return data;
}

async function findPreviousSemverTag(config, projectPath, currentVersion) {
    const { data } = await apiRequest(
        config,
        `/projects/${encodeProject(projectPath)}/repository/tags?order_by=updated&sort=desc&per_page=100`,
    );
    if (!Array.isArray(data)) return null;
    const semverTags = data.filter(t => t && t.name !== currentVersion && parseSemver(t.name));
    if (semverTags.length === 0) return null;

    const currentParsed = parseSemver(currentVersion);
    const sameMajor = currentParsed
        ? semverTags.filter(t => parseSemver(t.name)[0] === currentParsed[0])
        : [];
    const lowerSameMajor = currentParsed
        ? sameMajor.filter(t => compareSemverAsc(t.name, currentVersion) < 0)
        : [];

    let chosen;
    if (lowerSameMajor.length > 0) {
        lowerSameMajor.sort((a, b) => compareSemverDesc(a.name, b.name));
        chosen = lowerSameMajor[0];
    } else if (sameMajor.length > 0) {
        sameMajor.sort((a, b) => compareSemverDesc(a.name, b.name));
        chosen = sameMajor[0];
    } else {
        // Fall back to most recently committed semver tag across majors.
        semverTags.sort((a, b) => {
            const da = a.commit && a.commit.committed_date ? Date.parse(a.commit.committed_date) : 0;
            const db = b.commit && b.commit.committed_date ? Date.parse(b.commit.committed_date) : 0;
            return db - da;
        });
        chosen = semverTags[0];
    }

    return {
        name: chosen.name,
        commit_sha: chosen.commit ? chosen.commit.id : null,
        committed_date: chosen.commit ? chosen.commit.committed_date : null,
    };
}

async function resolveBaseline(config, projectPath, mainBranchName, until) {
    const mainBranch = await getBranch(config, projectPath, mainBranchName);
    if (!mainBranch) {
        throw new Error(`Main branch "${mainBranchName}" not found in ${projectPath}.`);
    }

    if (!until) {
        return {
            source: `branch:${mainBranchName}`,
            main_head_sha: mainBranch.commit.id,
            baseline_sha: mainBranch.commit.id,
            baseline_short_sha: mainBranch.commit.short_id,
            baseline_title: mainBranch.commit.title,
            baseline_committed_date: mainBranch.commit.committed_date,
            matches_main_head: true,
        };
    }

    const qs = new URLSearchParams({
        ref_name: mainBranchName,
        until,
        first_parent: 'true',
        per_page: '3',
    });
    const { data: commits } = await apiRequest(
        config,
        `/projects/${encodeProject(projectPath)}/repository/commits?${qs.toString()}`,
    );
    if (!Array.isArray(commits) || commits.length === 0) {
        throw new Error(`No first-parent commit found on ${projectPath}@${mainBranchName} before ${until}.`);
    }
    const chosen = commits[0];
    return {
        source: `cutoff:${until}`,
        main_head_sha: mainBranch.commit.id,
        baseline_sha: chosen.id,
        baseline_short_sha: chosen.short_id,
        baseline_title: chosen.title,
        baseline_committed_date: chosen.committed_date,
        matches_main_head: chosen.id === mainBranch.commit.id,
        previous_first_parent: commits[1]
            ? {
                  sha: commits[1].id,
                  title: commits[1].title,
                  committed_date: commits[1].committed_date,
              }
            : null,
    };
}

async function classifyBranchRelation(config, projectPath, branchSha, baselineSha) {
    if (branchSha === baselineSha) {
        return { relation: 'equal', behind_count: 0, ahead_count: 0 };
    }
    const [behindCmp, aheadCmp] = await Promise.all([
        compareRefs(config, projectPath, branchSha, baselineSha),
        compareRefs(config, projectPath, baselineSha, branchSha),
    ]);
    const behindCount = Array.isArray(behindCmp.commits) ? behindCmp.commits.length : 0;
    const aheadCount = Array.isArray(aheadCmp.commits) ? aheadCmp.commits.length : 0;

    if (behindCount > 0 && aheadCount === 0) {
        return { relation: 'behind', behind_count: behindCount, ahead_count: 0 };
    }
    if (behindCount === 0 && aheadCount > 0) {
        return { relation: 'ahead', behind_count: 0, ahead_count: aheadCount };
    }
    if (behindCount === 0 && aheadCount === 0) {
        return { relation: 'equal', behind_count: 0, ahead_count: 0 };
    }
    return { relation: 'diverged', behind_count: behindCount, ahead_count: aheadCount };
}

async function cmdPreflight(version, flags) {
    assertSemver(version);
    const config = await resolveConfig();
    const repos = selectRepos(flags);
    const until = normalizeUntil(flags.until);
    const releaseBranch = `release/${version}`;

    const results = [];
    for (const repo of repos) {
        const { data: project } = await apiRequest(config, `/projects/${encodeProject(repo.project)}`);
        const mainBranchName = flags['main-branch'] || repo.defaultBranch || 'main';
        const baseline = await resolveBaseline(config, repo.project, mainBranchName, until);
        const existingBranch = await getBranch(config, repo.project, releaseBranch);
        const existingTag = await getTag(config, repo.project, version);
        const previousTag = await findPreviousSemverTag(config, repo.project, version);

        let branchStatus;
        let plannedBranchAction;
        if (!existingBranch) {
            branchStatus = { exists: false };
            plannedBranchAction = 'create_branch';
        } else {
            const rel = await classifyBranchRelation(
                config,
                repo.project,
                existingBranch.commit.id,
                baseline.baseline_sha,
            );
            branchStatus = {
                exists: true,
                sha: existingBranch.commit.id,
                short_sha: existingBranch.commit.short_id,
                protected: Boolean(existingBranch.protected),
                web_url: existingBranch.web_url || `${project.web_url}/-/tree/${releaseBranch}`,
                ...rel,
            };
            if (rel.relation === 'equal') {
                plannedBranchAction = 'reuse_branch';
            } else if (rel.relation === 'behind' && baseline.matches_main_head) {
                plannedBranchAction = 'sync_from_main_via_mr';
            } else if (rel.relation === 'diverged' && baseline.matches_main_head) {
                plannedBranchAction = 'sync_from_main_via_mr_check_conflicts';
            } else {
                plannedBranchAction = 'manual_review_required';
            }
        }

        const expectedTagTarget =
            existingBranch && branchStatus.relation === 'equal'
                ? existingBranch.commit.id
                : !existingBranch
                  ? baseline.baseline_sha
                  : null;

        let tagStatus;
        let plannedTagAction;
        if (!existingTag) {
            tagStatus = { exists: false };
            plannedTagAction = 'create_annotated_tag';
        } else {
            const tagCommitSha = existingTag.commit ? existingTag.commit.id : null;
            tagStatus = {
                exists: true,
                commit_sha: tagCommitSha,
                target_object_sha: existingTag.target || null,
                annotated: Boolean(existingTag.message) || (existingTag.target && existingTag.target !== tagCommitSha),
                message: existingTag.message || '',
                protected: Boolean(existingTag.protected),
                web_url: `${project.web_url}/-/tags/${version}`,
            };
            if (expectedTagTarget && tagCommitSha === expectedTagTarget) {
                plannedTagAction = 'tag_already_matches';
            } else {
                plannedTagAction = 'tag_rewrite_requires_separate_confirmation';
            }
        }

        results.push({
            key: repo.key,
            roles: repo.roles,
            project: project.path_with_namespace,
            web_url: project.web_url,
            main_branch: mainBranchName,
            project_default_branch: project.default_branch,
            baseline,
            release_branch: releaseBranch,
            branch_status: branchStatus,
            tag: version,
            tag_status: tagStatus,
            previous_tag: previousTag,
            planned_branch_action: plannedBranchAction,
            planned_tag_action: plannedTagAction,
        });
    }

    console.log(
        JSON.stringify(
            {
                version,
                release_branch: releaseBranch,
                until: until || null,
                gitlab_base_url: config.baseUrl,
                repositories: results,
            },
            null,
            2,
        ),
    );
}

async function waitForMergeStatus(config, projectPath, mrIid, maxAttempts = 10) {
    let mr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const { data } = await apiRequest(
            config,
            `/projects/${encodeProject(projectPath)}/merge_requests/${mrIid}`,
        );
        mr = data;
        const status = mr.merge_status || '';
        const detailed = mr.detailed_merge_status || '';
        if (
            status !== 'unchecked' &&
            status !== 'checking' &&
            detailed !== 'unchecked' &&
            detailed !== 'checking'
        ) {
            return mr;
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
    }
    return mr;
}

async function cmdPrepareBranch(version, flags) {
    assertSemver(version);
    if (!flags.project || !flags.ref) {
        throw new Error('Provide --project <key|path> and --ref <baseline_sha>.\n' + usage());
    }
    const config = await resolveConfig();
    const repo = resolveRepoEntry(flags.project);
    const releaseBranch = `release/${version}`;
    const targetRef = String(flags.ref).trim();

    const { data: project } = await apiRequest(config, `/projects/${encodeProject(repo.project)}`);
    const mainBranchName = flags['main-branch'] || repo.defaultBranch || 'main';
    const existingBranch = await getBranch(config, repo.project, releaseBranch);

    if (!existingBranch) {
        await apiRequest(
            config,
            `/projects/${encodeProject(repo.project)}/repository/branches`,
            {
                method: 'POST',
                body: {
                    branch: releaseBranch,
                    ref: targetRef,
                },
            },
        );
        const verifiedBranch = await getBranch(config, repo.project, releaseBranch);
        if (!verifiedBranch || verifiedBranch.commit.id !== targetRef) {
            throw new Error(
                `Verification failed for ${repo.project} ${releaseBranch}: expected ${targetRef}, got ${verifiedBranch ? verifiedBranch.commit.id : 'missing'}.`,
            );
        }
        console.log(
            JSON.stringify(
                {
                    status: 'created',
                    project: project.path_with_namespace,
                    branch: releaseBranch,
                    sha: verifiedBranch.commit.id,
                    web_url: verifiedBranch.web_url || `${project.web_url}/-/tree/${releaseBranch}`,
                    verified: true,
                },
                null,
                2,
            ),
        );
        return;
    }

    if (existingBranch.commit.id === targetRef) {
        console.log(
            JSON.stringify(
                {
                    status: 'already_at_target',
                    project: project.path_with_namespace,
                    branch: releaseBranch,
                    sha: existingBranch.commit.id,
                    web_url: existingBranch.web_url || `${project.web_url}/-/tree/${releaseBranch}`,
                    verified: true,
                },
                null,
                2,
            ),
        );
        return;
    }

    const rel = await classifyBranchRelation(config, repo.project, existingBranch.commit.id, targetRef);
    if (!flags['sync-from-main']) {
        throw new Error(
            `${repo.project} branch ${releaseBranch} already exists at ${existingBranch.commit.id} (${rel.relation}: behind=${rel.behind_count}, ahead=${rel.ahead_count} vs ${targetRef}). Pass --sync-from-main only after explicit approval to merge ${mainBranchName} into ${releaseBranch}.`,
        );
    }

    const mainBranch = await getBranch(config, repo.project, mainBranchName);
    if (!mainBranch || mainBranch.commit.id !== targetRef) {
        throw new Error(
            `--sync-from-main requires --ref (${targetRef}) to equal current ${mainBranchName} HEAD (${mainBranch ? mainBranch.commit.id : 'missing'}) so newer commits are not merged accidentally.`,
        );
    }
    if (rel.relation === 'ahead') {
        throw new Error(
            `${repo.project} branch ${releaseBranch} is already ahead of ${mainBranchName} (${rel.ahead_count} commit(s)); refusing to sync.`,
        );
    }

    // Reuse an existing open MR from main -> release/<version> if present, otherwise create one.
    const mrQuery = new URLSearchParams({
        state: 'opened',
        source_branch: mainBranchName,
        target_branch: releaseBranch,
    });
    const { data: openMrs } = await apiRequest(
        config,
        `/projects/${encodeProject(repo.project)}/merge_requests?${mrQuery.toString()}`,
    );

    let mr;
    if (Array.isArray(openMrs) && openMrs.length > 0) {
        mr = openMrs[0];
    } else {
        const { data: createdMr } = await apiRequest(
            config,
            `/projects/${encodeProject(repo.project)}/merge_requests`,
            {
                method: 'POST',
                body: {
                    source_branch: mainBranchName,
                    target_branch: releaseBranch,
                    title: `chore(release): sync ${mainBranchName} into ${releaseBranch}`,
                    remove_source_branch: false,
                },
            },
        );
        mr = createdMr;
    }

    mr = await waitForMergeStatus(config, repo.project, mr.iid);
    if (mr.has_conflicts || mr.merge_status === 'cannot_be_merged' || mr.detailed_merge_status === 'conflict') {
        console.log(
            JSON.stringify(
                {
                    status: 'conflict',
                    project: project.path_with_namespace,
                    branch: releaseBranch,
                    mr_iid: mr.iid,
                    mr_url: mr.web_url,
                    merge_status: mr.merge_status,
                    detailed_merge_status: mr.detailed_merge_status || null,
                    has_conflicts: Boolean(mr.has_conflicts),
                    verified: false,
                },
                null,
                2,
            ),
        );
        process.exitCode = 2;
        return;
    }

    await apiRequest(
        config,
        `/projects/${encodeProject(repo.project)}/merge_requests/${mr.iid}/merge`,
        {
            method: 'PUT',
            body: {
                sha: targetRef,
                should_remove_source_branch: false,
            },
        },
    );

    const verifiedBranch = await getBranch(config, repo.project, releaseBranch);
    if (!verifiedBranch) {
        throw new Error(`Failed to re-read ${releaseBranch} after merging MR !${mr.iid}.`);
    }

    console.log(
        JSON.stringify(
            {
                status: 'merged',
                project: project.path_with_namespace,
                branch: releaseBranch,
                previous_sha: existingBranch.commit.id,
                source_main_sha: targetRef,
                sha: verifiedBranch.commit.id,
                mr_iid: mr.iid,
                mr_url: mr.web_url,
                web_url: verifiedBranch.web_url || `${project.web_url}/-/tree/${releaseBranch}`,
                verified: true,
            },
            null,
            2,
        ),
    );
}

async function cmdTag(version, flags) {
    assertSemver(version);
    if (!flags.project || !flags.sha) {
        throw new Error('Provide --project <key|path> and --sha <release_sha>.\n' + usage());
    }
    const config = await resolveConfig();
    const repo = resolveRepoEntry(flags.project);
    const targetSha = String(flags.sha).trim();
    const message = flags.message ? String(flags.message) : `Release ${version}`;

    const { data: project } = await apiRequest(config, `/projects/${encodeProject(repo.project)}`);
    const existingTag = await getTag(config, repo.project, version);

    let action = 'created';
    let previousSha = null;

    if (existingTag) {
        const existingCommitSha = existingTag.commit ? existingTag.commit.id : null;
        if (existingCommitSha === targetSha) {
            console.log(
                JSON.stringify(
                    {
                        status: 'already_at_target',
                        project: project.path_with_namespace,
                        tag: version,
                        commit_sha: existingCommitSha,
                        target_object_sha: existingTag.target || null,
                        annotated: Boolean(existingTag.message) || (existingTag.target && existingTag.target !== existingCommitSha),
                        web_url: `${project.web_url}/-/tags/${version}`,
                        verified: true,
                    },
                    null,
                    2,
                ),
            );
            return;
        }

        if (!flags['replace-existing'] || !flags['expected-old-sha']) {
            throw new Error(
                `Tag ${version} already exists in ${repo.project} pointing to ${existingCommitSha} (requested ${targetSha}). Obtain separate explicit confirmation and pass --replace-existing --expected-old-sha ${existingCommitSha}.`,
            );
        }
        if (String(flags['expected-old-sha']).trim().toLowerCase() !== String(existingCommitSha || '').toLowerCase()) {
            throw new Error(
                `Tag ${version} old SHA mismatch in ${repo.project}: expected ${flags['expected-old-sha']}, actual ${existingCommitSha}.`,
            );
        }

        previousSha = existingCommitSha;
        await apiRequest(
            config,
            `/projects/${encodeProject(repo.project)}/repository/tags/${encodeRef(version)}`,
            { method: 'DELETE' },
        );
        action = 'replaced';
    }

    await apiRequest(
        config,
        `/projects/${encodeProject(repo.project)}/repository/tags`,
        {
            method: 'POST',
            body: {
                tag_name: version,
                ref: targetSha,
                message,
            },
        },
    );

    const verifiedTag = await getTag(config, repo.project, version);
    const verifiedCommitSha = verifiedTag && verifiedTag.commit ? verifiedTag.commit.id : null;
    if (!verifiedTag || verifiedCommitSha !== targetSha) {
        throw new Error(
            `Tag verification failed for ${repo.project} ${version}: expected commit ${targetSha}, got ${verifiedCommitSha || 'missing'}.`,
        );
    }

    console.log(
        JSON.stringify(
            {
                status: action,
                project: project.path_with_namespace,
                tag: version,
                previous_commit_sha: previousSha,
                commit_sha: verifiedCommitSha,
                target_object_sha: verifiedTag.target || null,
                annotated: Boolean(verifiedTag.message) || (verifiedTag.target && verifiedTag.target !== verifiedCommitSha),
                message: verifiedTag.message || '',
                web_url: `${project.web_url}/-/tags/${version}`,
                verified: true,
            },
            null,
            2,
        ),
    );
}

async function cmdVerify(version, flags) {
    assertSemver(version);
    const config = await resolveConfig();
    const repos = selectRepos(flags);
    const releaseBranch = `release/${version}`;

    const results = [];
    let allVerified = true;

    for (const repo of repos) {
        const { data: project } = await apiRequest(config, `/projects/${encodeProject(repo.project)}`);
        const branch = await getBranch(config, repo.project, releaseBranch);
        const tag = await getTag(config, repo.project, version);

        const branchSha = branch && branch.commit ? branch.commit.id : null;
        const tagCommitSha = tag && tag.commit ? tag.commit.id : null;
        const matches = Boolean(branchSha && tagCommitSha && branchSha === tagCommitSha);
        if (!matches) allVerified = false;

        results.push({
            key: repo.key,
            roles: repo.roles,
            project: project.path_with_namespace,
            web_url: project.web_url,
            release_branch: releaseBranch,
            branch_exists: Boolean(branch),
            branch_sha: branchSha,
            branch_url: branch ? branch.web_url || `${project.web_url}/-/tree/${releaseBranch}` : null,
            tag: version,
            tag_exists: Boolean(tag),
            tag_commit_sha: tagCommitSha,
            tag_annotated: tag
                ? Boolean(tag.message) || (tag.target && tag.target !== tagCommitSha)
                : false,
            tag_url: tag ? `${project.web_url}/-/tags/${version}` : null,
            branch_tag_match: matches,
        });
    }

    console.log(
        JSON.stringify(
            {
                version,
                release_branch: releaseBranch,
                all_verified: allVerified,
                repositories: results,
            },
            null,
            2,
        ),
    );
    if (!allVerified) {
        process.exitCode = 1;
    }
}

async function cmdCompare(flags) {
    if (!flags.project || !flags.from || !flags.to) {
        throw new Error('Provide --project <key|path>, --from <ref>, and --to <ref>.\n' + usage());
    }
    const config = await resolveConfig();
    const repo = resolveRepoEntry(flags.project);
    const { data: project } = await apiRequest(config, `/projects/${encodeProject(repo.project)}`);
    const cmp = await compareRefs(config, repo.project, String(flags.from), String(flags.to));

    const commits = Array.isArray(cmp.commits)
        ? cmp.commits.map(c => ({
              id: c.id,
              short_id: c.short_id,
              title: c.title,
              author_name: c.author_name,
              committed_date: c.committed_date,
              is_merge: Array.isArray(c.parent_ids) && c.parent_ids.length > 1,
              web_url: c.web_url || `${project.web_url}/-/commit/${c.id}`,
          }))
        : [];
    const changedFiles = Array.isArray(cmp.diffs)
        ? cmp.diffs.map(d => ({
              old_path: d.old_path,
              new_path: d.new_path,
              new_file: Boolean(d.new_file),
              deleted_file: Boolean(d.deleted_file),
              renamed_file: Boolean(d.renamed_file),
          }))
        : [];

    console.log(
        JSON.stringify(
            {
                project: project.path_with_namespace,
                from: flags.from,
                to: flags.to,
                compare_timeout: Boolean(cmp.compare_timeout),
                compare_same_ref: Boolean(cmp.compare_same_ref),
                commit_count: commits.length,
                non_merge_commit_count: commits.filter(c => !c.is_merge).length,
                commits,
                changed_file_count: changedFiles.length,
                changed_files: changedFiles,
            },
            null,
            2,
        ),
    );
}

async function cmdFile(flags) {
    if (!flags.project || !flags.path) {
        throw new Error('Provide --project <key|path> and --path <repo-file-path>.\n' + usage());
    }
    const config = await resolveConfig();
    const repo = resolveRepoEntry(flags.project);
    const ref = flags.ref ? String(flags.ref) : 'main';
    const encodedPath = encodeURIComponent(String(flags.path).replace(/^\/+/, ''));
    const qs = new URLSearchParams({ ref });
    const { data } = await apiRequest(
        config,
        `/projects/${encodeProject(repo.project)}/repository/files/${encodedPath}/raw?${qs.toString()}`,
        { rawText: true },
    );
    process.stdout.write(data);
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
        console.log(usage());
        return;
    }

    const { positional, flags } = parseFlags(argv);
    const [command, versionArg] = positional;

    if (command === 'list-repos') {
        console.log(JSON.stringify(DEFAULT_REPOS, null, 2));
        return;
    }
    if (command === 'preflight') {
        await cmdPreflight(versionArg, flags);
    } else if (command === 'prepare-branch') {
        await cmdPrepareBranch(versionArg, flags);
    } else if (command === 'tag') {
        await cmdTag(versionArg, flags);
    } else if (command === 'verify') {
        await cmdVerify(versionArg, flags);
    } else if (command === 'compare') {
        await cmdCompare(flags);
    } else if (command === 'file') {
        await cmdFile(flags);
    } else {
        throw new Error(`Unknown command "${command}".\n${usage()}`);
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
