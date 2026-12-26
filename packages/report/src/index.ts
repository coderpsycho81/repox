import type { Report } from '@repox/core';
import type { Locale } from '@repox/i18n';
import { toHtml } from './html.js';
import { toJson } from './json.js';
import { toMarkdown } from './markdown.js';

export const EXPORT_FORMATS = ['json', 'markdown', 'html'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportedReport {
  body: string;
  contentType: string;
  extension: string;
}

export function exportReport(report: Report, format: ExportFormat, locale: Locale): ExportedReport {
  switch (format) {
    case 'json': return { body: toJson(report, locale), contentType: 'application/json; charset=utf-8', extension: 'json' };
    case 'markdown': return { body: toMarkdown(report, locale), contentType: 'text/markdown; charset=utf-8', extension: 'md' };
    case 'html': return { body: toHtml(report, locale), contentType: 'text/html; charset=utf-8', extension: 'html' };
  }
}

export { toHtml, toJson, toMarkdown };
export * from './summary.js';
