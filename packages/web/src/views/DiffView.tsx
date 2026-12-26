import { useMemo, useState } from 'react';
import type { FingerprintMetrics, Report } from '@repox/core';
import { api, type Scope } from '../api';
import type { Selection } from '../components/EvidenceDrawer';
import { PathLabel } from '../components/PathLabel';
import { useResource } from '../hooks';
import { useI18n } from '../i18n';

const WORKTREE = 'worktree';
const METRICS = ['modules', 'edges', 'cycles', 'maxFanIn', 'folderEntropy', 'fanInConcentration', 'churnCoupling'] as const satisfies (keyof FingerprintMetrics)[];

export function DiffView({ report, scope, onSelect }: { report: Report; scope: Scope; onSelect: (selection: Selection) => void }) {
  const { t, render, number } = useI18n();
  const redacted = scope.redact === 'paths';
  const { hasHistory } = report.project.source;
  const revisions = useResource(hasHistory && !redacted ? `${scope.project}:${report.fingerprint.content}` : null, (signal) => api.revisions(scope, signal));
  const [base, setBase] = useState<string | null>(null);
  const [head, setHead] = useState(WORKTREE);
  const options = revisions.data ?? [];
  const fallback = useMemo(() => {
    const commits = options.filter((item) => item.kind === 'commit');
    return options.find((item) => item.kind === 'tag')?.name ?? commits[Math.min(commits.length - 1, 10)]?.name ?? null;
  }, [options]);
  const from = base ?? fallback;
  const diff = useResource(from && hasHistory && !redacted ? `${scope.project}:${report.fingerprint.content}:${from}:${head}` : null, (signal) => api.diff(scope, from!, head, signal));

  const picker = (value: string, onChange: (value: string) => void) => (
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      <option value={WORKTREE}>{t(report.project.source.kind === 'revision' ? 'diff.current' : 'diff.worktree')}</option>
      {(['branch', 'tag', 'commit'] as const).map((kind) => {
        const items = options.filter((item) => item.kind === kind);
        return items.length > 0 && <optgroup key={kind} label={t(`diff.${kind}`)}>{items.map((item) => <option key={kind + item.name} value={item.name}>{item.name} {item.subject.slice(0, 60)}</option>)}</optgroup>;
      })}
    </select>
  );
  const metric = (value: number | null) => (value === null ? t('value.unavailable') : number(value));
  const data = diff.data;
  const lists = data ? ([
    ['diff.added', data.modules.added.map((path) => <button type="button" className="path-button" onClick={() => onSelect({ kind: 'file', path })}><PathLabel path={path} /></button>)],
    ['diff.removed', data.modules.removed.map((path) => <PathLabel path={path} />)],
    ['diff.moved', data.modules.moved.map(({ from: a, to: b }) => <span className="move"><PathLabel path={a} /><PathLabel path={b} /></span>)],
    ['diff.changed', data.modules.changed.map((path) => <button type="button" className="path-button" onClick={() => onSelect({ kind: 'file', path })}><PathLabel path={path} /></button>)],
    ['diff.edgesAdded', data.edges.added.map((edge) => <span className="move"><PathLabel path={edge.from} line={edge.line} /><PathLabel path={edge.to} /></span>)],
    ['diff.edgesRemoved', data.edges.removed.map((edge) => <span className="move"><PathLabel path={edge.from} line={edge.line} /><PathLabel path={edge.to} /></span>)],
    ['diff.dependencies', [...data.dependencies.added.map((name) => <code>+ {name}</code>), ...data.dependencies.removed.map((name) => <code>− {name}</code>), ...data.dependencies.changed.map((dep) => <code>{dep.name}: {dep.from} → {dep.to}</code>)]],
  ] as const).filter(([, items]) => items.length > 0) : [];

  return (
    <>
      <h1>{t('nav.diff')}</h1>
      <p className="lead">{t('intro.diff')}</p>
      {!hasHistory && <p className="empty">{t('empty.history')}</p>}
      {hasHistory && redacted && <p className="empty">{t('empty.diffRedacted')}</p>}
      {hasHistory && !redacted && (
        <>
          <div className="diff-pickers">
            <label>{t('diff.base')} {picker(from ?? WORKTREE, setBase)}</label>
            <label>{t('diff.head')} {picker(head, setHead)}</label>
          </div>
          {diff.state === 'failed' && <p role="alert">{render(diff.error)}</p>}
          {diff.state === 'loading' && <p className="note" role="status">{t('ui.loading')}</p>}
          {data && (
            <div aria-busy={diff.state === 'loading'}>
              <p className="drift"><span className="drift-value">{number(data.drift)}</span> {t('diff.outOf')}</p>
              <p className="lead">{t(data.drift === 0 ? 'diff.identical' : 'diff.explain')}</p>
              <details className="more">
              <summary>{t('diff.more')}</summary>
              <div className="pair">
                <section>
                  <h2>{t('diff.components')}</h2>
                  <table className="factors"><tbody>{data.components.map((component) => <tr key={component.id}><th scope="row">{t(`drift.${component.id}`)}</th><td className="bar"><span style={{ width: `${component.value * 100}%` }} /></td><td className="n">{number(component.points)}</td></tr>)}</tbody></table>
                </section>
                <section>
                  <h2>{t('diff.metrics')}</h2>
                  <table className="rows">
                    <thead><tr><td /><th scope="col" className="n">{t('diff.base')}</th><th scope="col" className="n">{t('diff.head')}</th></tr></thead>
                    <tbody>{METRICS.map((id) => <tr key={id}><th scope="row">{t(`fingerprint.${id}`)}</th><td className="n">{metric(data.base.metrics[id])}</td><td className="n">{metric(data.head.metrics[id])}</td></tr>)}</tbody>
                  </table>
                </section>
              </div>
              </details>
              {lists.map(([key, items]) => (
                <section key={key}>
                  <h2>{t(key)} <span className="figure">{number(items.length)}</span></h2>
                  <ul className="plain">{items.slice(0, 40).map((item, i) => <li key={i}>{item}</li>)}</ul>
                  {items.length > 40 && <p className="note">{t('ui.listLimit', { count: 40 })}</p>}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
