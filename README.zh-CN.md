# Moushroom · 书菌

**A quiet place where books grow. · 让书在安静的角落生长。**

[English](README.md)

Moushroom 是一款私人、可安装的电子书阅读器，支持 TXT、未加密 EPUB 和无密码 PDF。它可以离线使用，不需要账号或服务器；Google Drive 同步完全可选。

![包含安全示例书的 Moushroom 书库](docs/assets/moushroom-library-samples.png)

## 名字的含义

这个名字结合了三个私人灵感，但应用不会显示个人履历或真实姓名：**Mouse** 代表所有者的生肖；**Shroom** 来自昵称“菌儿”；**Room** 是一个安静、私人的阅读空间。中文伴名是 **书菌**（*Shūjūn*）。

## 0.1 测试版已经可以做什么

- 支持通过文件选择器或拖拽导入并重新打开 UTF-8、GB 系中文 TXT、未加密 EPUB 和无密码 PDF。
- 支持 TXT（含单换行中文分章）、EPUB 以及带书签目录 PDF 的目录跳转、当前章节显示、阅读位置保存与无干扰阅读界面。
- TXT/EPUB 共用主题与支持中文书法的排版字体；PDF 支持可选择文本层、页面导航、缩放、亮度调暗和可选夜间滤镜。
- TXT/EPUB 支持高亮、下划线、附加笔记、汇总注释、定位跳转和需读者确认的重新锚定。
- 用 IndexedDB 在本机保存书籍、进度、偏好和样式预设。
- 可安装为 PWA；应用外壳可以离线打开。
- 可选的、由每位读者自己配置的 Google Drive 同步；访问令牌只保存在内存中。
- 没有自建账号、分析、遥测、专用服务器或付费服务。

## 选择你的使用方式

### 我只想拥有自己的 Moushroom

1. [用 GitHub Pages 发布个人副本](docs/zh-CN/01-deploy-github-pages.md)。
2. [安装到 Android、iPhone/iPad 或 Mac](docs/zh-CN/02-install.md)。
3. 到这里已经可以完整使用**仅本地模式**；需要时再[添加可选的 Google Drive 同步](docs/zh-CN/03-google-drive.md)。

这条路线不需要修改源代码。

### 我想参与开发 Moushroom

```bash
npm install
npm run dev
npm test
npm run build
```

请参阅[本地开发与 Netlify 备选部署](docs/zh-CN/05-development-netlify.md)。

## 安全示例书

`samples/` 文件夹里有同一本原创双语短篇的四种格式：

- `moushroom-sample.txt` — UTF-8 TXT
- `moushroom-sample-gb18030.txt` — GB18030 TXT，可用来检查旧式中文编码
- `moushroom-sample.epub` — 未加密 EPUB
- `moushroom-sample.pdf` — 无密码 PDF

故事和示例素材均为本仓库原创。提交问题时，请不要上传有版权的电子书或个人信息。

## 使用文档

- [1. 用 GitHub Pages 部署](docs/zh-CN/01-deploy-github-pages.md)
- [2. 安装到 Android、iOS/iPadOS 和 macOS](docs/zh-CN/02-install.md)
- [3. 连接 Google Drive 并进行双设备检查](docs/zh-CN/03-google-drive.md)
- [4. 更新与故障排查](docs/zh-CN/04-updates-troubleshooting.md)
- [5. 本地开发或使用 Netlify](docs/zh-CN/05-development-netlify.md)
- [隐私说明](PRIVACY.zh-CN.md) · [参与贡献](CONTRIBUTING.md) · [安全说明](SECURITY.md)

## 已验证平台

0.1 测试版已在当前版本的 macOS Chrome 和 Android Chrome 中验证。文档也提供 macOS Safari 与 iOS Safari 的安装步骤，但 iOS 暂未进入本版本的正式验证范围。欢迎报告其他当前浏览器上的情况。

## 许可证

Moushroom 使用 [MIT 许可证](LICENSE)发布。第三方组件仍使用各自的许可证，详情见[第三方声明](THIRD_PARTY_NOTICES.md)。
