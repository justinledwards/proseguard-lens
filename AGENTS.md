# AGENTS.md

MIT License. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

ProseGuard Lens is a Firefox extension (fork of AI Lens) that scores page
passages locally with the bundled ProseGuard-ML WASM engine. There is no
server and no network scoring path.

## Layout

- `src/` and `manifest.json` are the unpacked extension.
- `src/proseguard-wasm-loader.js` is the vendored ProseGuard-ML loader
  (embeds the WASM binary). `src/proseguard.js` wraps it.
- `test/` is the Node suite (`node --test`). Tests stub
  `globalThis.ProseGuardWasm`; they never download a model.
- [README.md](README.md) is the guide.

## Checks

```bash
npm ci
npm test
```

A failed score stays `unavailable`. It does not become a human score of 0.
Short passages (<30 words) stay `{"reason": "not enough to score"}` with no
`ai`. Passage text is never sent anywhere (the optional trace collector
receives timing spans only, and only if the user configures one).

## GitHub Actions

Workflows live in `.github/workflows/`.

- `ci.yml` runs on pushes to `main` and on pull requests: `npm test`.
- `release.yml` runs on a `v*` tag. It zips `manifest.json` and `src/` and
  publishes that zip on the GitHub release. It does not submit the
  extension to addons.mozilla.org.

## Leave out of commits

- Tokens, collector headers, and passage text from a real page.
- `.audit/`, `.venv/`, and `node_modules/`.
