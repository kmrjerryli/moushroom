# 1. Publish your personal Moushroom with GitHub Pages

[简体中文](../zh-CN/01-deploy-github-pages.md) · [Back to README](../../README.md)

This is the beginner path. It creates a free public website containing the Moushroom app, not your books. Your imported books remain in that browser unless you later choose Google Drive.

![Fork, Pages, Actions, Open](../assets/deploy-path.svg)

## Before you begin

You need a free GitHub account. Sign in at [github.com](https://github.com/). No command line is required.

## Step 1 — Fork Moushroom

1. Open the main Moushroom repository page.
2. Select **Fork** near the upper-right corner.
3. Under **Owner**, choose your personal GitHub account.
4. Keep the repository name `moushroom`.
5. Select **Create fork**.

You now own a personal copy at `https://github.com/YOUR-USERNAME/moushroom`.

## Step 2 — Enable GitHub Actions in the fork

1. In your fork, open the **Actions** tab.
2. If GitHub says workflows are disabled in this fork, select **I understand my workflows, go ahead and enable them**.
3. Do not create or edit a workflow. Moushroom already includes **Deploy Moushroom to GitHub Pages**.

## Step 3 — Choose GitHub Actions as the Pages source

1. In your fork, open **Settings**.
2. In the left sidebar, open **Pages**.
3. Under **Build and deployment**, find **Source**.
4. Choose **GitHub Actions**.

This setting tells GitHub to use Moushroom's existing build workflow.

## Step 4 — Run the deployment

1. Return to the **Actions** tab.
2. Open **Deploy Moushroom to GitHub Pages** in the left sidebar.
3. Select **Run workflow**.
4. Leave the branch as `main`, then select the green **Run workflow** button.
5. Wait for the new workflow run to show a green check mark. The first run usually takes a few minutes.

If **Run workflow** is not visible, refresh the page after enabling Actions.

## Step 5 — Open your app

1. Return to **Settings → Pages**.
2. GitHub shows the published address after a successful deployment.
3. It will normally be:

   ```text
   https://YOUR-USERNAME.github.io/moushroom/
   ```

4. Open that exact address and bookmark it.

Moushroom should show **Local-only mode**. That is a complete, expected setup—not an error. Import `samples/moushroom-sample.txt` to test it.

## What is public and what remains private?

- The app source, documentation, and original sample book are public in your fork.
- Books you import are not added to GitHub.
- Local reading data stays in that browser's IndexedDB.
- Never add ebook files, `.env`, personal information, or credentials to the repository.

Next: [install Moushroom on your devices](02-install.md). Add Drive only after the local app works.

Official reference: [GitHub Pages with a GitHub Actions publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
