# Contributing to turtle

## Setting up

Node 22.18 or newer, then `npm ci`. Before every commit these pass:

```sh
npm test               # the tests, straight from the sources
npm run typecheck
npm run format:check   # npm run format fixes it
```

`make help` lists the same as make targets.

## Examples come from Pond, or are made up

turtle is open source. Every example in it (in the tests and their fixtures, the docs, the Skill in `assets/`, comments and commit messages) comes from Pond, turtle's own demo App in `demo/`, or is invented for the purpose.

Nothing comes from a real App under test or from a cases repository: no text, id, endpoint, request or response body, view tree, page or feature name, version name or build number. Not even renamed, translated or reworded. If you are not sure where something came from, treat it as taken from a real App and replace it with Pond's or an invented one.

## Pond

Pond is an Android App with its own server and its own turtle project. How to build it, start its server and tunnel and run its cases is in [`demo/README.md`](demo/README.md), and in more detail in [`demo/e2e/README.md`](demo/e2e/README.md). [`demo/TRAITS.md`](demo/TRAITS.md) lists the structures its pages keep on purpose for turtle to show: read it before changing a page.

`demo/` is not part of the npm package, and not part of turtle's typecheck, format or `npm test`, but for the check below, which reads its source.

## Tree fixtures

`tests/fixtures/trees/*.json` are screens of Pond, captured with `scripts/capture-tree.ts` through the same driver turtle reads a screen with. To capture one, bring Pond up on an emulator (see `demo/README.md`), open the page in the state you want, then:

```sh
node scripts/capture-tree.ts <name> --serial emulator-5554 --page "Messages" \
  --state "u01, seeded" --reached "signed in from the snapshot u01, the Messages tab" \
  --notes "what the tests rely on in it"
```

It writes `tests/fixtures/trees/<name>.json` and the file's row in `tests/fixtures/trees/SOURCES.md`: the page, its state, how it was reached, turtle's commit and the date. Never write or edit a fixture by hand.

When you change a page of Pond, capture again, in the same commit, every fixture `SOURCES.md` lists for that page, and update the tests that rely on them.

`tests/fixtures.test.ts`, part of `npm test`, reads Pond's source (its strings, layout ids, Compose testTags and the server's seed) and fails on any text, label, placeholder, value or id of a fixture that Pond does not have. `tests/fixtures/system.json` holds the rest: Android's own ids and texts, and texts made at run time (a clock, a count, a date), each with the reason it is there. Add to it only what Android or the run makes, never a text of an App.

## Commits

The repository's commit hooks run on every commit and are never bypassed: no `--no-verify`, no other hooks path. When a hook refuses a commit because of a word, change the word.
