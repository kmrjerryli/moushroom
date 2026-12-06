# 3. 连接你自己的 Google Drive

[English](../en/03-google-drive.md) · [返回说明首页](../../README.zh-CN.md)

Drive 完全可选。请先完成并测试**仅本地模式**。这个设置过程比较长，因为每位读者都要自己创建并拥有一个 Google Cloud 项目；Moushroom 不经营统一的登录服务。

![Cloud 项目、OAuth 客户端、GitHub 变量、连接](../assets/drive-path.svg)

## 连接后会增加什么？

- 只有你主动上传的电子书才会进入可见文件夹 `Moushroom Books`。
- 阅读位置、偏好和预设保存在隐藏的应用数据文件 `moushroom-state.json` 中。
- Drive 书籍的高亮、下划线和附带笔记保存在单独的隐藏应用数据文件 `moushroom-annotations.json` 中。
- Moushroom 只申请 `drive.file` 和 `drive.appdata`。
- 登录或同步失败不会删除本地数据。

## 第 1 步——创建 Google Cloud 项目

1. 使用准备拿来阅读的 Google 账号登录 [Google Cloud Console](https://console.cloud.google.com/)。
2. 打开页面顶部的项目选择器。
3. 点击 **New Project**（新建项目）。
4. 命名为 `Moushroom Personal` 并创建。
5. 继续之前，确认顶部显示的是这个项目。

Moushroom 不需要付费的 Google Cloud 资源。不要仅仅为了 Moushroom 开通结算。

## 第 2 步——启用 Google Drive API

1. 打开 **APIs & Services → Library**。
2. 搜索 **Google Drive API**。
3. 打开它并点击 **Enable**。

## 第 3 步——配置 Google 登录

Google 偶尔会调整控制台的文字。请寻找 **Google Auth Platform**，或者 **APIs & Services → OAuth consent screen**。

1. 在 **Branding** 中，把应用名称设为 `Moushroom`，支持邮箱和开发者邮箱都选择你自己的邮箱。
2. 在 **Audience** 中选择 **External**，并保持 **Publishing status: Testing**。
3. 在 **Test users** 中加入准备连接 Moushroom 的 Google 账号。只有确实需要测试第二个账号时才添加它。
4. 在 **Data Access** 或 **Scopes** 中只添加这两个范围：

   ```text
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/drive.appdata
   ```

不要添加范围过大的 `drive`。

### Testing 模式的七天限制

外部应用保持 Testing 时，测试用户的 Google 授权通常会在七天后过期。Moushroom 之后可能提示 Drive 需要重新连接。点击 **Connect Drive**，重新批准同一个账号即可。这是 Google 的 Testing 规则，不代表本地数据丢失。

## 第 4 步——创建 Web application 客户端

1. 打开 **Clients** 或 **Credentials**。
2. 选择 **Create client → Web application**，或者 **Create credentials → OAuth client ID → Web application**。
3. 命名为 `Moushroom GitHub Pages`。
4. 在 **Authorized JavaScript origins** 中添加：

   ```text
   https://你的用户名.github.io
   ```

   这里只能填写来源：协议加主机名。不要添加 `/moushroom/`，末尾也不要加斜杠。

5. 如果你还要本地开发，可以另外添加：

   ```text
   http://localhost:5173
   ```

6. 创建客户端，复制以 `.apps.googleusercontent.com` 结尾的 **Client ID**。

OAuth Client ID 是公开配置，不是秘密。绝对不要把 Google **client secret** 放进浏览器应用或仓库。

## 第 5 步——把 Client ID 提供给 GitHub Pages 构建

1. 在 GitHub 打开你的 `moushroom` Fork。
2. 打开 **Settings → Secrets and variables → Actions**。
3. 选择 **Variables** 标签，而不是 Secrets。
4. 点击 **New repository variable**。
5. 变量名必须准确填写：

   ```text
   VITE_GOOGLE_CLIENT_ID
   ```

6. 把 Web Client ID 粘贴为值并保存。
7. 打开 **Actions → Deploy Moushroom to GitHub Pages → Run workflow**。
8. 等待绿色对勾。新的构建完成之前，旧部署不会发生变化。

## 第 6 步——在 Moushroom 中连接

1. 打开或刷新你的 GitHub Pages Moushroom。
2. 书库应该显示 **Google Drive available · not connected**。
3. 点击 **Connect Drive**。
4. 选择刚才加入 Test users 的同一个账号。
5. 检查并批准请求的权限。
6. 等待状态变成 **Google Drive synchronized**。

访问令牌只保存在内存中。浏览器重启、令牌过期、Testing 七天到期或应用更新后，都可能需要再次点击 **Connect Drive**。你也可以在书库顶部点击 **Disconnect**，随时清除当前浏览器的 Drive 授权而不删除本地或已缓存的书籍。

## 安全上传与删除

- 导入本地书不会自动上传。请使用书籍卡片上明确的 Drive 上传操作。
- **Remove download** 只删除当前设备的缓存；Drive 中的书仍保留。
- Drive 书上的 **Delete** 会先确认，然后把 Drive 文件移入垃圾箱，并删除同步条目。
- 在备份仅本地书之前，不要清除浏览器网站数据。

## 双设备手动同步检查清单

两台设备必须使用同一个 Moushroom 部署地址和同一个 Google 账号。

### 设备 A

1. 连接 Drive，等待 **Google Drive synchronized**。
2. 导入安全示例 EPUB 或 TXT。
3. 主动上传到 Drive；确认书籍卡片显示 **Stored in Google Drive**。
4. 打开书，翻几页，并修改或保存一个外观预设。
5. 返回书库，点击 **Sync Drive**，等待完成。

### 设备 B

1. 打开同一个 Moushroom 地址，连接同一个 Drive 账号。
2. 等待示例书以 Drive 书籍的形式出现。
3. 打开它；Moushroom 会下载并缓存到这台设备。
4. 检查阅读位置和外观预设。
5. 再翻几页，返回书库，点击 **Sync Drive**。

### 回到设备 A

1. 把 Moushroom 切回前台。
2. 如果 Google 要求，就重新连接，然后点击 **Sync Drive**。
3. 重新打开示例书，确认更新后的阅读位置。

Moushroom 按每一条位置和预设的最新 `updatedAt` 时间进行合并。0.1 版本不提供实时同步，也不处理复杂的同时编辑冲突。

官方参考：[Google Web Client ID](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid?hl=zh-cn)、[Drive 权限范围](https://developers.google.com/workspace/drive/api/guides/api-specific-auth?hl=zh-cn)、[Drive 应用数据](https://developers.google.com/workspace/drive/api/guides/appdata?hl=zh-cn)、[Testing 状态](https://support.google.com/cloud/answer/15549945?hl=zh-Hans)和 [GitHub 仓库变量](https://docs.github.com/zh/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)。
