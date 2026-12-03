import { ChevronDown, ChevronRight, Shuffle, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { layoutSession } from '../../app/layoutSession';
import { layoutAreas } from '../../doc/areas';
import { shownFor, shuffleHints } from '../../doc/layoutMessages';
import { areasCanCombine, usableAreas } from '../../doc/toAreasRequest';
import type { LayoutScope, RowAlign, StraightLines } from '../../doc/toLayoutRequest';
import { addingProblem } from '../../doc/limits';
import { suggestAreas } from '../../doc/suggestAreas';
import type { LayoutMode } from '../../doc/types';
import { addAreaAndSelect, addSuggestedAreas } from '../../store/actions/areas';
import { runAutoLayout, scopeChoice } from '../../store/actions/layout';
import { layoutScopeKey } from '../../store/layoutSession';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { CheckField } from './fields';
import { FillControls } from './FillControls';
import { LAYOUT_MODES, LayoutRunStatus } from './LayoutRunStatus';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';
import { AreaGlyph } from '../../ui/AreaGlyph';
import { Segmented, SegmentedItem } from '../../ui/Segmented';
import { LAST_USED } from '../../ui/states';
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

/**
 * Marking out the wall: a layout area, a keep-clear area (each added where a new one goes,
 * and selected, so its handles and inspector are there to place it), or the layout areas
 * the wall's openings suggest, all at once.
 */
function AreaButtons() {
  const doc = useDocStore((s) => s.doc);
  const suggested = useMemo(() => suggestAreas(doc).length, [doc]);
  // The sentence adding one would give (`addingProblem`), shown on the disabled buttons.
  const full = addingProblem(doc, { areas: 1 });
  const nothingToSuggest = full ?? (suggested === 0 ? 'Nothing to suggest: every clear stretch of wall that is big enough already has a layout area.' : null);
  const add = (kind: 'layout' | 'clear'): void => {
    addAreaAndSelect(docStore, uiStore, kind);
  };
  return (
    <div className="flex flex-col gap-1">
      <p id={`${AUTO_ARRANGE_ID}-areas`} className={FIELD_LABEL}>
        Areas
      </p>
      <div role="group" aria-labelledby={`${AUTO_ARRANGE_ID}-areas`} className="flex flex-col gap-1">
        <span title={full ?? 'Mark out a part of the wall to arrange on its own'} className="block">
          <Button variant="outline" size="sm" className="w-full justify-start" disabled={full !== null} onClick={() => add('layout')}>
            <AreaGlyph kind="layout" data-icon="inline-start" />
            Add layout area
          </Button>
        </span>
        <span title={full ?? 'Mark out a part of the wall that arranging keeps empty'} className="block">
          <Button variant="outline" size="sm" className="w-full justify-start" disabled={full !== null} onClick={() => add('clear')}>
            <AreaGlyph kind="clear" data-icon="inline-start" />
            Add keep-clear area
          </Button>
        </span>
        <span title={nothingToSuggest ?? `Add ${suggested === 1 ? 'the layout area' : `${suggested} layout areas`} the doors and windows leave room for`} className="block">
          <Button variant="outline" size="sm" className="w-full justify-start" disabled={nothingToSuggest !== null} data-blocked={nothingToSuggest ?? undefined} onClick={() => addSuggestedAreas(docStore, uiStore)}>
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

/** Salon: how much it favours rows and columns that line up. */
const STRAIGHT_LINES: ReadonlyArray<{ value: StraightLines; text: string; title: string }> = [
  { value: 'fewer', text: 'Fewer', title: 'Salon favours looser, more organic layouts' },
  { value: 'some', text: 'Some', title: 'Salon weighs lined-up rows and columns lightly' },
  { value: 'more', text: 'More', title: 'Salon favours rows and columns that line up' },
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
  const straightLines = useUiStore((s) => s.layoutStraightLines);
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
  const open = !collapsible || panelOpen;
  const hasLayoutAreas = layoutAreas(doc).length > 0;
  // A whole-wall run over layout areas steps each area through its own pool: there is no one "Layout N of M".
  const areasRun = useMemo(() => usableAreas(doc).length > 0, [doc]) && scopeKind === 'wall';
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
  const wallLayout = layout.status !== 'idle' && layout.groupId !== undefined ? ({ status: 'idle' } as const) : layout;
  // Shuffle and "Layout N of M" belong to the scope the panel is on (G7). A result still on
  // screen from a run on this same scope says it all; a selection run writes nothing to the
  // wall, so for "Selected pieces" that result is the only source. For the whole wall the
  // stored mode still says whether Shuffle has something to follow on from. Over layout
  // areas each area steps through its own pool, so there is no one count to give.
  const shown = shownFor(wallLayout, revision, { kind: scope.kind, key: layoutScopeKey(doc, scope) });
  const combinable = useMemo(() => areasCanCombine(doc, gap), [doc, gap]);
  const hints = shuffleHints(scopeKind, doc.zone, shown, 'Arrange with Salon or Symmetric first, then shuffle for another layout.', areasRun, combinable);
  const { lastMode, shuffleMode } = hints;
  const shuffleBlocked = nothing ?? hints.shuffleBlocked;
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <section id={AUTO_ARRANGE_ID} aria-labelledby={`${AUTO_ARRANGE_ID}-heading`} data-testid="auto-arrange" className={`${SECTION} border-b`}>
      <h3 id={`${AUTO_ARRANGE_ID}-heading`} className={SECTION_TITLE}>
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
          <Choice
            label="Straight lines"
            stacked
            value={straightLines}
            options={STRAIGHT_LINES}
            onChange={(lines) => uiStore.getState().setLayoutStraightLines(lines)}
          />

          <div role="group" aria-label="Layout" className="grid grid-cols-2 gap-1">
            {LAYOUT_MODES.map(({ mode, name, Icon, title }) => (
              <span key={mode} title={nothing ?? title} className="flex">
                <Button
                  variant="outline"
                  size="sm"
                  // The mode this wall was last arranged with.
                  data-last={lastMode === mode ? 'true' : undefined}
                  className={`w-full ${LAST_USED}`}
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
              {nothing ?? hints.layoutHint ?? `${pieces} ${pieces === 1 ? 'piece' : 'pieces'} to arrange`}
            </p>
          </div>
          <LayoutRunStatus layout={wallLayout} revision={revision} unit={unit} />
          <FillControls scope={{ kind: 'wall' }} />
        </>
      )}
    </section>
  );
}
