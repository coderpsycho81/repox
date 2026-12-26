import { basename, dirname, type Layer } from '@repox/core';

const LAYER_FOLDERS: [Layer, RegExp][] = [
  ['test', /^(tests?|__tests__|spec|specs|e2e|fixtures|__mocks__)$/],
  ['ui', /^(ui|components?|pages|views|screens|widgets|web|frontend|client|hooks)$/],
  ['api', /^(api|server|routes?|routers?|controllers?|handlers|endpoints|graphql|middlewares?|backend)$/],
  ['data', /^(db|database|models?|repositor(y|ies)|store|stores|migrations|dal|persistence|entities)$/],
  ['cli', /^(cli|bin|commands?|scripts?)$/],
  ['domain', /^(core|domain|lib|services?|usecases|features|modules|utils?|shared|common|graph)$/],
];

/** Inferred from names only. The deepest matching folder wins: `api/components` is UI. */
export function layerOf(path: string): Layer {
  const name = basename(path);
  if (/(^|[._-])(test|spec)\.[a-z]+$|^test_.*\.py$|^conftest\.py$/.test(name)) return 'test';
  if (/\.config\.[cm]?[jt]s$|^(setup|conf|settings|config)\.(py|[jt]s)$/.test(name)) return 'config';
  const folders = dirname(path).split('/').map((folder) => folder.toLowerCase());
  if (folders.some((folder) => LAYER_FOLDERS[0]![1].test(folder))) return 'test';
  for (const folder of folders.reverse()) {
    const match = LAYER_FOLDERS.find(([, pattern]) => pattern.test(folder));
    if (match) return match[0];
  }
  return 'other';
}
