import { watch } from 'node:fs';

const NOISE = /(^|\/)(\.git|node_modules|dist|build|coverage|target|\.next|\.venv|__pycache__|\.cache)(\/|$)/;

/**
 * Reports changed paths after the tree has been quiet for `delay` milliseconds.
 * A save in most editors produces several events; an install produces thousands.
 */
export function watchProject(root: string, onChange: (paths: string[]) => void, onError: (error: Error) => void, delay = 250): () => void {
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  const watcher = watch(root, { recursive: true }, (_event, name) => {
    const path = name?.toString().replace(/\\/g, '/');
    if (!path || NOISE.test(path)) return;
    pending.add(path);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const paths = [...pending].sort();
      pending.clear();
      onChange(paths);
    }, delay);
  });
  watcher.on('error', onError);
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
