import { useEffect, useMemo, useState } from 'react';
import type { Evidence, Finding, ModuleRecord, Report } from '@repox/core';
import { api, type Scope } from '../api';
import { useResource } from '../hooks';
import { useI18n } from '../i18n';
import { PathLabel } from './PathLabel';

export type Selection = { kind: 'file'; path: string } | { kind: 'finding'; id: string } | null;

function Excerpt({ scope, item }: { scope: Scope; item: Evidence }) {
  const { render } = useI18n();
  const line = item.line ?? 1;
  const source = useResource(`${scope.project}:${item.file}:${line}`, (signal) => api.source(scope, item.file, line, signal));
  if (source.state === 'failed') return <p className="note">{render(source.error)}</p>;
  if (!source.data) return null;
  const { start, lines } = source.data;
  return (
    <pre className="excerpt">
      {lines.map((text, i) => (
        <span key={i} className={start + i === item.line ? 'line current' : 'line'}><span className="line-number">{start + i}</span>{text || ' '}{'\n'}</span>
      ))}
    </pre>
  );
}

function EvidenceList({ scope, items, onFile }: { scope: Scope; items: Evidence[]; onFile: (path: string) => void }) {
  const { t, render } = useI18n();
  const [open, setOpen] = useState(0);
  const readable = scope.redact === 'secrets';
  return (
    <ol className="evidence">
      {items.slice(0, 40).map((item, i) => (
        <li key={i}>
          <button type="button" className="evidence-row" aria-expanded={readable ? open === i : undefined} onClick={() => (readable ? setOpen(open === i ? -1 : i) : onFile(item.file))}>
            <PathLabel path={item.file} line={item.line} />
            <span className="reason">{render(item.reason)}</span>
          </button>
          {readable && open === i && (
            <>
              <Excerpt scope={scope} item={item} />
              <button type="button" className="link" onClick={() => onFile(item.file)}>{t('ui.showFile')}</button>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

function FindingDetail({ finding, scope, onFile }: { finding: Finding; scope: Scope; onFile: (path: string) => void }) {
  const { t, render } = useI18n();
  return (
    <>
      <h2>{render(finding.title)}</h2>
      <p className="note"><span className={`severity ${finding.severity}`}>{t(`severity.${finding.severity}`)}</span> <code>{finding.ruleId}</code></p>
      <h3>{t('column.evidence')}</h3>
      <EvidenceList key={finding.id} scope={scope} items={finding.evidence} onFile={onFile} />
    </>
  );
}

function FileDetail({ path, module, report, scope, onSelect }: { path: string; module: ModuleRecord | undefined; report: Report; scope: Scope; onSelect: (selection: Selection) => void }) {
  const { t, render, number } = useI18n();
  const onFile = (next: string) => onSelect({ kind: 'file', path: next });
  const relations = useMemo(() => ({
    imports: report.graph.edges.filter((edge) => edge.from === path),
    importers: report.graph.edges.filter((edge) => edge.to === path),
    findings: report.findings.filter((finding) => finding.evidence.some((item) => item.file === path)),
  }), [report, path]);
  const impact = useResource(module ? `${scope.project}:${scope.redact}:${report.fingerprint.content}:${path}` : null, (signal) => api.impact(scope, path, signal));
  const farthest = module && impact.state === 'ready' ? impact.data.affected.at(-1) : undefined;

  return (
    <>
      <h2><PathLabel path={path} /></h2>
      {!module && <p className="note">{t('ui.notModule')}</p>}
      {module && (
        <>
          <p className="note">{t(`layer.${module.layer}`)}, {t('ui.lines', { count: module.loc })}{module.churn !== null && `, ${t('ui.commits', { count: module.churn })}`}</p>
          <a className="button-link" href="#graph">{t('ui.seeImpact')}</a>
          <h3>{t('column.score')} <span className="figure">{number(module.risk.score)}</span></h3>
          <p className="note">{t('term.risk.text')}</p>
          <table className="factors">
            <tbody>
              {module.risk.factors.map((factor) => (
                <tr key={factor.id}>
                  <th scope="row">{t(`factor.${factor.id}`)}</th>
                  <td className="bar"><span style={{ width: `${factor.value * 100}%` }} /></td>
                  <td className="n">{number(factor.points)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {relations.findings.length > 0 && (
        <>
          <h3>{t('section.findings')}</h3>
          <ul className="plain">
            {relations.findings.map((finding) => (
              <li key={finding.id}><button type="button" className="link" onClick={() => onSelect({ kind: 'finding', id: finding.id })}>{render(finding.title)}</button></li>
            ))}
          </ul>
        </>
      )}
      {farthest && farthest.distance > 1 && (
        <>
          <h3>{t('ui.longestChain')}</h3>
          <ol className="chain">{farthest.via.map((step) => <li key={step}><button type="button" onClick={() => onFile(step)}><PathLabel path={step} /></button></li>)}</ol>
        </>
      )}
      {module && ([['ui.importedBy', relations.importers, 'from'], ['ui.imports', relations.imports, 'to']] as const).map(([label, edges, end]) => (
        <section key={label}>
          <h3>{t(label)} <span className="figure">{number(new Set(edges.map((edge) => edge[end])).size)}</span></h3>
          {edges.length === 0 ? <p className="note">{t('value.none')}</p> : (
            <ul className="plain">
              {edges.slice(0, 60).map((edge, i) => (
                <li key={i}><button type="button" className="relation" onClick={() => onFile(edge[end])}><PathLabel path={edge[end]} /><span className="n">{t('ui.lineShort', { line: edge.line })}</span></button></li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

export function EvidenceDrawer({ report, scope, selection, onSelect }: { report: Report; scope: Scope; selection: Selection; onSelect: (selection: Selection) => void }) {
  const { t } = useI18n();
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onSelect(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onSelect]);
  const finding = selection?.kind === 'finding' ? report.findings.find((item) => item.id === selection.id) : undefined;
  const path = selection?.kind === 'file' && report.files.includes(selection.path) ? selection.path : null;
  if (!finding && path === null) return null;
  return (
    <aside className="drawer" aria-label={t('column.evidence')}>
      <button type="button" className="drawer-close" onClick={() => onSelect(null)}>{t('ui.close')}</button>
      {finding && <FindingDetail finding={finding} scope={scope} onFile={(file) => onSelect({ kind: 'file', path: file })} />}
      {path !== null && <FileDetail path={path} module={report.modules.find((item) => item.path === path)} report={report} scope={scope} onSelect={onSelect} />}
    </aside>
  );
}
