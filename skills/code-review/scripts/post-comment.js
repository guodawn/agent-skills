#!/usr/bin/env node

const fs = require('node:fs/promises');
const path = require('node:path');

function parseArguments(args) {
    const [url, action] = args;
    if (args.length !== 2 || !action || (action.startsWith('--') && action !== '--check-only')) {
        throw new Error('Usage: node post-comment.js <MR URL> <report.md | --check-only>');
    }

    const mr = new URL(url);
    if (!['http:', 'https:'].includes(mr.protocol) || mr.username || mr.password ||
        !/\/-\/merge_requests\/[1-9]\d*\/?$/.test(mr.pathname)) {
        throw new Error('Provide a GitLab merge request URL ending in /-/merge_requests/<IID>.');
    }

    const profile = process.env.GITLAB_REVIEW_PROFILE;
    if (!profile || !path.isAbsolute(profile)) {
        throw new Error('Set GITLAB_REVIEW_PROFILE to the absolute path of a dedicated browser profile.');
    }

    const projectPath = mr.pathname.split('/-/merge_requests/')[0];
    mr.search = '';
    mr.hash = '';
    return { mr, projectPath, profile, reportPath: action === '--check-only' ? null : action };
}

async function main() {
    const { mr, projectPath, profile, reportPath } = parseArguments(process.argv.slice(2));
    const report = reportPath ? (await fs.readFile(reportPath, 'utf8')).trim() : null;
    if (reportPath && !report) {
        throw new Error('The Markdown report is empty.');
    }

    const { chromium } = require('playwright');
    const context = await chromium.launchPersistentContext(profile, { headless: false });
    try {
        const page = await context.newPage();
        const targetPath = mr.pathname.replace(/\/$/, '');
        const isTargetMR = url => url.origin === mr.origin && url.pathname.replace(/\/$/, '') === targetPath;
        console.log(`Opening ${mr.href}. Sign in through the browser if prompted.`);
        await page.goto(mr.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForURL(isTargetMR, { waitUntil: 'domcontentloaded', timeout: 180_000 });

        const editor = page.locator('#note-body, textarea[name="note[note]"]').first();
        await editor.waitFor({ timeout: 30_000 });
        if (!reportPath) {
            console.log('MR access confirmed. The comment editor is ready.');
            return;
        }

        await editor.fill(report);
        const submit = page.getByRole('button', { name: 'Comment', exact: true });
        const isNotesResponse = response => {
            const url = new URL(response.url());
            return response.request().method() === 'POST' && url.origin === mr.origin &&
                url.pathname.startsWith(`${projectPath}/`) && url.pathname.endsWith('/notes');
        };
        const [response] = await Promise.all([
            page.waitForResponse(isNotesResponse, { timeout: 30_000 }),
            submit.click({ timeout: 15_000 }),
        ]);

        if (!response.ok()) {
            throw new Error(`GitLab returned HTTP ${response.status()}. Inspect the MR before retrying.`);
        }
        console.log(`GitLab accepted the comment (HTTP ${response.status()}). Verify it in the MR discussion.`);
    } finally {
        await context.close();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
