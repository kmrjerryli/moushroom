# 4. Update and troubleshoot Moushroom

[简体中文](../zh-CN/04-updates-troubleshooting.md) · [Back to README](../../README.md)

## Update a personal fork

![Fork, Sync, Deploy, Reopen](../assets/update-path.svg)

1. Open your personal `moushroom` repository on GitHub.
2. Above the file list, select **Sync fork**.
3. Review the upstream changes and select **Update branch**.
4. Open **Actions** and wait for **Deploy Moushroom to GitHub Pages** to finish with a green check.
5. Open the same Moushroom address while online, reload it, then close and reopen the installed app.

Your repository variable and GitHub Pages address do not change. Local books remain at the same site origin. If GitHub reports a sync conflict, do not guess: open an issue or ask someone comfortable with Git before replacing files.

Official reference: [Syncing a fork in GitHub's web interface](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork).

## Troubleshooting

### The Pages address is 404 or blank

1. Confirm the address includes `/moushroom/` after your username.
2. Check **Settings → Pages → Source** is **GitHub Actions**.
3. Check **Actions → Deploy Moushroom to GitHub Pages**. Open the newest red run to read its failed step.
4. If Actions was disabled in the fork, enable it and run the workflow manually.

### The installed app still shows an old version

1. Connect to the internet.
2. Open the normal browser page and reload it.
3. Close every Moushroom window, then reopen the installed app.
4. If it remains old, wait a minute and repeat once; the service worker installs updates in the background.

Do not clear site data as a first step—it can remove local-only books.

### Android shows a gray shortcut instead of the Moushroom icon

Remove the shortcut and follow the [Android fallback using Desktop site](02-install.md#if-android-only-offers-create-shortcut-with-a-gray-icon). This is usually Chrome choosing a plain shortcut instead of installing the PWA.

### “Local-only mode” appears after Drive was configured

1. In GitHub, confirm **Settings → Secrets and variables → Actions → Variables** contains the exact name `VITE_GOOGLE_CLIENT_ID`.
2. Run the Pages workflow again after adding or changing the variable.
3. Wait for deployment, then reload the app online.

### Google says `origin_mismatch`

The authorized JavaScript origin must be exactly:

```text
https://YOUR-USERNAME.github.io
```

Do not include `/moushroom`, a trailing slash, or the GitHub repository address. If you use Netlify, add that site's exact origin separately.

### Google says access is denied or the app is not available

In Google Auth Platform, confirm the app is **External / Testing** and that the account you selected is listed under **Test users**.

### Drive asks to reconnect repeatedly

- Testing authorization normally expires after seven days.
- Moushroom deliberately stores access tokens only in memory.
- A restart, token expiry, or deployment update can therefore require **Connect Drive** again.

Reconnecting does not erase local data.

### The Google account window does not open

Allow pop-ups for your Moushroom site, then select **Connect Drive** again. On iOS, Drive sign-in is less thoroughly tested than local reading.

### A Chinese TXT displays as garbled text

Moushroom first tries strict UTF-8, then GB18030, which covers common GBK/GB2312 files. Big5 and damaged/mixed-encoding files are not supported in version 0.1. Convert those files to UTF-8 with a trusted text editor.

### A book appears twice

A local import and a Drive copy can be separate entries. Check each card's storage label. **Remove** deletes a local-only entry; **Remove download** keeps the Drive copy; **Delete** moves the Drive copy to Trash after confirmation.

### Offline reading does not open a Drive book

A Drive book marked **not cached** has never been downloaded on that device. Connect once and open it so Moushroom can cache the file, then test offline again.

## Reporting a bug

Use the repository's guided **Bug report** issue form. Include the device, operating-system version, browser version, deployed commit or approximate update date, and reproducible steps. Use the original sample books when possible. Never attach copyrighted books, OAuth client IDs, screenshots containing private library titles, or personal account information.
