#!/usr/bin/env node

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_ENV_FILE = path.join(os.homedir(), '.config', 'jenkins', 'uwf-devops.env');
const DEFAULT_JOB_NAME = 'dev-unicagent-digital';
const DEFAULT_SERVICES = ['connector-proxy', 'web', 'platform', 'runner'];
const ALLOWED_SERVICES = new Set(DEFAULT_SERVICES);

function usage() {
    return [
        'Usage:',
        '  node jenkins-build.js preflight',
        '  node jenkins-build.js trigger <version> [--services connector-proxy,web,platform,runner] [--wait]',
        '  node jenkins-build.js status [--tag <version>] [--limit 10] [--wait]',
        '  node jenkins-build.js console <build_number> [--tail 120]',
    ].join('\n');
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
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        result[key] = value;
    }
    return result;
}

async function loadConfig() {
    const envFile = process.env.JENKINS_ENV_FILE || DEFAULT_ENV_FILE;
    let fileEnv = {};
    try {
        const content = await fs.readFile(envFile, 'utf8');
        fileEnv = parseEnvContent(content);
    } catch {
        // Fallback to process.env only.
    }

    const baseUrl = (process.env.JENKINS_URL || fileEnv.JENKINS_URL || 'http://192.168.1.42:8080').replace(/\/+$/, '');
    const user = (process.env.JENKINS_USER || fileEnv.JENKINS_USER || '').trim();
    const token = (process.env.JENKINS_API_TOKEN || fileEnv.JENKINS_API_TOKEN || '').trim();
    const jobName = (process.env.JENKINS_JOB_NAME || fileEnv.JENKINS_JOB_NAME || DEFAULT_JOB_NAME).trim();

    if (!user || !token) {
        throw new Error(
            `Missing Jenkins credentials. Set JENKINS_USER and JENKINS_API_TOKEN or configure ${envFile} (chmod 600).`,
        );
    }

    const authHeader = `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`;
    return { baseUrl, user, jobName, authHeader };
}

async function jenkinsRequest(cfg, reqPath, { method = 'GET', headers = {}, body, expectJson = true } = {}) {
    const url = `${cfg.baseUrl}${reqPath}`;
    const finalHeaders = {
        Authorization: cfg.authHeader,
        ...headers,
    };
    const res = await fetch(url, { method, headers: finalHeaders, body, redirect: 'manual' });
    const text = await res.text();

    if (res.status >= 400) {
        throw new Error(`Jenkins ${method} ${reqPath} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
    }

    let data = text;
    if (expectJson && text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = text;
        }
    }
    return { status: res.status, headers: res.headers, data };
}

async function fetchCrumb(cfg) {
    try {
        const { data } = await jenkinsRequest(cfg, '/crumbIssuer/api/json');
        if (data && data.crumbRequestField && data.crumb) {
            return { [data.crumbRequestField]: data.crumb };
        }
    } catch {
        // Crumb issuer may be disabled; proceed without crumb.
    }
    return {};
}

function parseFlags(args) {
    const positional = [];
    const flags = {};
    for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg.startsWith('--')) {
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

function extractParams(actions) {
    const params = {};
    if (!Array.isArray(actions)) return params;
    for (const action of actions) {
        if (Array.isArray(action && action.parameters)) {
            for (const p of action.parameters) {
                if (p && p.name) params[p.name] = p.value;
            }
        }
    }
    return params;
}

function parseServices(raw) {
    if (!raw) return [...DEFAULT_SERVICES];
    const list = raw
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    if (list.length === 0) {
        throw new Error('No services specified.');
    }
    for (const svc of list) {
        if (!ALLOWED_SERVICES.has(svc)) {
            throw new Error(`Invalid service "${svc}". Allowed: ${DEFAULT_SERVICES.join(', ')}`);
        }
    }
    return list;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function cmdPreflight(cfg) {
    const { data: who } = await jenkinsRequest(cfg, '/whoAmI/api/json');
    const crumb = await fetchCrumb(cfg);
    const { data: job } = await jenkinsRequest(
        cfg,
        `/job/${encodeURIComponent(cfg.jobName)}/api/json?tree=name,url,buildable,concurrentBuild,inQueue,lastBuild[number,result,building,url],property[parameterDefinitions[name,type,choices,defaultParameterValue[value]]]`,
    );

    const paramDefs = [];
    for (const prop of job.property || []) {
        if (Array.isArray(prop && prop.parameterDefinitions)) {
            for (const def of prop.parameterDefinitions) {
                paramDefs.push({
                    name: def.name,
                    type: def.type,
                    choices: def.choices || undefined,
                    default: def.defaultParameterValue ? def.defaultParameterValue.value : undefined,
                });
            }
        }
    }

    console.log(
        JSON.stringify(
            {
                jenkins_url: cfg.baseUrl,
                authenticated_user: who.id || cfg.user,
                crumb_enabled: Object.keys(crumb).length > 0,
                job: job.name,
                job_url: job.url,
                buildable: job.buildable,
                concurrent_build: job.concurrentBuild,
                in_queue: job.inQueue,
                last_build: job.lastBuild || null,
                parameters: paramDefs,
                default_order: DEFAULT_SERVICES,
            },
            null,
            2,
        ),
    );
}

async function readStatusSnapshot(cfg, tagFilter, limit) {
    const { data: job } = await jenkinsRequest(
        cfg,
        `/job/${encodeURIComponent(cfg.jobName)}/api/json?tree=builds[number,url,building,result,duration,timestamp,actions[parameters[name,value]]]{0,${limit}}`,
    );
    const { data: queue } = await jenkinsRequest(
        cfg,
        '/queue/api/json?tree=items[id,why,task[name],actions[parameters[name,value]]]',
    );

    const queued = (queue.items || [])
        .filter(item => item.task && item.task.name === cfg.jobName)
        .map(item => {
            const params = extractParams(item.actions);
            return {
                queue_id: item.id,
                demo: params.demo || null,
                tag: params.tag || null,
                why: item.why || '',
            };
        })
        .filter(item => !tagFilter || item.tag === tagFilter);

    const builds = (job.builds || [])
        .map(b => {
            const params = extractParams(b.actions);
            return {
                number: b.number,
                demo: params.demo || null,
                tag: params.tag || null,
                building: Boolean(b.building),
                result: b.building ? 'BUILDING' : b.result || 'UNKNOWN',
                duration_ms: b.duration || 0,
                url: b.url,
            };
        })
        .filter(b => !tagFilter || b.tag === tagFilter);

    return { job: cfg.jobName, tag_filter: tagFilter || null, queued, builds };
}

async function cmdStatus(cfg, flags) {
    const tagFilter = flags.tag ? String(flags.tag).trim() : null;
    const limit = flags.limit ? Number(flags.limit) : 12;
    const shouldWait = Boolean(flags.wait);

    let snapshot = await readStatusSnapshot(cfg, tagFilter, limit);
    while (shouldWait && (snapshot.queued.length > 0 || snapshot.builds.some(b => b.building))) {
        await sleep(10_000);
        snapshot = await readStatusSnapshot(cfg, tagFilter, limit);
    }
    console.log(JSON.stringify(snapshot, null, 2));
}

async function cmdTrigger(cfg, version, flags) {
    if (!version || !/^v\d+\.\d+\.\d+$/.test(version)) {
        throw new Error('Provide a valid semver tag like v0.2.0.\n' + usage());
    }
    const services = parseServices(flags.services);
    const crumb = await fetchCrumb(cfg);
    const triggered = [];

    for (const svc of services) {
        const form = new URLSearchParams({ demo: svc, tag: version });
        const { status, headers } = await jenkinsRequest(
            cfg,
            `/job/${encodeURIComponent(cfg.jobName)}/buildWithParameters`,
            {
                method: 'POST',
                headers: {
                    ...crumb,
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: form.toString(),
                expectJson: false,
            },
        );
        const location = headers.get('location') || '';
        const queueMatch = location.match(/\/queue\/item\/(\d+)\//);
        triggered.push({
            demo: svc,
            tag: version,
            http_status: status,
            queue_id: queueMatch ? Number(queueMatch[1]) : null,
            queue_url: location || null,
        });
        await sleep(500);
    }

    const output = {
        job: cfg.jobName,
        tag: version,
        triggered,
    };

    if (flags.wait) {
        await sleep(3_000);
        let snapshot = await readStatusSnapshot(cfg, version, 20);
        while (snapshot.queued.length > 0 || snapshot.builds.some(b => b.building)) {
            await sleep(10_000);
            snapshot = await readStatusSnapshot(cfg, version, 20);
        }
        output.final_status = snapshot;
    }

    console.log(JSON.stringify(output, null, 2));
}

async function cmdConsole(cfg, buildNumber, flags) {
    if (!buildNumber || !/^\d+$/.test(String(buildNumber))) {
        throw new Error('Provide a numeric <build_number>.\n' + usage());
    }
    const tailLines = flags.tail ? Number(flags.tail) : 120;
    const { data: text } = await jenkinsRequest(
        cfg,
        `/job/${encodeURIComponent(cfg.jobName)}/${buildNumber}/consoleText`,
        { expectJson: false },
    );
    const lines = String(text).split(/\r?\n/);
    const slice = tailLines > 0 ? lines.slice(-tailLines) : lines;
    console.log(slice.join('\n'));
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv.length < 1) {
        throw new Error(usage());
    }
    const { positional, flags } = parseFlags(argv);
    const [command, arg1] = positional;
    const cfg = await loadConfig();

    if (command === 'preflight') {
        await cmdPreflight(cfg);
    } else if (command === 'trigger') {
        await cmdTrigger(cfg, arg1, flags);
    } else if (command === 'status') {
        await cmdStatus(cfg, flags);
    } else if (command === 'console') {
        await cmdConsole(cfg, arg1, flags);
    } else {
        throw new Error(`Unknown command "${command}".\n${usage()}`);
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
