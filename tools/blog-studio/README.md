# Blog Studio

Write, preview and publish Murali’s Vault from a browser window on Windows or Linux.

- [Install on Windows 11](docs/install-windows.md)
- [How to use Blog Studio](docs/guide.md)

## For the site maintainer

### GitHub access for the writer

Publishing uses the writer’s GitHub account, which needs write access to `mmcode-hub/muralisvault`. The `mmcode-hub` account already has it. To add another account:

```sh
gh api --method PUT repos/mmcode-hub/muralisvault/collaborators/ACCOUNT-NAME -f permission=push
```

The writer accepts the invitation from GitHub’s email or at <https://github.com/mmcode-hub/muralisvault/invitations>.

### Run from a clone

Needs Git and Node.js 20.19+ or 22.12+. From the repository root:

```sh
npm run blog-studio
```

It opens **http://127.0.0.1:4174** (only on this computer; `BLOG_STUDIO_PORT` changes the port). The first start installs the editor and downloads Hugo Extended 0.167.0 and the GitHub CLI into `tools/blog-studio/.runtime/`. Each start updates `main` from GitHub; on any other branch the Studio leaves the copy alone and does not publish.

### How Publish works

1. Builds the site and, if Python 3.11+ is installed, runs `scripts/check_site.py`.
2. Commits only the chosen entries or pages on top of `origin/main`; other unpublished work is left out.
3. Pushes a `studio/…` branch, opens a pull request, waits for its checks and squash-merges it.
4. Updates the local `main`. The local branch never changes, and a file changed on GitHub meanwhile is not overwritten.

### Tests

```sh
npm --prefix tools/blog-studio test
npm --prefix tools/blog-studio run smoke
```

The **Blog Studio** workflow runs both on Windows and Linux when the Studio changes.
