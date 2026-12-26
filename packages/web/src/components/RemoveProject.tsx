import { useRef, useState } from 'react';
import type { MessageRef } from '@repox/i18n';
import { api, type ProjectInfo } from '../api';
import { errorRef } from '../hooks';
import { useI18n } from '../i18n';

/** `name` is what the project list shows, which is an alias while names are hidden. */
export function RemoveProject({ project, name, onRemoved }: { project: ProjectInfo; name: string; onRemoved: (id: string) => void }) {
  const { t, render } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<MessageRef | null>(null);
  const remove = async () => {
    try {
      await api.remove(project.id);
      dialog.current?.close();
      onRemoved(project.id);
    } catch (reason) {
      setError(errorRef(reason));
    }
  };
  return (
    <>
      <button type="button" className="add-project" onClick={() => { setError(null); dialog.current?.showModal(); }}>{t('ui.remove')}</button>
      <dialog ref={dialog} className="dialog" aria-labelledby="remove-project-title" aria-describedby="remove-project-text">
        <h2 id="remove-project-title">{t('ui.removeQuestion', { name })}</h2>
        <p id="remove-project-text">{t(project.downloaded ? 'ui.removeDownloaded' : 'ui.removeFolder')}</p>
        {error && <p role="alert" className="dialog-error">{render(error)}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={() => dialog.current?.close()}>{t('ui.cancel')}</button>
          <button type="button" className="primary" onClick={() => void remove()}>{t('ui.remove')}</button>
        </div>
      </dialog>
    </>
  );
}
