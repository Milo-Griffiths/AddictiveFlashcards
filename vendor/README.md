# Third-party libraries

MIT licensed, apart from jsQR (Apache 2.0). KaTeX is loaded once a card has LaTeX on it (see `cardtext.js`), the QR code libraries when a deck is shared or scanned (see `qrshare.js`), and the others when a deck file is imported on the phone (see `apkg.js`).

| File | Library | Version | Licence |
|---|---|---|---|
| `fflate.js` | [fflate](https://github.com/101arrowz/fflate) (UMD build) | 0.8.4 | MIT, © Arjun Barrett |
| `fzstd.js` | [fzstd](https://github.com/101arrowz/fzstd) (UMD build) | 0.1.1 | MIT, © Arjun Barrett |
| `sql-wasm.js`, `sql-wasm.wasm` | [sql.js](https://github.com/sql-js/sql.js) | 1.17.0 | MIT, © sql.js authors (SQLite itself is public domain) |
| `qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (draws QR codes) | 2.0.4 | MIT, © Kazuhiko Arase |
| `jsqr.js` | [jsQR](https://github.com/cozmo/jsQR) (reads them from the camera) | 1.4.0 | Apache 2.0, © Cosmo Wolfe |
| `katex/` | [KaTeX](https://github.com/KaTeX/KaTeX) (minified build, its mhchem extension, and its woff2 fonts; the other font formats are taken out of the CSS) | 0.19.1 | MIT, © Khan Academy and other contributors |

Each library's licence text is in `LICENSE-<name>` beside it.
