import { ChevronDown, ChevronRight, FlipHorizontal2, GalleryHorizontal, LayoutDashboard, LayoutGrid, LoaderCircle, Shuffle, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { layoutSession } from '../../app/layoutSession';
import { describeFailure, describeSalonSeed, describeSummary } from '../../doc/layoutMessages';
import type { LayoutScope, RowAlign } from '../../doc/toLayoutRequest';
import type { UnitSystem } from '../../doc/types';
import { retryWithGapThatFits, runAutoLayout, scopeChoice, type RunnableMode } from '../../store/actions/layout';
import type { LayoutRunState } from '../../store/uiStore';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { CheckField } from './fields';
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

const MODES: ReadonlyArray<{ mode: RunnableMode; name: string; Icon: LucideIcon; title: string }> = [
  { mode: 'grid', name: 'Grid', Icon: LayoutGrid, title: 'Rows and columns with even gaps. Best for pieces of one size.' },
  { mode: 'row', name: 'Row', Icon: GalleryHorizontal, title: 'One line across the wall.' },
  { mode: 'salon', name: 'Salon', Icon: LayoutDashboard, title: 'Mixed sizes packed around the largest piece.' },
];

const ROW_ALIGNS: ReadonlyArray<{ value: RowAlign; text: string }> = [
  { value: 'top', text: 'Top' },
  { value: 'center', text: 'Center' },
  { value: 'bottom', text: 'Bottom' },
];

/** How the last run ended, in words. Outcomes for an earlier state of the wall are not shown. */
function RunStatus({ layout, revision, unit }: { layout: LayoutRunState; revision: number; unit: UnitSystem }) {
  if (layout.status === 'running') {
    return (
      // Fades in after a moment, so a run that is over in a blink shows nothing.
      <p role="status" data-testid="layout-status" data-status="running" className="flex animate-in items-center gap-1.5 text-xs text-muted-foreground delay-200 duration-200 fill-mode-backwards fade-in">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        Arranging…
      </p>
    );
  }
  if (layout.status === 'idle' || layout.revision !== revision) return null;

  if (layout.status === 'done') {
    const [first, ...rest] = describeSummary(layout.summary, unit);
    return (
      <div role="status" data-testid="layout-status" data-status="done" className="flex flex-col gap-1 text-xs">
        <p>{first}</p>
        {rest.map((line) => (
          <p key={line} className="text-muted-foreground">
            {line}
          </p>
        ))}
      </div>
    );
  }

  if (layout.status === 'failed') {
    const { failure } = layout;
    const message = describeFailure(failure, unit);
    return (
      <div
        role="status"
        data-testid="layout-status"
        data-status="failed"
        data-reason={failure.reason}
        className="flex flex-col gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-950"
      >
        <p className="font-medium">Nothing was moved.</p>
        <p>{message.text}</p>
        <p>{message.advice}</p>
        {message.gapAction !== null && (
          <Button variant="outline" size="sm" className="self-start bg-background" onClick={() => void retryWithGapThatFits(layoutSession, uiStore, failure)}>
            {message.gapAction}
          </Button>
        )}
      </div>
    );
  }

  return (
    <p role="alert" data-testid="layout-status" data-status="error" className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
      {layout.message}
    </p>
  );
}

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
  const nothing = pieces === 0 ? (Object.keys(doc.items).length === 0 ? 'Add some pieces to the wall first.' : 'Every piece is locked, so there is nothing to arrange.') : null;
  const shuffleBlocked =
    nothing !== null ? nothing : lastMode === 'salon' ? null : lastMode === null ? 'Arrange with Salon first, then shuffle for another layout.' : 'Grid and Row have one result. Shuffle is for Salon.';

  const run = (mode: RunnableMode, shuffle = false): void => {
    void runAutoLayout(layoutSession, uiStore, scope, mode, { shuffle });
  };
  // The engine's own count belongs to the run that is still on screen; after that, the seed is all there is.
  const variants = layout.status === 'done' && layout.revision === revision && layout.summary.mode === 'salon' ? layout.summary.variants : undefined;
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
                title: choice.selectionAvailable ? undefined : 'Select two or more unlocked pieces to arrange only those.',
              },
            ]}
            onChange={(kind) => setPicked({ key: selectionKey, kind })}
          />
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
            {MODES.map(({ mode, name, Icon, title }) => (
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
            <span title="Coming later" className="contents">
              <Button variant="outline" size="sm" disabled aria-description="Coming later">
                <FlipHorizontal2 data-icon="inline-start" />
                Symmetric
              </Button>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span title={shuffleBlocked ?? 'Show the next Salon layout'}>
              <Button variant="outline" size="sm" disabled={shuffleBlocked !== null} data-blocked={shuffleBlocked ?? undefined} onClick={() => run('salon', true)}>
                <Shuffle data-icon="inline-start" />
                Shuffle
              </Button>
            </span>
            <p data-testid="layout-hint" className="min-w-0 text-xs text-muted-foreground">
              {nothing ?? (lastMode === 'salon' ? describeSalonSeed(seed, variants) : `${pieces} ${pieces === 1 ? 'piece' : 'pieces'} to arrange`)}
            </p>
          </div>
          <RunStatus layout={layout} revision={revision} unit={unit} />
        </>
      )}
    </section>
  );
}
