import { useMemo, useState } from 'react';
import type { ImpactedModule, Report } from '@repox/core';
import { api, type Scope } from '../api';
import type { Selection } from '../components/EvidenceDrawer';
import { PathLabel } from '../components/PathLabel';
import { useResource } from '../hooks';
import { useI18n } from '../i18n';

const NODE = { width: 184, height: 30, gapX: 44, gapY: 10, perColumn: 12 };

const label = (path: string): string => {
  const short = path.split('/').slice(-2).join('/');
  return short.length > 25 ? `…${short.slice(-24)}` : short;
};

interface Column {
  title: string;
  paths: string[];
  hidden: number;
}

/** Dependents to the left, the file in the middle, its imports to the right. Imports always point right. */
function Neighbourhood({ report, focus, affected, onSelect }: { report: Report; focus: string; affected: ImpactedModule[]; onSelect: (path: string) => void }) {
  const { t } = useI18n();
  const { columns, links } = useMemo(() => {
    const at = (distance: number) => affected.filter((item) => item.distance === distance).map((item) => item.path);
    const imports = [...new Set(report.graph.edges.filter((edge) => edge.from === focus).map((edge) => edge.to))];
    const column = (title: string, all: string[]): Column => ({ title, paths: all.slice(0, NODE.perColumn), hidden: Math.max(0, all.length - NODE.perColumn) });
    const list = [column(t('graph.hops', { count: 2 }), at(2)), column(t('graph.hops', { count: 1 }), at(1)), column(t('graph.selected'), [focus]), column(t('graph.imports'), imports)]
      .filter((item, i) => i === 2 || item.paths.length > 0);
    const columnOf = new Map<string, number>();
    // A file inside a cycle is both a dependent and an import; the first column keeps it.
    list.forEach((item, i) => { item.paths = item.paths.filter((path) => !columnOf.has(path) && columnOf.set(path, i)); });
    const seen = new Set<string>();
    const drawn = report.graph.edges.filter((edge) => {
      const [from, to] = [columnOf.get(edge.from), columnOf.get(edge.to)];
      const key = `${edge.from}\0${edge.to}`;
      return from !== undefined && to !== undefined && Math.abs(from - to) === 1 && !seen.has(key) && seen.add(key);
    });
    return { columns: list, links: drawn };
  }, [report, focus, affected, t]);

  const rows = Math.max(...columns.map((column) => column.paths.length + (column.hidden > 0 ? 1 : 0)));
  const top = 34;
  const height = top + rows * (NODE.height + NODE.gapY) + 4;
  const width = columns.length * NODE.width + (columns.length - 1) * NODE.gapX + 4;
  const place = new Map<string, { x: number; y: number }>();
  columns.forEach((column, i) => {
    const count = column.paths.length + (column.hidden > 0 ? 1 : 0);
    const offset = top + ((rows - count) * (NODE.height + NODE.gapY)) / 2;
    column.paths.forEach((path, j) => place.set(path, { x: 2 + i * (NODE.width + NODE.gapX), y: offset + j * (NODE.height + NODE.gapY) }));
  });

  return (
    <div className="scroll">
      <svg className="graph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={t('graph.label', { file: focus })}>
        {columns.map((column, i) => <text key={column.title} className="graph-title" x={2 + i * (NODE.width + NODE.gapX)} y={16}>{column.title}</text>)}
        {links.map((edge) => {
          const from = place.get(edge.from)!;
          const to = place.get(edge.to)!;
          const forward = to.x > from.x;
          const x1 = forward ? from.x + NODE.width : from.x;
          const x2 = forward ? to.x : to.x + NODE.width;
          const middle = (x1 + x2) / 2;
          const [y1, y2] = [from.y + NODE.height / 2, to.y + NODE.height / 2];
          return <path key={`${edge.from}>${edge.to}`} className={forward ? `edge ${edge.kind}` : 'edge back'} d={`M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`} />;
        })}
        {columns.map((column, i) => (
          <g key={column.title}>
            {column.paths.map((path) => {
              const { x, y } = place.get(path)!;
              return (
                <g key={path} className={path === focus ? 'node focus' : 'node'} transform={`translate(${x} ${y})`} role="button" tabIndex={0} aria-label={path} onClick={() => onSelect(path)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(path); } }}>
                  <title>{path}</title>
                  <rect width={NODE.width} height={NODE.height} rx={3} />
                  <text x={9} y={19}>{label(path)}</text>
                </g>
              );
            })}
            {column.hidden > 0 && <text className="graph-title" x={2 + i * (NODE.width + NODE.gapX)} y={place.get(column.paths.at(-1)!)!.y + NODE.height + 22}>{t('cli.more', { count: column.hidden })}</text>}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function GraphView({ report, scope, files, selected, onSelect }: { report: Report; scope: Scope; files: Set<string>; selected: string | null; onSelect: (selection: Selection) => void }) {
  const { t, render, number } = useI18n();
  const [symbol, setSymbol] = useState<{ path: string; name: string } | null>(null);
  const ranked = useMemo(() => [...report.modules].sort((a, b) => b.fanIn - a.fanIn || (a.path < b.path ? -1 : 1)), [report]);
  const focus = report.modules.find((module) => module.path === selected) ?? ranked[0];
  const chosen = focus && symbol?.path === focus.path && focus.exports.some((item) => item.name === symbol.name) ? symbol.name : '';
  const target = focus ? focus.path + (chosen && `#${chosen}`) : null;
  const impact = useResource(target && `${scope.project}:${scope.redact}:${report.fingerprint.content}:${target}`, (signal) => api.impact(scope, target!, signal));
  const onFile = (path: string) => onSelect({ kind: 'file', path });
  if (!focus) return <><h1>{t('nav.graph')}</h1><p className="empty">{t('empty.modules')}</p></>;
  const hubs = ranked.filter((module) => module.fanIn > 0 && files.has(module.path)).slice(0, 12);
  const current = impact.data?.targets[0]?.path === focus.path ? impact.data : null;

  return (
    <>
      <h1>{t('nav.graph')}</h1>
      <p className="lead">{t('intro.graph')}</p>
      {selected !== focus.path && <p className="hint">{t('graph.pick')}</p>}
      <div className="graph-head">
        <PathLabel path={focus.path} />
        {focus.exports.length > 0 && (
          <label>{t('graph.symbol')}{' '}
            <select value={chosen} onChange={(event) => setSymbol(event.target.value ? { path: focus.path, name: event.target.value } : null)}>
              <option value="">{t('graph.wholeFile')}</option>
              {[...new Set(focus.exports.map((item) => item.name))].map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
      {impact.state === 'failed' && <p role="alert">{render(impact.error)}</p>}
      {current && (
        <>
          <p className="lead">{t('impact.summary', { count: current.affected.length, tests: current.affectedTests.length, score: current.risk.score })}</p>
          <Neighbourhood report={report} focus={focus.path} affected={current.affected} onSelect={onFile} />
          {current.affected.length > 0 && (
            <section>
              <h2>{t('impact.affected', { count: current.affected.length })}</h2>
              <table className="rows">
                <thead><tr><th scope="col">{t('column.file')}</th><th scope="col">{t('column.evidence')}</th><th scope="col" className="n">{t('column.distance')}</th><th scope="col" className="n">{t('column.strength')}</th></tr></thead>
                <tbody>
                  {current.affected.slice(0, 60).map((item) => (
                    <tr key={item.path}>
                      <td><button type="button" className="path-button" onClick={() => onFile(item.path)}><PathLabel path={item.path} /></button></td>
                      <td className="reason">{t('ui.lineShort', { line: item.evidence[0].line ?? 1 })} {render(item.evidence[0].reason)}</td>
                      <td className="n">{number(item.distance)}</td><td className="n">{number(Math.round(item.strength * 100))}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {current.affected.length > 60 && <p className="note">{t('ui.listLimit', { count: 60 })}</p>}
            </section>
          )}
        </>
      )}
      <details className="more">
      <summary>{t('graph.more')}</summary>
      <section>
        <h2>{t('fingerprint.cycles')} <span className="figure">{number(report.graph.cycles.length)}</span></h2>
        {report.graph.cycles.length === 0 ? <p className="empty">{t('empty.cycles')}</p> : (
          <ul className="findings">
            {report.findings.filter((finding) => finding.ruleId === 'arch/cycle').map((finding) => (
              <li key={finding.id}><button type="button" onClick={() => onSelect({ kind: 'finding', id: finding.id })}><span className="finding-title">{render(finding.title)}</span><PathLabel path={finding.evidence[0].file} line={finding.evidence[0].line} /></button></li>
            ))}
          </ul>
        )}
      </section>
      <div className="pair">
        <section>
          <h2>{t('section.hubs')}</h2>
          {hubs.length === 0 ? <p className="empty">{t('empty.filtered')}</p> : (
            <table className="rows"><thead><tr><th scope="col">{t('column.file')}</th><th scope="col" className="n">{t('column.fanIn')}</th></tr></thead>
              <tbody>{hubs.map((module) => <tr key={module.path}><td><button type="button" className="path-button" onClick={() => onFile(module.path)}><PathLabel path={module.path} /></button></td><td className="n">{number(module.fanIn)}</td></tr>)}</tbody></table>
          )}
        </section>
        <section>
          <h2>{t('section.packageHubs')}</h2>
          {report.dependencies.hubs.length === 0 ? <p className="empty">{t('empty.packageHubs')}</p> : (
            <table className="rows"><thead><tr><th scope="col">{t('column.package')}</th><th scope="col" className="n">{t('column.dependents')}</th></tr></thead>
              <tbody>{report.dependencies.hubs.slice(0, 12).map((hub) => <tr key={hub.name + hub.version}><td><code>{hub.name}@{hub.version}</code></td><td className="n">{number(hub.dependents)}</td></tr>)}</tbody></table>
          )}
        </section>
      </div>
      </details>
    </>
  );
}
