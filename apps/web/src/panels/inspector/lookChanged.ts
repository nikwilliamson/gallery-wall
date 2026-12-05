import { fillSession } from '../../app/fillSession';
import { layoutSession } from '../../app/layoutSession';
import { safeLocalStorage } from '../../app/platform';
import { loadCatalog } from '../../doc/catalog';
import type { LayoutScope } from '../../doc/toLayoutRequest';
import type { LookId } from '../../onboarding/looks';
import { rearrangeAfterLookEdit } from '../../store/actions/layout';
import { applyStyleToFillPrefs } from '../../store/fillPrefs';
import { docStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { scopeOf } from './FillControls';

/** Writes the style's share of Fill's answers for the wall (`applyStyleToFillPrefs`), its colours topped up from the catalogue when it loads. */
async function styleFillAnswers(wallId: string, styleId: LookId): Promise<void> {
  const catalog = await loadCatalog().catch(() => null);
  applyStyleToFillPrefs(safeLocalStorage(), wallId, styleId, catalog, uiStore.getState().catalogFilter);
}

/**
 * What a Look change does next, for `LookSection`'s `onChanged`: fills again, in its place, the fill on show (or the
 * refill still out), whatever its scope; with no fill on show, arranges again the arrangement on show for `scope`.
 * A fill on show takes precedence: only one re-runs.
 */
export function lookChangedHandler(scope: LayoutScope): (change: { readonly sizeOnly: boolean; readonly styleId?: LookId | null }) => void {
  return ({ sizeOnly, styleId }) => {
    // The fill on show just before this edit, or a refill for an earlier one still out. Size counts: Fill uses it.
    const { fill } = uiStore.getState();
    const edited = docStore.getState().revision;
    const fillKey = fill.status === 'done' && fill.revision === edited - 1 ? fill.summary.scopeKey : fill.status === 'running' ? fill.scopeKey : null;
    // A style also sets Fill's answers (colours, contents, mirrors, objects), as the wizard's does, before any refill.
    const styled = styleId === undefined || styleId === null ? Promise.resolve() : styleFillAnswers(docStore.getState().doc.id, styleId);
    if (fillKey !== null) {
      const target = scopeOf(fillKey);
      if (target.kind === 'wall') uiStore.getState().setEnteredGroup(null);
      void styled.then(() => fillSession.run(target, { refill: true }));
      return;
    }
    void rearrangeAfterLookEdit(layoutSession, uiStore, docStore, scope, { joinOnly: sizeOnly });
  };
}
