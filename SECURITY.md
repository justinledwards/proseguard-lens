# Security

MIT License. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

ProseGuard Lens scores pages locally. Passage text is analyzed by the
bundled ProseGuard-ML WASM engine inside the extension worker and is not
sent anywhere. There is no scorer server, bearer token, or model endpoint
to configure.

## Reporting

Open a private report with the maintainer rather than a public issue when
the report includes passage text from a real page or a way to bypass the
extension's content restrictions. Do not paste live tokens or private
page text into issues, traces, or pull requests.

## What stays on your machine

- Genre, sensitivity, and scan-mode settings are stored in
  `storage.local`. Passage text is scored in memory and discarded.
- The optional trace collector (Advanced in the popup) is off unless you
  type a collector URL. When enabled, timing spans may be POSTed to that
  URL. Span attributes drop passage text and anything that contains
  `Bearer `. Leave it empty to keep all network use off.
- Hidden text is not scored. A `display: none` block, a `hidden` element,
  and a password field stay on the page.

## The bundled engine

`src/proseguard-wasm-loader.js` embeds the ProseGuard-ML WebAssembly
binary as base64 and verifies its SHA-256 digest before instantiation.
Review that file (and `proseguard-ML-LICENSE.txt`) if you want to audit
what runs. The engine runs in the extension service worker; page content
cannot call it directly — passages reach it only as runtime messages from
the extension's own content scripts.
