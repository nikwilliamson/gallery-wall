import { useDocStore } from '../store/useDocStore';
import { StaleTabNotice } from './StaleTabNotice';
import { useSession } from './useSession';

/**
 * The top bar's save indicator. "Saved" means the doc on screen is in IndexedDB, and only
 * that: while an edit is in the pending copy but not yet stored it reads "Saving…", and in
 * a tab another tab has overtaken, where nothing is being saved, it reads "Not saved".
 */
export function SaveStatus() {
  const doc = useDocStore((s) => s.doc);
  const savedDoc = useSession((s) => s.savedDoc);
  const saveFailed = useSession((s) => s.saveFailed);
  const stale = useSession((s) => s.stale);
  const text = stale ? 'Not saved' : doc === savedDoc ? 'Saved' : saveFailed ? 'Not saved' : 'Saving…';
  return (
    <>
      <p role="status" data-testid="save-status" className="w-16 text-right text-xs text-muted-foreground">
        {text}
      </p>
      {stale && <StaleTabNotice />}
    </>
  );
}
