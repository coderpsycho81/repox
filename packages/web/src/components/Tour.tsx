import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IS_DEMO } from '../demo';
import { useI18n } from '../i18n';
import type { View } from '../navigation';

/** `target` matches a `data-tour` attribute. The first visible match is used, so wide and narrow layouts can differ. */
const STEPS = [
  { id: 'welcome', target: null, view: 'overview' },
  { id: 'project', target: 'project', view: 'overview' },
  { id: 'files', target: 'files', view: 'overview' },
  { id: 'summary', target: 'summary', view: 'overview' },
  { id: 'findings', target: 'findings', view: 'overview' },
  { id: 'graph', target: 'tab-graph', view: 'graph' },
  { id: 'diff', target: 'tab-diff', view: 'diff' },
  { id: 'reproduction', target: 'tab-reproduction', view: 'reproduction' },
  { id: 'help', target: 'help', view: 'overview' },
] as const satisfies { id: string; target: string | null; view: View }[];

interface Box { top: number; left: number; width: number; height: number }

const MARGIN = 14;

function findTarget(name: string): Element | undefined {
  return [...document.querySelectorAll(`[data-tour="${name}"]`)].find((element) => element.getClientRects().length > 0);
}

/** Below, beside or above the target, whichever has room; otherwise at the bottom of the screen. */
function placeCard(box: Box | null, card: { width: number; height: number }): { top: number; left: number } {
  const [width, height] = [window.innerWidth, window.innerHeight];
  if (!box) return { top: Math.max(MARGIN, (height - card.height) / 2), left: Math.max(MARGIN, (width - card.width) / 2) };
  const left = Math.max(MARGIN, Math.min(box.left, width - card.width - MARGIN));
  const below = box.top + box.height + MARGIN;
  if (below + card.height + MARGIN <= height) return { top: below, left };
  const beside = box.left + box.width + MARGIN;
  if (beside + card.width + MARGIN <= width) return { top: Math.max(MARGIN, Math.min(box.top, height - card.height - MARGIN)), left: beside };
  const above = box.top - card.height - MARGIN;
  return { top: above >= MARGIN ? above : height - card.height - MARGIN, left };
}

export function Tour({ onView, onClose }: { onView: (view: View) => void; onClose: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [viewport, setViewport] = useState('');
  const [place, setPlace] = useState({ top: MARGIN, left: MARGIN });
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;

  // A modal dialog keeps focus inside the tour and the page behind it inert.
  // It opens in a layout effect because a closed dialog has no size to place the card by.
  useLayoutEffect(() => {
    dialog.current?.showModal();
    // showModal focuses the first button, which would make Enter skip the tour.
    primary.current?.focus();
  }, []);
  useEffect(() => {
    onView(step.view);
    const measure = () => {
      setViewport(`${window.innerWidth}x${window.innerHeight}`);
      const rect = step.target && findTarget(step.target)?.getBoundingClientRect();
      if (!rect) return setBox(null);
      const top = Math.max(4, rect.top - 6);
      const left = Math.max(4, rect.left - 6);
      setBox({ top, left, width: Math.min(rect.right + 6, window.innerWidth - 4) - left, height: Math.min(rect.bottom + 6, window.innerHeight - 4) - top });
    };
    // The view behind the tour needs a moment to render before it can be measured.
    const timer = setTimeout(() => {
      if (step.target) findTarget(step.target)?.scrollIntoView({ block: 'nearest' });
      measure();
    }, 60);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [index]);
  useLayoutEffect(() => {
    const element = card.current;
    if (element) setPlace(placeCard(box, { width: element.offsetWidth, height: element.offsetHeight }));
  }, [box, viewport, index, t]);

  return (
    <dialog ref={dialog} className="tour" aria-labelledby="tour-title" aria-describedby="tour-text" onClose={onClose}>
      {box ? <div className="tour-light" style={box} /> : <div className="tour-shade" />}
      <div className="tour-card" ref={card} style={place}>
        <h2 id="tour-title">{t(`tour.${step.id}`)}</h2>
        <p id="tour-text" aria-live="polite">{t(IS_DEMO && step.id === 'project' ? 'demo.project' : `tour.${step.id}.text`)}</p>
        <div className="tour-actions">
          {index > 0 && <span className="note">{t('tour.progress', { step: index, total: STEPS.length - 1 })}</span>}
          {!last && <button type="button" onClick={() => dialog.current?.close()}>{t('tour.skip')}</button>}
          {index > 1 && <button type="button" onClick={() => setIndex(index - 1)}>{t('tour.back')}</button>}
          <button type="button" className="primary" ref={primary} onClick={() => (last ? dialog.current?.close() : setIndex(index + 1))}>{t(index === 0 ? 'tour.start' : last ? 'tour.finish' : 'tour.next')}</button>
        </div>
      </div>
    </dialog>
  );
}
