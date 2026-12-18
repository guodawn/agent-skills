#!/usr/bin/env node

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_ENV_FILE = path.join(os.homedir(), '.config', 'jenkins', 'uwf-devops.env');
const DEFAULT_JENKINS_URL = 'http://192.168.1.42:8080';
const DEFAULT_ADMIN_USER = 'gongjinxiang';
const SEMVER_RE = /^v(\d+)\.(\d+)\.(\d+)$/;

const DEFAULT_JOBS = [
    { order: 1, name: 'prod-account-web', service: 'Account Web' },
    { order: 2, name: 'prod-iam-gateway', service: 'IAM Gateway' },
    { order: 3, name: 'prod-agentstudio-server', service: 'AgentStudio Server' },
    { order: 4, name: 'prod-agentstudio-web', service: 'AgentStudio Web' },
    { order: 5, name: 'prod-ai-gateway', service: 'AI Gateway' },
    { order: 6, name: 'prod-ops-admin-web', service: 'Ops Admin Web' },
    { order: 7, name: 'prod-uniagent-ops-platform', service: 'Operations Backend' },
    { order: 8, name: 'prod-portal-web', service: 'Portal Web' },
];

function usage() {
    return [
        'Usage:',
        '  node jenkins-build.js list-jobs',
        '  node jenkins-build.js preflight [--jobs <list>] [--exclude <list>]',
        '  node jenkins-build.js trigger <vMAJOR.MINOR.PATCH> [--admin-user <user>] [--jobs <list>] [--exclude <list>] [--wait] [--poll-interval <sec>] [--timeout <sec>]',
        '  node jenkins-build.js status [--jobs <list>] [--exclude <list>] [--builds <job=num,...>] [--tag <vMAJOR.MINOR.PATCH>] [--wait] [--poll-interval <sec>] [--timeout <sec>]',
        '  node jenkins-build.js console --job <name> [--build <num|lastBuild>] [--tail <lines>]',
    ].join('\n');
}

function assertSemver(version) {
    if (!version || !SEMVER_RE.test(version)) {
        throw new Error(
            `Invalid version "${version || ''}". Expected exact three-part semantic version with "v" prefix (vMAJOR.MINOR.PATCH, e.g. v0.1.0).`,
        );
    }
    return version;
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
    const envFile = process.env.JENKINS_ENV_FILE || DEFAULT_ENV_FILE;
    let fileEnv = {};
    try {
        const content = await fs.readFile(envFile, 'utf8');
        fileEnv = parseEnvContent(content);
    } catch {
        // Optional when env vars are supplied directly.
    }

    const baseUrl = (
        process.env.JENKINS_URL ||
        fileEnv.JENKINS_URL ||
        DEFAULT_JENKINS_URL
    ).trim();
    const user = (process.env.JENKINS_USER || fileEnv.JENKINS_USER || '').trim();
    const token = (
        process.env.JENKINS_API_TOKEN ||
        process.env.JENKINS_TOKEN ||
        fileEnv.JENKINS_API_TOKEN ||
        fileEnv.JENKINS_TOKEN ||
        ''
    ).trim();

    if (!user || !token) {
        throw new Error(
            `Missing Jenkins credentials. Set JENKINS_USER and JENKINS_API_TOKEN in the environment or in ${envFile} (chmod 600).`,
        );
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(baseUrl);
    } catch {
        throw new Error(`Invalid JENKINS_URL "${baseUrl}".`);
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
        throw new Error('JENKINS_URL must be an http(s) URL without embedded credentials.');
    }

    const authHeader = 'Basic ' + Buffer.from(`${user}:${token}`, 'utf8').toString('base64');
    return {
        baseUrl: baseUrl.replace(/\/+$/, ''),
        user,
        authHeader,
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

function selectJobs(flags) {
    let jobs;
    if (flags.jobs) {
        const requested = String(flags.jobs)
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);
        jobs = requested.map((name, idx) => {
            const found = DEFAULT_JOBS.find(j => j.name === name);
            return found || { order: idx + 1, name, service: name };
        });
    } else {
        jobs = [...DEFAULT_JOBS];
    }

    if (flags.exclude) {
        const excluded = new Set(
            String(flags.exclude)
                .split(',')
                .map(s => s.trim())
                .filter(Boolean),
        );
        jobs = jobs.filter(j => !excluded.has(j.name));
    }

    if (jobs.length === 0) {
        throw new Error('No Jenkins jobs selected.');
    }
    return jobs;
}

function buildAbsoluteUrl(config, targetPathOrUrl) {
    if (/^https?:\/\//i.test(targetPathOrUrl)) {
        const parsed = new URL(targetPathOrUrl);
        const base = new URL(config.baseUrl);
        if (parsed.origin !== base.origin) {
            // Re-anchor redirected host/port onto configured Jenkins origin if needed.
            return `${config.baseUrl}${parsed.pathname}${parsed.search}`;
        }
        return targetPathOrUrl;
    }
    const cleanPath = targetPathOrUrl.startsWith('/') ? targetPathOrUrl : `/${targetPathOrUrl}`;
    return `${config.baseUrl}${cleanPath}`;
}

async function jenkinsRequest(
    config,
    pathOrUrl,
    { method = 'GET', formBody, headers: extraHeaders = {}, allowNotFound = false, rawText = false } = {},
) {
    const url = buildAbsoluteUrl(config, pathOrUrl);
    const headers = {
        Authorization: config.authHeader,
        Accept: rawText ? 'text/plain' : 'application/json',
        ...extraHeaders,
    };
    const options = { method, headers, redirect: 'manual' };
    if (formBody !== undefined) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        options.body = formBody.toString();
    }

    const res = await fetch(url, options);
    if (allowNotFound && res.status === 404) {
        return { notFound: true, status: 404, data: null, headers: res.headers };
    }

    const text = await res.text();
    if (rawText) {
        if (res.status >= 400) {
            throw new Error(`Jenkins API ${method} ${pathOrUrl} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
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

    if (res.status >= 400) {
        const detail = typeof data === 'object' && data !== null ? JSON.stringify(data) : String(data || '');
        throw new Error(`Jenkins API ${method} ${pathOrUrl} failed (HTTP ${res.status}): ${detail.slice(0, 300)}`);
    }
    return { notFound: false, status: res.status, data, headers: res.headers };
}

async function fetchCrumb(config) {
    const res = await jenkinsRequest(config, '/crumbIssuer/api/json', { allowNotFound: true });
    if (res.notFound || !res.data || typeof res.data !== 'object') {
        return null;
    }
    if (res.data.crumbRequestField && res.data.crumb) {
        return { [res.data.crumbRequestField]: res.data.crumb };
    }
    return null;
}

function extractParameterDefinitions(jobData) {
    const props = Array.isArray(jobData.property) ? jobData.property : [];
    const params = [];
    for (const prop of props) {
        if (prop && Array.isArray(prop.parameterDefinitions)) {
            for (const def of prop.parameterDefinitions) {
                params.push({
                    name: def.name,
                    type: def.type || def._class || null,
                    default_value:
                        def.defaultParameterValue && def.defaultParameterValue.value !== undefined
                            ? def.defaultParameterValue.value
                            : null,
                });
            }
        }
    }
    return params;
}

function extractBuildParameters(buildData) {
    const actions = Array.isArray(buildData && buildData.actions) ? buildData.actions : [];
    const result = {};
    for (const action of actions) {
        if (action && Array.isArray(action.parameters)) {
            for (const p of action.parameters) {
                if (p && p.name) {
                    result[p.name] = p.value;
                }
            }
        }
    }
    return result;
}

function formatBuildSummary(jobName, buildData, fallbackUrl) {
    if (!buildData) {
        return {
            job: jobName,
            build_number: null,
            building: false,
            result: 'NO_BUILD',
            parameters: {},
            timestamp: null,
            duration_ms: null,
            url: fallbackUrl,
        };
    }
    return {
        job: jobName,
        build_number: buildData.number,
        building: Boolean(buildData.building),
        result: buildData.building ? 'BUILDING' : buildData.result || 'UNKNOWN',
        pipeline_status: buildData._pipelineStatus || null,
        parameters: extractBuildParameters(buildData),
        timestamp: buildData.timestamp ? new Date(buildData.timestamp).toISOString() : null,
        duration_ms: typeof buildData.duration === 'number' ? buildData.duration : null,
        url: buildData.url || fallbackUrl,
    };
}

async function fetchPipelineStatus(config, jobName, buildNumber) {
    if (!buildNumber) return null;
    try {
        const res = await jenkinsRequest(
            config,
            `/job/${encodeURIComponent(jobName)}/${encodeURIComponent(String(buildNumber))}/wfapi/describe`,
            { allowNotFound: true },
        );
        if (res.notFound || !res.data || typeof res.data !== 'object') return null;
        return res.data.status || null;
    } catch {
        return null;
    }
}

async function fetchBuild(config, jobName, buildRef = 'lastBuild') {
    const tree = 'number,building,result,timestamp,duration,url,actions[parameters[name,value]]';
    const res = await jenkinsRequest(
        config,
        `/job/${encodeURIComponent(jobName)}/${encodeURIComponent(String(buildRef))}/api/json?tree=${encodeURIComponent(tree)}`,
        { allowNotFound: true },
    );
    if (res.notFound) return null;
    const data = res.data;
    if (data && data.building && data.number) {
        data._pipelineStatus = await fetchPipelineStatus(config, jobName, data.number);
    }
    return data;
}

async function cmdPreflight(flags) {
    const config = await resolveConfig();
    const jobs = selectJobs(flags);
    const crumb = await fetchCrumb(config);

    const results = [];
    let allReady = true;

    for (const job of jobs) {
        const tree =
            'name,url,buildable,inQueue,color,property[parameterDefinitions[name,type,defaultParameterValue[value]]],lastBuild[number,building,result,timestamp,duration,url,actions[parameters[name,value]]]';
        const res = await jenkinsRequest(
            config,
            `/job/${encodeURIComponent(job.name)}/api/json?tree=${encodeURIComponent(tree)}`,
            { allowNotFound: true },
        );

        if (res.notFound) {
            allReady = false;
            results.push({
                order: job.order,
                job: job.name,
                service: job.service,
                exists: false,
                buildable: false,
                browser_fallback_url: `${config.baseUrl}/job/${job.name}/build?delay=0sec`,
            });
            continue;
        }

        const data = res.data;
        const paramDefs = extractParameterDefinitions(data);
        const paramNames = paramDefs.map(p => p.name);
        const hasAdminUser = paramNames.includes('adminUser');
        const hasTag = paramNames.includes('tag');
        if (!data.buildable || !hasAdminUser || !hasTag) {
            allReady = false;
        }

        results.push({
            order: job.order,
            job: job.name,
            service: job.service,
            exists: true,
            buildable: Boolean(data.buildable),
            in_queue: Boolean(data.inQueue),
            url: data.url || `${config.baseUrl}/job/${job.name}/`,
            browser_fallback_url: `${config.baseUrl}/job/${job.name}/build?delay=0sec`,
            parameters: paramDefs,
            required_params_present: {
                adminUser: hasAdminUser,
                tag: hasTag,
            },
            last_build: formatBuildSummary(
                job.name,
                data.lastBuild,
                `${config.baseUrl}/job/${job.name}/`,
            ),
        });
    }

    console.log(
        JSON.stringify(
            {
                jenkins_url: config.baseUrl,
                jenkins_user: config.user,
                crumb_enabled: Boolean(crumb),
                default_admin_user: DEFAULT_ADMIN_USER,
                all_ready: allReady,
                jobs: results,
            },
            null,
            2,
        ),
    );
    if (!allReady) {
        process.exitCode = 1;
    }
}

async function resolveQueueItem(config, queueUrl, maxAttempts = 12, intervalMs = 1500) {
    const cleanQueue = queueUrl.replace(/\/+$/, '');
    const apiUrl = `${cleanQueue}/api/json`;
    let lastItem = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const res = await jenkinsRequest(config, apiUrl, { allowNotFound: true });
        if (res.notFound) {
            return { state: 'gone', queue_url: queueUrl, build_number: null, build_url: null };
        }
        lastItem = res.data;
        if (lastItem && lastItem.cancelled) {
            return {
                state: 'cancelled',
                queue_url: queueUrl,
                why: lastItem.why || null,
                build_number: null,
                build_url: null,
            };
        }
        if (lastItem && lastItem.executable && lastItem.executable.number) {
            return {
                state: 'started',
                queue_url: queueUrl,
                build_number: lastItem.executable.number,
                build_url: lastItem.executable.url || null,
            };
        }
        if (attempt < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, intervalMs));
        }
    }
    return {
        state: 'queued',
        queue_url: queueUrl,
        why: lastItem ? lastItem.why || null : null,
        build_number: null,
        build_url: null,
    };
}

async function pollBuildsUntilDone(config, targets, pollIntervalSec, timeoutSec) {
    const deadline = Date.now() + timeoutSec * 1000;
    const states = new Map();

    for (const t of targets) {
        states.set(t.job, { ...t });
    }

    while (true) {
        let allFinished = true;
        for (const [jobName, item] of states.entries()) {
            if (!item.build_number && item.queue_url) {
                const resolved = await resolveQueueItem(config, item.queue_url, 1, 0);
                if (resolved.build_number) {
                    item.build_number = resolved.build_number;
                    item.build_url = resolved.build_url;
                    item.queue_state = 'started';
                } else {
                    item.queue_state = resolved.state;
                    item.queue_why = resolved.why || null;
                    if (resolved.state === 'cancelled') {
                        item.result = 'CANCELLED';
                        item.building = false;
                        continue;
                    }
                    allFinished = false;
                    continue;
                }
            }

            if (item.build_number) {
                const buildData = await fetchBuild(config, jobName, item.build_number);
                const summary = formatBuildSummary(
                    jobName,
                    buildData,
                    item.build_url || `${config.baseUrl}/job/${jobName}/${item.build_number}/`,
                );
                item.building = summary.building;
                item.result = summary.result;
                item.pipeline_status = summary.pipeline_status;
                item.duration_ms = summary.duration_ms;
                item.timestamp = summary.timestamp;
                item.parameters = summary.parameters;
                item.build_url = summary.url;
                if (summary.building || summary.result === 'NO_BUILD') {
                    allFinished = false;
                }
            }
        }

        if (allFinished || Date.now() >= deadline) {
            return {
                completed: allFinished,
                timed_out: !allFinished,
                results: Array.from(states.values()),
            };
        }
        await new Promise(resolve => setTimeout(resolve, pollIntervalSec * 1000));
    }
}

async function cmdTrigger(version, flags) {
    assertSemver(version);
    const config = await resolveConfig();
    const jobs = selectJobs(flags);
    const adminUser = flags['admin-user'] ? String(flags['admin-user']).trim() : DEFAULT_ADMIN_USER;
    if (!adminUser) {
        throw new Error('adminUser cannot be empty.');
    }

    const crumbHeaders = (await fetchCrumb(config)) || {};
    const triggered = [];

    for (const job of jobs) {
        const form = new URLSearchParams({
            adminUser,
            tag: version,
        });
        const res = await jenkinsRequest(
            config,
            `/job/${encodeURIComponent(job.name)}/buildWithParameters`,
            {
                method: 'POST',
                formBody: form,
                headers: crumbHeaders,
            },
        );

        const queueUrl = res.headers.get('location') || null;
        let queueInfo = { state: 'unknown', queue_url: queueUrl, build_number: null, build_url: null };
        if (queueUrl) {
            queueInfo = await resolveQueueItem(config, queueUrl, 8, 1500);
        }

        triggered.push({
            order: job.order,
            job: job.name,
            service: job.service,
            http_status: res.status,
            parameters: { adminUser, tag: version },
            queue_url: queueUrl,
            queue_state: queueInfo.state,
            queue_why: queueInfo.why || null,
            build_number: queueInfo.build_number,
            build_url:
                queueInfo.build_url ||
                (queueInfo.build_number
                    ? `${config.baseUrl}/job/${job.name}/${queueInfo.build_number}/`
                    : `${config.baseUrl}/job/${job.name}/`),
        });
    }

    if (!flags.wait) {
        console.log(
            JSON.stringify(
                {
                    version,
                    admin_user: adminUser,
                    mode: 'triggered',
                    jenkins_url: config.baseUrl,
                    builds: triggered,
                },
                null,
                2,
            ),
        );
        return;
    }

    const pollIntervalSec = Number(flags['poll-interval']) || 10;
    const timeoutSec = Number(flags.timeout) || 2400;
    const polled = await pollBuildsUntilDone(config, triggered, pollIntervalSec, timeoutSec);
    const allSuccess =
        polled.completed && polled.results.every(r => r.result === 'SUCCESS');

    console.log(
        JSON.stringify(
            {
                version,
                admin_user: adminUser,
                mode: 'triggered_and_waited',
                jenkins_url: config.baseUrl,
                completed: polled.completed,
                timed_out: polled.timed_out,
                all_success: allSuccess,
                builds: polled.results,
            },
            null,
            2,
        ),
    );
    if (!allSuccess) {
        process.exitCode = 1;
    }
}

function parseBuildsFlag(raw) {
    const map = new Map();
    if (!raw) return map;
    for (const pair of String(raw).split(',')) {
        const trimmed = pair.trim();
        if (!trimmed) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) {
            throw new Error(`Invalid --builds entry "${trimmed}". Expected <job>=<build_number>.`);
        }
        const job = trimmed.slice(0, eq).trim();
        const num = Number(trimmed.slice(eq + 1).trim());
        if (!Number.isInteger(num) || num <= 0) {
            throw new Error(`Invalid build number in "${trimmed}".`);
        }
        map.set(job, num);
    }
    return map;
}

async function cmdStatus(flags) {
    const config = await resolveConfig();
    const buildMap = parseBuildsFlag(flags.builds);
    const jobs =
        buildMap.size > 0 && !flags.jobs
            ? Array.from(buildMap.keys()).map((name, idx) => {
                  const found = DEFAULT_JOBS.find(j => j.name === name);
                  return found || { order: idx + 1, name, service: name };
              })
            : selectJobs(flags);
    const filterTag = flags.tag ? assertSemver(String(flags.tag).trim()) : null;

    const initialTargets = [];
    for (const job of jobs) {
        const buildRef = buildMap.has(job.name) ? buildMap.get(job.name) : 'lastBuild';
        const buildData = await fetchBuild(config, job.name, buildRef);
        const summary = formatBuildSummary(
            job.name,
            buildData,
            `${config.baseUrl}/job/${job.name}/`,
        );
        initialTargets.push({
            order: job.order,
            job: job.name,
            service: job.service,
            build_number: summary.build_number,
            build_url: summary.url,
            building: summary.building,
            result: summary.result,
            parameters: summary.parameters,
            tag_matches: filterTag ? summary.parameters.tag === filterTag : null,
            timestamp: summary.timestamp,
            duration_ms: summary.duration_ms,
        });
    }

    if (!flags.wait) {
        const allSuccess = initialTargets.every(
            t => !t.building && t.result === 'SUCCESS' && (filterTag ? t.tag_matches : true),
        );
        console.log(
            JSON.stringify(
                {
                    jenkins_url: config.baseUrl,
                    filter_tag: filterTag,
                    all_success: allSuccess,
                    builds: initialTargets,
                },
                null,
                2,
            ),
        );
        return;
    }

    const pollIntervalSec = Number(flags['poll-interval']) || 10;
    const timeoutSec = Number(flags.timeout) || 2400;
    const polled = await pollBuildsUntilDone(config, initialTargets, pollIntervalSec, timeoutSec);
    const finalBuilds = polled.results.map(r => ({
        ...r,
        tag_matches: filterTag ? (r.parameters && r.parameters.tag === filterTag) : null,
    }));
    const allSuccess =
        polled.completed &&
        finalBuilds.every(t => t.result === 'SUCCESS' && (filterTag ? t.tag_matches : true));

    console.log(
        JSON.stringify(
            {
                jenkins_url: config.baseUrl,
                filter_tag: filterTag,
                completed: polled.completed,
                timed_out: polled.timed_out,
                all_success: allSuccess,
                builds: finalBuilds,
            },
            null,
            2,
        ),
    );
    if (!allSuccess) {
        process.exitCode = 1;
    }
}

async function cmdConsole(flags) {
    if (!flags.job) {
        throw new Error('Provide --job <name>.\n' + usage());
    }
    const config = await resolveConfig();
    const jobName = String(flags.job).trim();
    const buildRef = flags.build ? String(flags.build).trim() : 'lastBuild';
    const tailLines = flags.tail ? Number(flags.tail) : 120;

    const { data } = await jenkinsRequest(
        config,
        `/job/${encodeURIComponent(jobName)}/${encodeURIComponent(buildRef)}/consoleText`,
        { rawText: true },
    );
    const lines = String(data || '').split(/\r?\n/);
    const output = tailLines > 0 && lines.length > tailLines ? lines.slice(-tailLines) : lines;
    process.stdout.write(output.join('\n') + '\n');
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
        console.log(usage());
        return;
    }

    const { positional, flags } = parseFlags(argv);
    const [command, versionArg] = positional;

    if (command === 'list-jobs') {
        console.log(JSON.stringify(DEFAULT_JOBS, null, 2));
        return;
    }
    if (command === 'preflight') {
        await cmdPreflight(flags);
    } else if (command === 'trigger') {
        await cmdTrigger(versionArg, flags);
    } else if (command === 'status') {
        await cmdStatus(flags);
    } else if (command === 'console') {
        await cmdConsole(flags);
    } else {
        throw new Error(`Unknown command "${command}".\n${usage()}`);
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
