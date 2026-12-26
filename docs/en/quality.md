# Security, performance and tests

## Security

The analysed repository is treated as untrusted.

| Risk | Protection |
| --- | --- |
| Git runs a program named in the repository's configuration | File system monitor, hooks, signature checks and lazy fetching are switched off. Commands that apply filters to the working tree are not used |
| A path or link leads outside the project | Paths are resolved to their real location and must stay inside the root. Links are skipped |
| A revision is read as a Git option | Values that start with `-` are refused, and `--end-of-options` is set |
| Another website calls the local server | `Host`, `Origin` and `Sec-Fetch-Site` checks, no CORS headers |
| A downloaded project runs something | Only `github.com` over HTTPS is accepted. Files are not checked out, and submodules, hooks and saved credentials are not used |
| Another computer connects | The server listens on `127.0.0.1` only |
| Repository text runs as a script | Exports escape all text and contain no scripts. Both the page and the HTML export set a content security policy |
| Terminal control codes in file names or scripts | Printed as visible text |
| Credentials end up in a report | Known formats are masked. `.env`, key files and `.npmrc` are never shown. Only `--verify` opens `.env`, and it keeps only the names |

Masking recognises known formats. A password with no recognisable form can pass, so read a report before you share it.

## Limits

| Limit | Value |
| --- | --- |
| Files | 50,000 |
| Source file size | 1 MB |
| Lockfile size | 32 MB |
| Commits read for churn | 1,000 |
| One Git command | 60 seconds |
| Commits kept in server memory | 6 |

Skipped files appear in the report with the reason.

## Performance

`node scripts/measure.mjs 5000` creates a project with 5,000 files and about 20,000 imports, then analyses it twice. On the Windows 10 computer used for development, with Node.js 26, the first run took 9.7 seconds and the second 5.3 seconds, with about 280 MB of memory. Another measurement was running at the same time, and generated code is simpler than real code. Run the script on your own machine before relying on these figures.

Parsing is cached by content, so `watch` and `serve` parse only changed files. File reading, linking and scoring run in full each time. Moving the analysis to a worker thread is the next step for large repositories.

## Tests

| Kind | What it protects |
| --- | --- |
| Golden report | Findings, imports and scores of the sample project |
| Repeatability | Two runs give byte-for-byte equal reports |
| Evidence | Every referenced file exists and has the referenced line |
| Translations | Same keys and placeholders, no empty text, no untranslated entries |
| Redaction | No name from the sample project appears in any redacted export |
| Hostile repository | Git configuration that names programs does not run them |
| Server | Host, origin, path traversal and credential files |
| Command line | The compiled program and its exit codes |
| Documentation | English and Turkish pages match in structure, and links resolve |
