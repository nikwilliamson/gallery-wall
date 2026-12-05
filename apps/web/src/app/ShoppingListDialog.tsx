import { ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ITEM_TYPE_NAMES } from '../doc/items';
import {
  productTitle,
  SHOPPING_PRINTS_TITLE,
  shoppingEmptyMessage,
  shoppingLinePrice,
  shoppingList,
  shoppingListCsv,
  shoppingListFileName,
  shoppingListText,
  shoppingPriceNote,
  shoppingPriceTotal,
  shoppingTotals,
  type ShoppingLine,
} from '../doc/shopping';
import { setOwned } from '../store/actions/items';
import { docStore, useDocStore } from '../store/useDocStore';
import { historyModes } from '../store/useHistoryModes';
import { uiStore } from '../store/useUiStore';
import { downloadText } from './download';
import { fileBaseName } from './walls';

// ── Open or closed ────────────────────────────────────────────────
// Kept here, not in the UI store: the dialog is opened from one place and nothing else reads it.

let isOpen = false;
const listeners = new Set<() => void>();
/** How many `<ShoppingListDialog />` are on the page. */
let mounted = 0;

function setOpen(next: boolean): void {
  if (next === isOpen) return;
  isOpen = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Opens the shopping list. The page does not have to render `<ShoppingListDialog />` for
 * this to work: when none is mounted, one is put on the page in a root of its own, once,
 * and stays there. (It reads only the app's stores, so it needs nothing from the tree.)
 */
export function openShoppingList(): void {
  if (mounted === 0) {
    const host = document.createElement('div');
    host.dataset['host'] = 'shopping-list';
    document.body.append(host);
    // Counted now, not when its effect runs, so a second call before then does not add another.
    mounted++;
    createRoot(host).render(<ShoppingListDialog selfMounted />);
  }
  setOpen(true);
}

// ── The dialog ────────────────────────────────────────────────────

/** How long "Copied" stays up. */
const COPIED_MS = 2000;

const pieces = (n: number): string => `${n} ${n === 1 ? 'piece' : 'pieces'}`;

/** The byte-order mark: with it a spreadsheet reads the file as UTF-8, and the × in a size as it is. */
const BOM = String.fromCharCode(0xfeff);

/**
 * The shopping list (File → Shopping list…): what `doc/shopping.ts` makes of the wall, as a
 * table. Each line can be found on the wall or ticked off as owned, and the whole list
 * copied as text or saved as CSV. It is a view of the document as it is now, so marking a
 * line as owned takes it off the list at once, and undoing puts it back.
 */
export function ShoppingListDialog({ selfMounted = false }: { selfMounted?: boolean }) {
  const open = useSyncExternalStore(subscribe, () => isOpen);
  /** What had focus when the dialog opened (the File button). Focus goes back there. */
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (selfMounted) return undefined;
    mounted++;
    return () => {
      mounted--;
    };
  }, [selfMounted]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-testid="shopping-list"
        className="max-h-[min(40rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-4xl"
        // The dialog has no trigger button of its own for focus to return to, so it is put back by hand.
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const was = opener.current;
          opener.current = null;
          if (was instanceof HTMLElement && was.isConnected && was !== document.body) was.focus();
        }}
      >
        <ShoppingListBody />
      </DialogContent>
    </Dialog>
  );
}

/** What is in the dialog. Only on the page while the dialog is, so nothing is worked out while it is closed. */
function ShoppingListBody() {
  const doc = useDocStore((s) => s.doc);
  const undoDepth = useDocStore((s) => s.undoStack.length);
  // What was last marked as owned here, and the undo depth right after: Undo is offered while that is still the last edit.
  const [marked, setMarked] = useState<{ count: number; depth: number } | null>(null);
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
  const status = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (copied === null) return undefined;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const list = shoppingList(doc);
  const empty = shoppingEmptyMessage(list);
  const priceTotal = shoppingPriceTotal(list);
  const priceNote = shoppingPriceNote(list);
  // A wall of generic pieces has no prices to show, so it has no price column either.
  const showPrices = list.lines.some((line) => line.product !== null);
  const undoable = marked !== null && marked.depth === undoDepth ? marked : null;

  const selectOnWall = (line: ShoppingLine): void => {
    const ui = uiStore.getState();
    // At wall level, so a piece inside a group is selected as itself.
    ui.setEnteredGroup(null);
    ui.setSelection(line.itemIds);
    setOpen(false);
  };

  const markOwned = (line: ShoppingLine): void => {
    setOwned(docStore, line.itemIds, true);
    setCopied(null);
    setMarked({ count: line.quantity, depth: docStore.getState().undoStack.length });
    // The row, and the button that was pressed, are gone: focus goes to what says so, inside the dialog.
    status.current?.focus();
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(shoppingListText(list));
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
  };

  const downloadCsv = (): void => {
    downloadText(`${BOM}${shoppingListCsv(list)}`, shoppingListFileName(fileBaseName(doc.name)), 'text/csv;charset=utf-8');
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Shopping list</DialogTitle>
        <DialogDescription asChild>
          <div>
            <span data-testid="shopping-totals" className="block">
              {shoppingTotals(list)}
            </span>
            {priceTotal !== null && (
              <span data-testid="shopping-price-total" className="block font-medium text-foreground tabular-nums">
                {priceTotal}
              </span>
            )}
            {priceNote !== null && (
              <span data-testid="shopping-price-note" className="block text-xs">
                {priceNote}
              </span>
            )}
          </div>
        </DialogDescription>
      </DialogHeader>

      <div className="-mx-4 flex min-h-0 flex-col gap-2 overflow-y-auto px-4">
        {empty !== null ? (
          <p data-testid="shopping-empty" className="py-6 text-center text-sm text-muted-foreground">
            {empty}
          </p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Pieces to buy, with identical pieces counted together</caption>
            <thead className="sticky top-0 z-10 bg-popover text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="w-10 py-1.5 pr-3 font-medium">
                  Qty
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Item
                </th>
                {showPrices && (
                  <th scope="col" className="py-1.5 pr-3 font-medium whitespace-nowrap">
                    Price
                  </th>
                )}
                <th scope="col" className="w-[22%] py-1.5 pr-3 font-medium">
                  Pieces
                </th>
                <th scope="col" className="w-px py-1.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.lines.map((line) => {
                const name = `${line.name ?? ITEM_TYPE_NAMES[line.type]}, ${line.size}`;
                const { product } = line;
                const price = shoppingLinePrice(line);
                return (
                  <tr key={line.key} data-testid="shopping-line" data-type={line.type} className="border-b align-top last:border-b-0">
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{line.quantity} ×</td>
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      <span className="font-medium">{name}</span>
                      {product !== null && (
                        <span data-part="product" className="block text-xs break-words">
                          {productTitle(product)}
                        </span>
                      )}
                      {line.details !== '' && <span className="block text-xs text-muted-foreground">{line.details}</span>}
                      {product !== null && product.note !== null && (
                        <span data-part="note" className="mt-0.5 block text-xs text-muted-foreground">
                          {product.note}
                        </span>
                      )}
                    </th>
                    {showPrices && (
                      <td data-part="price" className="py-2 pr-3 text-xs whitespace-nowrap tabular-nums">
                        {price === null ? <span className="text-muted-foreground">{product === null ? '–' : 'No price'}</span> : price}
                      </td>
                    )}
                    <td data-part="pieces" className="py-2 pr-3 text-xs break-words text-muted-foreground">
                      {line.labels.join(', ')}
                    </td>
                    <td className="py-1.5">
                      <div className="flex justify-end gap-1.5">
                        {product !== null && product.url !== null && (
                          <Button variant="outline" size="sm" asChild>
                            <a href={product.url} target="_blank" rel="noopener noreferrer" aria-label={`View ${product.product} at ${product.retailer}`}>
                              View
                              <ExternalLink aria-hidden />
                            </a>
                          </Button>
                        )}
                        <Button variant="outline" size="sm" aria-label={`Select on wall: ${line.quantity} × ${name}`} onClick={() => selectOnWall(line)}>
                          Select on wall
                        </Button>
                        <Button variant="outline" size="sm" aria-label={`${line.quantity === 1 ? 'I have this' : 'I have these'}: ${line.quantity} × ${name}`} onClick={() => markOwned(line)}>
                          {line.quantity === 1 ? 'I have this' : 'I have these'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {list.prints.length > 0 && (
          <section data-testid="shopping-prints" aria-labelledby="shopping-prints-title" className="mt-2 border-t pt-3">
            <h3 id="shopping-prints-title" className="text-sm font-medium">
              {SHOPPING_PRINTS_TITLE}
            </h3>
            <p className="text-xs text-muted-foreground">What each frame the fill added is for, and the size of print it takes.</p>
            <table className="mt-1 w-full border-collapse text-sm">
              <caption className="sr-only">Prints to have made, by size</caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="w-10 py-1.5 pr-3 font-medium">
                    Qty
                  </th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Print
                  </th>
                  <th scope="col" className="w-[55%] py-1.5 font-medium">
                    Frames
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.prints.map((print) => (
                  <tr key={print.key} data-testid="shopping-print" data-holds={print.holds} className="border-b align-top last:border-b-0">
                    <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">{print.quantity} ×</td>
                    <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                      {print.description}
                    </th>
                    <td className="py-1.5 text-xs break-words text-muted-foreground">{print.labels.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>

      <DialogFooter className="items-center sm:justify-between">
        {/* What just happened, said to a screen reader as well: a line marked as owned (with the way back), or the copy. */}
        <div ref={status} role="status" tabIndex={-1} className="flex min-h-7 min-w-0 items-center gap-2 rounded-sm text-xs text-muted-foreground outline-none">
          {copied !== null ? (
            <span data-testid="shopping-copied">{copied === 'copied' ? 'Copied' : 'This browser would not copy it. Download the CSV instead.'}</span>
          ) : (
            undoable !== null && (
              <>
                <span>{pieces(undoable.count)} off the list.</span>
                <Button variant="outline" size="xs" onClick={() => historyModes.undo()}>
                  Undo
                </Button>
              </>
            )
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" size="sm" disabled={empty !== null} onClick={() => void copy()}>
            Copy as text
          </Button>
          <Button variant="outline" size="sm" disabled={empty !== null} onClick={downloadCsv}>
            Download CSV
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}
