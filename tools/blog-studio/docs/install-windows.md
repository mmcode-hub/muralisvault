# Install Blog Studio on Windows 11

Blog Studio needs Git and Node.js. The installer below gets both, downloads the website and adds a desktop shortcut. It takes 5 to 10 minutes and needs an internet connection.

You also need a GitHub account that can publish the site (see [GitHub access](#github-access)).

## Option 1: double-click the installer

1. Download [Install Blog Studio.cmd](https://github.com/mmcode-hub/muralisvault/raw/main/tools/blog-studio/windows/Install%20Blog%20Studio.cmd).
2. Open the **Downloads** folder and double-click **Install Blog Studio**.
3. If Windows says **Windows protected your PC**, select **More info**, then **Run anyway**.
4. When Windows asks **Do you want to allow this app to make changes to your device?**, select **Yes**. This happens once for Git and once for Node.js.
5. Wait. The browser opens Blog Studio when it is ready.

The installer:

- installs Git and Node.js with `winget`, if they are missing;
- downloads the website into `C:\Users\<you>\MuralisVault`;
- adds **Blog Studio** to the desktop.

Running it again is safe. It only adds what is missing.

## Option 2: type the commands

Open **Start**, type `PowerShell`, and open **Windows PowerShell**. Run these one at a time.

Install Git and Node.js:

```powershell
winget install --id Git.Git --exact --source winget --accept-package-agreements --accept-source-agreements
winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
```

Close PowerShell and open it again, so Windows finds the new programs. Check them:

```powershell
git --version
node --version
```

`node --version` must show v20.19 or later, or v22.12 or later.

Download the website:

```powershell
git clone --recurse-submodules https://github.com/mmcode-hub/muralisvault.git "$HOME\MuralisVault"
```

Start Blog Studio:

```powershell
cd "$HOME\MuralisVault"
node tools\blog-studio\cli.mjs
```

Add the desktop shortcut:

```powershell
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\Blog Studio.lnk")
$shortcut.TargetPath = "$HOME\MuralisVault\tools\blog-studio\windows\Blog Studio.cmd"
$shortcut.WorkingDirectory = "$HOME\MuralisVault"
$shortcut.IconLocation = "$HOME\MuralisVault\tools\blog-studio\windows\blog-studio.ico"
$shortcut.Save()
```

## First start

The first start downloads a few more parts (the editor, Hugo and the GitHub tool) and takes a few minutes. Later starts take a few seconds.

- A black window opens. Keep it open while you write; closing it stops Blog Studio.
- The browser opens **http://127.0.0.1:4174**. If it does not, type that address into the browser.

Blog Studio gets the latest version of the website, and of itself, each time it starts.

## GitHub access

Publishing goes through the website's GitHub repository, **mmcode-hub/muralisvault**.

1. Create a GitHub account at <https://github.com/signup>, if you do not have one.
2. The site maintainer gives the account access. With the GitHub CLI:

   ```powershell
   gh api --method PUT repos/mmcode-hub/muralisvault/collaborators/ACCOUNT-NAME -f permission=push
   ```

3. Accept the invitation from the email GitHub sends, or at <https://github.com/mmcode-hub/muralisvault/invitations>.
4. In Blog Studio, select **Publish**. The first time, it shows a code: copy it, select **Open GitHub**, paste it, and select **Authorize**. This is needed once per computer.

## Update

Nothing to do. Blog Studio updates itself when it starts.

## Move to another computer

Publish everything first: unpublished work stays on the old computer. Then run the installer on the new one.

## Uninstall

Sign out of GitHub on this computer:

```powershell
& "$HOME\MuralisVault\tools\blog-studio\.runtime\gh\gh.exe" auth logout --hostname github.com
```

Then delete **Blog Studio** from the desktop and the `MuralisVault` folder:

```powershell
Remove-Item "$HOME\MuralisVault" -Recurse -Force
```

Git and Node.js can stay. To remove them too:

```powershell
winget uninstall --id Git.Git
winget uninstall --id OpenJS.NodeJS.LTS
```

## Problems

| You see | Do this |
|---|---|
| `winget` is not recognized | Open **Microsoft Store**, search **App Installer**, select **Update** or **Get**. Run the installer again. |
| Windows protected your PC | Select **More info**, then **Run anyway**. |
| Git or Node.js was installed, but Windows needs a fresh start | Restart the computer and run the installer again. |
| Node.js is not installed | Run the installer again. |
| Port 4174 is used by another program | Restart the computer. Or start Blog Studio on another port: `$env:BLOG_STUDIO_PORT = 4180; node tools\blog-studio\cli.mjs` |
| The browser does not open | Open **http://127.0.0.1:4174** yourself. |
| Something else | Take a photo of the black window and send it to the site maintainer. |

Next: [How to use Blog Studio](guide.md).
