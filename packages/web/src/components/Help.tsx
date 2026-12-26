import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n';
import { VIEWS } from '../navigation';

const TERMS = ['finding', 'evidence', 'import', 'risk', 'cycle', 'layer', 'drift'] as const;

export function Help({ onClose, onTour }: { onClose: () => void; onTour?: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="dialog help" aria-labelledby="help-title" onClose={onClose}>
      <h2 id="help-title">{t('help.title')}</h2>
      {/* The tour points at parts of a report, so it needs an open project. */}
      {onTour && <button type="button" className="primary" autoFocus onClick={onTour}>{t('help.startTour')}</button>}
      <h3>{t('help.where')}</h3>
      <ul className="help-views">
        {VIEWS.map((view) => (
          <li key={view}><a href={`#${view}`} onClick={() => dialog.current?.close()}>{t(`nav.${view}`)}</a><p>{t(`intro.${view}`)}</p></li>
        ))}
      </ul>
      <h3>{t('help.terms')}</h3>
      <dl>
        {TERMS.map((term) => <div key={term}><dt>{t(`term.${term}`)}</dt><dd>{t(`term.${term}.text`)}</dd></div>)}
      </dl>
      <div className="dialog-actions"><button type="button" onClick={() => dialog.current?.close()}>{t('ui.close')}</button></div>
    </dialog>
  );
}
