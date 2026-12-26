// Builds the static demo into demo-dist: the web page plus recorded answers for the sample project.
// Run `npm run build:demo`, which compiles the packages first.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../packages/server/dist/index.js';

const repository = fileURLToPath(new URL('..', import.meta.url));
const out = join(repository, 'demo-dist');
const folder = mkdtempSync(join(tmpdir(), 'repox-demo-'));
const project = join(folder, 'storefront');

const git = (day, ...args) => {
  // Fixed dates and authors keep commit names equal between builds.
  const date = `2026-01-${day}T12:00:00Z`;
  execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd: project,
    env: { ...process.env, GIT_AUTHOR_NAME: 'REPOX', GIT_AUTHOR_EMAIL: 'demo@example.invalid', GIT_COMMITTER_NAME: 'REPOX', GIT_COMMITTER_EMAIL: 'demo@example.invalid', GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
};

/** Two versions of the sample, so that the comparison has something to show. */
function createProject() {
  cpSync(join(repository, 'test/fixtures/storefront'), project, { recursive: true });
  const added = join(project, 'scripts/pricing/report.py');
  const moved = [join(project, 'src/ui/OrderList.tsx'), join(project, 'src/OrderList.tsx')];
  renameSync(added, join(folder, 'report.py'));
  renameSync(moved[0], moved[1]);
  git('05', 'init', '-q', '-b', 'main');
  git('05', 'add', '-A');
  git('05', 'commit', '-qm', 'First release');
  git('05', 'tag', 'v1.0.0');
  renameSync(join(folder, 'report.py'), added);
  cpSync(moved[1], moved[0]);
  rmSync(moved[1]);
  git('19', 'add', '-A');
  git('19', 'commit', '-qm', 'Move the order list, add a price report');
}

async function record(origin) {
  const answers = {};
  const ask = async (path, query = {}) => {
    const search = new URLSearchParams(query);
    search.sort();
    const response = await fetch(`${origin}/api/v1/${path}?${search}`);
    const body = await response.text();
    answers[`${path}?${search}`] = { status: response.status, type: response.headers.get('content-type'), file: response.headers.get('content-disposition') ?? undefined, body };
    return response.ok ? body : null;
  };

  await ask('projects');
  for (const redact of ['secrets', 'paths']) {
    const scope = { project: '0', redact };
    const report = JSON.parse(await ask('report', scope));
    for (const module of report.modules) {
      for (const target of [module.path, ...module.exports.map(({ name }) => `${module.path}#${name}`)]) await ask('impact', { ...scope, target });
    }
    for (const format of ['json', 'markdown', 'html']) {
      for (const lang of ['en', 'tr']) await ask('export', { ...scope, format, lang });
    }
    if (redact === 'paths') continue; // The page asks for neither source nor revisions while names are hidden.
    for (const path of report.files) {
      const lines = readFileSync(join(project, path), 'utf8').split('\n').length;
      for (let line = 1; line <= lines; line++) if ((await ask('source', { ...scope, path, line: String(line) })) === null) break;
    }
    const names = ['worktree', ...JSON.parse(await ask('revisions', scope)).map(({ name }) => name)];
    for (const base of names) for (const head of names) await ask('diff', { ...scope, base, head });
  }
  return answers;
}

try {
  createProject();
  const server = await serve({ roots: [project], webRoot: out, watch: false });
  const answers = await record(server.origin).finally(() => server.close());
  const text = JSON.stringify(answers);
  if (text.includes('repox-demo-')) throw new Error('The recording contains a path of this computer.');

  execFileSync(process.execPath, [join(repository, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: join(repository, 'packages/web'), env: { ...process.env, VITE_DEMO: '1' }, stdio: 'inherit' });
  writeFileSync(join(out, 'demo.json'), text);
  cpSync(join(repository, 'docs/images/overview.en.png'), join(out, 'preview.png'));

  // Link previews need absolute addresses. Vercel provides the domain during the build.
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const page = join(out, 'index.html');
  const image = domain ? `<meta property="og:url" content="https://${domain}/" />\n    <meta property="og:image" content="https://${domain}/preview.png" />\n    <meta name="twitter:card" content="summary_large_image" />` : '';
  writeFileSync(page, readFileSync(page, 'utf8').replace('</title>', `</title>
    <meta name="description" content="Understand a codebase, see what a change can break, and get it running again." />
    <meta property="og:title" content="REPOX" />
    <meta property="og:description" content="Understand a codebase, see what a change can break, and get it running again." />
    ${image}`));
  console.log(`demo-dist: ${Object.keys(answers).length} answers, ${Math.round(text.length / 1024)} KB`);
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
