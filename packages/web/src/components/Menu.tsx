import { useEffect, useRef, type ReactNode } from 'react';

/** A disclosure that also closes on an outside click, on Escape and after a choice. */
export function Menu({ label, children, ...rest }: { label: string; children: ReactNode; 'data-tour'?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const element = menu.current;
      if (!element?.open) return;
      if (event instanceof KeyboardEvent ? event.key !== 'Escape' : element.contains(event.target as Node)) return;
      element.open = false;
      if (event instanceof KeyboardEvent) element.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details className="menu" ref={menu} {...rest}>
      <summary>{label}</summary>
      <div className="menu-list" onClick={() => { if (menu.current) menu.current.open = false; }}>{children}</div>
    </details>
  );
}
