import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { basename, compare, lineOf, type EnvVariable, type Evidence, type EvidenceList, type FailurePattern, type FileSource, type Finding, type ParsedModule, type Report, type ReproductionPlan, type ReproStep, type StepEffect } from '@repox/core';
import { msg, type MessageRef } from '@repox/i18n';
import semver from 'semver';
import { layerOf } from './layers.js';
import { finding } from './findings.js';
import { lockfileFor, objectAt, stringAt, type Lockfile, type Manifest, type PackageManager } from './manifests.js';

const ENV_TEMPLATE = /^\.env\.(example|sample|template)$/;
/** Set by the platform or the bundler, not by whoever runs the project. */
const AMBIENT = new Set(['NODE_ENV', 'CI', 'PATH', 'PATHEXT', 'HOME', 'USER', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'SHELL', 'TERM', 'COLORTERM', 'NO_COLOR', 'FORCE_COLOR', 'LANG', 'LC_ALL', 'LC_MESSAGES', 'PWD', 'TZ', 'EDITOR', 'VIRTUAL_ENV', 'PYTHONPATH', 'MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL']);

interface EnvName {
  name: string;
  line: number;
}

export const parseEnvNames = (text: string): EnvName[] =>
  text.split('\n').flatMap((line, i) => {
    const name = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/.exec(line)?.[1];
    return name ? [{ name, line: i + 1 }] : [];
  });

function packageManager(manifest: Manifest, lock: Lockfile | null, files: Set<string>): PackageManager {
  const declared = stringAt(manifest.data, 'packageManager')?.split('@')[0];
  if (declared === 'npm' || declared === 'pnpm' || declared === 'yarn' || declared === 'bun') return declared;
  if (files.has('bun.lock') || files.has('bun.lockb')) return 'bun';
  return lock && ['npm', 'pnpm', 'yarn'].includes(lock.manager) ? (lock.manager as PackageManager) : 'npm';
}

export function planReproduction(source: FileSource, manifests: Manifest[], lockfiles: Lockfile[], parsed: Map<string, ParsedModule>, dependencyFindings: Finding[]): { plan: ReproductionPlan; findings: Finding[] } {
  const steps: ReproStep[] = [];
  const findings: Finding[] = [];
  const failurePatterns: FailurePattern[] = [];
  const files = new Set(source.files);
  const add = (kind: ReproStep['kind'], title: MessageRef, command: string | null, cwd: string, effects: StepEffect[], evidence: EvidenceList) =>
    steps.push({ id: `${kind}:${cwd || '.'}:${command ?? title.key}`, kind, title, command, cwd: cwd || '.', effects, evidence });
  const present = (file: string): Evidence => ({ file, reason: msg('evidence.recognisedName') });

  // Environment
  const documented = new Map<string, Evidence>();
  for (const path of source.files.filter((file) => ENV_TEMPLATE.test(basename(file)))) {
    for (const { name, line } of parseEnvNames(source.read(path) ?? '')) documented.set(name, { file: path, line, reason: msg('evidence.envDocumented', { env: name }) });
    const folder = path.slice(0, -basename(path).length).replace(/\/$/, '');
    add('environment', msg('step.copyEnv'), `cp ${basename(path)} .env`, folder, ['reads', 'writes'], [present(path)]);
  }
  const used = new Map<string, Evidence[]>();
  for (const [path, module] of parsed) {
    if (layerOf(path) === 'test') continue;
    for (const { name, line } of module.env) {
      if (AMBIENT.has(name)) continue;
      const list = used.get(name) ?? [];
      list.push({ file: path, line, reason: msg('evidence.envRead', { env: name }) });
      used.set(name, list);
    }
  }
  const environment = [...new Set([...used.keys(), ...documented.keys()])].sort(compare).map((name): EnvVariable => {
    const template = documented.get(name);
    return { name, documented: template !== undefined, evidence: [...(template ? [template] : []), ...(used.get(name) ?? [])] as EvidenceList };
  });
  for (const variable of environment) {
    if (!variable.documented) findings.push(finding('repro/env-undocumented', 'reproduction', 'medium', msg('finding.envUndocumented', { env: variable.name }), variable.evidence));
  }

  // JavaScript: workspaces are installed from the root, so only the top manifest of each tree gets steps.
  const npm = manifests.filter((manifest) => manifest.ecosystem === 'npm' && layerOf(manifest.path) !== 'test');
  const roots = npm.filter((manifest) => !npm.some((other) => other !== manifest && (other.dir === '' || manifest.dir.startsWith(`${other.dir}/`))));
  for (const manifest of roots) {
    const lock = lockfileFor(manifest, lockfiles);
    const manager = packageManager(manifest, lock, files);
    const at = (field: string): Evidence => ({ file: manifest.path, line: lineOf(manifest.text, `"${field}"`) ?? 1, reason: msg('evidence.field', { field }) });
    const engine = stringAt(objectAt(manifest.data, 'engines'), 'node');
    const pinned = ['.nvmrc', '.node-version'].find((file) => files.has(file));
    if (engine || pinned) add('toolchain', msg('step.checkNode', { range: engine ?? source.read(pinned!)?.trim() ?? '' }), 'node --version', manifest.dir, ['reads'], [engine ? at('engines') : present(pinned!)]);
    else findings.push(finding('repro/runtime-unpinned', 'reproduction', 'low', msg('finding.runtimeUnpinned'), [{ file: manifest.path, reason: msg('evidence.noEngine') }]));

    const berry = manager === 'yarn' && lock?.manager === 'yarn' && (source.read(lock.path) ?? '').includes('__metadata:');
    const install = {
      npm: lock ? 'npm ci' : 'npm install',
      pnpm: lock ? 'pnpm install --frozen-lockfile' : 'pnpm install',
      yarn: berry ? 'yarn install --immutable' : 'yarn install --frozen-lockfile',
      bun: 'bun install --frozen-lockfile',
    }[manager];
    add('install', msg('step.install'), install, manifest.dir, ['network', 'writes', 'executes'], [lock ? present(lock.path) : present(manifest.path)]);

    const scripts = objectAt(manifest.data, 'scripts');
    for (const [kind, name] of [['build', 'build'], ['test', 'test'], ['start', 'start'], ['start', 'dev']] as const) {
      const body = stringAt(scripts, name);
      if (body === null || body.includes('no test specified') || (name === 'dev' && stringAt(scripts, 'start') !== null)) continue;
      const line = lineOf(manifest.text, `"${name}"`, lineOf(manifest.text, '"scripts"') ?? 1) ?? 1;
      add(kind, msg('step.script', { script: name }), `${manager} run ${name}`, manifest.dir, ['executes', 'writes'], [{ file: manifest.path, line, reason: msg('evidence.script', { command: body }) }]);
    }
    if (lock && lock.installScripts.length > 0) {
      failurePatterns.push({
        id: `native:${manifest.path}`, title: msg('failure.installScripts', { count: lock.installScripts.length }), remedy: msg('failure.installScripts.remedy'),
        evidence: lock.installScripts.slice(0, 10).map(({ name, line }) => ({ file: lock.path, line, reason: msg('evidence.installScript', { package: name }) })) as EvidenceList,
      });
    }
  }
  for (const manifest of npm) {
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
      const command = stringAt(objectAt(manifest.data, 'scripts'), hook);
      if (command === null) continue;
      findings.push(finding('repro/lifecycle-script', 'security', 'low', msg('finding.lifecycle', { script: hook }), [{ file: manifest.path, line: lineOf(manifest.text, `"${hook}"`) ?? 1, reason: msg('evidence.script', { command }) }]));
    }
  }

  const hasPythonTests = source.files.some((path) => /(^|\/)(test_[^/]+|[^/]+_test)\.py$/.test(path));
  const pythonDirs = new Set<string>();
  for (const manifest of manifests.filter((m) => m.ecosystem === 'pypi' && layerOf(m.path) !== 'test')) {
    if (pythonDirs.has(manifest.dir)) continue;
    pythonDirs.add(manifest.dir);
    const lock = lockfileFor(manifest, lockfiles);
    const evidence: EvidenceList = [present(lock?.path ?? manifest.path)];
    const runner = lock?.manager === 'uv' ? 'uv run ' : lock?.manager === 'poetry' ? 'poetry run ' : '';
    if (!runner) add('toolchain', msg('step.venv'), 'python -m venv .venv', manifest.dir, ['writes'], evidence);
    const requirements = basename(manifest.path).startsWith('requirements');
    const command = lock?.manager === 'uv' ? 'uv sync --frozen' : lock?.manager === 'poetry' ? 'poetry install' : requirements ? `python -m pip install -r ${basename(manifest.path)}` : 'python -m pip install -e .';
    add('install', msg('step.install'), command, manifest.dir, ['network', 'writes', 'executes'], evidence);
    if (hasPythonTests) add('test', msg('step.pytest'), `${runner}python -m pytest`, manifest.dir, ['executes'], [present(source.files.find((path) => /(^|\/)(test_[^/]+|[^/]+_test)\.py$/.test(path))!)]);
  }
  for (const manifest of manifests.filter((m) => m.ecosystem === 'cargo' && m.dir === '')) {
    add('build', msg('step.build'), files.has('Cargo.lock') ? 'cargo build --locked' : 'cargo build', '', ['network', 'writes', 'executes'], [present(manifest.path)]);
    add('test', msg('step.test'), 'cargo test', '', ['executes', 'writes'], [present(manifest.path)]);
  }
  for (const manifest of manifests.filter((m) => m.ecosystem === 'go')) {
    add('build', msg('step.build'), 'go build ./...', manifest.dir, ['network', 'writes'], [present(manifest.path)]);
    add('test', msg('step.test'), 'go test ./...', manifest.dir, ['executes'], [present(manifest.path)]);
  }

  const broken = dependencyFindings.filter((item) => item.severity === 'high' && item.ruleId.startsWith('deps/lock-'));
  if (broken.length > 0) {
    failurePatterns.push({ id: 'lockfile', title: msg('failure.lockfile'), remedy: msg('failure.lockfile.remedy'), evidence: broken.flatMap((item) => item.evidence).slice(0, 10) as EvidenceList });
  }
  const undeclared = dependencyFindings.filter((item) => item.ruleId === 'deps/undeclared' && item.severity === 'high');
  if (undeclared.length > 0) {
    failurePatterns.push({ id: 'undeclared', title: msg('failure.undeclared'), remedy: msg('failure.undeclared.remedy'), evidence: undeclared.map((item) => item.evidence[0]).slice(0, 10) as EvidenceList });
  }
  const missingEnv = environment.filter((variable) => !variable.documented);
  if (missingEnv.length > 0) {
    failurePatterns.push({ id: 'environment', title: msg('failure.env', { count: missingEnv.length }), remedy: msg('failure.env.remedy'), evidence: missingEnv.map((variable) => variable.evidence[0]).slice(0, 10) as EvidenceList });
  }

  const order: ReproStep['kind'][] = ['toolchain', 'environment', 'install', 'build', 'test', 'start'];
  steps.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return { plan: { steps, environment, failurePatterns }, findings };
}

export interface PlanCheck {
  status: 'pass' | 'fail' | 'unknown';
  message: MessageRef;
}

/** Looks for an executable without starting it. The project folder is never searched. */
function onPath(tool: string): boolean {
  const extensions = process.platform === 'win32' ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';') : [''];
  return (process.env['PATH'] ?? '').split(delimiter).filter(Boolean).some((dir) =>
    extensions.some((extension) => {
      try {
        const file = join(dir, tool + extension.toLowerCase());
        accessSync(file, constants.X_OK);
        return statSync(file).isFile();
      } catch {
        return false;
      }
    }),
  );
}

/** Dry run: inspects this machine against the plan and starts no process from it. */
export function verifyPlan(root: string, report: Report): PlanCheck[] {
  const checks: PlanCheck[] = [];
  const tools = new Set(report.reproduction.steps.flatMap((step) => (step.command && step.kind !== 'environment' ? [step.command.split(' ')[0]!] : [])));
  for (const tool of [...tools].sort(compare)) {
    const found = onPath(tool);
    checks.push({ status: found ? 'pass' : 'fail', message: found ? msg('check.toolFound', { tool }) : msg('check.toolMissing', { tool }) });
  }
  const engine = report.dna.runtimes.find((runtime) => runtime.label.key === 'runtime.node');
  if (engine) {
    const version = process.versions.node;
    const status = semver.validRange(engine.value) === null ? 'unknown' : semver.satisfies(version, engine.value) ? 'pass' : 'fail';
    checks.push({ status, message: msg('check.nodeVersion', { version, range: engine.value }) });
  }
  if (report.reproduction.environment.length > 0) {
    let names = new Set<string>();
    try {
      // Names only. Values are dropped here and never reach the report.
      names = new Set(parseEnvNames(readFileSync(join(root, '.env'), 'utf8')).map((entry) => entry.name));
    } catch {
      // No .env yet: every variable is reported below.
    }
    for (const { name } of report.reproduction.environment) {
      const set = names.has(name) || process.env[name] !== undefined;
      checks.push({ status: set ? 'pass' : 'fail', message: set ? msg('check.envSet', { env: name }) : msg('check.envMissing', { env: name }) });
    }
  }
  return checks;
}
