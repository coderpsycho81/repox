import { useI18n } from '../i18n';

const LINKS = [
  ['GitHub', 'https://github.com/coderpsycho81'],
  ['LinkedIn', 'https://www.linkedin.com/in/coderpsycho/'],
] as const;

export function Credit() {
  const { t } = useI18n();
  return (
    <footer className="credit">
      <span>{t('ui.credit')}</span>
      {LINKS.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noopener noreferrer">{label}</a>)}
    </footer>
  );
}
