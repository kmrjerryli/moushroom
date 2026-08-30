# 5. 本地开发与 Netlify 备选方案

[English](../en/05-development-netlify.md) · [返回说明首页](../../README.zh-CN.md)

大多数读者不需要这份指南。只有准备修改代码，或者明确想用 Netlify 代替 GitHub Pages 时才需要它。

## 本地开发

安装 Node.js 20.19 或更新版本；推荐 Node 22 LTS。然后克隆你的 Fork：

```bash
git clone https://github.com/你的用户名/moushroom.git
cd moushroom
npm install
npm run dev
```

打开 Vite 输出的本地地址，通常是 `http://localhost:5173`。

分享改动前运行：

```bash
npm test
npm run build
```

生产构建会写入 `dist/`。

## 可选的本地 Drive 配置

1. 把 `.env.example` 复制为 `.env`。
2. 在 `VITE_GOOGLE_CLIENT_ID=` 后面填写 Web application Client ID。
3. 在同一个 Google OAuth 客户端中，把 `http://localhost:5173` 加入 Authorized JavaScript origins。
4. 重新启动 `npm run dev`。

`.env` 已被 Git 忽略。不要在里面填写 client secret；Moushroom 是浏览器应用，不会使用它。

## 重新生成原创示例文件

生成后的示例文件已经提交。维护者可以运行：

```bash
python3 scripts/generate-samples.py
```

示例 PDF 生成器需要维护者的 Mac 安装 Sarasa Gothic SC。运行、构建或使用 Moushroom 都不需要这个字体。

## 进阶备选：Netlify

Netlify 完全可选，而且它的界面与免费额度条款可能变化。GitHub Pages 才是本项目支持的初学者路线。

1. 运行 `npm install`，然后运行 `npm run build`。
2. 登录 Netlify，打开 [Netlify Drop](https://app.netlify.com/drop)，或者已有网站的手动部署区域。
3. 上传 **`dist/` 中的内容**作为网站构建。
4. 打开分配的 HTTPS 地址，先测试仅本地模式。
5. 如果使用 Drive，把 Netlify 来源（例如 `https://your-site.netlify.app`）加入 OAuth 客户端的 **Authorized JavaScript origins**。
6. 在构建环境中提供 `VITE_GOOGLE_CLIENT_ID` 后重新构建，再上传新的 `dist/`。

修改 Netlify 网站名称会改变来源。期待 Drive 登录正常之前，要先更新 Google 的 authorized origin。

官方参考：[Netlify 手动部署](https://docs.netlify.com/deploy/create-deploys/)。

## 一段话说明架构

Moushroom 是使用原生 HTML/CSS/JavaScript 与 Vite 构建的静态 PWA。EPUB.js 和 PDF.js 负责渲染；IndexedDB 保存本地文件和状态；Service Worker 缓存应用外壳；Google Identity Services 与 Drive REST API 提供可选同步。没有自建后端或数据库服务器。
