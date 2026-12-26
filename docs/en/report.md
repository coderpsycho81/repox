# Report format

The types are in [`packages/core/src/schema.ts`](../../packages/core/src/schema.ts). `schemaVersion` changes when a field is removed or changes meaning.

## Evidence

```ts
interface Evidence {
  file: string;        // relative to the project, forward slashes
  line?: number;       // starts at 1; left out when the file itself is the evidence
  reason: MessageRef;  // { key, params }
}
type EvidenceList = [Evidence, ...Evidence[]];
```

`EvidenceList` cannot be empty, so a finding without evidence does not compile.

## Top level

| Field | Content |
| --- | --- |
| `project` | Folder name and source: working tree or revision, commit, whether history exists |
| `redaction` | `secrets` or `paths` |
| `files` | Every listed file |
| `dna` | Languages, entry points, runtime requirements, configuration files, layers |
| `modules` | Each parsed file: layer, exports, fan-in, fan-out, centrality, churn, risk |
| `graph` | Imports with line and kind, and import cycles |
| `dependencies` | Declared packages with range and locked version, and the most required packages |
| `findings` | Rule, severity, title and evidence |
| `reproduction` | Steps with their effects, environment variables, likely failures |
| `fingerprint` | Structure hash, content hash and metrics |
| `coverage` | What was skipped, and why |

The report has no timestamp and no absolute path. Both would make equal inputs give different reports, and a path can reveal a user name.

## Example finding

```json
{
  "ruleId": "deps/lock-mismatch",
  "category": "dependency",
  "severity": "high",
  "title": {
    "key": "finding.lockMismatch",
    "params": { "package": "zod", "range": "^4.0.0", "locked": "^3.23.0" }
  },
  "evidence": [
    { "file": "package.json", "line": 15, "reason": { "key": "evidence.declares", "params": { "package": "zod", "range": "^4.0.0" } } },
    { "file": "package-lock.json", "line": 31, "reason": { "key": "evidence.lockfile", "params": { "package": "zod" } } }
  ]
}
```

Each finding also has an `id` derived from the rule, its parameters and the first file. Line numbers are left out, so an edit above the finding does not change its `id`. JSON exports add a `text` field in the chosen language next to each `key`.

## Text catalogue

```ts
// en.ts
'finding.cycle': 'Import cycle across {count} {count|file|files}',
// tr.ts
'finding.cycle': '{count} dosyayı kapsayan import döngüsü',
```

- `{name}` inserts a value. Numbers follow the language: `1,200` or `1.200`.
- `{count|file|files}` picks a form by the plural rules of the language.
- `tr.ts` is typed as `Record<MessageKey, string>`, so a missing translation fails the build.
- Parameter names are read from the English text by the compiler. `t('finding.cycle')` without `count` does not compile.
- Text written by users can carry a translation: `{why}` uses `why_tr` in Turkish when it exists.
