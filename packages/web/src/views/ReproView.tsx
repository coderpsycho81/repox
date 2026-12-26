import { useState } from 'react';
import type { Report } from '@repox/core';
import type { Selection } from '../components/EvidenceDrawer';
import { PathLabel } from '../components/PathLabel';
import { useI18n } from '../i18n';

function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = () => navigator.clipboard.writeText(text).then(() => setState('copied'), () => setState('failed')).then(() => setTimeout(() => setState('idle'), 1600));
  return <button type="button" className="copy" aria-label={state === 'idle' ? label : undefined} onClick={() => void copy()}><span aria-live="polite">{t(state === 'copied' ? 'ui.copied' : state === 'failed' ? 'ui.copyFailed' : 'ui.copy')}</span></button>;
}

export function ReproView({ report, onSelect }: { report: Report; onSelect: (selection: Selection) => void }) {
  const { t, render } = useI18n();
  const { steps, environment, failurePatterns } = report.reproduction;
  const missing = environment.filter((env) => !env.documented);
  const source = (file: string, line?: number) => <button type="button" className="path-button" onClick={() => onSelect({ kind: 'file', path: file })}><PathLabel path={file} line={line} /></button>;
  return (
    <>
      <h1>{t('nav.reproduction')}</h1>
      <p className="lead">{t('intro.reproduction')}</p>
      {steps.length === 0 && <p className="empty">{t('empty.steps')}</p>}
      <ol className="steps">
        {steps.map((step) => (
          <li key={step.id}>
            <h2>{render(step.title)}</h2>
            {step.command && <div className="command"><code>{step.command}</code><CopyButton text={step.command} label={t('ui.copyCommand', { command: step.command })} /></div>}
            <p className="note">
              {step.cwd !== '.' && <><code>{step.cwd}</code> · </>}
              {step.effects.map((effect) => t(`effect.${effect}`)).join(', ')}
            </p>
            {source(step.evidence[0].file, step.evidence[0].line)}
          </li>
        ))}
      </ol>
      <section>
        <h2>{t('section.environment')}</h2>
        {environment.length === 0 ? <p className="empty">{t('empty.environment')}</p> : (
          <table className="rows">
            <thead><tr><th scope="col">{t('column.variable')}</th><th scope="col">{t('column.status')}</th><th scope="col">{t('column.evidence')}</th></tr></thead>
            <tbody>{environment.map((env) => <tr key={env.name}><td><code>{env.name}</code></td><td className={env.documented ? undefined : 'severity medium'}>{t(env.documented ? 'env.documented' : 'env.undocumented')}</td><td>{source(env.evidence[0].file, env.evidence[0].line)}</td></tr>)}</tbody>
          </table>
        )}
        {missing.length > 0 && <div className="command"><code>{missing.map((env) => `${env.name}=`).join('\n')}</code><CopyButton text={missing.map((env) => `${env.name}=`).join('\n')} label={t('ui.copyEnv')} /></div>}
      </section>
      {failurePatterns.length > 0 && (
        <section>
          <h2>{t('section.failures')}</h2>
          {failurePatterns.map((pattern) => (
            <div key={pattern.id} className="failure"><h3>{render(pattern.title)}</h3><p>{render(pattern.remedy)}</p>{source(pattern.evidence[0].file, pattern.evidence[0].line)}</div>
          ))}
        </section>
      )}
    </>
  );
}
