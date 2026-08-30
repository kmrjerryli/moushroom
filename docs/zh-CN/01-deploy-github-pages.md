# 1. 用 GitHub Pages 发布你自己的 Moushroom

[English](../en/01-deploy-github-pages.md) · [返回说明首页](../../README.zh-CN.md)

这是面向初学者的路线。它会创建一个免费的 Moushroom 网站，但不会把你的书放到网站上。导入的书仍保存在当前浏览器中；只有你以后主动配置 Google Drive，才会使用云端同步。

![Fork、Pages、Actions、打开网站](../assets/deploy-path.svg)

## 开始之前

你需要一个免费的 GitHub 账号。请先在 [github.com](https://github.com/) 登录。这个过程不需要使用命令行。

## 第 1 步——Fork Moushroom

1. 打开 Moushroom 主仓库页面。
2. 点击右上角附近的 **Fork**。
3. 在 **Owner** 中选择你的个人 GitHub 账号。
4. 仓库名称保持为 `moushroom`。
5. 点击 **Create fork**。

现在你拥有一个个人副本，地址是 `https://github.com/你的用户名/moushroom`。

## 第 2 步——启用 Fork 中的 GitHub Actions

1. 在你的 Fork 页面打开 **Actions** 标签。
2. 如果 GitHub 提示这个 Fork 中的工作流被停用，点击 **I understand my workflows, go ahead and enable them**。
3. 不要新建或编辑工作流。Moushroom 已经包含 **Deploy Moushroom to GitHub Pages**。

## 第 3 步——把 GitHub Actions 设为 Pages 来源

1. 在 Fork 页面打开 **Settings**。
2. 在左侧栏打开 **Pages**。
3. 在 **Build and deployment** 中找到 **Source**。
4. 选择 **GitHub Actions**。

这一步会告诉 GitHub 使用 Moushroom 自带的构建工作流。

## 第 4 步——运行部署

1. 回到 **Actions** 标签。
2. 在左侧打开 **Deploy Moushroom to GitHub Pages**。
3. 点击 **Run workflow**。
4. 分支保持 `main`，然后点击绿色的 **Run workflow** 按钮。
5. 等待新任务变成绿色对勾。第一次通常需要几分钟。

如果看不到 **Run workflow**，请在启用 Actions 后刷新页面。

## 第 5 步——打开应用

1. 回到 **Settings → Pages**。
2. 部署成功后，GitHub 会显示已经发布的地址。
3. 通常是：

   ```text
   https://你的用户名.github.io/moushroom/
   ```

4. 打开这个准确地址，并把它加入书签。

Moushroom 应该显示 **Local-only mode**（仅本地模式）。这是一个完整、正常的设置，不是错误。可以导入 `samples/moushroom-sample.txt` 进行测试。

## 哪些内容公开，哪些仍然私密？

- 应用源代码、文档和原创示例书会公开在你的 Fork 中。
- 你在应用里导入的书不会被加入 GitHub。
- 本地阅读数据保存在当前浏览器的 IndexedDB 中。
- 绝对不要把电子书、`.env`、个人信息或凭据加入仓库。

下一步：[把 Moushroom 安装到设备上](02-install.md)。先确认本地应用正常，再考虑 Drive。

官方参考：[使用 GitHub Actions 作为 GitHub Pages 发布来源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
