# Architecture

## Packages

| Package | Responsibility | Depends on |
| --- | --- | --- |
| `i18n` | Typed English and Turkish text, plural and number rules | nothing |
| `core` | Report types, file access, Git, parsers, import resolution, redaction | `i18n` |
| `graph` | Cycles, centrality, impact and risk score | `core`, `i18n` |
| `doctor` | Manifests, lockfiles, rules, reproduction plan, fingerprint, report assembly | `core`, `graph`, `i18n` |
| `report` | JSON, Markdown and HTML exports | `core`, `i18n` |
| `server` | Local HTTP and WebSocket API | all of the above |
| `web` | React interface | report types, `report`, `i18n` |
| `cli` | The `repox` command | all of the above |

Dependencies point one way. `core` never imports `doctor`, and `web` uses only types from `core`.

## Path of an analysis

1. `core` opens a file source: a folder or a commit. A commit is read from Git's object database, without a checkout.
2. A language adapter turns each source file into imports, exports and environment reads.
3. The resolver links imports to files or packages.
4. `graph` computes cycles, centrality and dependents.
5. `doctor` reads manifests and lockfiles, applies the rules and assembles the report.
6. Credentials are masked before the report leaves `doctor`.

## Decisions

### ADR 1: TypeScript on Node.js

The command line, server and web interface share the report types, so a schema change that breaks one of them fails the build. The cost is parse speed compared with a native parser.

### ADR 2: TypeScript 5.9 as the parser

REPOX uses the TypeScript compiler only to build syntax trees. It does not type-check the analysed project, so the project does not need to be installed. The version is pinned to 5.9.3 because the main entry of TypeScript 7 no longer exports the parser API.

### ADR 3: Python without Python

The Python adapter is a small tokenizer written in TypeScript. It handles strings, comments, brackets and line continuations, then reads import statements. REPOX therefore works on machines without Python. It does not build a full syntax tree, so it cannot analyse calls.

### ADR 4: Reports store message keys, not sentences

A finding stores `{ key, params }`. The reader's language is applied at display time. Switching language in the web interface needs no new analysis, and two reports can be compared whatever language they were made in.

### ADR 5: No database

A report is one JSON document. A saved report is also the snapshot format for later comparison. The parse cache lives in memory while `watch` or `serve` runs.

### ADR 6: REPOX does not run the plan

A sandbox that is safe on Windows, macOS and Linux is a project of its own, and a weak one invites misplaced trust. REPOX lists the commands with their effects and checks the machine without starting any of them.

## Interface decisions

- Light theme by default: off-white surface, hairline borders, one blue-green accent. Red and amber are used for severity, plus red for imports that run backwards in the graph.
- IBM Plex Sans for text and IBM Plex Mono for paths and figures, both bundled so the page makes no external request.
- Paths shorten from the folder side. The file name stays visible.
- The graph shows the neighbourhood of one file instead of the whole project, because a full graph is unreadable beyond a few dozen files.
- Severity is always written as a word. Colour is never the only signal.

## Assumptions

- One person uses the server at a time, on their own computer.
- The analysed repository may be hostile. The person running REPOX is not.
- Analysis runs on the server's main thread. During a long analysis the web interface waits.
