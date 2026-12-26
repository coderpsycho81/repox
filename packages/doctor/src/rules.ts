import { readFileSync } from 'node:fs';
import { globToRegExp, type EvidenceList, type Finding, type ModuleEdge, type Severity } from '@repox/core';
import { msg } from '@repox/i18n';
import { parse as parseYaml } from 'yaml';
import { finding, group } from './findings.js';
import { isObject, stringAt } from './manifests.js';

export interface BoundaryRule {
  id: string;
  severity: Severity;
  from: string[];
  disallow: string[];
  allow: string[];
  includeTypes: boolean;
  reason: { en: string; tr: string };
}

export class RulePackError extends Error {}

const SEVERITIES = new Set(['high', 'medium', 'low', 'info']);

/** Rule packs are data: globs and text, no code and no remote includes. */
export function parseRulePack(text: string, label: string): BoundaryRule[] {
  let data: unknown;
  try {
    // JSON is a subset of YAML 1.2, so one parser covers both formats.
    data = parseYaml(text, { maxAliasCount: 20 });
  } catch (error) {
    throw new RulePackError(`${label}: ${(error as Error).message.split('\n')[0]}`);
  }
  if (!isObject(data) || data['version'] !== 1 || !Array.isArray(data['rules'])) throw new RulePackError(`${label}: expected "version: 1" and a "rules" list`);
  return data['rules'].map((rule: unknown, index): BoundaryRule => {
    const where = `${label}: rules[${index}]`;
    const globs = (key: string): string[] => {
      const value = isObject(rule) ? [rule[key] ?? []].flat() : [];
      if (!value.every((item) => typeof item === 'string')) throw new RulePackError(`${where}.${key} must be a glob or a list of globs`);
      return value as string[];
    };
    const id = stringAt(rule, 'id');
    const severity = stringAt(rule, 'severity') ?? 'medium';
    if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new RulePackError(`${where}.id must be lower-case kebab-case`);
    if (!SEVERITIES.has(severity)) throw new RulePackError(`${where}.severity must be high, medium, low or info`);
    const from = globs('from');
    const disallow = globs('disallow');
    if (from.length === 0 || disallow.length === 0) throw new RulePackError(`${where} needs "from" and "disallow"`);
    const reason = isObject(rule) ? rule['reason'] : undefined;
    const en = typeof reason === 'string' ? reason : (stringAt(reason, 'en') ?? stringAt(reason, 'tr') ?? id);
    return { id, severity: severity as Severity, from, disallow, allow: globs('allow'), includeTypes: isObject(rule) && rule['includeTypes'] === true, reason: { en, tr: stringAt(reason, 'tr') ?? en } };
  });
}

export const loadRulePack = (path: string): BoundaryRule[] => {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new RulePackError(`${path}: cannot be read`);
  }
  return parseRulePack(text, path);
};

export function applyRules(rules: BoundaryRule[], edges: ModuleEdge[]): Finding[] {
  return rules.flatMap((rule) => {
    const matcher = (globs: string[]) => {
      const patterns = globs.map(globToRegExp);
      return (path: string) => patterns.some((pattern) => pattern.test(path));
    };
    const [from, disallow, allow] = [matcher(rule.from), matcher(rule.disallow), matcher(rule.allow)];
    const hits = edges.filter((edge) => (rule.includeTypes || edge.kind !== 'type') && from(edge.from) && disallow(edge.to) && !allow(edge.to));
    return [...group(hits, (edge) => edge.from)].map(([file, items]) =>
      finding(`pack/${rule.id}`, 'architecture', rule.severity, msg('finding.boundary', { rule: rule.id, module: file }), items.map((edge) => ({
        file: edge.from, line: edge.line, reason: msg('evidence.boundary', { target: edge.to, why: rule.reason.en, why_tr: rule.reason.tr }),
      })) as EvidenceList),
    );
  });
}
