# Contributing

Contributions are accepted under the MIT License in [LICENSE](LICENSE).

## Tests

From the repository root:

```bash
npm install
npm test
```

`npm test` runs `node --test`. The suite stubs the ProseGuard engine
(`globalThis.ProseGuardWasm`); it does not download a model.

GitHub Actions runs the same checks. A tag named `v*` publishes a zip of
the unpacked extension. See [AGENTS.md](AGENTS.md).

## What to leave out

- Tokens, collector headers, and passage text from a real page.
- The `.audit/` directory. It is local notes and is gitignored.

## Behavior the tests lock in

A failed score stays `unavailable`. It does not become a human score of
`0`. A passage under the minimum length stays
`{"reason": "not enough to score"}` and has no `ai`. Passage text never
leaves the browser.
