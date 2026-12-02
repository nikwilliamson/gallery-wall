import { Ban, ChevronDown, ChevronRight, Shuffle, Sparkles, SquareDashed } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { layoutSession } from '../../app/layoutSession';
import { layoutAreas } from '../../doc/areas';
import { describeSalonSeed, describeSymmetricSeed, SHUFFLE_STEPS_AREAS, shuffleBlockedReason } from '../../doc/layoutMessages';
import { usableAreas } from '../../doc/toAreasRequest';
import type { LayoutScope, RowAlign } from '../../doc/toLayoutRequest';
import { MAX_AREAS } from '../../doc/limits';
import { suggestAreas } from '../../doc/suggestAreas';
import type { LayoutMode } from '../../doc/types';
import { addAreaAndSelect, addSuggestedAreas } from '../../store/actions/areas';
import { runAutoLayout, scopeChoice } from '../../store/actions/layout';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { CheckField } from './fields';
import { LAYOUT_MODES, LayoutRunStatus } from './LayoutRunStatus';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';

export const AUTO_ARRANGE_ID = 'auto-arrange';

const SEGMENT = 'min-w-0 flex-1 px-1.5 text-xs data-[state=on]:bg-primary/10 data-[state=on]:text-primary';

/**
 * A one-of-several choice set out like the other inspector rows, its options sharing the
 * width of the field column. `stacked` puts the label on a line of its own, for options
 * with longer names. An option may be unavailable.
 */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  stacked = false,
}: {
  label: string;
  value: T;
  stacked?: boolean;
  options: ReadonlyArray<{ value: T; text: string; disabled?: boolean; title?: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className={stacked ? 'flex flex-col gap-1' : FIELD_ROW}>
      <Label className={FIELD_LABEL}>{label}</Label>
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        spacing={0}
        className="w-full"
        aria-label={label}
        value={value}
        // Radix reports '' when the pressed item is pressed again; one choice is always on.
        onValueChange={(next) => {
          const option = options.find((o) => o.value === next);
          if (option !== undefined) onChange(option.value);
        }}
      >
        {options.map((o) => (
          // The title sits on a wrapper, so it still shows when the option itself is disabled.
          <span key={o.value} title={o.title} className="contents">
            <ToggleGroupItem value={o.value} disabled={o.disabled} className={SEGMENT}>
              {o.text}
            </ToggleGroupItem>
          </span>
        ))}
      </ToggleGroup>
    </div>
  );
}

/**
 * Marking out the wall: a layout area, a keep-clear area (each added where a new one goes,
 * and selected, so its handles and inspector are there to place it), or the layout areas
 * the wall's openings suggest, all at once.
 */
function AreaButtons() {
  const doc = useDocStore((s) => s.doc);
  const suggested = useMemo(() => suggestAreas(doc).length, [doc]);
  const full = doc.areaOrder.length >= MAX_AREAS ? `A wall holds up to ${MAX_AREAS} areas. Remove one to add another.` : null;
  const nothingToSuggest = full ?? (suggested === 0 ? 'Nothing to suggest: every clear stretch of wall that is big enough already has a layout area.' : null);
  const add = (kind: 'layout' | 'clear'): void => {
    addAreaAndSelect(docStore, uiStore, kind);
  };
  return (
    <div className="flex flex-col gap-1">
      <p id={`${AUTO_ARRANGE_ID}-areas`} className={FIELD_LABEL}>
        Areas
      </p>
      <div role="group" aria-labelledby={`${AUTO_ARRANGE_ID}-areas`} className="flex flex-wrap gap-1">
        <span title={full ?? 'Mark out a part of the wall to arrange on its own'}>
          <Button variant="outline" size="xs" disabled={full !== null} onClick={() => add('layout')}>
            <SquareDashed data-icon="inline-start" />
            Add layout area
          </Button>
        </span>
        <span title={full ?? 'Mark out a part of the wall that arranging keeps empty'}>
          <Button variant="outline" size="xs" disabled={full !== null} onClick={() => add('clear')}>
            <Ban data-icon="inline-start" />
            Add keep-clear area
          </Button>
        </span>
        <span title={nothingToSuggest ?? `Add ${suggested === 1 ? 'the layout area' : `${suggested} layout areas`} the doors and windows leave room for`}>
          <Button variant="outline" size="xs" disabled={nothingToSuggest !== null} data-blocked={nothingToSuggest ?? undefined} onClick={() => addSuggestedAreas(docStore)}>
            <Sparkles data-icon="inline-start" />
            Suggest areas
          </Button>
        </span>
      </div>
    </div>
  );
}

const ROW_ALIGNS: ReadonlyArray<{ value: RowAlign; text: string }> = [
  { value: 'top', text: 'Top' },
  { value: 'center', text: 'Center' },
  { value: 'bottom', text: 'Bottom' },
];

/**
 * "Arrange automatically" (LAYOUT-7..11): pick what to arrange and how, and one click on a
 * mode runs it. It heads the inspector whatever is selected, so it is there with nothing
 * selected; while a single piece or fixture is selected it folds down to its heading
 * (`collapsible`), out of the way of that piece's own fields.
 */
export function AutoArrangeSection({ collapsible }: { collapsible: boolean }) {
  const doc = useDocStore((s) => s.doc);
  const revision = useDocStore((s) => s.revision);
  const selection = useUiStore((s) => s.selection);
  const layout = useUiStore((s) => s.layout);
  const layoutGap = useUiStore((s) => s.layoutGap);
  const gridGaps = useUiStore((s) => s.layoutGridGaps);
  const rowAlign = useUiStore((s) => s.layoutRowAlign);
  const panelOpen = useUiStore((s) => s.layoutPanelOpen);
  // A scope picked by hand holds for the selection it was picked for.
  const selectionKey = selection.join(' ');
  const [picked, setPicked] = useState<{ key: string; kind: LayoutScope['kind'] } | null>(null);

  const unit = doc.displayUnit;
  const choice = scopeChoice(doc, selection);
  const wanted = picked?.key === selectionKey ? picked.kind : choice.defaultKind;
  const scopeKind = wanted === 'selection' && choice.selectionAvailable ? 'selection' : 'wall';
  const scope: LayoutScope = scopeKind === 'selection' ? { kind: 'selection', ids: choice.selectedIds } : { kind: 'wall' };
  const pieces = scopeKind === 'selection' ? choice.selectedIds.length : choice.wallCount;
  const gap = layoutGap ?? doc.constraints.minGap;
  const { lastMode, seed } = doc.zone;
  const open = !collapsible || panelOpen;
  const hasLayoutAreas = layoutAreas(doc).length > 0;
  // A whole-wall run over layout areas steps each area through its own pool: there is no one "Layout N of M".
  const areasRun = useMemo(() => usableAreas(doc).length > 0, [doc]) && scopeKind === 'wall';
  const nothing = pieces === 0 ? (Object.keys(doc.items).length === 0 ? 'Add some pieces to the wall first.' : 'Every piece is locked, so there is nothing to arrange.') : null;

  const run = (mode: LayoutMode, shuffle = false): void => {
    // A whole-wall run arranges the wall's own pieces and groups, so it starts from the wall, not from inside a group.
    if (scope.kind === 'wall') uiStore.getState().setEnteredGroup(null);
    void runAutoLayout(layoutSession, uiStore, scope, mode, { shuffle });
  };
  // A group's own run reports in that group's inspector, not here.
  const wallLayout = layout.status !== 'idle' && layout.groupId !== undefined ? ({ status: 'idle' } as const) : layout;
  // The engine's own count belongs to the run that is still on screen; after that, the seed is all there is.
  const shown = wallLayout.status === 'done' && wallLayout.revision === revision && wallLayout.summary.mode === lastMode ? wallLayout.summary : undefined;
  // Over areas the most layouts any area has says whether Shuffle has anything to show.
  const areaPools = (shown?.areas ?? []).flatMap((area) => (area.pieces > 0 && area.variants !== undefined ? [area.variants.count] : []));
  const variants = areasRun ? (areaPools.length === 0 ? undefined : { index: 0, count: Math.max(...areaPools) }) : shown?.variants;
  // Shuffle shows the next layout of the mode last used: Salon's, or Symmetric's when it has more than one.
  const shuffleBlocked = nothing ?? shuffleBlockedReason(lastMode, variants, 'Arrange with Salon or Symmetric first, then shuffle for another layout.');
  const shuffleMode: LayoutMode = lastMode === 'symmetric' ? 'symmetric' : 'salon';
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <section id={AUTO_ARRANGE_ID} aria-labelledby={`${AUTO_ARRANGE_ID}-heading`} data-testid="auto-arrange" className="flex flex-col gap-2.5 border-b p-3">
      <h3 id={`${AUTO_ARRANGE_ID}-heading`} className="text-sm font-medium">
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => uiStore.getState().setLayoutPanelOpen(!panelOpen)}
            className="-ml-1 flex w-full items-center gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            Arrange automatically
          </button>
        ) : (
          'Arrange automatically'
        )}
      </h3>
      {open && (
        <>
          <Choice
            label="Pieces"
            stacked
            value={scopeKind}
            options={[
              { value: 'wall', text: 'Whole wall' },
              {
                value: 'selection',
                text: 'Selected pieces',
                disabled: !choice.selectionAvailable,
                title: choice.selectionAvailable ? undefined : 'Select two or more unlocked pieces or groups to arrange only those.',
              },
            ]}
            onChange={(kind) => setPicked({ key: selectionKey, kind })}
          />
          {scopeKind === 'wall' && hasLayoutAreas && (
            <p data-testid="areas-hint" className="-mt-1 text-xs text-muted-foreground">
              Pieces go to the area they fit best.
            </p>
          )}
          <AreaButtons />
          <LengthField
            label="Gap"
            value={gap}
            unit={unit}
            allowZero
            onCommit={(value) => uiStore.getState().setLayoutGap(value === doc.constraints.minGap ? null : value)}
          />
          <CheckField
            label="Grid: different horizontal and vertical gaps"
            checked={gridGaps !== null}
            onChange={(on) => uiStore.getState().setLayoutGridGaps(on ? { x: gap, y: gap } : null)}
          />
          {gridGaps !== null && (
            <>
              <LengthField
                label="Horizontal gap"
                value={gridGaps.x}
                unit={unit}
                allowZero
                onCommit={(x) => uiStore.getState().setLayoutGridGaps({ ...gridGaps, x })}
              />
              <LengthField
                label="Vertical gap"
                value={gridGaps.y}
                unit={unit}
                allowZero
                onCommit={(y) => uiStore.getState().setLayoutGridGaps({ ...gridGaps, y })}
              />
            </>
          )}
          <Choice label="Row lines up by" stacked value={rowAlign} options={ROW_ALIGNS} onChange={(align) => uiStore.getState().setLayoutRowAlign(align)} />

          <div role="group" aria-label="Layout" className="grid grid-cols-2 gap-1">
            {LAYOUT_MODES.map(({ mode, name, Icon, title }) => (
              <span key={mode} title={nothing ?? title} className="contents">
                <Button
                  variant="outline"
                  size="sm"
                  // The mode this wall was last arranged with.
                  data-last={lastMode === mode ? 'true' : undefined}
                  className="data-[last=true]:border-primary/40 data-[last=true]:bg-primary/5 data-[last=true]:text-primary"
                  disabled={nothing !== null}
                  onClick={() => run(mode)}
                >
                  <Icon data-icon="inline-start" />
                  {name}
                </Button>
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span title={shuffleBlocked ?? (shuffleMode === 'symmetric' ? 'Show the next mirrored layout' : 'Show the next Salon layout')}>
              <Button variant="outline" size="sm" disabled={shuffleBlocked !== null} data-blocked={shuffleBlocked ?? undefined} onClick={() => run(shuffleMode, true)}>
                <Shuffle data-icon="inline-start" />
                Shuffle
              </Button>
            </span>
            <p data-testid="layout-hint" className="min-w-0 text-xs text-muted-foreground">
              {nothing ??
                (lastMode === 'salon' || lastMode === 'symmetric'
                  ? areasRun
                    ? SHUFFLE_STEPS_AREAS
                    : lastMode === 'salon'
                      ? describeSalonSeed(seed, variants)
                      : describeSymmetricSeed(seed, variants)
                  : `${pieces} ${pieces === 1 ? 'piece' : 'pieces'} to arrange`)}
            </p>
          </div>
          <LayoutRunStatus layout={wallLayout} revision={revision} unit={unit} />
        </>
      )}
    </section>
  );
}
