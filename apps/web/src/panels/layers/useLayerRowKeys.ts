import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { useDocStore } from '../../store/useDocStore';
import { isRowKey, rowAfterRemoval, rowKeyTarget } from './rowKeys';

const ROW = '[data-layer-for]';

/**
 * The Layers panel's keyboard handling, for the element that holds both lists (gallery
 * pieces and wall features): Up, Down, Home and End move focus between rows (`rowKeys.ts`
 * has the rule), and when the row in focus disappears, because its piece was deleted,
 * grouped away or undone, focus goes to the row that took its place and not to nowhere.
 */
export function useLayerRowKeys(container: RefObject<HTMLElement | null>): { onKeyDown(e: ReactKeyboardEvent<HTMLElement>): void } {
  // Re-run the effect below after every change to the wall.
  const revision = useDocStore((s) => s.revision);
  /** The row a key was last pressed on: where focus should stay if that row goes. */
  const keyedRow = useRef<number | null>(null);

  useEffect(() => {
    const index = keyedRow.current;
    keyedRow.current = null;
    const el = container.current;
    if (index === null || el === null) return;
    const active = document.activeElement;
    // Focus is still somewhere real: nothing was lost.
    if (active !== null && active !== document.body && active.isConnected) return;
    const rows = el.querySelectorAll<HTMLElement>(ROW);
    const to = rowAfterRemoval(index, rows.length);
    if (to !== null) rows[to]?.focus();
    // Nothing left to list: the canvas is the next best place.
    else document.querySelector<HTMLElement>('[data-testid="canvas"]')?.focus();
  }, [revision, container]);

  return {
    onKeyDown(e) {
      const el = container.current;
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>(ROW) : null;
      if (el === null || row === null) return;
      const rows = [...el.querySelectorAll<HTMLElement>(ROW)];
      const index = rows.indexOf(row);
      keyedRow.current = index;
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !isRowKey(e.key)) return;
      const to = rowKeyTarget(e.key, index, rows.length, row.getAttribute('aria-pressed') === 'true');
      // An arrow on a selected row is a nudge: it goes on up to the planner's shortcuts.
      if (to === null && row.getAttribute('aria-pressed') === 'true' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
      // Otherwise the key is the list's, even at an end: it must not nudge some other selected piece.
      e.preventDefault();
      e.stopPropagation();
      if (to !== null) rows[to]?.focus();
    },
  };
}
