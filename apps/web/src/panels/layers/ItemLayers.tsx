import { selectCollisions, severityByItem } from '../../doc/collisions';
import { itemList, itemName, ITEM_TYPE_NAMES } from '../../doc/items';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';

const DOT = { red: 'bg-red-600', amber: 'bg-amber-500' } as const;
const DOT_TITLE = { red: 'Overlaps something', amber: 'Too close to something' } as const;

/**
 * The gallery pieces on the wall by label, front to back (the reverse of the z-order, as in
 * any layers panel). Clicking a row selects that piece. A dot marks one with a collision.
 */
export function ItemLayers() {
  const doc = useDocStore((s) => s.doc);
  const selection = useUiStore((s) => s.selection);
  const items = itemList(doc).reverse();
  const severity = severityByItem(selectCollisions(doc));

  if (items.length === 0) return null;
  return (
    <ul aria-label="Gallery pieces on this wall" className="py-1">
      {items.map((item) => {
        const selected = selection.includes(item.id);
        const mark = severity.get(item.id);
        return (
          <li key={item.id}>
            <button
              type="button"
              data-layer-for={item.id}
              aria-pressed={selected}
              onClick={() => uiStore.getState().setSelection([item.id])}
              className={`flex w-full items-center gap-2 px-3 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                selected ? 'bg-primary/10 text-primary' : ''
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{itemName(item)}</span>
              {mark !== undefined && (
                <span data-collision={mark} title={DOT_TITLE[mark]} className={`size-1.5 shrink-0 rounded-full ${DOT[mark]}`} />
              )}
              {item.label !== '' && !item.label.startsWith(ITEM_TYPE_NAMES[item.type]) && (
                <span className="shrink-0 text-xs text-muted-foreground">{ITEM_TYPE_NAMES[item.type]}</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Kept beside the list so the panel can say "nothing here" without a second subscription. */
export function useHasItems(): boolean {
  return useDocStore((s) => s.doc.itemOrder.length > 0);
}
