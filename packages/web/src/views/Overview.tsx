import { useState } from 'react';
import type { DnaItem, Finding, Report } from '@repox/core';
import { byRisk, isRisk } from '@repox/report';
import type { Selection } from '../components/EvidenceDrawer';
import { MetricStrip } from '../components/MetricStrip';
import { PathLabel } from '../components/PathLabel';
import { isFiltering, type Filter } from '../filter';
import { useI18n } from '../i18n';

const SHORT_LIST = 5;

interface Props {
  report: Report;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  files: Set<string>;
  findings: Finding[];
  selection: Selection;
  onSelect: (selection: Selection) => void;
}

function DnaTable({ title, items, onFile }: { title: string; items: DnaItem[]; onFile: (path: string) => void }) {
  const { render } = useI18n();
  if (items.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <table className="rows">
        <tbody>
          {items.slice(0, 40).map((item) => (
            <tr key={item.id}>
              <th scope="row">{render(item.label)}</th>
              <td><code>{item.value === item.evidence[0].file ? '' : item.value}</code></td>
              <td><button type="button" className="path-button" onClick={() => onFile(item.evidence[0].file)}><PathLabel path={item.evidence[0].file} line={item.evidence[0].line} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function LayerMatrix({ report }: { report: Report }) {
  const { t, number } = useI18n();
  const { layers, layerEdges } = report.dna;
  if (layers.length < 2) return null;
  const max = Math.max(1, ...layerEdges.map((edge) => edge.count));
  const count = (from: string, to: string) => layerEdges.find((edge) => edge.from === from && edge.to === to)?.count ?? 0;
  return (
    <section>
      <h2>{t('section.layers')}</h2>
      <p className="lead">{t('section.layers.note')}</p>
      <div className="scroll">
        <table className="matrix">
          <thead><tr><td /><th scope="col" className="n">{t('column.modules')}</th>{layers.map(({ layer }) => <th scope="col" key={layer} className="n">{t(`layer.${layer}`)}</th>)}</tr></thead>
          <tbody>
            {layers.map((row) => (
              <tr key={row.layer}>
                <th scope="row">{t(`layer.${row.layer}`)}</th>
                <td className="n total">{number(row.modules)}</td>
                {layers.map(({ layer }) => {
                  const value = count(row.layer, layer);
                  return <td key={layer} className="n cell" style={{ '--heat': `${value === 0 ? 0 : 8 + (value / max) * 32}%` } as React.CSSProperties}>{value === 0 ? '' : number(value)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Overview({ report, filter, onFilter, files, findings, selection, onSelect }: Props) {
  const { t, render, number } = useI18n();
  const onFile = (path: string) => onSelect({ kind: 'file', path });
  const risky = byRisk(report.modules).filter((module) => files.has(module.path)).slice(0, SHORT_LIST);
  const { source } = report.project;
  const [all, setAll] = useState(false);
  const problems = report.findings.filter(isRisk).length;
  // A filter is already a request to see everything that matches.
  const shown = findings.slice(0, all || isFiltering(filter) ? 100 : SHORT_LIST);
  return (
    <>
      <h1>{report.project.name}</h1>
      <p className="lead">
        {report.dna.languages.map(({ language, modules }) => t('ui.languageShare', { language: t(`language.${language}`), count: modules })).join(', ')}
        {source.commit && <> · <code>{source.commit.slice(0, 10)}</code></>}
      </p>
      <p className="summary">{problems === 0 ? t('summary.clean') : t('summary.problems', { count: problems })}</p>
      <MetricStrip report={report} active={filter.metric} onSelect={(metric) => onFilter({ ...filter, metric })} />
      <section data-tour="findings">
        <h2>{t('section.findings')} <span className="figure">{number(findings.length)}</span></h2>
        <p className="note">{t('section.findings.note')}</p>
        {findings.length === 0 && <p className="empty">{t(report.findings.length === 0 ? 'empty.findings' : 'empty.filtered')}</p>}
        <ul className="findings">
          {shown.map((finding) => (
            <li key={finding.id}>
              <button type="button" aria-current={selection?.kind === 'finding' && selection.id === finding.id ? 'true' : undefined} onClick={() => onSelect({ kind: 'finding', id: finding.id })}>
                <span className={`severity ${finding.severity}`}>{t(`severity.${finding.severity}`)}</span>
                <span className="finding-title">{render(finding.title)}</span>
                <PathLabel path={finding.evidence[0].file} line={finding.evidence[0].line} />
              </button>
            </li>
          ))}
        </ul>
        {shown.length < Math.min(findings.length, 100) && <button type="button" className="link" onClick={() => setAll(true)}>{t('ui.showAll', { count: findings.length })}</button>}
        {shown.length === 100 && findings.length > 100 && <p className="note">{t('ui.listLimit', { count: 100 })}</p>}
      </section>
      <section>
        <h2>{t('section.riskiest')}</h2>
        <p className="note">{t('term.risk.text')}</p>
        {risky.length === 0 ? <p className="empty">{t(report.modules.length === 0 ? 'empty.modules' : 'empty.filtered')}</p> : (
          <table className="rows">
            <thead><tr><th scope="col">{t('column.file')}</th><th scope="col" className="n">{t('column.fanIn')}</th><th scope="col" className="n">{t('column.score')}</th></tr></thead>
            <tbody>
              {risky.map((module) => (
                <tr key={module.path}>
                  <td><button type="button" className="path-button" onClick={() => onFile(module.path)}><PathLabel path={module.path} /></button></td>
                  <td className="n">{number(module.fanIn)}</td><td className="n strong">{number(module.risk.score)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <details className="more">
      <summary>{t('section.details')}</summary>
      <LayerMatrix report={report} />
      <DnaTable title={t('section.entryPoints')} items={report.dna.entryPoints} onFile={onFile} />
      <DnaTable title={t('section.runtimes')} items={report.dna.runtimes} onFile={onFile} />
      <DnaTable title={t('section.configs')} items={report.dna.configs} onFile={onFile} />
      {report.coverage.skipped.length > 0 && (
        <section>
          <h2>{t('section.skipped')}</h2>
          <table className="rows"><tbody>{report.coverage.skipped.slice(0, 30).map((item) => <tr key={item.path + item.reason}><td><PathLabel path={item.path} /></td><td>{t(`skip.${item.reason}`)}</td></tr>)}</tbody></table>
        </section>
      )}
      </details>
    </>
  );
}
