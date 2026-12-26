import type { Report } from '@repox/core';
import { summarise } from '@repox/report';
import type { Metric } from '../filter';
import { useI18n } from '../i18n';

const METRICS: Metric[] = ['dependencies', 'connected', 'risks', 'critical'];

export function MetricStrip({ report, active, onSelect }: { report: Report; active: Metric | null; onSelect: (metric: Metric | null) => void }) {
  const { t, number } = useI18n();
  const values = summarise(report);
  return (
    <div className="metrics" data-tour="summary">
      {METRICS.map((metric) => (
        <button type="button" key={metric} aria-pressed={active === metric} onClick={() => onSelect(active === metric ? null : metric)}>
          <span className="metric-value">{number(values[metric])}</span>
          <span className="metric-label">{t(`metric.${metric}`)}</span>
        </button>
      ))}
    </div>
  );
}
