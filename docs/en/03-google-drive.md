# 3. Connect your personal Google Drive

[简体中文](../zh-CN/03-google-drive.md) · [Back to README](../../README.md)

Drive is optional. Finish and test **Local-only Mode** first. This setup is longer because every reader creates and owns a separate Google Cloud project—Moushroom never operates a central sign-in service.

![Cloud project, OAuth client, GitHub variable, Connect](../assets/drive-path.svg)

## What this adds

- Ebooks you explicitly upload go into a visible Drive folder named `Moushroom Books`.
- Reading positions, preferences, and presets use a hidden app-data file named `moushroom-state.json`.
- Annotations and attached Notes for Drive-backed books use a separate hidden app-data file named `moushroom-annotations.json`.
- Moushroom asks only for `drive.file` and `drive.appdata`.
- A failed sign-in or synchronization does not delete local data.

## Step 1 — Create a Google Cloud project

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) with the Google account you will use for reading.
2. Open the project selector at the top of the page.
3. Select **New Project**.
4. Name it `Moushroom Personal` and create it.
5. Make sure that project is selected before continuing.

No paid Google Cloud resource is required. Do not enable billing just for Moushroom.

## Step 2 — Enable the Google Drive API

1. Open **APIs & Services → Library**.
2. Search for **Google Drive API**.
3. Open it and select **Enable**.

## Step 3 — Configure Google Auth

Google changes the console wording occasionally. Look for **Google Auth Platform** or **APIs & Services → OAuth consent screen**.

1. Under **Branding**, set the app name to `Moushroom` and choose your own email for the support/developer fields.
2. Under **Audience**, choose **External**, then keep **Publishing status: Testing**.
3. Under **Test users**, add the Google account that will connect to Moushroom. Add a second account only if you actually plan to test it.
4. Under **Data Access** or **Scopes**, add exactly these scopes:

   ```text
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/drive.appdata
   ```

Do not add the broad `drive` scope.

### The seven-day Testing limitation

For an external app left in Testing, Google's authorization for a test user normally expires after seven days. Moushroom may then say that Drive needs reconnection. Select **Connect Drive** and approve the same account again. This is a Google Testing rule, not lost local data.

## Step 4 — Create a Web application client

1. Open **Clients** or **Credentials**.
2. Choose **Create client → Web application** (or **Create credentials → OAuth client ID → Web application**).
3. Name it `Moushroom GitHub Pages`.
4. Under **Authorized JavaScript origins**, add:

   ```text
   https://YOUR-USERNAME.github.io
   ```

   Use only the origin: scheme plus hostname. Do **not** add `/moushroom/`, and do not add a trailing slash.

5. If you also develop locally, optionally add:

   ```text
   http://localhost:5173
   ```

6. Create the client and copy the **Client ID** ending in `.apps.googleusercontent.com`.

An OAuth client ID is public configuration, not a secret. Never put a Google **client secret** in a browser app or this repository.

## Step 5 — Give the client ID to your GitHub Pages build

1. Open your `moushroom` fork on GitHub.
2. Open **Settings → Secrets and variables → Actions**.
3. Select the **Variables** tab—not Secrets.
4. Select **New repository variable**.
5. Enter this name exactly:

   ```text
   VITE_GOOGLE_CLIENT_ID
   ```

6. Paste the Web client ID as the value and save it.
7. Open **Actions → Deploy Moushroom to GitHub Pages → Run workflow**.
8. Wait for the green check mark. The old deployment does not change until this new build finishes.

## Step 6 — Connect inside Moushroom

1. Open or reload your GitHub Pages Moushroom.
2. The Library should say **Google Drive available · not connected**.
3. Select **Connect Drive**.
4. Choose the same account that you added as a test user.
5. Review and approve the requested permissions.
6. Wait for **Google Drive synchronized**.

Access tokens remain in memory. A browser restart, expired token, seven-day Testing expiry, or app update can require another click on **Connect Drive**. You can also select **Disconnect** in the Library header to clear Drive authorization from that browser without deleting local or cached books.

## Upload and delete safely

- Importing a local book does not upload it automatically. Use the book's explicit Drive upload action.
- **Remove download** deletes only that device's cached copy; the Drive book remains.
- **Delete** on a Drive book asks for confirmation, moves the Drive file to Trash, and removes the synchronized entry.
- Do not clear browser site data until local-only books are backed up elsewhere.

## Manual two-device synchronization checklist

Use the same Moushroom deployment URL and the same Google account on both devices.

### Device A

1. Connect Drive and wait for **Google Drive synchronized**.
2. Import the safe sample EPUB or TXT.
3. Explicitly upload it to Drive; confirm the card says **Stored in Google Drive**.
4. Open it, turn several pages, and change or save an appearance preset.
5. Return to the Library and select **Sync Drive**. Wait for synchronization to finish.

### Device B

1. Open the same deployed Moushroom URL and connect the same Drive account.
2. Wait for the sample book to appear as stored in Drive.
3. Open it. Moushroom downloads and caches it on this device.
4. Verify the reading position and appearance preset.
5. Turn several more pages, return to the Library, and select **Sync Drive**.

### Back on Device A

1. Bring Moushroom to the foreground.
2. Reconnect if Google asks, then select **Sync Drive**.
3. Reopen the sample and verify the newer position.

Moushroom merges positions and presets entry-by-entry using the newest `updatedAt` timestamp. Version 0.1 does not attempt real-time or sophisticated simultaneous-edit conflict resolution.

Official references: [Google Web client IDs](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid), [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata), [Testing status](https://support.google.com/cloud/answer/15549945?hl=en), and [GitHub repository variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables).
