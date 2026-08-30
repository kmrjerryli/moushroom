# Third-Party Notices

Moushroom itself is licensed under MIT. The following components remain under their own licenses.

## Runtime libraries

- **EPUB.js 0.3.x** — Copyright © 2013 FuturePress; BSD 2-Clause license. A copy is in `LICENSES/EPUB.js-BSD-2-Clause.txt`.
- **PDF.js / pdfjs-dist 6.2.x** — Copyright Mozilla Foundation and contributors; Apache License 2.0. A copy is in `LICENSES/Apache-2.0.txt`.

## PDF.js data and fonts

- Adobe CMaps distributed with PDF.js retain their BSD-style terms in `public/pdfjs/cmaps/LICENSE`.
- Foxit standard-font data retain their BSD-style terms in `public/pdfjs/standard_fonts/LICENSE_FOXIT`.
- Liberation font data retain the SIL Open Font License 1.1 in `public/pdfjs/standard_fonts/LICENSE_LIBERATION`.

## Sample PDF font

`samples/moushroom-sample.pdf` embeds a subset of **Sarasa Gothic SC**, part of [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic), under the SIL Open Font License 1.1. The font file itself is not included separately. The embedded subset is used only to render the original sample document.

## Build tooling

**Vite 7.x** is used to build the app and is licensed under MIT. It is a development dependency rather than an independently authored part of Moushroom.

Package versions are recorded in `package-lock.json`. Transitive packages installed by npm carry license metadata and notices in their own distributions.
