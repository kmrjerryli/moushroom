# 4. 更新 Moushroom 与故障排查

[English](../en/04-updates-troubleshooting.md) · [返回说明首页](../../README.zh-CN.md)

## 更新个人 Fork

![Fork、同步、部署、重新打开](../assets/update-path.svg)

1. 在 GitHub 打开你自己的 `moushroom` 仓库。
2. 在文件列表上方点击 **Sync fork**。
3. 检查上游变化，然后点击 **Update branch**。
4. 打开 **Actions**，等待 **Deploy Moushroom to GitHub Pages** 变成绿色对勾。
5. 联网打开原来的 Moushroom 地址并刷新，然后关闭并重新打开已安装的应用。

你的仓库变量和 GitHub Pages 地址不会改变。同一个网站来源中的本地书也会保留。如果 GitHub 报告同步冲突，请不要猜测处理方式：提交问题，或者请熟悉 Git 的人帮助后再替换文件。

官方参考：[在 GitHub 网页中同步 Fork](https://docs.github.com/zh/pull-requests/how-tos/work-with-forks/syncing-a-fork)。

## 故障排查

### Pages 地址显示 404 或空白页

1. 确认用户名后面的地址包含 `/moushroom/`。
2. 检查 **Settings → Pages → Source** 是否为 **GitHub Actions**。
3. 检查 **Actions → Deploy Moushroom to GitHub Pages**。打开最新的红色任务，查看失败步骤。
4. 如果 Fork 中的 Actions 被停用，请先启用，再手动运行工作流。

### 已安装应用仍然显示旧版本

1. 连接网络。
2. 打开普通浏览器页面并刷新。
3. 关闭所有 Moushroom 窗口，然后重新打开已安装的应用。
4. 如果仍是旧版，等待一分钟再重复一次；Service Worker 会在后台安装更新。

不要把“清除网站数据”当作第一步，因为它可能删除仅本地书。

### Android 显示灰色快捷方式，而不是 Moushroom 图标

删除这个快捷方式，然后按照 [Android 的“桌面版网站”备选步骤](02-install.md#如果-android-只显示创建快捷方式而且图标是灰色的)重新安装。这通常是 Chrome 创建了普通快捷方式，而不是安装 PWA。

### 配置过 Drive 后仍显示 “Local-only mode”

1. 在 GitHub 检查 **Settings → Secrets and variables → Actions → Variables**，确认变量名称准确为 `VITE_GOOGLE_CLIENT_ID`。
2. 添加或修改变量后，重新运行 Pages 工作流。
3. 等待部署完成，再联网刷新应用。

### Google 显示 `origin_mismatch`

Authorized JavaScript origin 必须准确为：

```text
https://你的用户名.github.io
```

不要包含 `/moushroom`、末尾斜杠或 GitHub 仓库地址。如果使用 Netlify，需要另外添加该网站的准确来源。

### Google 拒绝访问，或提示应用不可用

在 Google Auth Platform 中确认应用是 **External / Testing**，并确认所选账号位于 **Test users** 中。

### Drive 经常要求重新连接

- Testing 授权通常会在七天后过期。
- Moushroom 有意只把访问令牌保存在内存中。
- 因此，重启、令牌过期或部署更新后都可能需要再次点击 **Connect Drive**。

重新连接不会清除本地数据。

### Google 账号窗口没有打开

允许 Moushroom 网站显示弹出式窗口，然后再次点击 **Connect Drive**。iOS 上的 Drive 登录测试程度不如本地阅读充分。

### 中文 TXT 显示乱码

Moushroom 会先严格尝试 UTF-8，再使用 GB18030；后者覆盖常见 GBK/GB2312 文件。0.1 版本不支持 Big5，也无法可靠处理损坏或混合编码的文件。请用可信的文本编辑器把这些文件转换为 UTF-8。

### 同一本书出现两次

本地导入和 Drive 副本可能是两个条目。检查每张卡片的存储标签。**Remove** 删除仅本地条目；**Remove download** 保留 Drive 副本；**Delete** 确认后把 Drive 副本移入垃圾箱。

### 离线时打不开 Drive 书

标记为 **not cached** 的 Drive 书从未在这台设备上下载。联网打开一次，让 Moushroom 缓存文件，然后再测试离线。

## 报告问题

请使用仓库内引导式的 **Bug report** Issue 表单。写明设备、操作系统版本、浏览器版本、部署的大概更新时间以及可复现步骤。尽量使用原创示例书复现。不要上传有版权的书、OAuth Client ID、包含私人书名的截图或个人账号信息。
