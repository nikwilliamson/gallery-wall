import { useMemo, useState } from 'react';
import { inchesRounded } from '@salon/geometry';
import { ObjectThumb } from '../canvas/items/ObjectThumb';
import { COLOR_FAMILY_SWATCH } from '../doc/colorFamilies';
import { formatDocSize } from '../doc/display';
import { OBJECT_SHAPE_NAMES } from '../doc/objects';
import type { ItemId } from '../doc/types';
import { WALL_OBJECT_CATEGORY_NAMES, type WallObjectEntry } from '../doc/wallObjects';
import { WALL_OBJECTS } from '../doc/wallObjectsData';
import { LOOKS, type LookId } from '../onboarding/looks';

const entries = WALL_OBJECTS.entries;
const lookName = (id: LookId): string => LOOKS.find((look) => look.id === id)?.name ?? id;
const PLACEMENT_NAMES = { wall: 'On the wall', surface: 'On a shelf', rod: 'From a rod' } as const;

const selectClass = 'h-7 rounded-md border bg-background px-2 text-sm';

/** What the list says about a piece beyond its size and looks, each as a short phrase. */
function extras(entry: WallObjectEntry): string[] {
  const { row } = entry;
  const said: string[] = [];
  if (row.power !== undefined) said.push(`Power: ${row.power.replaceAll('-', ' ')}`);
  if (row.pair === true) said.push('Sold as a pair');
  if (row.attachesTo !== undefined) said.push(`Attaches to a ${row.attachesTo}`);
  if (row.trailing === true) said.push('Trails below');
  if (row.acceptsSurfaceObjects === true) said.push('Holds a shelf object');
  if (row.acceptsHungItems === true) said.push('Things hang from it');
  return said;
}

/** One piece of the list: its drawing as the planner draws it, then what the list says about it. */
function ObjectTile({ entry, scale }: { entry: WallObjectEntry; scale: number }) {
  const pxPerUnit = scale / 16;
  const size = formatDocSize(inchesRounded(entry.row.sizeInches.w), inchesRounded(entry.row.sizeInches.h), 'imperial');
  return (
    <figure data-testid="object-tile" data-id={entry.id} className="flex min-w-28 flex-col items-start gap-1.5">
      <ObjectThumb
        w={entry.w * pxPerUnit}
        h={entry.h * pxPerUnit}
        item={{
          id: entry.id as ItemId,
          rect: { x: 0, y: 0, w: entry.w, h: entry.h } as never,
          shape: entry.shape,
          cornerRadius: null,
          points: entry.points === null ? null : [...entry.points],
          rotation: 0,
          catalogRef: { id: entry.id, category: entry.category, name: entry.name, coreRatio: entry.coreRatio },
          colorFamily: entry.families[0] ?? null,
        }}
      />
      <figcaption className="max-w-44 text-xs leading-snug">
        <div className="font-medium">{entry.name}</div>
        <div className="text-muted-foreground">
          {size}, {entry.row.sizeInches.d}" deep · {OBJECT_SHAPE_NAMES[entry.shape]}
          {entry.row.shape !== entry.shape && ` (listed as ${entry.row.shape})`}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
          {entry.families.map((family) => (
            <span key={family} className="inline-flex items-center gap-1">
              <span aria-hidden className="inline-block size-2.5 rounded-full border" style={{ background: COLOR_FAMILY_SWATCH[family] }} />
              {family}
            </span>
          ))}
        </div>
        <div className="text-muted-foreground">{PLACEMENT_NAMES[entry.placement]}</div>
        {entry.signature.length > 0 && <div>Signature: {entry.signature.map(lookName).join(', ')}</div>}
        {entry.worksWith.length > 0 && <div className="text-muted-foreground">Works with: {entry.worksWith.map(lookName).join(', ')}</div>}
        {extras(entry).map((text) => (
          <div key={text} className="text-muted-foreground">
            {text}
          </div>
        ))}
        {entry.row.notes !== undefined && <div className="text-muted-foreground italic">{entry.row.notes}</div>}
        <div className="text-muted-foreground/70">{entry.id}</div>
      </figcaption>
    </figure>
  );
}

/**
 * QA for the object list (`items/wall-objects.json`): every piece drawn as the planner draws
 * it, by category, all at one scale. Reached at `#/objects` only.
 */
export function ObjectsPage() {
  const [look, setLook] = useState<LookId | 'all'>('all');
  const [placement, setPlacement] = useState<WallObjectEntry['placement'] | 'all'>('all');
  const [family, setFamily] = useState('all');
  const [scale, setScale] = useState(6);

  const families = useMemo(() => [...new Set(entries.flatMap((e) => e.families))].sort(), []);
  const groups = useMemo(() => {
    const kept = entries.filter(
      (e) =>
        (look === 'all' || e.signature.includes(look) || e.worksWith.includes(look)) &&
        (placement === 'all' || e.placement === placement) &&
        (family === 'all' || e.families.some((f) => f === family)),
    );
    return WALL_OBJECTS.categories.map((category) => ({ category, entries: kept.filter((e) => e.category === category) })).filter((g) => g.entries.length > 0);
  }, [look, placement, family]);
  const showing = groups.reduce((n, g) => n + g.entries.length, 0);

  return (
    <main className="mx-auto max-w-[1600px] p-6">
      <header className="sticky top-0 z-10 -mx-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-b bg-background px-6 py-3">
        <h1 className="text-lg font-semibold">Object inventory</h1>
        <p data-testid="object-counts" className="text-sm text-muted-foreground">
          {entries.length} objects · {WALL_OBJECTS.categories.length} categories
          {showing !== entries.length && ` · showing ${showing}`}
        </p>
        <label className="ml-auto flex items-center gap-2 text-sm">
          Look
          <select className={selectClass} value={look} onChange={(e) => setLook(e.target.value as LookId | 'all')}>
            <option value="all">All</option>
            {LOOKS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Colour
          <select className={selectClass} value={family} onChange={(e) => setFamily(e.target.value)}>
            <option value="all">All</option>
            {families.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Placement
          <select className={selectClass} value={placement} onChange={(e) => setPlacement(e.target.value as WallObjectEntry['placement'] | 'all')}>
            <option value="all">All</option>
            <option value="wall">{PLACEMENT_NAMES.wall}</option>
            <option value="surface">{PLACEMENT_NAMES.surface}</option>
            <option value="rod">{PLACEMENT_NAMES.rod}</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Scale
          <input type="range" min={3} max={16} step={1} value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          <span className="w-16 text-muted-foreground tabular-nums">{scale} px/in</span>
        </label>
      </header>

      {groups.length === 0 && <p className="py-10 text-sm text-muted-foreground">No objects match.</p>}

      {groups.map((group) => (
        <section key={group.category} data-testid="object-category" className="border-b py-6">
          <h2 className="mb-4 text-base font-semibold">
            {WALL_OBJECT_CATEGORY_NAMES[group.category]} <span className="font-normal text-muted-foreground">({group.entries.length})</span>
          </h2>
          <div className="flex flex-wrap items-start gap-x-6 gap-y-5">
            {group.entries.map((entry) => (
              <ObjectTile key={entry.id} entry={entry} scale={scale} />
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
