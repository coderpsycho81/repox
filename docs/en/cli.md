# Command line

Run `repox --help` for the option list. Text output follows the system language; `--lang en` or `--lang tr` overrides it, and so does the `REPOX_LANG` variable.

## analyze

```sh
repox analyze [path] [--rev <revision>] [--rules <file>] [--fail-on <level>] [--json]
```

Prints findings and the riskiest files. `--rev v1.0.0` analyses a commit, tag or branch without changing your working tree.

## impact

```sh
repox impact src/db/client.ts
repox impact src/db/client.ts#query
repox impact --since main
```

Lists affected files, the import that connects each one, and the tests among them. Run it in the project folder or pass `-C <folder>`. `--since` compares two commits, so uncommitted edits are not included.

## repro

```sh
repox repro [path] [--verify]
```

Lists the steps to install, build, test and start the project, with the effect of each one. `--verify` checks that the tools are on `PATH`, that the Node.js version fits, and that the variables are set. It starts none of the commands and reads only the names in `.env`.

## fingerprint

```sh
repox fingerprint [path]
repox fingerprint diff <base> <head> [--fail-above <n>]
```

Each side of `diff` can be a revision, a folder or a report saved with `repox export`. If a folder and a branch share a name, write `rev:name` for the branch.

## watch

```sh
repox watch [path]
```

Prints the impact of the files you save. Only changed files are parsed again.

## serve

```sh
repox serve [path or GitHub address]... [--port <port>]
```

Starts the web interface and prints its address. Without a project it opens on a page that asks for a GitHub address. `repox web` does the same.

A GitHub project is downloaded with its history into a temporary folder, which is deleted when you remove the project or stop the server with Ctrl+C. Removing one of your own folders only takes it off the list. It works for public repositories and needs Git.

## export

```sh
repox export [path] -f json|markdown|html [-o <file>] [--redact paths] [--force]
```

Without `-o`, the report goes to standard output. An existing file is replaced only with `--force`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | A limit was exceeded: `--fail-on`, `--fail-above`, or a failed `--verify` check |
| 2 | The command could not run |

## Rule packs

A rule pack forbids imports between parts of a project. REPOX reads `.repox/rules.yaml`, `.repox/rules.yml` or `.repox/rules.json` from the project, plus any file given with `--rules`.

```yaml
version: 1
rules:
  - id: ui-without-db
    severity: high
    from: src/ui/**
    disallow: src/db/**
    allow: src/db/types.ts
    reason:
      en: The interface reads data through the API layer.
      tr: Arayüz veriye API katmanı üzerinden erişir.
```

| Field | Meaning |
| --- | --- |
| `id` | Lower-case words joined with hyphens |
| `severity` | `high`, `medium` (default), `low` or `info` |
| `from`, `disallow`, `allow` | A glob or a list. `**` crosses folders; `*` and `?` do not |
| `includeTypes` | `true` also applies the rule to type-only imports |
| `reason` | One text, or one per language |

Rule packs are data only. They cannot contain code or load other files.
