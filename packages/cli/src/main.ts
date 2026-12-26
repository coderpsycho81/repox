#!/usr/bin/env node
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { changedPaths, GitError, parseGitHubUrl, redactReport, type ImpactResult, type Report, type Severity } from '@repox/core';
import { analyzeProject, diffFingerprints, loadRulePack, meetsThreshold, readSnapshot, RulePackError, SnapshotError, TOOL_VERSION, verifyPlan, watchProject, type Analysis, type ParseCache } from '@repox/doctor';
import { analyseImpact, ImpactTargetError, parseTarget } from '@repox/graph';
import { createTranslator, detectLocale, isLocale } from '@repox/i18n';
import { byRisk, EXPORT_FORMATS, exportReport, summarise, type ExportFormat } from '@repox/report';
import { HttpError, serve } from '@repox/server';
import { columns, faint, heading, location, printable, severity, shortenPath } from './format.js';

const OPTIONS = {
  lang: { type: 'string' },
  path: { type: 'string', short: 'C' },
  rev: { type: 'string' },
  since: { type: 'string' },
  rules: { type: 'string', multiple: true },
  redact: { type: 'string' },
  format: { type: 'string', short: 'f' },
  out: { type: 'string', short: 'o' },
  force: { type: 'boolean' },
  json: { type: 'boolean' },
  verify: { type: 'boolean' },
  port: { type: 'string' },
  'fail-on': { type: 'string' },
  'fail-above': { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

/** 0 success, 1 a requested threshold was exceeded, 2 the command could not run. */
const EXIT = { ok: 0, threshold: 1, usage: 2 } as const;

class UsageError extends Error {}

function parse() {
  try {
    return parseArgs({ options: OPTIONS, allowPositionals: true });
  } catch (error) {
    const { t } = createTranslator(detectLocale(process.env));
    console.error(`${(error as Error).message}\n\n${t('cli.help')}`);
    process.exit(EXIT.usage);
  }
}

const { values: flags, positionals } = parse();
const locale = isLocale(flags.lang) ? flags.lang : detectLocale(process.env);
const { t, render, number } = createTranslator(locale);
const print = (text = '') => console.log(text);
const [command, ...args] = positionals;

function oneOf<T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T | undefined {
  if (value === undefined || allowed.includes(value as T)) return value as T | undefined;
  throw new UsageError(t('cli.invalidOption', { option: `--${name}`, allowed: allowed.join(', ') }));
}

function folder(path: string): string {
  const root = resolve(path);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new UsageError(t('cli.notFolder', { path }));
  return root;
}

const rules = () => (flags.rules ?? []).flatMap(loadRulePack);
const redaction = () => oneOf('redact', flags.redact, ['secrets', 'paths']) ?? 'secrets';

function analyse(root: string, cache?: ParseCache): Analysis {
  const analysis = analyzeProject({ root, rules: rules(), ...(flags.rev && { revision: flags.rev }), ...(cache && { cache }) });
  return { ...analysis, report: redactReport(analysis.report, redaction(), analysis.internalPackages) };
}

const pathWidth = () => Math.max(30, Math.min(72, (process.stdout.columns ?? 100) - 34));

function printReport(report: Report): void {
  const totals = summarise(report);
  const { metrics } = report.fingerprint;
  print(heading(report.project.name));
  print(columns([
    [t('metric.dependencies'), totals.dependencies],
    [t('metric.connected'), totals.connected],
    [t('metric.risks'), totals.risks],
    [t('metric.critical'), totals.critical],
    [t('fingerprint.cycles'), metrics.cycles],
  ]));
  print(`\n${heading(t('section.findings'))}`);
  if (report.findings.length === 0) print(`  ${t('empty.findings')}`);
  for (const item of report.findings.slice(0, 25)) {
    print(`  ${severity(item.severity, t(`severity.${item.severity}`))}  ${printable(render(item.title))}`);
    for (const evidence of item.evidence.slice(0, 3)) print(faint(`      ${printable(location(evidence))}  ${printable(render(evidence.reason))}`));
    if (item.evidence.length > 3) print(faint(`      ${t('cli.more', { count: item.evidence.length - 3 })}`));
  }
  if (report.findings.length > 25) print(`  ${t('cli.more', { count: report.findings.length - 25 })}`);
  const risky = byRisk(report.modules).slice(0, 10);
  if (risky.length > 0) {
    print(`\n${heading(t('section.riskiest'))}`);
    print(columns([[t('column.file'), t('column.score'), t('column.fanIn'), t('column.fanOut')], ...risky.map((m) => [printable(shortenPath(m.path, pathWidth())), m.risk.score, m.fanIn, m.fanOut])]));
  }
  if (report.coverage.skipped.length > 0) print(`\n${faint(t('cli.skipped', { count: report.coverage.skipped.length }))}`);
}

function printImpact(impact: ImpactResult): void {
  print(heading(impact.targets.map((target) => target.path + (target.symbol ? `#${target.symbol}` : '')).join(', ')));
  print(`  ${t('impact.score')}: ${number(impact.risk.score)} / 100`);
  print(columns(impact.risk.factors.map((factor) => [t(`factor.${factor.id}`), number(factor.points)])));
  print(`\n${heading(t('impact.affected', { count: impact.affected.length }))}`);
  if (impact.affected.length === 0) print(`  ${t('empty.impact')}`);
  else print(columns([[t('column.file'), t('column.distance'), t('column.evidence')], ...impact.affected.slice(0, 50).map((item) => [printable(shortenPath(item.path, pathWidth())), item.distance, printable(location(item.evidence[0]))])]));
  if (impact.affected.length > 50) print(`  ${t('cli.more', { count: impact.affected.length - 50 })}`);
  if (impact.affectedTests.length > 0) {
    print(`\n${heading(t('impact.tests'))}`);
    for (const path of impact.affectedTests) print(`  ${printable(path)}`);
  }
}

function runImpact(): number {
  const { report } = analyse(folder(flags.path ?? '.'));
  const targets = args.map((arg) => parseTarget(report, arg));
  if (flags.since) {
    const known = new Set(report.modules.map((module) => module.path));
    targets.push(...changedPaths(folder(flags.path ?? '.'), flags.since).filter((path) => known.has(path)).map((path) => ({ path, symbol: null })));
    if (targets.length === 0) {
      print(t('cli.noChanges', { revision: flags.since }));
      return EXIT.ok;
    }
  }
  if (targets.length === 0) throw new UsageError(t('cli.impactTarget'));
  const impact = analyseImpact(report, targets);
  if (flags.json) print(JSON.stringify(impact, null, 2));
  else printImpact(impact);
  return EXIT.ok;
}

function runRepro(): number {
  const root = folder(args[0] ?? '.');
  const { report } = analyse(root);
  const { steps, environment, failurePatterns } = report.reproduction;
  const checks = flags.verify ? verifyPlan(root, report) : [];
  const failed = checks.some((check) => check.status === 'fail');
  if (flags.json) {
    print(JSON.stringify({ ...report.reproduction, ...(flags.verify && { checks }) }, null, 2));
    return failed ? EXIT.threshold : EXIT.ok;
  }
  print(heading(t('view.reproduction')));
  if (steps.length === 0) print(`  ${t('empty.steps')}`);
  steps.forEach((step, i) => {
    print(`  ${i + 1}. ${printable(render(step.title))}`);
    if (step.command) print(`     ${printable(step.command)}`);
    print(faint(`     ${step.cwd}  ${step.effects.map((effect) => t(`effect.${effect}`)).join(', ')}  ${printable(location(step.evidence[0]))}`));
  });
  if (environment.length > 0) {
    print(`\n${heading(t('section.environment'))}`);
    print(columns(environment.map((env) => [env.name, t(env.documented ? 'env.documented' : 'env.undocumented'), printable(location(env.evidence[0]))])));
  }
  for (const pattern of failurePatterns) print(`\n${heading(render(pattern.title))}\n  ${render(pattern.remedy)}`);
  if (flags.verify) {
    print(`\n${heading(t('section.checks'))}`);
    print(columns(checks.map((check) => [t(`check.${check.status}`), render(check.message)])));
    print(faint(`\n${t('cli.dryRun')}`));
  }
  return failed ? EXIT.threshold : EXIT.ok;
}

/** An operand is a snapshot file, a folder (for forks) or a revision. `rev:` settles name clashes. */
function reportFor(operand: string): Report {
  if (!operand.startsWith('rev:') && existsSync(operand)) {
    return statSync(operand).isDirectory() ? analyzeProject({ root: operand }).report : readSnapshot(operand);
  }
  return analyzeProject({ root: folder(flags.path ?? '.'), revision: operand.replace(/^rev:/, '') }).report;
}

function runFingerprint(): number {
  if (args[0] !== 'diff') {
    const { fingerprint } = analyse(folder(args[0] ?? '.')).report;
    if (flags.json) print(JSON.stringify(fingerprint, null, 2));
    else {
      const { metrics } = fingerprint;
      print(columns([
        [t('fingerprint.structure'), fingerprint.structure], [t('fingerprint.content'), fingerprint.content],
        [t('fingerprint.modules'), String(metrics.modules)], [t('fingerprint.edges'), String(metrics.edges)], [t('fingerprint.cycles'), String(metrics.cycles)],
        [t('fingerprint.folderEntropy'), String(metrics.folderEntropy)], [t('fingerprint.fanInConcentration'), String(metrics.fanInConcentration)],
        [t('fingerprint.churnCoupling'), metrics.churnCoupling === null ? t('value.unavailable') : String(metrics.churnCoupling)],
      ]));
    }
    return EXIT.ok;
  }
  const [, base, head] = args;
  if (!base || !head) throw new UsageError(t('cli.diffOperands'));
  const limit = flags['fail-above'] === undefined ? Infinity : Number(flags['fail-above']);
  if (Number.isNaN(limit)) throw new UsageError(t('cli.invalidOption', { option: '--fail-above', allowed: '0-100' }));
  const diff = diffFingerprints(reportFor(base), reportFor(head), { base, head });
  if (flags.json) print(JSON.stringify(diff, null, 2));
  else {
    print(heading(`${t('diff.drift')}: ${number(diff.drift)} / 100`));
    print(columns(diff.components.map((component) => [t(`drift.${component.id}`), number(component.points)])));
    const list = (title: string, rows: string[]) => {
      if (rows.length === 0) return;
      print(`\n${heading(title)}`);
      for (const row of rows.slice(0, 20)) print(`  ${printable(row)}`);
      if (rows.length > 20) print(`  ${t('cli.more', { count: rows.length - 20 })}`);
    };
    list(t('diff.added'), diff.modules.added);
    list(t('diff.removed'), diff.modules.removed);
    list(t('diff.moved'), diff.modules.moved.map((move) => `${move.from} → ${move.to}`));
    list(t('diff.edgesAdded'), diff.edges.added.map((edge) => `${edge.from}:${edge.line} → ${edge.to}`));
    list(t('diff.edgesRemoved'), diff.edges.removed.map((edge) => `${edge.from}:${edge.line} → ${edge.to}`));
    list(t('diff.dependencies'), [...diff.dependencies.added.map((name) => `+ ${name}`), ...diff.dependencies.removed.map((name) => `- ${name}`), ...diff.dependencies.changed.map((dep) => `${dep.name}: ${dep.from} → ${dep.to}`)]);
  }
  return diff.drift > limit ? EXIT.threshold : EXIT.ok;
}

function runWatch(): void {
  const root = folder(args[0] ?? '.');
  const cache: ParseCache = new Map();
  analyse(root, cache);
  print(t('cli.watching', { path: root }));
  const stop = watchProject(root, (paths) => {
    try {
      const { report } = analyse(root, cache);
      const known = new Set(report.modules.map((module) => module.path));
      const targets = paths.filter((path) => known.has(path)).map((path) => ({ path, symbol: null }));
      if (targets.length === 0) return;
      print();
      printImpact(analyseImpact(report, targets));
    } catch (error) {
      console.error((error as Error).message);
    }
  }, (error) => console.error(error.message));
  process.once('SIGINT', stop);
}

async function runServe(): Promise<void> {
  const manifest = createRequire(import.meta.url).resolve('@repox/web/package.json');
  const webRoot = join(dirname(manifest), 'dist');
  if (!existsSync(join(webRoot, 'index.html'))) throw new UsageError(t('cli.webMissing'));
  const port = Number(flags.port ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(t('cli.invalidOption', { option: '--port', allowed: '0-65535' }));
  const addresses = args.filter((arg) => !existsSync(arg) && parseGitHubUrl(arg));
  const roots = args.filter((arg) => !addresses.includes(arg)).map(folder);
  const server = await serve({ roots, port, webRoot, rules: rules(), onError: (error) => console.error(error.message) });
  try {
    for (const address of addresses) {
      print(t('cli.downloading', { address }));
      await server.add(address);
    }
  } catch (error) {
    await server.close();
    throw error;
  }
  print(t('cli.serving'));
  print(`  ${server.origin}`);
  print(faint(t('cli.servingNote')));
  // SIGHUP is a closed terminal window. A forced kill runs no handler and leaves downloads in the temporary folder.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => void server.close());
}

function runExport(): number {
  const format: ExportFormat = oneOf('format', flags.format, EXPORT_FORMATS) ?? 'json';
  const file = exportReport(analyse(folder(args[0] ?? '.')).report, format, locale);
  if (!flags.out) {
    process.stdout.write(file.body);
    return EXIT.ok;
  }
  if (existsSync(flags.out) && !flags.force) throw new UsageError(t('cli.exists', { path: flags.out }));
  writeFileSync(flags.out, file.body);
  console.error(t('cli.written', { path: flags.out }));
  return EXIT.ok;
}

async function run(): Promise<number> {
  if (flags.version) return print(TOOL_VERSION), EXIT.ok;
  if (flags.help || !command) return print(t('cli.help')), EXIT.ok;
  if (flags.lang !== undefined) oneOf('lang', flags.lang, ['en', 'tr']);
  switch (command) {
    case 'analyze': {
      const threshold = oneOf<Severity>('fail-on', flags['fail-on'], ['high', 'medium', 'low', 'info']);
      const { report } = analyse(folder(args[0] ?? '.'));
      if (flags.json) process.stdout.write(exportReport(report, 'json', locale).body);
      else printReport(report);
      return threshold && meetsThreshold(report.findings, threshold) ? EXIT.threshold : EXIT.ok;
    }
    case 'impact': return runImpact();
    case 'repro': return runRepro();
    case 'fingerprint': return runFingerprint();
    case 'export': return runExport();
    case 'watch': return runWatch(), EXIT.ok;
    case 'serve':
    case 'web': return await runServe(), EXIT.ok;
    default: throw new UsageError(`${t('cli.unknownCommand', { command })}\n\n${t('cli.help')}`);
  }
}

function explain(error: unknown): string {
  if (error instanceof UsageError || error instanceof RulePackError) return error.message;
  if (error instanceof ImpactTargetError) return error.reason === 'file' ? t('error.unknownFile', { file: error.target }) : t('error.unknownSymbol', { symbol: error.target });
  if (error instanceof HttpError) return render(error.ref);
  if (error instanceof SnapshotError) return t('cli.badSnapshot', { path: error.message });
  if (error instanceof GitError) return `${t('error.revision')} ${error.message}`;
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') return t('cli.portInUse', { port: flags.port ?? '4173' });
  throw error;
}

try {
  process.exitCode = await run();
} catch (error) {
  console.error(printable(explain(error)));
  process.exitCode = EXIT.usage;
}
