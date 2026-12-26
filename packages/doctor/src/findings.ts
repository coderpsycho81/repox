import { compare, sha256, type EvidenceList, type Finding, type FindingCategory, type Severity } from '@repox/core';
import type { MessageRef } from '@repox/i18n';

export const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

export function finding(ruleId: string, category: FindingCategory, severity: Severity, title: MessageRef, evidence: EvidenceList): Finding {
  // Lines are left out so an unrelated edit above the finding does not change its identity.
  const id = sha256(JSON.stringify([ruleId, title.key, title.params ?? {}, evidence[0].file])).slice(0, 12);
  return { id, ruleId, category, severity, title, evidence };
}

export function sortFindings(findings: Finding[]): Finding[] {
  const unique = new Map(findings.map((item) => [item.id, item]));
  return [...unique.values()].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || compare(a.ruleId, b.ruleId) || compare(a.evidence[0].file, b.evidence[0].file) || (a.evidence[0].line ?? 0) - (b.evidence[0].line ?? 0) || compare(a.id, b.id),
  );
}

export const meetsThreshold = (findings: Finding[], threshold: Severity): boolean =>
  findings.some((item) => SEVERITY_ORDER[item.severity] <= SEVERITY_ORDER[threshold]);

export function group<T>(items: Iterable<T>, key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const list = map.get(name);
    if (list) list.push(item);
    else map.set(name, [item]);
  }
  return map;
}
