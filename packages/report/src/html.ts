import type { Evidence, Report } from '@repox/core';
import { createTranslator, type Locale } from '@repox/i18n';
import { byRisk, summarise } from './summary.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

const STYLE = `
:root{color-scheme:light dark;--bg:#f7f8f6;--ink:#1c2322;--soft:#5b6664;--line:#d9ddd9;--high:#a8321f;--medium:#8a5a00}
@media(prefers-color-scheme:dark){:root{--bg:#1a1d1d;--ink:#e2e6e3;--soft:#9ba6a2;--line:#343a39;--high:#f0907c;--medium:#dcb060}}
body{margin:0 auto;max-width:60rem;padding:2.5rem 1.25rem 5rem;background:var(--bg);color:var(--ink);font:16px/1.55 "IBM Plex Sans","Segoe UI",system-ui,sans-serif}
h1{font-size:1.75rem;line-height:1.2;margin:0 0 .25rem}h2{font-size:1.2rem;margin:3rem 0 .75rem}h3{font-size:1rem;margin:0}
code,td.n,dd{font-family:"IBM Plex Mono",Consolas,ui-monospace,monospace;font-size:.86em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
p.meta,.why{color:var(--soft)}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:1rem;margin:1.5rem 0 0}dt{color:var(--soft);font-size:.9rem}dd{margin:0;font-size:1.5rem}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.4rem .75rem .4rem 0;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600;font-size:.9rem}td.n,th.n{text-align:right}
article{padding:.9rem 0;border-bottom:1px solid var(--line)}article ul,ol{margin:.4rem 0 0;padding-left:1.25rem}.high{color:var(--high)}.medium{color:var(--medium)}.wide{overflow-x:auto}`;

/** One file, no scripts, no requests. The policy tag enforces it even if escaping were to fail. */
export function toHtml(report: Report, locale: Locale): string {
  const { t, render, number } = createTranslator(locale);
  const e = escapeHtml;
  const code = (value: string) => `<code>${e(value)}</code>`;
  const at = (item: Evidence) => code(item.line ? `${item.file}:${item.line}` : item.file);
  const table = (head: [string, boolean?][], rows: string[][]) =>
    `<div class="wide"><table><thead><tr>${head.map(([label, numeric]) => `<th${numeric ? ' class="n"' : ''}>${e(label)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((value, i) => `<td${head[i]![1] ? ' class="n"' : ''}>${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const totals = summarise(report);
  const title = t('report.title', { project: report.project.name });
  const figures: [string, number][] = [[t('metric.dependencies'), totals.dependencies], [t('metric.connected'), totals.connected], [t('metric.risks'), totals.risks], [t('metric.critical'), totals.critical]];
  const { reproduction } = report;
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${e(title)}</title><style>${STYLE}</style></head><body>
<h1>${e(title)}</h1><p class="meta">${e(t('report.source', { tool: `repox ${report.tool.version}`, commit: report.project.source.commit?.slice(0, 10) ?? t('report.noCommit') }))}</p>
<dl>${figures.map(([label, value]) => `<div><dt>${e(label)}</dt><dd>${number(value)}</dd></div>`).join('')}</dl>
<h2>${e(t('section.findings'))}</h2>${report.findings.map((finding) => `<article><h3><span class="${finding.severity}">${e(t(`severity.${finding.severity}`))}</span> ${e(render(finding.title))}</h3><ul>${finding.evidence.map((item) => `<li>${at(item)} <span class="why">${e(render(item.reason))}</span></li>`).join('')}</ul></article>`).join('') || `<p>${e(t('empty.findings'))}</p>`}
<h2>${e(t('section.riskiest'))}</h2>${table([[t('column.file')], [t('column.score'), true], [t('column.fanIn'), true], [t('column.fanOut'), true]], byRisk(report.modules).slice(0, 25).map((module) => [code(module.path), number(module.risk.score), number(module.fanIn), number(module.fanOut)]))}
<h2>${e(t('view.reproduction'))}</h2>${reproduction.steps.length > 0 ? `<ol>${reproduction.steps.map((step) => `<li>${e(render(step.title))}${step.command ? ` ${code(step.command)}` : ''} <span class="why">${at(step.evidence[0])}</span></li>`).join('')}</ol>` : `<p>${e(t('empty.steps'))}</p>`}
${reproduction.environment.length > 0 ? table([[t('column.variable')], [t('column.status')], [t('column.evidence')]], reproduction.environment.map((env) => [code(env.name), e(t(env.documented ? 'env.documented' : 'env.undocumented')), at(env.evidence[0])])) : ''}
<h2>${e(t('section.dependencies'))}</h2>${report.dependencies.direct.length > 0 ? table([[t('column.package')], [t('column.range')], [t('column.locked')], [t('column.manifest')]], report.dependencies.direct.map((dep) => [code(dep.name), code(dep.range || '*'), dep.locked ? code(dep.locked) : '-', at(dep.evidence[0])])) : `<p>${e(t('empty.dependencies'))}</p>`}
</body></html>
`;
}
