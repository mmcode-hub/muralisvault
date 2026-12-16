# Install Blog Studio on Windows 11

It takes 5 to 10 minutes and needs the internet.

## Install

1. Download [Install Blog Studio.cmd](https://github.com/mmcode-hub/muralisvault/raw/main/tools/blog-studio/windows/Install%20Blog%20Studio.cmd).
2. Double-click it in your **Downloads** folder. If Windows says **Windows protected your PC**, select **More info**, then **Run anyway**.
3. When Windows asks **Do you want to allow this app to make changes to your device?**, select **Yes**.
4. Wait until the browser opens Blog Studio.

It installs Git and Node.js, puts the website in `C:\Users\<you>\MuralisVault`, and adds **Blog Studio** to the desktop.

## Or install with commands

Open **Start**, type `PowerShell`, open **Windows PowerShell**, and run:

```powershell
winget install --id Git.Git --exact --source winget --accept-package-agreements --accept-source-agreements
winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
```

Close PowerShell, open it again, and run:

```powershell
git clone --recurse-submodules https://github.com/mmcode-hub/muralisvault.git "$HOME\MuralisVault"
cd "$HOME\MuralisVault"
node tools\blog-studio\cli.mjs
```

Next time, start it with the last two lines, or run the installer once to get the desktop shortcut.

## Start

Double-click **Blog Studio** on the desktop. Keep the black window open while you write. The first start takes a few minutes.

The first time you select **Publish**, Blog Studio asks you to sign in to GitHub once.

## Problems

| You see | Do this |
|---|---|
| `winget` is not recognized | In **Microsoft Store**, update **App Installer**, then run the installer again. |
| Windows needs a fresh start | Restart the computer, then run the installer again. |
| The browser does not open | Open **http://127.0.0.1:4174**. |
| Anything else | Take a photo of the black window and send it to the site maintainer. |

Next: [How to use Blog Studio](guide.md).
