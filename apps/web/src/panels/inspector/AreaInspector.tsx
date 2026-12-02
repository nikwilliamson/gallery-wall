import { overlaps, wallBounds } from '@salon/geometry';
import { Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { layoutSession } from '../../app/layoutSession';
import { itemsInArea, layoutAreas, type AreaKind } from '../../doc/areas';
import { formatDocLength } from '../../doc/display';
import { LAYOUT_MODE_NAMES, shownFor, shuffleHints } from '../../doc/layoutMessages';
import type { LayoutAreaDoc, LayoutMode } from '../../doc/types';
import { aboveCeilingMargin } from '../../doc/toAreasRequest';
import { checkAreaSide } from '../../doc/validate';
import { moveArea, removeAreaAndDeselect, resizeArea, updateArea } from '../../store/actions/areas';
import { runAutoLayout } from '../../store/actions/layout';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { Section, TextField } from './fields';
import { LAYOUT_MODES, LayoutRunStatus } from './LayoutRunStatus';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';
import { PositionFields } from './PositionFields';

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const KINDS: ReadonlyArray<{ value: AreaKind; text: string; title: string }> = [
  { value: 'layout', text: 'Layout area', title: 'Gathers the pieces whose middle is inside it, and can be arranged on its own' },
  { value: 'clear', text: 'Keep clear', title: 'Arrange automatically keeps pieces out of it' },
];

/** "Area 2", "Area 2 and Area 3", "Area 2, Area 3 and Area 4". */
function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/**
 * A layout area's own layout: its gap (empty: the panel's), the four modes and Shuffle,
 * and how its last run went. A run arranges the pieces whose middle is inside the area,
 * inside it, and saves the mode and seed on the area.
 */
function AreaLayout({ area }: { area: LayoutAreaDoc }) {
  const doc = useDocStore((s) => s.doc);
  const revision = useDocStore((s) => s.revision);
  const layout = useUiStore((s) => s.layout);
  const panelGap = useUiStore((s) => s.layoutGap) ?? doc.constraints.minGap;
  const unit = doc.displayUnit;
  const mine = layout.status !== 'idle' && layout.groupId === area.id ? layout : ({ status: 'idle' } as const);
  const pieces = itemsInArea(doc, area.id).length;
  // Nothing is arranged in the band under the ceiling that "Ceiling margin" keeps clear.
  const aboveCeiling = aboveCeilingMargin(doc, area.rect);
  const blocked = aboveCeiling
    ? 'This area is above the ceiling margin, so nothing is arranged in it. Move it down or make the ceiling margin smaller.'
    : pieces === 0
      ? 'There are no pieces in this area. Drag some into it first.'
      : null;
  // As for a group (G7): "Layout N of M" comes only from a result of this area's own run that is still on show.
  const never = 'Arrange the area with Salon or Symmetric first, then shuffle for another layout.';
  const shown = shownFor(mine, revision, { kind: 'area', key: area.id });
  const hints = shuffleHints('area', { lastMode: area.layoutMode, seed: area.layoutSeed }, shown, never);
  const shuffleBlocked = blocked ?? hints.shuffleBlocked;
  const { shuffleMode } = hints;
  const run = (mode: LayoutMode, shuffle = false): void => {
    void runAutoLayout(layoutSession, uiStore, { kind: 'area', id: area.id }, mode, { shuffle });
  };

  return (
    <Section title="Layout">
      <p className="text-xs text-muted-foreground">
        {pieces === 0
          ? 'Arranges the pieces whose middle is in this area, inside it. There are none yet.'
          : `Arranges the ${count(pieces, 'piece', 'pieces')} in this area, inside it. The rest of the wall stays put.`}
      </p>
      <div className="flex flex-col gap-1">
        <LengthField
          label="Gap"
          // An area's own gap is held to the bound of the wall's spacing rules, as the schema holds it.
          limit="spacing"
          value={area.gap}
          unit={unit}
          allowZero
          emptyText={`${formatDocLength(panelGap, unit)}, the panel’s`}
          validate={(gap) => (gap > Math.min(area.rect.w, area.rect.h) ? 'That is bigger than the area' : null)}
          onCommit={(gap) => updateArea(docStore, area.id, { gap })}
        />
        <div className={FIELD_ROW}>
          <p data-testid="area-gap-hint" className="col-start-2 text-xs text-muted-foreground">
            {area.gap === null ? 'Empty: the gap set under Arrange automatically.' : 'This area’s own gap.'}
          </p>
          {area.gap !== null && (
            <Button variant="outline" size="xs" className="col-start-2 justify-self-start" onClick={() => updateArea(docStore, area.id, { gap: null })}>
              Use the panel’s gap
            </Button>
          )}
        </div>
      </div>
      {aboveCeiling && (
        <p data-testid="area-ceiling" role="note" className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
          This area is above the ceiling margin, so arranging skips it. Move it down or make the ceiling margin smaller.
        </p>
      )}
      <div role="group" aria-label="Area layout" className="grid grid-cols-2 gap-1">
        {LAYOUT_MODES.map(({ mode, name, Icon, title }) => (
          <span key={mode} title={blocked ?? title} className="contents">
            <Button
              variant="outline"
              size="sm"
              // The mode this area was last arranged with.
              data-last={area.layoutMode === mode ? 'true' : undefined}
              className="px-1.5 data-[last=true]:border-primary/40 data-[last=true]:bg-primary/5 data-[last=true]:text-primary"
              disabled={blocked !== null}
              onClick={() => run(mode)}
            >
              <Icon data-icon="inline-start" />
              {name}
            </Button>
          </span>
        ))}
        {/* The area's own mode, set by running it here or by an area run, goes back to following the wall's. */}
        <Button
          variant="outline"
          size="sm"
          className="col-span-2 px-1.5 data-[last=true]:border-primary/40 data-[last=true]:bg-primary/5 data-[last=true]:text-primary"
          aria-pressed={area.layoutMode === null}
          data-last={area.layoutMode === null ? 'true' : undefined}
          title={area.layoutMode === null ? 'This area is arranged in the mode chosen for the whole wall' : 'Arrange this area in the mode chosen for the whole wall, not its own'}
          onClick={() => {
            if (area.layoutMode !== null) updateArea(docStore, area.id, { mode: null });
          }}
        >
          Follow the whole wall
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <span title={shuffleBlocked ?? (shuffleMode === 'symmetric' ? 'Show the next mirrored layout' : 'Show the next Salon layout')}>
          <Button variant="outline" size="sm" disabled={shuffleBlocked !== null} onClick={() => run(shuffleMode, true)}>
            <Shuffle data-icon="inline-start" />
            Shuffle
          </Button>
        </span>
        <p data-testid="area-layout-hint" className="min-w-0 text-xs text-muted-foreground">
          {area.layoutMode === null
            ? 'No layout yet'
            : hints.layoutHint !== null
              ? `${LAYOUT_MODE_NAMES[area.layoutMode]} · ${hints.layoutHint}`
              : `Arranged as ${LAYOUT_MODE_NAMES[area.layoutMode]}`}
        </p>
      </div>
      <LayoutRunStatus layout={mine} revision={revision} unit={unit} />
    </Section>
  );
}

/**
 * Shown in the inspector when one area is selected: its name, whether it is a layout area
 * or a keep-clear one, where it is and how big, and Remove. A layout area also says how
 * many pieces are in it and whether it overlaps another, and has its own layout.
 */
export function AreaInspector({ area }: { area: LayoutAreaDoc }) {
  const doc = useDocStore((s) => s.doc);
  const wall = wallBounds(doc.wall);
  const unit = doc.displayUnit;
  const ctx = { wall, unit };
  const layout = area.kind === 'layout';
  const pieces = layout ? itemsInArea(doc, area.id).length : 0;
  const overlapped = layout ? layoutAreas(doc).filter((other) => other.id !== area.id && overlaps(other.rect, area.rect)) : [];

  return (
    // Keyed so a draft typed for one area never lands on the next one selected.
    <div key={area.id} data-inspector-for={area.id} data-testid="area-inspector" data-area-kind={area.kind}>
      <section aria-labelledby="area-heading" className="flex flex-col gap-2.5 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="area-heading" className="min-w-0 truncate text-sm font-medium">
            {area.name}
          </h3>
          <span data-part="kind" className="shrink-0 text-xs text-muted-foreground">
            {layout ? 'Layout area' : 'Keep-clear area'}
          </span>
        </div>
        <TextField label="Name" value={area.name} onCommit={(name) => updateArea(docStore, area.id, { name })} />
        <div className="flex flex-col gap-1">
          <Label className={FIELD_LABEL}>Kind</Label>
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            spacing={0}
            className="w-full"
            aria-label="Kind"
            value={area.kind}
            // Radix reports '' when the pressed item is pressed again; one kind is always on.
            onValueChange={(next) => {
              const kind = KINDS.find((k) => k.value === next)?.value;
              if (kind !== undefined && kind !== area.kind) updateArea(docStore, area.id, { kind });
            }}
          >
            {KINDS.map((k) => (
              <ToggleGroupItem
                key={k.value}
                value={k.value}
                title={k.title}
                className="min-w-0 flex-1 px-1.5 text-xs data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
              >
                {k.text}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <PositionFields id={area.id} rect={area.rect} onMove={(to) => moveArea(docStore, area.id, { x: to.x, y: to.y })} />
        <LengthField
          label="Width"
          value={area.rect.w}
          unit={unit}
          validate={checkAreaSide('w', ctx)}
          // A wider area keeps its left edge, unless that would take it past the right of the wall.
          onCommit={(w) => resizeArea(docStore, area.id, { ...area.rect, x: Math.min(area.rect.x, wall.x + wall.w - w) as typeof w, w })}
        />
        <LengthField
          label="Height"
          value={area.rect.h}
          unit={unit}
          validate={checkAreaSide('h', ctx)}
          onCommit={(h) => resizeArea(docStore, area.id, { ...area.rect, y: Math.min(area.rect.y, wall.y + wall.h - h) as typeof h, h })}
        />
        {layout ? (
          <>
            <p data-testid="area-pieces" className="text-xs text-muted-foreground tabular-nums">
              {count(pieces, 'piece', 'pieces')} in this area
            </p>
            {overlapped.length > 0 && (
              <p data-testid="area-overlap" role="note" className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
                Overlaps {listNames(overlapped.map((other) => other.name))}: arranging the whole wall skips overlapping areas.
              </p>
            )}
          </>
        ) : (
          <p data-testid="area-keep-clear-note" className="text-xs text-muted-foreground">
            Arrange automatically keeps pieces out of this area.
          </p>
        )}
      </section>
      {layout && <AreaLayout area={area} />}
      <div className="border-t p-3">
        <Button variant="outline" size="sm" title="Remove the area. The pieces in it stay where they are." onClick={() => removeAreaAndDeselect(docStore, uiStore, area.id)}>
          Remove
        </Button>
      </div>
    </div>
  );
}
