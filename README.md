<div align="center">

# REPOX

**Understand a codebase, see what a change can break, and get it running again.**

[![License: MIT](https://img.shields.io/badge/license-MIT-0d5c63)](LICENSE)
![Node.js 22.12+](https://img.shields.io/badge/Node.js-22.12%2B-5fa04e?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-087ea4?logo=react&logoColor=white)

### [Try the live demo](https://repox-web.vercel.app)

**English** · [Türkçe](README.tr.md)

</div>

![The overview of a sample project: nine problems, the riskiest files, and the exact line behind the selected finding](docs/images/overview.en.png)

REPOX is a free, open-source tool that reads a code repository and explains it. It works in the terminal and in a local web page, in English and Turkish. Analysis runs on your computer, without an account, a cloud service or AI. REPOX uses the network only when you ask it to download a GitHub project.

## Contents

- [Why REPOX](#why-repox)
- [Features](#features)
- [Getting started](#getting-started)
- [Command line](#command-line)
- [What it checks](#what-it-checks)
- [Supported languages](#supported-languages)
- [How it works](#how-it-works)
- [Technology](#technology)
- [Privacy and security](#privacy-and-security)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Author](#author)

## Why REPOX

You open a project you have never seen, or one you last touched a year ago. REPOX answers the first questions:

| Question | In the web page | In the terminal |
| --- | --- | --- |
| What is wrong, and which files are risky to change? | Overview | `repox analyze` |
| What can break if I change this file or function? | What it affects | `repox impact src/db/client.ts#query` |
| How far has the structure moved since the last release? | What changed | `repox fingerprint diff v1.0.0 HEAD` |
| How do I install, build and test it? | How to set up | `repox repro --verify` |

Every finding names a file, usually a line, and the reason, so you can check it yourself. The same input always gives the same report.

## Features

### See what a change affects

![The files that depend on money.ts, drawn as a graph and listed with the line of each import](docs/images/impact.en.png)

- Pick a file and see everything that depends on it, directly or through other files.
- Narrow it down to one function or class.
- Read how the risk score was made up: dependents, centrality, commit frequency, missing tests and import cycles.

### Compare two versions

![Two versions of the sample project compared: one file added, one moved, and the new imports](docs/images/changes.en.png)

- Compare commits, tags and branches, or two separate folders from the terminal.
- See added, removed, moved and edited files, new and removed imports, and package changes.
- One number tells you how far the structure has moved, from 0 to 100.

### Set a project up again

![Setup steps in order, each with its command, its effect and the file it comes from](docs/images/setup.en.png)

- Get the commands in order, taken from the project's own files, each with a **Copy** button.
- See which environment variables the code reads and which of them are not documented.
- REPOX lists the commands and what they do. It never runs them.

### Learn it in a minute

![The tour, pointing at the list of findings](docs/images/tour.en.png)

A short tour opens on your first visit and shows where everything is. **Help** repeats it and explains the terms in plain words.

### Made for every screen

<img src="docs/images/phone.en.png" alt="The overview in the dark theme at phone width" width="260">

The page adapts to narrow windows, has a light and a dark theme, and can be used with a keyboard.

### Reports to share

Export a report as JSON, Markdown or a single HTML file, in either language. Hide names first if the project is private: files, symbols and variables become numbered aliases.

## Getting started

To look around first, open the [live demo](https://repox-web.vercel.app). It shows a sample project and needs no installation. To analyse your own projects, install REPOX.

REPOX is not on npm yet, so you build it once from source. You need [Node.js](https://nodejs.org) 22.12 or newer and [Git](https://git-scm.com).

```sh
git clone https://github.com/coderpsycho81/repox.git
cd repox
npm install
npm run build
node packages/cli/dist/main.js serve
```

Then open <http://localhost:4173>, paste the address of a public GitHub project and choose **Add**.

To open a folder on your computer, start REPOX with its path:

```sh
node packages/cli/dist/main.js serve path/to/project
```

Stop the server with <kbd>Ctrl</kbd> + <kbd>C</kbd>. The copies it downloaded are deleted.

## Command line

The examples write `repox` for `node packages/cli/dist/main.js`.

```sh
repox analyze .                              # findings and the riskiest files
repox impact src/shared/money.ts             # everything that depends on a file
repox impact --since main                    # impact of the commits on this branch
repox repro . --verify                       # setup steps, plus checks on this computer
repox fingerprint diff ../upstream ../fork   # compare two folders
repox watch .                                # print impact as files change
repox serve https://github.com/owner/project # open a GitHub project in the web page
repox export . -f html -o report.html        # one file, no scripts inside
```

This is part of the output for the sample project in `test/fixtures/storefront`:

```text
High  zod: manifest asks for ^4.0.0, lockfile was written for ^3.23.0
    package.json:15  Declares zod ^4.0.0
    package-lock.json:31  Lockfile entry for zod
Medium  Import cycle across 2 files
    src/db/client.ts:2  Imports src/db/retry.ts
    src/db/retry.ts:1  Imports src/db/client.ts
```

In CI, `repox analyze . --fail-on high` exits with 1 when there is a finding of that level. REPOX follows the language of your system; change it with `--lang en` or `--lang tr`. The [CLI guide](docs/en/cli.md) lists every option.

## What it checks

| Area | Examples |
| --- | --- |
| Dependencies | Lockfile that does not match the manifest, packages imported but not declared, conflicting versions, missing or duplicate lockfiles |
| Architecture | Import cycles, imports that lead nowhere, broken rules between parts of the project |
| Setup | Undocumented environment variables, unstated Node.js version, files that cannot be parsed |
| Security | Text that looks like a credential, environment files Git does not ignore, scripts that run on install |

You can add rules for your own project. This one keeps the interface away from the database:

```yaml
version: 1
rules:
  - id: ui-without-db
    severity: high
    from: src/ui/**
    disallow: src/db/**
    reason:
      en: The interface reads data through the API layer.
```

Save it as `.repox/rules.yaml`. The [CLI guide](docs/en/cli.md) describes the format.

## Supported languages

| Ecosystem | Import graph | Declared dependencies | Lockfile checks |
| --- | --- | --- | --- |
| TypeScript, JavaScript | Yes, from the syntax tree | `package.json` | npm (version 2 and 3), pnpm, Yarn |
| Python | Yes, from a tokenizer | `pyproject.toml`, `requirements.txt` | Poetry, uv |
| Rust | No | `Cargo.toml` | `Cargo.lock` |
| Go | No | `go.mod` | No |

## How it works

```mermaid
flowchart LR
  source[Folder or commit] --> core[core<br>files and parsers]
  core --> graph1[graph<br>cycles and impact]
  graph1 --> doctor[doctor<br>rules, plan, fingerprint]
  doctor --> report[(Report)]
  report --> cli[Terminal]
  report --> server[Local server] --> web[Web page]
  report --> files[JSON, Markdown, HTML]
```

The terminal, the web page and the exports all read the same report, so they cannot disagree. Start with [Architecture](docs/en/architecture.md), then [Report format](docs/en/report.md), [Algorithms](docs/en/algorithms.md) and [Web and API](docs/en/api.md).

## Technology

| Part | Built with |
| --- | --- |
| Analysis | TypeScript, with the TypeScript compiler as the parser |
| Server | Node.js HTTP server, `ws` for live updates |
| Web page | React, Vite, plain CSS, IBM Plex fonts |
| Tests | Vitest |

```text
packages/core     Files, Git, parsers and the report types
packages/graph    Import graph, cycles and change impact
packages/doctor   Dependency rules, setup plan and fingerprint
packages/report   JSON, Markdown and HTML exports
packages/i18n     English and Turkish texts
packages/server   Local HTTP and WebSocket API
packages/web      The web page
packages/cli      The repox command
docs              Guides in English and Turkish
```

## Privacy and security

- **Your code stays with you.** Reports are made on your computer, and there is no tracking.
- **Nothing from the project runs.** REPOX reads files and Git history. `--verify` only checks tools, versions and variable names.
- **The web page is local.** The server accepts connections from this computer only and refuses requests made by other websites.
- **Credentials are masked.** Values that look like keys or passwords are hidden in every report.

Read more in [Security, performance and tests](docs/en/quality.md). To report a vulnerability, follow [SECURITY.md](SECURITY.md).

## Known limitations

- **Only public GitHub projects can be added from the web page.** Open private ones as a folder.
- **Imports built at run time,** such as `import(name)`, are not resolved.
- **Vue and Svelte components** are listed but not parsed.
- **Layers are guessed** from folder and file names.
- **The risk score orders files for review.** It is not a probability of failure.

## Roadmap

Ideas for later, without dates:

- [ ] Installation from npm
- [ ] Import graphs for Go and Rust
- [ ] Vue and Svelte components
- [ ] Faster first analysis of large repositories

## Contributing

Bug reports, ideas, translations and code are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup, the checks and how to add a language or a rule.

## Author

Created by **coderpsycho**: [GitHub](https://github.com/coderpsycho81) · [LinkedIn](https://www.linkedin.com/in/coderpsycho/)

## License

[MIT](LICENSE)
