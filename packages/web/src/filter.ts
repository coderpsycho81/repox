import type { Finding, Layer, Report } from '@repox/core';
import { isCritical, isRisk } from '@repox/report';

export type Metric = 'dependencies' | 'connected' | 'risks' | 'critical';

export interface Filter {
  query: string;
  layer: Layer | null;
  severity: 'high' | 'medium' | null;
  metric: Metric | null;
}

export const NO_FILTER: Filter = { query: '', layer: null, severity: null, metric: null };
export const isFiltering = (filter: Filter): boolean => filter.query !== '' || filter.layer !== null || filter.severity !== null || filter.metric !== null;

/** Files that support a metric, which is what clicking the metric filters to. */
function metricFiles(report: Report, metric: Metric): Set<string> {
  switch (metric) {
    case 'dependencies': return new Set(report.dependencies.direct.flatMap((dep) => dep.evidence.map((item) => item.file)));
    case 'connected': return new Set(report.modules.filter((module) => module.fanIn + module.fanOut > 0).map((module) => module.path));
    case 'risks': return new Set(report.findings.filter(isRisk).flatMap((finding) => finding.evidence.map((item) => item.file)));
    case 'critical': return new Set(report.modules.filter(isCritical).map((module) => module.path));
  }
}

/** One set of visible files drives the tree, the findings and the tables, so they cannot disagree. */
export function visibleFiles(report: Report, filter: Filter): Set<string> {
  const query = filter.query.trim().toLowerCase();
  const inMetric = filter.metric ? metricFiles(report, filter.metric) : null;
  const inLayer = filter.layer ? new Set(report.modules.filter((module) => module.layer === filter.layer).map((module) => module.path)) : null;
  const inSeverity = filter.severity
    ? new Set(report.findings.filter((finding) => finding.severity === filter.severity).flatMap((finding) => finding.evidence.map((item) => item.file)))
    : null;
  return new Set(report.files.filter((path) =>
    (!query || path.toLowerCase().includes(query)) && (!inMetric || inMetric.has(path)) && (!inLayer || inLayer.has(path)) && (!inSeverity || inSeverity.has(path))));
}

export function visibleFindings(report: Report, filter: Filter, files: Set<string>): Finding[] {
  if (!isFiltering(filter)) return report.findings;
  return report.findings.filter((finding) =>
    (!filter.severity || finding.severity === filter.severity) && (filter.metric !== 'risks' || isRisk(finding)) && finding.evidence.some((item) => files.has(item.file)));
}

export interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[] | null;
}

export function buildTree(paths: Iterable<string>): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [] };
  const folders = new Map<string, TreeNode>([['', root]]);
  for (const path of paths) {
    let parent = root;
    const parts = path.split('/');
    parts.forEach((name, i) => {
      const here = parts.slice(0, i + 1).join('/');
      if (i === parts.length - 1) {
        parent.children!.push({ name, path: here, children: null });
        return;
      }
      let folder = folders.get(here);
      if (!folder) {
        folder = { name, path: here, children: [] };
        folders.set(here, folder);
        parent.children!.push(folder);
      }
      parent = folder;
    });
  }
  for (const folder of folders.values()) {
    folder.children!.sort((a, b) => Number(b.children !== null) - Number(a.children !== null) || (a.name < b.name ? -1 : 1));
  }
  return root.children!;
}
