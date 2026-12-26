import { basename, compare, type DependencyRecord, type EdgeKind, type Evidence, type EvidenceList, type FileSource, type Finding, type Report } from '@repox/core';
import { msg } from '@repox/i18n';
import semver from 'semver';
import { finding, group } from './findings.js';
import { lockfileFor, normalisePython, NPM_LOCK_NAMES, objectAt, type Lockfile, type Manifest } from './manifests.js';

export interface ExternalImport {
  module: string;
  name: string;
  line: number;
  kind: EdgeKind;
}

const isRegistryRange = (range: string): boolean => semver.validRange(range) !== null;
/** Protocols resolved by the package manager inside the repository. */
const isLocalRange = (range: string): boolean => /^(workspace|catalog|link|portal|file):/.test(range);
const isRemoteRange = (range: string): boolean => /^(git|https?|ssh|github|gitlab|bitbucket)[:+@]|^[\w.-]+\/[\w.-]+(#.*)?$/.test(range);

/** True when a future major release would still satisfy the range. */
export function isUnbounded(range: string): boolean {
  if (range === 'latest' || range === 'next') return true;
  if (!isRegistryRange(range)) return false;
  return semver.satisfies('999999.0.0', range);
}

function owner(module: string, manifests: Manifest[]): Manifest[] {
  return manifests.filter((m) => m.ecosystem === 'npm' && (m.dir === '' || module.startsWith(`${m.dir}/`))).sort((a, b) => b.dir.length - a.dir.length);
}

const importEvidence = (item: ExternalImport): Evidence => ({ file: item.module, line: item.line, reason: msg('evidence.importsPackage', { package: item.name }) });
const manifestEvidence = (manifest: Manifest, dep: { name: string; range: string; line: number }): Evidence => ({
  file: manifest.path, line: dep.line, reason: msg('evidence.declares', { package: dep.name, range: dep.range || '*' }),
});

export function analyseDependencies(source: FileSource, manifests: Manifest[], lockfiles: Lockfile[], externals: ExternalImport[]): { dependencies: Report['dependencies']; findings: Finding[] } {
  const findings: Finding[] = [];
  const direct: DependencyRecord[] = [];
  const byName = group(externals, (item) => item.name);
  const byPythonName = group(externals.filter((item) => item.module.endsWith('.py')), (item) => normalisePython(item.name));
  const localNames = new Set(manifests.map((manifest) => manifest.name).filter((name) => name !== null));

  for (const manifest of manifests) {
    const lock = lockfileFor(manifest, lockfiles);
    const importer = lock?.importer(manifest.dir) ?? null;
    for (const dep of manifest.dependencies) {
      const declared = manifestEvidence(manifest, dep);
      const locked = lock?.version(manifest.dir, dep.name, dep.range) ?? null;
      const users = manifest.ecosystem === 'npm'
        ? (byName.get(dep.name) ?? []).filter((item) => owner(item.module, manifests)[0] === manifest || manifest.dir === '')
        : manifest.ecosystem === 'pypi' ? (byPythonName.get(normalisePython(dep.name)) ?? []) : [];
      direct.push({
        name: dep.name, ecosystem: manifest.ecosystem, scope: dep.scope, range: dep.range, locked, manifest: manifest.path,
        usedBy: [...new Set(users.map((item) => item.module))].sort(compare),
        evidence: [declared, ...users.slice(0, 20).map(importEvidence)],
      });

      if (lock && !localNames.has(dep.name)) {
        const lockEvidence = (line: number): Evidence => ({ file: lock.path, line, reason: msg('evidence.lockfile', { package: dep.name }) });
        const recorded = importer?.ranges.get(dep.name);
        const missing = importer ? recorded === undefined && !(lock.manager === 'pnpm' && dep.scope === 'peer') : lock.hasRequest !== null && !isLocalRange(dep.range) && dep.scope !== 'peer' && !lock.hasRequest(dep.name, dep.range);
        if (missing) {
          findings.push(finding('deps/lock-missing', 'dependency', 'high', msg('finding.lockMissing', { package: dep.name }), [declared, lockEvidence(1)]));
        } else if (recorded !== undefined && recorded !== dep.range) {
          const broken = locked !== null && isRegistryRange(dep.range) && !semver.satisfies(locked, dep.range, { includePrerelease: true });
          findings.push(finding('deps/lock-mismatch', 'dependency', broken ? 'high' : 'low', msg('finding.lockMismatch', { package: dep.name, range: dep.range, locked: recorded }), [declared, lockEvidence(lock.lineFor(dep.name))]));
        }
      }
      if (manifest.ecosystem === 'npm' && dep.scope !== 'peer') {
        if (isUnbounded(dep.range)) findings.push(finding('deps/unbounded', 'dependency', 'medium', msg('finding.unbounded', { package: dep.name, range: dep.range || '*' }), [declared]));
        else if (isRemoteRange(dep.range)) findings.push(finding('deps/non-registry', 'dependency', 'low', msg('finding.nonRegistry', { package: dep.name }), [declared]));
      } else if (manifest.ecosystem === 'pypi' && dep.range === '' && !lock) {
        findings.push(finding('deps/unbounded', 'dependency', 'medium', msg('finding.unbounded', { package: dep.name, range: '*' }), [declared]));
      }
    }
    if (importer && lock) {
      const names = new Set(manifest.dependencies.map((dep) => dep.name));
      for (const name of importer.ranges.keys()) {
        if (names.has(name)) continue;
        findings.push(finding('deps/lock-stale', 'dependency', 'medium', msg('finding.lockStale', { package: name }), [
          { file: lock.path, line: lock.lineFor(name), reason: msg('evidence.lockfile', { package: name }) },
          { file: manifest.path, reason: msg('evidence.notDeclared', { package: name }) },
        ]));
      }
    }
  }

  const npm = manifests.filter((manifest) => manifest.ecosystem === 'npm');
  const lockPaths = source.files.filter((path) => NPM_LOCK_NAMES.includes(basename(path)));
  for (const [dir, paths] of group(lockPaths, (path) => path.slice(0, -basename(path).length))) {
    if (paths.length < 2) continue;
    findings.push(finding('deps/multiple-lockfiles', 'dependency', 'medium', msg('finding.multipleLockfiles', { folder: dir.replace(/\/$/, '') || '.' }), paths.map((file) => ({ file, reason: msg('evidence.lockfilePresent') })) as EvidenceList));
  }
  const top = npm[0];
  if (top && lockPaths.length === 0 && npm.some((manifest) => manifest.dependencies.length > 0)) {
    findings.push(finding('deps/no-lockfile', 'dependency', 'medium', msg('finding.noLockfile'), [{ file: top.path, reason: msg('evidence.noLockfile') }]));
  }

  // Undeclared packages. Python is excluded: import names and distribution names differ (yaml, PyYAML).
  for (const [, items] of group(externals.filter((item) => !item.module.endsWith('.py') && !/(^|\/)(__)?fixtures(__)?\//.test(item.module)), (item) => `${owner(item.module, manifests)[0]?.path ?? ''}\0${item.name}`)) {
    const { name, module } = items[0]!;
    const owners = owner(module, manifests);
    if (owners.length === 0) continue;
    // npm and yarn link every workspace into the root, so the root may import them undeclared.
    if (localNames.has(name) && owners[0]!.data['workspaces'] !== undefined) continue;
    const typesName = `@types/${name.replace(/^@(.+)\/(.+)$/, '$1__$2')}`;
    const declares = (wanted: string) => owners.some((manifest) => manifest.name === wanted || manifest.dependencies.some((dep) => dep.name === wanted));
    if (declares(name)) continue;
    const runtime = items.filter((item) => item.kind !== 'type');
    if (runtime.length === 0 && declares(typesName)) continue;
    const shown = (runtime.length > 0 ? runtime : items).slice(0, 8).map(importEvidence);
    findings.push(finding('deps/undeclared', 'dependency', runtime.length > 0 ? 'high' : 'low', msg('finding.undeclared', { package: name }), [shown[0]!, ...shown.slice(1), { file: owners[0]!.path, reason: msg('evidence.notDeclared', { package: name }) }]));
  }

  for (const manifest of npm) {
    const owned = externals.some((item) => owner(item.module, manifests)[0] === manifest);
    if (!owned) continue;
    const scripts = Object.values(objectAt(manifest.data, 'scripts')).join('\n');
    for (const record of direct) {
      if (record.manifest !== manifest.path || record.scope !== 'runtime' || record.usedBy.length > 0) continue;
      if (record.name.startsWith('@types/') || scripts.includes(record.name)) continue;
      findings.push(finding('deps/unused', 'dependency', 'info', msg('finding.unused', { package: record.name }), [record.evidence[0]]));
    }
  }

  for (const [name, records] of group(direct.filter((dep) => dep.ecosystem === 'npm' && isRegistryRange(dep.range)), (dep) => dep.name)) {
    const ranges = [...new Set(records.map((record) => record.range))];
    const conflict = ranges.some((a, i) => ranges.slice(i + 1).some((b) => !semver.intersects(a, b)));
    if (conflict) findings.push(finding('deps/divergent', 'dependency', 'medium', msg('finding.divergent', { package: name, count: ranges.length }), records.map((record) => record.evidence[0]) as EvidenceList));
  }
  for (const lock of lockfiles) {
    for (const name of new Set(direct.filter((dep) => dep.ecosystem === 'npm').map((dep) => dep.name))) {
      const majors = new Set([...(lock.versions.get(name) ?? [])].map((version) => semver.parse(version)?.major).filter((major) => major !== undefined));
      if (majors.size < 2) continue;
      findings.push(finding('deps/duplicate', 'dependency', 'info', msg('finding.duplicate', { package: name, count: majors.size }), [{ file: lock.path, line: lock.lineFor(name), reason: msg('evidence.lockfile', { package: name }) }]));
    }
  }

  return {
    findings,
    dependencies: {
      direct: direct.sort((a, b) => compare(a.ecosystem, b.ecosystem) || compare(a.name, b.name) || compare(a.manifest, b.manifest)),
      lockedPackages: lockfiles.reduce((sum, lock) => sum + lock.size, 0),
      hubs: lockfiles
        .flatMap((lock) => lock.hubs.map((hub) => ({ name: hub.name, version: hub.version, dependents: hub.dependents, evidence: [{ file: lock.path, line: hub.line, reason: msg('evidence.lockfile', { package: hub.name }) }] as EvidenceList })))
        .sort((a, b) => b.dependents - a.dependents || compare(a.name, b.name))
        .slice(0, 20),
    },
  };
}
