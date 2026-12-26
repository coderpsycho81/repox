export const VIEWS = ['overview', 'graph', 'diff', 'reproduction'] as const;
export type View = (typeof VIEWS)[number];

export const viewFromHash = (): View => VIEWS.find((view) => location.hash === `#${view}`) ?? 'overview';
