/** The folder part gives way first; the file name stays readable at any width. */
export function PathLabel({ path, line }: { path: string; line?: number | undefined }) {
  const cut = path.lastIndexOf('/') + 1;
  return (
    <span className="path" title={line ? `${path}:${line}` : path}>
      {cut > 0 && <span className="path-dir">{path.slice(0, cut)}</span>}
      <span className="path-name">{path.slice(cut)}{line ? `:${line}` : ''}</span>
    </span>
  );
}
