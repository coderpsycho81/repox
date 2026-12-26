import { useRef } from 'react';
import type { ProjectInfo } from '../api';
import { useI18n } from '../i18n';
import { AddForm } from './AddForm';

export function AddProject({ onAdded }: { onAdded: (project: ProjectInfo) => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="add-project" onClick={() => dialog.current?.showModal()}>{t('ui.addProject')}</button>
      <dialog ref={dialog} className="dialog" aria-labelledby="add-project-title">
        <h2 id="add-project-title">{t('ui.addProject')}</h2>
        <AddForm onClose={() => dialog.current?.close()} onAdded={(project) => { dialog.current?.close(); onAdded(project); }} />
      </dialog>
    </>
  );
}
