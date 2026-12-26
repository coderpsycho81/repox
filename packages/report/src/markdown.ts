import type { Evidence, Report } from '@repox/core';
import { createTranslator, type Locale } from '@repox/i18n';
import { byRisk, summarise } from './summary.js';

const flat = (text: string) => text.replace(/\s*\n\s*/g, ' ');
/** Escapes Markdown and raw HTML: file names and scripts come from an untrusted repository. */
const text = (value: string) => flat(value).replace(/[\\`*_[\]<>|#~]/g, '\\$&');
const code = (value: string) => {
  const clean = flat(value);
  const longest = Math.max(0, ...[...clean.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return longest > 0 ? `${fence} ${clean} ${fence}` : `${fence}${clean}${fence}`;
};
const cell = (value: string) => value.replace(/(?<!\\)\|/g, '\\|');
const table = (head: string[], rows: string[][]) => [head, head.map(() => '---'), ...rows].map((row) => `| ${row.map(cell).join(' | ')} |`).join('\n');

export function toMarkdown(report: Report, locale: Locale): string {
  const { t, render, number } = createTranslator(locale);
  const at = (item: Evidence) => code(item.line ? `${item.file}:${item.line}` : item.file);
  const totals = summarise(report);
  const { metrics } = report.fingerprint;
  const sections = [
    `# ${text(t('report.title', { project: report.project.name }))}`,
    t('report.source', { tool: `repox ${report.tool.version}`, commit: report.project.source.commit?.slice(0, 10) ?? t('report.noCommit') }),
    table([t('report.metric'), t('report.value')], [
      [t('metric.dependencies'), number(totals.dependencies)],
      [t('metric.connected'), number(totals.connected)],
      [t('metric.risks'), number(totals.risks)],
      [t('metric.critical'), number(totals.critical)],
      [t('fingerprint.cycles'), number(metrics.cycles)],
    ]),
    `## ${t('section.findings')}`,
    report.findings.length === 0 ? t('empty.findings') : report.findings.map((finding) =>
      [`### ${t(`severity.${finding.severity}`)}: ${text(render(finding.title))}`, '', `${t('report.rule')}: ${code(finding.ruleId)}`, '', ...finding.evidence.map((item) => `- ${at(item)} ${text(render(item.reason))}`)].join('\n')).join('\n\n'),
    `## ${t('section.riskiest')}`,
    table([t('column.file'), t('column.score'), t('column.fanIn'), t('column.fanOut')], byRisk(report.modules).slice(0, 20).map((module) => [code(module.path), String(module.risk.score), String(module.fanIn), String(module.fanOut)])),
    `## ${t('view.reproduction')}`,
    report.reproduction.steps.map((step, i) => `${i + 1}. ${text(render(step.title))}${step.command ? `: ${code(step.command)}` : ''} (${code(step.cwd)}; ${at(step.evidence[0])})`).join('\n') || t('empty.steps'),
  ];
  if (report.reproduction.environment.length > 0) {
    sections.push(`### ${t('section.environment')}`, table([t('column.variable'), t('column.status'), t('column.evidence')], report.reproduction.environment.map((env) => [code(env.name), t(env.documented ? 'env.documented' : 'env.undocumented'), at(env.evidence[0])])));
  }
  sections.push(
    `## ${t('section.dependencies')}`,
    report.dependencies.direct.length === 0 ? t('empty.dependencies') : table([t('column.package'), t('column.range'), t('column.locked'), t('column.manifest')], report.dependencies.direct.map((dep) => [code(dep.name), code(dep.range || '*'), dep.locked ? code(dep.locked) : '-', at(dep.evidence[0])])),
  );
  return `${sections.join('\n\n')}\n`;
}
