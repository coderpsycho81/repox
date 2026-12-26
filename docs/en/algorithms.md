# Algorithms

## Impact

REPOX walks the import graph backwards from the target, one hop at a time.

- Each hop keeps 0.6 of the strength: 0.6, 0.36, 0.22 and so on.
- A type-only import keeps half of that, because it can break the build but not the running program.
- If several paths of the same length reach a file, the strongest one counts.

For a symbol (`file#name`), the first step includes only files that import that name or the whole module. Re-exports are followed under their new name. Once a file uses the symbol, everything that imports that file counts as affected, because REPOX does not trace use inside functions.

## Risk score

The score is a weighted sum from 0 to 100. The report shows the points from each part.

| Part | Weight | Value from 0 to 1 |
| --- | --- | --- |
| Dependents | 0.35 | `log(1 + sum of strengths) / log(1 + 0.6 × (files − 1))`, up to 6 hops |
| Centrality | 0.25 | PageRank divided by the highest in the project |
| Commit frequency | 0.20 | `log(1 + commits) / log(1 + highest commits)`, last 1,000 commits without merges |
| No test reaches it | 0.10 | 1 when no test file imports it, directly or through other files |
| Import cycle | 0.10 | 1 when the file is part of a cycle |

Without Git history, commit frequency is left out and its weight is shared among the others in proportion. For several targets, dependents are counted over the union and the other parts use the worst file. Files scoring 60 or more are listed as critical, test files excluded.

The weights are a judgement, not a fitted model. They live in one constant, `RISK_WEIGHTS`.

## Cycles

Tarjan's algorithm finds groups of files that import each other. Type-only imports are ignored, since they disappear at compile time. The evidence is one short loop, so you can follow it line by line.

## Dependency rules

| Rule | Severity | Reported when |
| --- | --- | --- |
| `deps/lock-missing` | High | A declared package is not in the lockfile |
| `deps/lock-mismatch` | High or low | The ranges differ. High if the locked version does not satisfy the manifest |
| `deps/undeclared` | High or low | A package is imported but not declared. Low if only its types are imported |
| `deps/lock-stale` | Medium | The lockfile lists a package that is no longer declared |
| `deps/unbounded` | Medium | The range accepts any future major version |
| `deps/divergent` | Medium | Workspaces declare ranges that cannot all be satisfied together |
| `deps/multiple-lockfiles` | Medium | One folder has several JavaScript lockfiles |
| `deps/no-lockfile` | Medium | Packages are declared and no lockfile exists |
| `deps/non-registry` | Low | A package comes from a URL or a repository |
| `deps/unused` | Info | No import and no script mentions a runtime dependency |
| `deps/duplicate` | Info | A declared package is installed in several major versions |

`deps/undeclared` does not cover Python, because import names and package names differ there: `import yaml` comes from `PyYAML`.

## Fingerprint

- **Structure hash:** SHA-256 over sorted paths, exported names and import pairs. Editing a function body does not change it.
- **Content hash:** SHA-256 over paths and file contents. Line endings are normalised, so Windows and Linux checkouts agree.

Metrics: files, imports, cycles, highest fan-in, folder entropy (how evenly code is spread over folders), fan-in concentration (Gini coefficient) and the rank correlation between churn and fan-in.

## Drift

Drift compares two reports and runs from 0 to 100.

| Part | Weight | Value |
| --- | --- | --- |
| Files | 0.30 | Jaccard distance of the file sets |
| Imports | 0.35 | Jaccard distance of the import pairs |
| Dependencies | 0.15 | Jaccard distance of `name@range` pairs |
| Cycles | 0.10 | Change in the share of files that are in a cycle |
| Folders | 0.10 | Change in folder entropy |

Jaccard distance is `1 − shared / all`. Moved files are matched first, by identical content and then by the same file name with the same exports, so moving a folder does not look like a rewrite. A match counts only when there is exactly one candidate on each side.
