import type { ProjectInfo } from '../api';
import { AddForm } from '../components/AddForm';
import { useI18n } from '../i18n';

export function Welcome({ onAdded }: { onAdded: (project: ProjectInfo) => void }) {
  const { t } = useI18n();
  return (
    <main className="welcome">
      <h1>{t('welcome.title')}</h1>
      <p className="summary">{t('welcome.text')}</p>
      <AddForm onAdded={onAdded} />
      <p className="note">{t('welcome.folder')} <code>repox serve C:\project</code></p>
    </main>
  );
}
