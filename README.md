# Moushroom · 书菌

**A quiet place where books grow.**

[简体中文](README.zh-CN.md)

Moushroom is a private, installable ebook reader for TXT, unencrypted EPUB, and non-password-protected PDF files. It works offline and needs no account or server. Google Drive synchronization is optional.

![Moushroom library with the safe sample books](docs/assets/moushroom-library-samples.png)

## Why the name?

The name joins three personal ideas without exposing private biographical details: **Mouse** represents the owner's Chinese zodiac; **Shroom** comes from the nickname 菌儿; and **Room** is a quiet private space for reading. The Chinese companion name is **书菌** (*Shūjūn*, “book fungus”).

## What works in version 0.1 beta

- Import (via file picker or drag-and-drop) and reopen UTF-8 or GB-family Chinese TXT, unencrypted EPUB, and non-password-protected PDF.
- Table of Contents and current-chapter location for TXT (including single-newline Chinese chapters), EPUB, and outlined PDFs, with saved locations and a distraction-free reader.
- Shared themes and CJK-aware typography for TXT/EPUB; fixed-layout PDF zoom, selectable text layer, page controls, dimming, and an optional night filter.
- Highlights, underlines, attached Notes, collected Annotations, navigation, and Reader-confirmed Re-anchoring for TXT/EPUB.
- Local books, reading positions, preferences, and presets in IndexedDB.
- Installable PWA with an offline application shell.
- Optional per-reader Google Drive synchronization. Access tokens stay in memory.
- No accounts, analytics, telemetry, custom server, or paid service.

## Choose your path

### I just want my own Moushroom

1. [Publish a personal copy with GitHub Pages](docs/en/01-deploy-github-pages.md).
2. [Install it on Android, iPhone/iPad, or macOS](docs/en/02-install.md).
3. Stop there for a fully useful **Local-only Mode**, or [add optional Google Drive synchronization](docs/en/03-google-drive.md).

You do not need to edit the source code for this path.

### I want to develop Moushroom

```bash
npm install
npm run dev
npm test
npm run build
```

See [local development and the Netlify alternative](docs/en/05-development-netlify.md).

## Safe sample books

The `samples/` folder contains the same original bilingual mini-book in four forms:

- `moushroom-sample.txt` — UTF-8 TXT
- `moushroom-sample-gb18030.txt` — GB18030 TXT, useful for checking legacy Chinese decoding
- `moushroom-sample.epub` — unencrypted EPUB
- `moushroom-sample.pdf` — non-password-protected PDF

The story and sample assets are original to this repository. Do not upload copyrighted books or personal information to bug reports.

## Documentation

- [1. Deploy with GitHub Pages](docs/en/01-deploy-github-pages.md)
- [2. Install on Android, iOS/iPadOS, and macOS](docs/en/02-install.md)
- [3. Connect Google Drive and test two devices](docs/en/03-google-drive.md)
- [4. Update and troubleshoot](docs/en/04-updates-troubleshooting.md)
- [5. Develop locally or deploy with Netlify](docs/en/05-development-netlify.md)
- [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Verified Platforms

Version 0.1 beta is verified in current Chrome on macOS and Android. Safari/macOS and Safari/iOS installation instructions are included, but iOS is not yet part of the verified release gate. Reports from other current browsers are welcome.

## License

Moushroom is released under the [MIT License](LICENSE). Third-party components keep their own licenses; see [Third-Party Notices](THIRD_PARTY_NOTICES.md).
