[English](README.md) | [Türkçe](README.tr.md)

# REPOX

REPOX reads a code repository and tells you how it is put together, what a change can break, and how to set the project up again. It runs on your computer, in the terminal or in a local web page. It uses no AI service and works offline. It uses the network only when you ask it to download a GitHub project.

Every finding comes with a file, usually a line, and the reason. The same input always gives the same report.

## What it answers

| Question | Command |
| --- | --- |
| Which files are risky to change, and what is already wrong? | `repox analyze` |
| What can break if I change this file or this function? | `repox impact src/db/client.ts#query` |
| How do I install, build and test this project? | `repox repro --verify` |
| How far has the structure moved since the last release? | `repox fingerprint diff v1.0.0 HEAD` |

## Install

REPOX is not on npm yet, so build it from source. You need Node.js 22.12 or newer, and Git if you want history and revisions.

```sh
git clone https://github.com/coderpsycho81/repox.git
cd repox
npm install
npm run build
node packages/cli/dist/main.js analyze path/to/project
```

The examples below write `repox` for `node packages/cli/dist/main.js`.

## Use

```sh
repox analyze .                              # findings and the riskiest files
repox impact src/shared/money.ts             # everything that depends on a file
repox impact --since main                    # impact of the commits on this branch
repox repro . --verify                       # setup steps, plus checks on this computer
repox fingerprint diff ../upstream ../fork   # compare two folders
repox watch .                                # print impact as files change
repox serve                                  # start the web interface
repox serve .                                # open it with the current folder
repox serve https://github.com/owner/project # open it with a GitHub project
repox export . -f html -o report.html        # one file, no scripts inside
```

In the web interface, **Add project** opens a public GitHub repository from its address. Nothing else to install or clone. A short tour opens on the first visit, and **Help** repeats it.

This is part of the output for the sample project in `test/fixtures/storefront`:

```text
High  zod: manifest asks for ^4.0.0, lockfile was written for ^3.23.0
    package.json:15  Declares zod ^4.0.0
    package-lock.json:31  Lockfile entry for zod
Medium  Import cycle across 2 files
    src/db/client.ts:2  Imports src/db/retry.ts
    src/db/retry.ts:1  Imports src/db/client.ts
```

In CI, `repox analyze . --fail-on high` exits with 1 when there is a finding of that level. The [CLI guide](docs/en/cli.md) lists every option.

The terminal and the web interface are available in English and Turkish. REPOX follows the system or browser language; change it with `--lang` or the TR / EN switch.

## What it supports

| Ecosystem | Import graph | Declared dependencies | Lockfile checks |
| --- | --- | --- | --- |
| TypeScript, JavaScript | Yes, from the syntax tree | `package.json` | npm (version 2 and 3), pnpm, Yarn |
| Python | Yes, from a tokenizer | `pyproject.toml`, `requirements.txt` | Poetry, uv |
| Rust | No | `Cargo.toml` | `Cargo.lock` |
| Go | No | `go.mod` | No |

Known limits:

- Imports built at run time, such as `import(name)`, are not resolved.
- Vue and Svelte single-file components are listed but not parsed.
- Layers are guessed from folder and file names.
- The risk score orders files for review. It is not a probability of failure.

## How it works

```text
folder or commit -> core (files, parsers) -> graph (cycles, impact) -> doctor (rules, plan, fingerprint) -> report
                                                                                                          |-> cli
                                                                                                          |-> server -> web
```

The command line, the exports and the web interface all read the same report, so they cannot disagree. Start with [Architecture](docs/en/architecture.md), then [Report format](docs/en/report.md), [Algorithms](docs/en/algorithms.md) and [Web and API](docs/en/api.md).

## Security and privacy

- REPOX never runs scripts from the project it analyses. `repro` lists commands; `--verify` only checks tools, versions and variable names.
- The web server accepts connections from this computer only and refuses requests made by other websites.
- Values that look like credentials are masked in every report. `--redact paths` also replaces file, symbol and variable names. Public package names and version numbers stay.

Read [Security, performance and tests](docs/en/quality.md) for the details, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Contribute

[CONTRIBUTING.md](CONTRIBUTING.md) explains the setup, the checks and how to add a language or a rule.

## License

[MIT](LICENSE)
