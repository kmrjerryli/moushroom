# 5. Local development and the Netlify alternative

[简体中文](../zh-CN/05-development-netlify.md) · [Back to README](../../README.md)

Most readers do not need this guide. Use it only if you want to change the code or prefer Netlify over GitHub Pages.

## Local development

Install Node.js 20.19 or newer; Node 22 LTS is recommended. Then clone your fork:

```bash
git clone https://github.com/YOUR-USERNAME/moushroom.git
cd moushroom
npm install
npm run dev
```

Open the local address printed by Vite, normally `http://localhost:5173`.

Before sharing a change:

```bash
npm test
npm run build
```

The production output is written to `dist/`.

## Optional local Drive configuration

1. Copy `.env.example` to `.env`.
2. Put your Web application client ID after `VITE_GOOGLE_CLIENT_ID=`.
3. Add `http://localhost:5173` as an Authorized JavaScript origin in the same Google OAuth client.
4. Restart `npm run dev`.

`.env` is ignored by Git. Never put a client secret in it; Moushroom is a browser app and does not use one.

## Rebuild the original sample files

The generated sample files are already committed. Maintainers can regenerate them with:

```bash
python3 scripts/generate-samples.py
```

The sample PDF generator expects Sarasa Gothic SC on the maintainer's Mac. This is not required to run, build, or use Moushroom.

## Advanced alternative: Netlify

Netlify is optional and its interface/free-tier terms can change. GitHub Pages is the supported beginner path.

1. Run `npm install`, then `npm run build`.
2. Sign in to Netlify and open [Netlify Drop](https://app.netlify.com/drop), or the manual deploy area of an existing site.
3. Upload the **contents of `dist/`** as the site build.
4. Open the assigned HTTPS address and test Local-only Mode.
5. If using Drive, add the Netlify origin—such as `https://your-site.netlify.app`—to the OAuth client's **Authorized JavaScript origins**.
6. Build again with `VITE_GOOGLE_CLIENT_ID` available, then upload the new `dist/`.

Changing the Netlify site name changes its origin. Update Google's authorized origin before expecting Drive sign-in to work.

Official reference: [Netlify manual deploys](https://docs.netlify.com/deploy/create-deploys/).

## Architecture in one paragraph

Moushroom is a static Vite PWA using plain HTML/CSS/JavaScript. EPUB.js and PDF.js render books; IndexedDB stores local files and state; a service worker caches the shell; Google Identity Services and the Drive REST API provide optional synchronization. There is no custom backend or database server.
