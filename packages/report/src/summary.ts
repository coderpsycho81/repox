import type { Finding, ModuleRecord, Report } from '@repox/core';

/** Modules at or above this score are listed as critical. */
export const CRITICAL_SCORE = 60;

export const isCritical = (module: ModuleRecord): boolean => module.layer !== 'test' && module.risk.score >= CRITICAL_SCORE;
export const isRisk = (finding: Finding): boolean => finding.severity === 'high' || finding.severity === 'medium';

export const byRisk = (modules: ModuleRecord[]): ModuleRecord[] => [...modules].filter((m) => m.layer !== 'test').sort((a, b) => b.risk.score - a.risk.score || (a.path < b.path ? -1 : 1));

export const summarise = (report: Report) => ({
  dependencies: new Set(report.dependencies.direct.map((dep) => `${dep.ecosystem}:${dep.name}`)).size,
  connected: report.modules.filter((module) => module.fanIn + module.fanOut > 0).length,
  risks: report.findings.filter(isRisk).length,
  critical: report.modules.filter(isCritical).length,
});
