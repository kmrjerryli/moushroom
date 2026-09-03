# Moushroom 隐私说明

[English](PRIVACY.md)

Moushroom 被设计为个人使用的静态网页应用。

## 仅本地模式

- Moushroom 没有自建账号、后端服务器、分析、广告或遥测。
- 导入的书、缓存文件、阅读位置、注释、笔记、偏好和预设通过 IndexedDB 保存在浏览器中。
- 应用外壳使用浏览器 Cache Storage 缓存。
- 清除网站数据，或者卸载应用时同时删除浏览数据，可能会删除仅本地书。请在其他地方保留原文件。

## 可选 Google Drive 模式

- 除非部署提供 `VITE_GOOGLE_CLIENT_ID`，而且读者主动点击 **Connect Drive**，否则 Drive 不会启用。
- Moushroom 只申请 `drive.file` 和 `drive.appdata`。
- 只有读者主动操作时才会上传书籍；上传位置是 `Moushroom Books`。
- 设置、预设和 Drive 书阅读位置使用隐藏应用数据文件 `moushroom-state.json`。
- Drive 书的注释和笔记使用独立的隐藏应用数据文件 `moushroom-annotations.json`；它们不会写入书籍文件。
- OAuth 访问令牌只保存在内存中，不写入 localStorage。刷新、过期、更新或 Google Testing 限制之后可能需要重新授权。
- 同步或登录失败不会删除本地数据。

## 托管服务商

GitHub Pages、Netlify、Google 以及读者的浏览器或网络服务商，可能按照各自政策处理普通连接元数据。Moushroom 源代码不会添加跟踪请求。

## 删除数据

- 在展开的注释卡片中删除注释；其附加笔记会一并删除。
- 从书籍卡片删除仅本地书。
- 对 Drive 书使用 **Remove download**，只删除当前设备缓存。
- 使用 **Delete**，确认后把已上传的书移入 Google Drive 垃圾箱。
- 浏览器设置可以删除某个部署的全部本地网站数据。
- Google 账号设置可以撤销 Moushroom OAuth 权限；也可以在 Google Drive 中删除 `Moushroom Books` 及其内容。

每个个人部署都由其所有者负责。使用真实书籍之前，请检查自己的托管与 Google 账号设置。
