import type { FillLook, SizePreference } from '@salon/layout';
import type { ReactNode } from 'react';
import type { FillContents, FillDensity } from '../doc/toFillRequest';

/**
 * The small drawings on the fill wizard's choice cards: a wall seen from the front, with the
 * frames each answer would give it. Drawn in `currentColor` on a 120 × 72 box, so a card's
 * text colour is the drawing's colour. Every drawing is decoration: the card's words say it.
 */

type Box = readonly [x: number, y: number, w: number, h: number];

const W = 120;
const H = 72;

/** A frame: a light face inside a darker border, so frames read as frames at a glance. */
function Frames({ boxes }: { boxes: readonly Box[] }) {
  return (
    <>
      {boxes.map(([x, y, w, h], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} rx={0.75} className="fill-background stroke-current" strokeWidth={1.25} />
      ))}
    </>
  );
}

/** The wall the frames hang on: a quiet panel the size of the box. */
function Wall({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" focusable="false">
      <rect x={0.5} y={0.5} width={W - 1} height={H - 1} rx={4} className="fill-current opacity-[0.06]" />
      {children}
    </svg>
  );
}

// ── Frame size ────────────────────────────────────────────────────

const SIZE_BOXES: Readonly<Record<'medium' | 'larger', readonly Box[]>> = {
  // Many mid frames in two rows.
  medium: [
    [14, 12, 16, 21],
    [35, 15, 20, 15],
    [60, 12, 16, 21],
    [81, 14, 24, 17],
    [17, 39, 22, 17],
    [44, 36, 14, 21],
    [63, 39, 20, 17],
    [88, 36, 16, 21],
  ],
  // Fewer, larger frames.
  larger: [
    [14, 11, 30, 40],
    [50, 11, 38, 26],
    [94, 11, 13, 18],
    [50, 43, 18, 18],
    [74, 43, 33, 18],
  ],
};

export function SizeArt({ value }: { value: SizePreference }) {
  return (
    <Wall>
      <Frames boxes={SIZE_BOXES[value === 'larger' ? 'larger' : 'medium']} />
    </Wall>
  );
}

// ── Look ──────────────────────────────────────────────────────────

const LOOK_BOXES: Readonly<Record<FillLook, readonly Box[]>> = {
  // Rows and columns that line up, one size repeated.
  grid: [
    [16, 12, 18, 21],
    [40, 12, 18, 21],
    [64, 12, 18, 21],
    [88, 12, 18, 21],
    [16, 39, 18, 21],
    [40, 39, 18, 21],
    [64, 39, 18, 21],
    [88, 39, 18, 21],
  ],
  // Rows of different heights; widths change along each row, so the columns do not line up.
  mixed: [
    [12, 12, 26, 18],
    [43, 12, 14, 18],
    [62, 12, 22, 18],
    [89, 12, 19, 18],
    [12, 36, 15, 24],
    [32, 36, 30, 24],
    [67, 36, 17, 24],
    [89, 36, 19, 24],
  ],
  // A salon hang: a couple of large frames, smaller ones gathered round, no rows across.
  organic: [
    [38, 14, 30, 38],
    [73, 20, 22, 17],
    [73, 42, 15, 19],
    [93, 42, 13, 13],
    [20, 10, 13, 17],
    [14, 32, 19, 15],
    [22, 52, 11, 11],
    [100, 14, 9, 12],
  ],
};

export function LookArt({ value }: { value: FillLook }) {
  return (
    <Wall>
      <Frames boxes={LOOK_BOXES[value]} />
    </Wall>
  );
}

// ── Density ───────────────────────────────────────────────────────

/** One block of frames, the same in each drawing: only the space between them changes. */
function densityBoxes(gap: number): Box[] {
  const cols = [14, 20, 14, 18];
  const rows = [20, 16];
  const width = cols.reduce((a, b) => a + b, 0) + gap * (cols.length - 1);
  const height = rows.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
  const left = (W - width) / 2;
  const top = (H - height) / 2;
  const out: Box[] = [];
  let y = top;
  for (const rh of rows) {
    let x = left;
    for (const cw of cols) {
      out.push([x, y, cw, rh]);
      x += cw + gap;
    }
    y += rh + gap;
  }
  return out;
}

const DENSITY_GAP: Readonly<Record<FillDensity, number>> = {
  airy: 9,
  balanced: 5,
  packed: 2,
};

export function DensityArt({ value }: { value: FillDensity }) {
  return (
    <Wall>
      <Frames boxes={densityBoxes(DENSITY_GAP[value])} />
    </Wall>
  );
}

// ── Photographs or artwork ────────────────────────────────────────

/** How many of the four frames in the drawing are photographs. */
const PHOTOS_OF_FOUR: Readonly<Record<FillContents, number>> = {
  photos: 4,
  'mostly-photos': 3,
  even: 2,
  'mostly-art': 1,
  art: 0,
};

/** A photograph: a mat, and a little landscape in the opening. */
function Photo({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={22} height={28} rx={0.75} className="fill-background stroke-current" strokeWidth={1.25} />
      <rect x={5} y={6} width={12} height={16} className="fill-current opacity-[0.12]" />
      <circle cx={13.5} cy={10} r={1.6} className="fill-current opacity-60" />
      <path d="M5 22 L9.5 15 L12.5 19 L14.5 16.5 L17 22 Z" className="fill-current opacity-60" />
    </g>
  );
}

/** Artwork: no mat, a bolder abstract shape filling the frame. */
function Art({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={22} height={28} rx={0.75} className="fill-background stroke-current" strokeWidth={1.25} />
      <circle cx={9} cy={11} r={5.5} className="fill-current opacity-45" />
      <path d="M2 27 C 8 17, 14 25, 21 15 L21 27 Z" className="fill-current opacity-70" />
    </g>
  );
}

export function ContentsArt({ value }: { value: FillContents }) {
  const photos = PHOTOS_OF_FOUR[value];
  const xs = [9, 35, 63, 89];
  return <Wall>{xs.map((x, i) => (i < photos ? <Photo key={i} x={x} y={22} /> : <Art key={i} x={x} y={22} />))}</Wall>;
}
