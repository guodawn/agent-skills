# Publish with Playwright

Use the path to the installed skill for `scripts/post-comment.js`. The helper needs Node.js and the Playwright Node package. Install Playwright and its Chromium in a user tooling directory, or reuse an existing Playwright installation. Make the package resolvable from the script via `NODE_PATH` if needed.

Set `GITLAB_REVIEW_PROFILE` to an absolute path for a dedicated Playwright browser profile. The same profile can be reused for future reviews. It contains browser session data and belongs outside source control.

```sh
NODE_PATH=/path/to/playwright-tooling/node_modules \
GITLAB_REVIEW_PROFILE=/path/to/user-state/gitlab-review \
node /path/to/code-review/scripts/post-comment.js '<MR URL>' --check-only
```

The helper opens a headed Chromium window. Sign in through the GitLab UI if prompted. The access check waits for the requested MR and its comment editor, then closes the browser and saves the session in that profile.

For an authorized publication, pass the Markdown report path in place of `--check-only`. The script fills the comment editor, clicks the regular **Comment** button, and waits for the GitLab notes request to succeed. Open or refresh the MR to verify the visible comment and get its permalink. Use the normal GitLab UI if the instance uses a different comment form. After an ambiguous result, check the discussion before using either method to submit again.
