import { useMemo, useState } from 'react';
import type { Layer, Report } from '@repox/core';
import { buildTree, isFiltering, NO_FILTER, type Filter, type TreeNode } from '../filter';
import { useI18n } from '../i18n';

/** Enough for any folder a person reads through; narrower filters reach the rest. */
const MAX_ROWS = 600;

interface Props {
  /** Narrow screens keep the list closed until asked for. */
  open: boolean;
  report: Report;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  files: Set<string>;
  selected: string | null;
  onSelect: (path: string) => void;
}

export function FileTree({ open: shown, report, filter, onFilter, files, selected, onSelect }: Props) {
  const { t } = useI18n();
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const tree = useMemo(() => buildTree(files), [files]);
  const flagged = useMemo(() => {
    const map = new Map<string, 'high' | 'medium'>();
    for (const finding of report.findings) {
      if (finding.severity !== 'high' && finding.severity !== 'medium') continue;
      const { file } = finding.evidence[0];
      if (map.get(file) !== 'high') map.set(file, finding.severity);
    }
    return map;
  }, [report]);
  const filtering = isFiltering(filter);
  const layers = report.dna.layers.map((summary) => summary.layer);

  const rows: { node: TreeNode; depth: number; open: boolean }[] = [];
  const collect = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      if (rows.length >= MAX_ROWS) return;
      // Open by default while filtering, and at the top level otherwise.
      const open = node.children !== null && (filtering || depth < 1) !== toggled.has(node.path);
      rows.push({ node, depth, open });
      if (open) collect(node.children!, depth + 1);
    }
  };
  collect(tree, 0);
  const toggle = (path: string) => setToggled((previous) => {
    const next = new Set(previous);
    if (!next.delete(path)) next.add(path);
    return next;
  });

  return (
    <nav className="sidebar" data-open={shown} data-tour="files" aria-label={t('ui.files')}>
      <div className="filters">
        <input type="search" value={filter.query} placeholder={t('ui.search')} aria-label={t('ui.search')} onChange={(event) => onFilter({ ...filter, query: event.target.value })} />
        <details className="filter-more">
        <summary>{t('ui.filter')}</summary>
        <div className="filter-row">
          <select aria-label={t('column.layer')} value={filter.layer ?? ''} onChange={(event) => onFilter({ ...filter, layer: (event.target.value || null) as Layer | null })}>
            <option value="">{t('ui.allLayers')}</option>
            {layers.map((layer) => <option key={layer} value={layer}>{t(`layer.${layer}`)}</option>)}
          </select>
          <select aria-label={t('column.severity')} value={filter.severity ?? ''} onChange={(event) => onFilter({ ...filter, severity: (event.target.value || null) as Filter['severity'] })}>
            <option value="">{t('ui.allSeverities')}</option>
            <option value="high">{t('severity.high')}</option>
            <option value="medium">{t('severity.medium')}</option>
          </select>
        </div>
        </details>
        <p className="filter-status" aria-live="polite">
          {t('ui.fileCount', { count: files.size })}
          {filtering && <button type="button" className="link" onClick={() => onFilter(NO_FILTER)}>{t('ui.clearFilters')}</button>}
        </p>
      </div>
      {rows.length === 0 && <p className="empty">{t('empty.files')}</p>}
      <ul className="tree">
        {rows.map(({ node, depth, open }) => (
            <li key={node.path}>
              <button
                type="button"
                className="tree-row"
                style={{ paddingInlineStart: `${depth * 14 + 10}px` }}
                title={node.path}
                aria-expanded={node.children ? open : undefined}
                aria-current={node.path === selected ? 'true' : undefined}
                onClick={() => (node.children ? toggle(node.path) : onSelect(node.path))}
              >
                <span className="tree-mark" aria-hidden="true">{node.children ? (open ? '−' : '+') : ''}</span>
                <span className="tree-name">{node.name}{node.children ? '/' : ''}</span>
                {flagged.has(node.path) && <span className={`flag ${flagged.get(node.path)}`}><span className="sr-only">{t(`severity.${flagged.get(node.path)!}`)}</span></span>}
              </button>
            </li>
        ))}
      </ul>
      {rows.length >= MAX_ROWS && <p className="empty">{t('ui.treeLimit', { count: MAX_ROWS })}</p>}
    </nav>
  );
}
