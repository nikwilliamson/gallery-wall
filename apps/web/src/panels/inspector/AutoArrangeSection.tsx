import { Shuffle, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { layoutSession } from '../../app/layoutSession';
import { layoutAreas } from '../../doc/areas';
import { LAYOUT_MODE_NAMES, shownFor, shuffleHints } from '../../doc/layoutMessages';
import { lookGap } from '../../doc/look';
import { areasCanCombine } from '../../doc/toAreasRequest';
import { wallRunAreas, type LayoutScope, type RowAlign } from '../../doc/toLayoutRequest';
import type { LayoutMode } from '../../doc/types';
import { followStairsSwitch, runAutoLayout, scopeChoice, setFollowStairs } from '../../store/actions/layout';
import { layoutScopeKey } from '../../store/layoutSession';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { CheckField } from './fields';
import { LayoutRunStatus } from './LayoutRunStatus';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { SECTION, SECTION_TITLE } from '../../ui/headings';

export const AUTO_ARRANGE_ID = 'auto-arrange';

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
      <Segmented
        type="single"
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
          <span key={o.value} title={o.title} className="flex min-w-0 flex-1">
            <SegmentedItem value={o.value} disabled={o.disabled}>
              {o.text}
            </SegmentedItem>
          </span>
        ))}
      </Segmented>
    </div>
  );
}

const ROW_ALIGNS: ReadonlyArray<{ value: RowAlign; text: string }> = [
  { value: 'top', text: 'Top' },
  { value: 'center', text: 'Center' },
  { value: 'bottom', text: 'Bottom' },
];

/**
 * Arrange (LAYOUT-7..11): pick what to arrange, and Arrange runs the wall's layout (its look's, set in the
 * Look); Shuffle shows that layout's next one. The Look re-runs what is on show when it changes
 * (`lookChangedHandler`), so it is not here.
 *
 * The scope follows the selection: with two or more pieces selected it opens on Selected pieces, else on the
 * Whole wall, and a tab picked by hand holds for the selection it was picked for. `initialScope` is what the
 * panel opens on in place of that default, as the several-selected view opens on 'selection'; it
 * still gives way to the Whole wall when fewer than two unlocked pieces are selected.
 */
export function AutoArrangeSection({ initialScope }: { initialScope?: LayoutScope['kind'] } = {}) {
  const doc = useDocStore((s) => s.doc);
  const revision = useDocStore((s) => s.revision);
  const selection = useUiStore((s) => s.selection);
  const layout = useUiStore((s) => s.layout);
  const gridGaps = useUiStore((s) => s.layoutGridGaps);
  const rowAlign = useUiStore((s) => s.layoutRowAlign);
  // A scope picked by hand holds for the selection it was picked for.
  const selectionKey = selection.join(' ');
  const [picked, setPicked] = useState<{ key: string; kind: LayoutScope['kind'] } | null>(null);

  const unit = doc.displayUnit;
  const choice = scopeChoice(doc, selection);
  const wanted = picked?.key === selectionKey ? picked.kind : (initialScope ?? choice.defaultKind);
  const scopeKind = wanted === 'selection' && choice.selectionAvailable ? 'selection' : 'wall';
  const scope: LayoutScope = scopeKind === 'selection' ? { kind: 'selection', ids: choice.selectedIds } : { kind: 'wall' };
  const pieces = scopeKind === 'selection' ? choice.selectedIds.length : choice.wallCount;
  const gap = lookGap(doc.look, doc.constraints.minGap);
  const wallLayout = doc.look.layout;
  const hasLayoutAreas = layoutAreas(doc).length > 0;
  // Shown only on a wall with stairs.
  const followStairs = followStairsSwitch(doc);
  // A whole-wall run over layout areas steps each area through its own pool: there is no one "Layout N of M".
  // Not when the run treats the wall as one space, as a fill does (`wallRunAreas`): then it has one pool.
  const areasRun = useMemo(() => wallRunAreas(doc, wallLayout, gap).length > 0, [doc, wallLayout, gap]) && scopeKind === 'wall';
  const nothing =
    pieces === 0
      ? Object.keys(doc.items).length === 0
        ? 'Add some pieces to the wall first.'
        : choice.wallTvs > 0
          ? 'Every piece is locked, or a TV, which stays where it hangs, so there is nothing to arrange.'
          : 'Every piece is locked, so there is nothing to arrange.'
      : null;

  const run = (mode: LayoutMode, shuffle = false): void => {
    // A whole-wall run arranges the wall's own pieces and groups, so it starts from the wall, not from inside a group.
    if (scope.kind === 'wall') uiStore.getState().setEnteredGroup(null);
    void runAutoLayout(layoutSession, uiStore, scope, mode, { shuffle });
  };
  // A group's own run reports in that group's inspector, not here.
  const wallRun = layout.status !== 'idle' && layout.groupId !== undefined ? ({ status: 'idle' } as const) : layout;
  // Shuffle and "Layout N of M" belong to the scope the panel is on (G7). A result still on
  // screen from a run on this same scope says it all; a selection run writes nothing to the
  // wall, so for "Selected pieces" that result is the only source. For the whole wall the
  // stored mode still says whether Shuffle has something to follow on from. Over layout
  // areas each area steps through its own pool, so there is no one count to give.
  const shown = shownFor(wallRun, revision, { kind: scope.kind, key: layoutScopeKey(doc, scope) });
  const combinable = useMemo(() => areasCanCombine(doc, gap), [doc, gap]);
  const hints = shuffleHints(scopeKind, doc.zone, shown, 'Arrange first, then shuffle for another layout.', areasRun, combinable, wallLayout);
  const { shuffleMode } = hints;
  const shuffleBlocked = nothing ?? hints.shuffleBlocked;

  return (
    <section id={AUTO_ARRANGE_ID} aria-labelledby={`${AUTO_ARRANGE_ID}-heading`} data-testid="auto-arrange" className={`${SECTION} border-b`}>
      <h3 id={`${AUTO_ARRANGE_ID}-heading`} className={SECTION_TITLE}>
        Arrange
      </h3>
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
            title: choice.selectionAvailable
              ? undefined
              : selection.length === 0
                ? 'Select two or more pieces first.'
                : 'Select two or more unlocked pieces or groups to arrange only those.',
          },
        ]}
        onChange={(kind) => setPicked({ key: selectionKey, kind })}
      />
      {scopeKind === 'wall' && hasLayoutAreas && (
        <p data-testid="areas-hint" className="-mt-1 text-xs text-muted-foreground">
          {/* A wall a fill packed between and beyond its areas is arranged as one space (`wallRunAreas`). */}
          {areasRun ? 'Pieces go to the area they fit best.' : 'Arranged across the whole wall, as the fill hung it.'}
        </p>
      )}
      {wallLayout === 'grid' && (
        <CheckField
          label="Grid: different horizontal and vertical gaps"
          checked={gridGaps !== null}
          onChange={(on) => uiStore.getState().setLayoutGridGaps(on ? { x: gap, y: gap } : null)}
        />
      )}
      {wallLayout === 'grid' && gridGaps !== null && (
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
      {wallLayout === 'row' && <Choice label="Row lines up by" stacked value={rowAlign} options={ROW_ALIGNS} onChange={(align) => uiStore.getState().setLayoutRowAlign(align)} />}
      {followStairs !== null && (
        <CheckField
          label="Follow the stairs"
          title="Row and Organic climb with the flight. Off: they hang level, clear of the stairs."
          checked={followStairs}
          onChange={(on) => setFollowStairs(docStore, on)}
        />
      )}

      <div className="flex items-center gap-2">
        <span title={nothing ?? `Arrange the ${scopeKind === 'wall' ? 'wall' : 'selected pieces'} in the wall’s layout, ${LAYOUT_MODE_NAMES[wallLayout]}`}>
          <Button variant="outline" size="sm" data-testid="arrange" disabled={nothing !== null} onClick={() => run(wallLayout)}>
            <Wand2 data-icon="inline-start" />
            Arrange
          </Button>
        </span>
        <span title={shuffleBlocked ?? (shuffleMode === 'symmetric' ? 'Show the next mirrored layout' : `Show the next ${LAYOUT_MODE_NAMES[shuffleMode]} layout`)}>
          <Button variant="outline" size="sm" disabled={shuffleBlocked !== null} data-blocked={shuffleBlocked ?? undefined} onClick={() => run(shuffleMode, true)}>
            <Shuffle data-icon="inline-start" />
            Shuffle
          </Button>
        </span>
        <p data-testid="layout-hint" className="min-w-0 text-xs text-muted-foreground">
          {nothing ?? hints.layoutHint ?? `${pieces} ${pieces === 1 ? 'piece' : 'pieces'} to arrange`}
        </p>
      </div>
      <LayoutRunStatus layout={wallRun} revision={revision} unit={unit} />
    </section>
  );
}
