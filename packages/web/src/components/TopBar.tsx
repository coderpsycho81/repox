import { useState } from 'react';
import type { Locale, MessageRef } from '@repox/i18n';
import { api, type ProjectInfo, type Scope } from '../api';
import { IS_DEMO } from '../demo';
import { errorRef } from '../hooks';
import { useI18n } from '../i18n';
import { AddProject } from './AddProject';
import { Menu } from './Menu';
import { RemoveProject } from './RemoveProject';

const FORMATS = [['json', 'JSON'], ['markdown', 'Markdown'], ['html', 'HTML']] as const;

const INSTALL: Record<Locale, string> = {
  en: 'https://github.com/coderpsycho81/repox#getting-started',
  tr: 'https://github.com/coderpsycho81/repox/blob/main/README.tr.md#başlarken',
};

interface Props {
  projects: ProjectInfo[];
  scope: Scope;
  onScope: (scope: Scope) => void;
  onLocale: (locale: Locale) => void;
  theme: 'light' | 'dark';
  onTheme: (theme: 'light' | 'dark') => void;
  live: boolean;
  onAdded: (project: ProjectInfo) => void;
  onRemoved: (id: string) => void;
  onHelp: () => void;
}

export function TopBar({ projects, scope, onScope, onLocale, theme, onTheme, live, onAdded, onRemoved, onHelp }: Props) {
  const { t, render, locale } = useI18n();
  const [error, setError] = useState<MessageRef | null>(null);
  const download = (format: (typeof FORMATS)[number][0]) => {
    setError(null);
    api.download(scope, format, locale).catch((reason: unknown) => setError(errorRef(reason)));
  };
  const redacted = scope.redact === 'paths';
  const nameOf = (project: ProjectInfo) => (redacted ? `${t('ui.project')} ${projects.indexOf(project) + 1}` : project.name);
  const current = projects.find((project) => project.id === scope.project);

  return (
    <header className="topbar">
      <strong className="brand">REPOX</strong>
      {current && <div className="project" data-tour="project">
        <label className="repo">
          <span className="sr-only">{t('ui.project')}</span>
          <select value={scope.project} onChange={(event) => onScope({ ...scope, project: event.target.value })}>
            {projects.map((project) => <option key={project.id} value={project.id}>{nameOf(project)}</option>)}
          </select>
        </label>
        {IS_DEMO ? <a className="button-link try" href={INSTALL[locale]} target="_blank" rel="noopener noreferrer">{t('demo.install')}</a> : (
          <>
            <AddProject onAdded={onAdded} />
            <RemoveProject project={current} name={nameOf(current)} onRemoved={onRemoved} />
          </>
        )}
      </div>}
      {!live && <span className="topbar-error" role="status">{t('ui.disconnected')}</span>}
      {error && <span className="topbar-error" role="alert">{render(error)}</span>}
      <div className="topbar-actions">
        <button type="button" data-tour="help" onClick={onHelp}>{t('help.title')}</button>
        {current && <Menu label={t('ui.export')}>
          {FORMATS.map(([format, label]) => <button type="button" key={format} onClick={() => download(format)}>{label}</button>)}
        </Menu>}
        <Menu label={t('ui.settings')}>
          <button type="button" onClick={() => onTheme(theme === 'dark' ? 'light' : 'dark')}>{t(theme === 'dark' ? 'ui.themeLight' : 'ui.themeDark')}</button>
          <button type="button" onClick={() => onScope({ ...scope, redact: redacted ? 'secrets' : 'paths' })}>{t(redacted ? 'ui.showNames' : 'ui.hideNames')}</button>
        </Menu>
        <div className="segmented" role="group" aria-label={t('ui.language')}>
          {(['tr', 'en'] as const).map((code) => (
            <button type="button" key={code} lang={code} aria-pressed={locale === code} aria-label={code === 'tr' ? 'Türkçe' : 'English'} onClick={() => onLocale(code)}>{code === 'tr' ? 'TR' : 'EN'}</button>
          ))}
        </div>
      </div>
    </header>
  );
}
