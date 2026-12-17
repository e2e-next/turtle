# turtle: notes for coding agents

turtle is a mobile E2E testing tool in TypeScript, and it is open source. [`CONTRIBUTING.md`](CONTRIBUTING.md) has the whole of what follows.

## Rules

- **Examples and fixtures come only from Pond (`demo/`) or are invented.** Never from a real App under test or a cases repository, in tests, fixtures, docs, the Skill (`assets/`), comments or commit messages: no text, id, endpoint, body, view tree, page or feature name, version name. Not even renamed or reworded. Unsure where something came from: replace it.
- **Tree fixtures are captured, never written by hand.** `node scripts/capture-tree.ts <name> --serial <serial> --page … --state … --reached … [--notes …]` reads the screen of Pond on that emulator and writes `tests/fixtures/trees/<name>.json` with its row in `SOURCES.md`; `--device <udid>` in place of `--serial` reads Pond for iOS on that simulator or iPhone, into `tests/fixtures/trees/ios/`. A change to a page of Pond captures that page's fixtures again in the same commit.
- **`tests/fixtures.test.ts` checks the fixtures against Pond's source.** A text or id it does not find is a fixture that is not Pond's: capture it again from Pond. Only Android's own texts and ids, iOS's under `ios` (its status bar, its keyboard), and what the run makes (a clock, a count), go in `tests/fixtures/system.json`, each with its reason.
- **Commit hooks are never bypassed.** No `--no-verify`. When a hook refuses a word, change the word.

## Checks

```sh
npm test
npm run typecheck
npm run format:check   # npm run format fixes it
```

`demo/` is outside these (but for `tests/fixtures.test.ts`, which reads it) and outside the npm package.

## Pond

Building Pond, its server, tunnel and emulator, signing in and running its cases: [`demo/README.md`](demo/README.md), with the details in [`demo/e2e/README.md`](demo/e2e/README.md). Its project runs the turtle of this repository: after changing `src/`, `npm run build` at the root. [`demo/TRAITS.md`](demo/TRAITS.md) lists what each page keeps on purpose for turtle; read it before changing a page.
