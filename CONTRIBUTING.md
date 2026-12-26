# Contributing

## Set up

You need Node.js 22.12 or newer and Git.

```sh
npm install
npm run build
npm test
```

`npm test` compiles the libraries first, because the command-line tests run the compiled program.

## Before you open a pull request

- `npm run typecheck` and `npm test` pass.
- `node packages/cli/dist/main.js analyze . --fail-on high` passes. REPOX checks its own repository.
- New behaviour has a test. If the golden report changes, run `npx vitest run test/analysis.test.ts -u` and explain the difference in the pull request.

## The online demo

`npm run build:demo` writes a static copy of the web page to `demo-dist`. It has no server: `scripts/build-demo.mjs` records the answers for the sample project in `test/fixtures/storefront`. Vercel runs the same command with the settings in `vercel.json`. If the page starts to ask the server for something new, add it to the recording.

## Text and translations

User-facing text lives in `packages/i18n/src/en.ts` and `tr.ts`. A key missing from either language fails the build, and a mismatched placeholder fails the tests. If you do not speak the other language, say so in the pull request and someone will help.

Write plainly. State what happened and what to do next. Avoid promotional adjectives, and do not publish timings without the script and machine that produced them.

Every page in `docs/en` has a counterpart in `docs/tr` with the same headings. Update both.

## Code

- A comment explains why, not what.
- Each finding needs evidence. The `EvidenceList` type does not accept an empty list.
- Analysis must be repeatable: sort before output, and keep clocks, random values and absolute paths out of reports.
- Do not start programs from the analysed project. Git calls go through `packages/core/src/git.ts`.

## Add a rule

1. Produce the finding in `packages/doctor` with `finding(ruleId, category, severity, title, evidence)`.
2. Add its title and evidence text to both languages.
3. Add a case that triggers it and one that does not.

## Add a language

1. Implement `LanguageAdapter` in `packages/core/src/adapters`: `language(path)` and `parse(path, text)`.
2. Resolve its imports in `packages/core/src/resolve.ts`.
3. Register the adapter in `packages/doctor/src/analyze.ts` and extend the `Language` type.
