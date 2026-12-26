# Security policy

## Report a vulnerability

Use the private vulnerability reporting form in the Security tab of this repository. Please do not open a public issue. Include the version, the steps and, if you can, a small repository that shows the problem.

## Supported versions

Only the latest release receives fixes while the project is below 1.0.

## What counts

REPOX treats the analysed repository as untrusted. These are vulnerabilities:

- Analysing a repository runs a program that the repository chose.
- REPOX reads a file outside the project folder.
- Another website or another computer reads data from `repox serve`.
- A report made with `--redact paths` contains a file, symbol or variable name from the project.
- Repository content runs as a script in the web interface or in an HTML export.

These are known limits, not vulnerabilities:

- A credential in a format REPOX does not recognise is not masked.
- Another program running under your user account can read what REPOX can read.

[docs/en/quality.md](docs/en/quality.md) describes the protections in place.
