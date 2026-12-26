import { useId, useState, type FormEvent } from 'react';
import type { MessageRef } from '@repox/i18n';
import { api, type ProjectInfo } from '../api';
import { errorRef } from '../hooks';
import { useI18n } from '../i18n';

interface Props {
  onAdded: (project: ProjectInfo) => void;
  /** Shows a second button when the form is in a dialog. */
  onClose?: () => void;
}

export function AddForm({ onAdded, onClose }: Props) {
  const { t, render } = useI18n();
  const id = useId();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageRef | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await api.add(address);
      setAddress('');
      onAdded(project);
    } catch (reason) {
      setError(errorRef(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="add-form" onSubmit={(event) => void submit(event)}>
      <label htmlFor={id}>{t('ui.address')}</label>
      <input id={id} type="text" inputMode="url" autoComplete="off" spellCheck={false} required autoFocus placeholder="https://github.com/…" value={address} readOnly={busy} aria-describedby={`${id}-note`} onChange={(event) => { setAddress(event.target.value); setError(null); }} />
      <p id={`${id}-note`} className="note">{t('ui.addressNote')}</p>
      <p role="status">{busy && t('ui.downloading')}</p>
      {error && <p role="alert" className="dialog-error">{render(error)}</p>}
      <div className="dialog-actions">
        {onClose && <button type="button" onClick={onClose}>{t(busy ? 'ui.close' : 'ui.cancel')}</button>}
        <button type="submit" className="primary" disabled={busy}>{t('ui.add')}</button>
      </div>
    </form>
  );
}
