# Blog Studio

Write, preview and publish Murali’s Vault from a browser window, without using Git or the command line. It runs on this computer (Windows 10/11 or Linux) and publishes to muralisvault.in through GitHub.

Guides: [Install on Windows 11](docs/install-windows.md) · [How to use Blog Studio](docs/guide.md) (with screenshots)

## For the writer

### Install it once (Windows)

1. Download [Install Blog Studio.cmd](https://github.com/mmcode-hub/muralisvault/raw/main/tools/blog-studio/windows/Install%20Blog%20Studio.cmd) and double-click it. If Windows shows “Windows protected your PC”, select **More info**, then **Run anyway**.
2. Select **Yes** when Windows asks for permission to install Git and Node.js.
3. Wait until the browser opens Blog Studio (about 5 to 10 minutes the first time).

The site is kept in `C:\Users\<you>\MuralisVault`, and a **Blog Studio** shortcut is added to the desktop.

### Write

- Double-click **Blog Studio** on the desktop. A black window opens; keep it open while you write. The Studio opens in the browser by itself.
- Select **New entry**, type a title, a short summary and the article. Choose the **Section** on the right. The web address is made from the title.
- Use the toolbar for headings, bold, lists and links. **＋ Photo** adds a photo from the computer (it is resized automatically), **＋ YouTube** adds a video. Typing **/** shows the same choices.
- Everything is saved on this computer automatically as you type.
- **Preview** opens the page exactly as it will look on the website.
- **Who can see it**: *Visible* entries appear on the website once published; *Hidden* drafts appear only in Preview.
- The **Pages** tab edits the home page introduction, the About page and each section’s title and introduction.

### Publish

Select **Publish**. The first time, Blog Studio asks you to connect GitHub: copy the code it shows, select **Open GitHub**, paste the code and approve. After that, publishing is one click and takes two or three minutes; you can keep writing meanwhile. The panel in the corner shows each step and a link to the page when it is live.

**Publish all changes** in the sidebar publishes everything marked *Not published yet* or *Changes not published* in one go.

### Delete an entry

Open it and select **Delete entry**. It moves to **Deleted** at the bottom of the Entries list. From there you can restore it, or select **Remove from website** if it was already published.

### Finish

Select **Close Studio** in the sidebar, or close the black window.

### If something goes wrong

- *“Blog Studio is not running”*: double-click the desktop shortcut again.
- *Publishing stopped*: the panel says why. Select **Try again**; your work stays saved on the computer. Use **Show details** to send the exact message to the site maintainer.
- *“This GitHub account is not allowed to publish”*: the site maintainer needs to add the account as a collaborator with write access on GitHub.

## For the site maintainer

### Requirements

Git and Node.js 20.19+ (or 22.12+). Blog Studio downloads Hugo Extended 0.167.0 and the GitHub CLI into `tools/blog-studio/.runtime/` on first start (checksums are verified), unless a matching Hugo or any `gh` is already installed. Python 3.11+ is optional: when present, publishing also runs `scripts/check_site.py` locally; GitHub Actions always runs it.

Start it from the repository root with `npm run blog-studio`, or on Windows with `tools\blog-studio\windows\Blog Studio.cmd`. The Studio listens on **http://127.0.0.1:4174** only (`BLOG_STUDIO_PORT` changes the port) and refuses requests from other websites (Host, Origin and content-type checks).

On start it fast-forwards `main` from GitHub (set `BLOG_STUDIO_NO_UPDATE=1` to skip), reinstalls the editor when `package-lock.json` changed and rebuilds it when its source changed. On any branch other than `main` it leaves the working copy alone and does not publish.

### Publishing

**Publish** never changes the local branch. It:

1. builds the site with `hugo --gc --minify --panicOnWarning` (and runs `check_site.py` if Python is available);
2. commits exactly the chosen entries or pages on top of `origin/main` with a private Git index, so other unpublished work is left out;
3. pushes a `studio/<time>-<name>` branch and opens a pull request;
4. waits for the pull request checks, squash-merges it and deletes the branch;
5. fast-forwards the local `main`.

The job is saved in `.runtime/publish.json`, so it continues after a reload or restart. If someone changed the same file on GitHub in the meantime, publishing stops instead of overwriting it. The writer’s GitHub account needs write access to the repository.

### What it edits

- Entries: page bundles under any leaf section of `content/` (`content/<section>/<slug>/index.md` with their photos). Sections are read from the site, so new sections appear automatically.
- Pages: `content/_index.md` (eyebrow, tagline, introduction), `content/about/_index.md` and every section `_index.md` (title, description, text).

Saving changes only the fields shown in the Studio; other front matter (`weight`, `tags`, comments) is kept. An article body is rewritten only after it is edited. Text containing Hugo shortcodes that the visual editor cannot represent (paired or inline shortcodes) opens in Markdown view.

### Tests

```sh
npm --prefix tools/blog-studio test     # unit and Git publishing tests
npm --prefix tools/blog-studio run smoke  # real Hugo: save, preview and production check on a copy of the site
```

The **Blog Studio** GitHub Actions workflow runs both on Windows and Linux whenever the Studio changes.
