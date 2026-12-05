import { Button } from '@/components/ui/button';
import { orderBlockedReason } from '../../doc/groups';
import { bringSelectionToFront, sendSelectionToBack } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';

/**
 * Where the selected piece or group sits in front of and behind the others: the same two
 * moves as `]` and `[`, for the person who would rather click. They work on a locked piece
 * too: a lock pins position and size, not the stacking. Where a move would change nothing
 * the button says why (`aria-disabled`, not `disabled`, so it stays focusable and the
 * tooltip can be read).
 */
export function OrderButtons({ id }: { id: string }) {
  const front = useDocStore((s) => orderBlockedReason(s.doc, id, 'front'));
  const back = useDocStore((s) => orderBlockedReason(s.doc, id, 'back'));
  const button = (label: string, hint: string, blocked: string | null, run: () => void) => (
    <Button
      variant="outline"
      size="sm"
      title={blocked ?? hint}
      aria-disabled={blocked !== null || undefined}
      aria-description={blocked ?? undefined}
      className={blocked !== null ? 'cursor-not-allowed opacity-45 hover:bg-background active:translate-y-0' : undefined}
      onClick={() => {
        if (blocked === null) run();
      }}
    >
      {label}
    </Button>
  );
  return (
    <div role="group" aria-label="Stacking order" className="flex flex-wrap gap-2">
      {button('Bring to front', 'Bring in front of the other pieces (])', front, () => bringSelectionToFront(docStore, uiStore))}
      {button('Send to back', 'Send behind the other pieces ([)', back, () => sendSelectionToBack(docStore, uiStore))}
    </div>
  );
}
