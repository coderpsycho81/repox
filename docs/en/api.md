# Web and API

`repox serve` starts a server on `127.0.0.1`. The web interface and the API share that address.

## Access

There is no login. Open `http://127.0.0.1:4173`. Other computers cannot connect. The server also checks `Host`, `Origin` and `Sec-Fetch-Site`, so another website open in the same browser cannot read your code.

Other programs and user accounts on this computer can reach the server while it runs. Stop it with Ctrl+C when you are done, especially on a shared machine.

## Endpoints

All paths start with `/api/v1`. `project` is the number from `/projects` and defaults to `0`. `redact=paths` hides names.

| Request | Parameters | Response |
| --- | --- | --- |
| `GET /projects` | | Open projects: `id`, `name` and `downloaded` |
| `POST /projects` | `address` (public GitHub repository) | The new project, after the download |
| `DELETE /projects` | `project` | The remaining projects |
| `GET /report` | `project`, `redact` | The report |
| `POST /analyze` | `project`, `redact` | A fresh report |
| `GET /impact` | `target` (`file` or `file#symbol`) | Affected files and score |
| `GET /source` | `path`, `line` | Up to 11 lines around `line`, credentials masked |
| `GET /revisions` | `project` | Branches, tags and recent commits |
| `GET /diff` | `base`, `head` (revision or `worktree`) | Drift and changes |
| `GET /export` | `format`, `lang` | A file download |

Errors have the form `{ "error": { "key": "error.revision" } }`, so the page can show them in the reader's language.

`WS /events` sends `{ "type": "report", "project": "0" }` after a change has been analysed. The event contains no paths.

## Components

```text
App
├── TopBar            project, help, export, settings, TR / EN
│   ├── AddProject    GitHub address
│   └── RemoveProject confirmation
├── Welcome           shown while no project is open
├── FileTree          search, layer and severity filters
├── Overview          findings, riskiest files, technical details
│   └── MetricStrip   four figures that act as filters
├── GraphView         neighbourhood of a file, symbol impact, cycles, hubs
├── DiffView          drift between two revisions
├── ReproView         steps, variables, likely failures
├── EvidenceDrawer    source lines, import chain, importers, risk parts
├── Tour              introduction, opens on the first visit
├── Credit            author and contact links
└── Help              what is where, terms, restarts the tour
```

## Filtering

`App` holds one filter: search text, layer, severity and metric. `visibleFiles` turns it into a set of files. The tree, the findings and the file tables all read that set, so they always agree. Clicking a figure in the metric strip sets the metric; clicking it again clears it.

## Hiding names

1. **Hide names** requests the report with `redact=paths`. The old report disappears from the screen at once.
2. The server replaces names with numbered ones: `dir-4/file-9.ts`, `symbol-3`, `VAR-12`. It uses numbers instead of hashes, because the hash of a short name can be looked up.
3. Impact still works, since the same aliases are used throughout the report.
4. Source lines, revisions and comparison lists are switched off. Aliases differ between two reports, so a comparison would have to reveal real names.
5. Exports use the same setting.
