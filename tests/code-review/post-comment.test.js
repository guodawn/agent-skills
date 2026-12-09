const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { promisify } = require('node:util');

const run = promisify(execFile);
const script = path.resolve(__dirname, '../../skills/code-review/scripts/post-comment.js');

test('checks access, submits Markdown once, and reports an unsuccessful notes response', { timeout: 90_000 }, async t => {
    const mrPath = '/group/project/-/merge_requests/12';
    const notesPath = '/group/project/notes';
    const report = '## Standards\n\nA review comment.';
    const submissions = [];
    let notesStatus = 201;
    const server = http.createServer(async (req, res) => {
        if (req.method === 'POST' && req.url === notesPath) {
            let body = '';
            for await (const chunk of req) {
                body += chunk.toString();
            }
            submissions.push(body);
            res.writeHead(notesStatus).end();
            return;
        }
        if (req.url !== mrPath) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' }).end(`
            <form>
                <textarea id="note-body" name="note[note]"></textarea>
                <button>Comment</button>
            </form>
            <script>
                document.querySelector('form').onsubmit = event => {
                    event.preventDefault();
                    fetch('${notesPath}', { method: 'POST', body: document.querySelector('textarea').value });
                };
            </script>
        `);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());

    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'review-publisher-test-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const options = { timeout: 40_000, env: { ...process.env, GITLAB_REVIEW_PROFILE: path.join(directory, 'profile') } };
    const mrUrl = `http://127.0.0.1:${server.address().port}${mrPath}`;
    const reportPath = path.join(directory, 'report.md');
    await fs.writeFile(reportPath, report);

    const checked = await run(process.execPath, [script, mrUrl, '--check-only'], options);
    assert.match(checked.stdout, /comment editor is ready/);
    assert.deepEqual(submissions, []);

    const published = await run(process.execPath, [script, mrUrl, reportPath], options);
    assert.match(published.stdout, /HTTP 201/);
    assert.deepEqual(submissions, [report]);

    notesStatus = 403;
    await assert.rejects(run(process.execPath, [script, mrUrl, reportPath], options), error => {
        assert.match(error.stderr, /HTTP 403/);
        return true;
    });
    assert.deepEqual(submissions, [report, report]);
});
