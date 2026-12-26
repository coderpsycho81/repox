import { useCallback, useEffect, useMemo, useState } from 'react';
import { createTranslator, isLocale, matchLocale, type Locale } from '@repox/i18n';
import { api, subscribe, type ProjectInfo, type Scope } from './api';
import { Credit } from './components/Credit';
import { EvidenceDrawer, type Selection } from './components/EvidenceDrawer';
import { FileTree } from './components/FileTree';
import { Help } from './components/Help';
import { TopBar } from './components/TopBar';
import { Tour } from './components/Tour';
import { NO_FILTER, visibleFiles, visibleFindings } from './filter';
import { useResource, useStored } from './hooks';
import { I18nContext } from './i18n';
import { viewFromHash, VIEWS } from './navigation';
import { DiffView } from './views/DiffView';
import { GraphView } from './views/GraphView';
import { Overview } from './views/Overview';
import { ReproView } from './views/ReproView';
import { Welcome } from './views/Welcome';

type Theme = 'light' | 'dark';

const isTheme = (value: string | null): value is Theme => value === 'light' || value === 'dark';
const isSeen = (value: string | null): value is 'yes' | 'no' => value === 'yes';

export function App() {
  const [locale, setLocale] = useStored<Locale>('repox.locale', matchLocale(navigator.languages), isLocale);
  const [theme, setTheme] = useStored<Theme>('repox.theme', 'light', isTheme);
  const [view, setView] = useState(viewFromHash);
  const [scope, setScope] = useState<Scope>({ project: '', redact: 'secrets' });
  const [version, setVersion] = useState(0);
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null);
  const [live, setLive] = useState(true);
  const [seen, setSeen] = useStored<'yes' | 'no'>('repox.tour', 'no', isSeen);
  const [help, setHelp] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [filter, setFilter] = useState(NO_FILTER);
  const [selection, setSelection] = useState<Selection>(null);
  const translator = useMemo(() => createTranslator(locale), [locale]);
  const { t, render } = translator;

  const served = useResource('projects', (signal) => api.projects(signal));
  const loaded = useResource(scope.project === '' ? null : `${scope.project}:${scope.redact}:${version}`, (signal) => api.report(scope, signal));
  // While switching to hidden names, the previous report must not stay on screen.
  const report = scope.project !== '' && loaded.data?.redaction === scope.redact ? loaded.data : null;

  useEffect(() => {
    if (served.state !== 'ready') return;
    setProjects(served.data);
    setScope((value) => ({ ...value, project: served.data[0]?.id ?? '' }));
  }, [served]);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset['theme'] = theme;
  }, [locale, theme]);
  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => subscribe((project) => { if (project === scope.project) setVersion((value) => value + 1); }, setLive), [scope.project]);

  const changeScope = useCallback((next: Scope) => {
    // Paths differ between projects and between redaction modes.
    setSelection(null);
    setFilter(NO_FILTER);
    setScope(next);
  }, []);
  const onAdded = (project: ProjectInfo) => {
    setProjects((list) => [...(list ?? []).filter(({ id }) => id !== project.id), project]);
    changeScope({ ...scope, project: project.id });
  };
  const onRemoved = (id: string) => {
    const rest = (projects ?? []).filter((project) => project.id !== id);
    setProjects(rest);
    changeScope({ ...scope, project: rest[0]?.id ?? '' });
  };
  const empty = projects?.length === 0;
  const failure = served.state === 'failed' ? served.error : scope.project !== '' && loaded.state === 'failed' ? loaded.error : null;
  const files = useMemo(() => (report ? visibleFiles(report, filter) : new Set<string>()), [report, filter]);
  const findings = useMemo(() => (report ? visibleFindings(report, filter, files) : []), [report, filter, files]);
  const selectedPath = selection?.kind === 'file' ? selection.path : null;

  return (
    <I18nContext value={translator}>
      <div className="app">
        <TopBar projects={projects ?? []} scope={scope} onScope={changeScope} onLocale={setLocale} theme={theme} onTheme={setTheme} live={live} onHelp={() => setHelp(true)} onAdded={onAdded} onRemoved={onRemoved} />
        {empty && <Welcome onAdded={onAdded} />}
        {!report && !empty && !failure && <p className="splash" role="status">{t('ui.analysing')}</p>}
        {failure && <p className="splash" role="alert">{render(failure)}</p>}
        {report && (
          <>
            <nav className="views" aria-label={t('ui.views')}>
              {VIEWS.map((id) => <a key={id} href={`#${id}`} data-tour={`tab-${id}`} aria-current={view === id ? 'page' : undefined}>{t(`nav.${id}`)}</a>)}
            </nav>
            <div className="workspace">
              <button type="button" className="files-toggle" data-tour="files" aria-expanded={showFiles} onClick={() => setShowFiles(!showFiles)}>{t(showFiles ? 'ui.hideFiles' : 'ui.showFiles')}</button>
              <FileTree open={showFiles} report={report} filter={filter} onFilter={setFilter} files={files} selected={selectedPath} onSelect={(path) => { setShowFiles(false); setSelection({ kind: 'file', path }); }} />
              <main>
                {view === 'overview' && <Overview report={report} filter={filter} onFilter={setFilter} files={files} findings={findings} selection={selection} onSelect={setSelection} />}
                {view === 'graph' && <GraphView report={report} scope={scope} files={files} selected={selectedPath} onSelect={setSelection} />}
                {view === 'diff' && <DiffView key={scope.project} report={report} scope={scope} onSelect={setSelection} />}
                {view === 'reproduction' && <ReproView report={report} onSelect={setSelection} />}
              </main>
              <EvidenceDrawer report={report} scope={scope} selection={selection} onSelect={setSelection} />
            </div>
            {seen === 'no' && !help && <Tour onView={(next) => { setSelection(null); location.hash = next; }} onClose={() => setSeen('yes')} />}
          </>
        )}
        <Credit />
        {help && <Help onClose={() => setHelp(false)} {...(report && { onTour: () => { setHelp(false); setSeen('no'); } })} />}
      </div>
    </I18nContext>
  );
}
