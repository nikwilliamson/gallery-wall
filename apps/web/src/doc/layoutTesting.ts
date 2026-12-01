/** Test support for auto-distribute: walls with a door, a switch and a vent, and frames by the dozen. Not used by the app. */
import { inches, rect } from '@salon/geometry';
import { createEmptyDoc, createFrame } from './defaults';
import { newFixtureId, newItemId } from './ids';
import type { FixtureId, ItemId, WallDoc } from './types';

export const itemId = (raw: string): ItemId => newItemId(() => raw);
export const fixtureId = (raw: string): FixtureId => newFixtureId(() => raw);

/** A 144" x 96" wall with a 4" baseboard, a door at the left, a switch beside it and a vent high on the right. */
export function doorWall(): WallDoc {
  const doc = createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' });
  doc.wall = { ...doc.wall, trim: { baseboard: { height: inches(4), keepOut: true }, crown: null, chairRail: null } };
  const door = fixtureId('door');
  const plate = fixtureId('switch');
  const vent = fixtureId('vent');
  doc.fixtures[door] = { type: 'door', id: door, label: 'Door', x: inches(8), width: inches(32), height: inches(80), casingWidth: inches(3) };
  doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Single switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(52), inches(46), 44, 72) };
  doc.fixtures[vent] = { type: 'fixture', id: vent, label: 'Supply vent', preset: 'vent-supply', shape: 'rect', rect: rect(inches(110), inches(84), inches(12), inches(6)) };
  return doc;
}

export interface FrameSpec {
  readonly id: string;
  /** Inches: left and bottom edges, then size. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly locked?: boolean;
}

export function addFrames(doc: WallDoc, frames: readonly FrameSpec[]): WallDoc {
  for (const f of frames) {
    const frame = createFrame(rect(inches(f.x), inches(f.y), inches(f.w), inches(f.h)), { id: itemId(f.id), label: `Frame ${f.id}`, locked: f.locked ?? false });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  return doc;
}

/** `n` frames of one size, named f1…fn, piled up in a loose diagonal so every one starts somewhere different. */
export function pile(n: number, w = 8, h = 10): FrameSpec[] {
  return Array.from({ length: n }, (_, i) => ({ id: `f${i + 1}`, x: 50 + i * 3, y: 20 + i * 2, w, h }));
}

/** Twelve frames of mixed sizes, m1…m12. */
export function mixedDozen(): FrameSpec[] {
  const sizes: ReadonlyArray<readonly [number, number]> = [
    [16, 20],
    [11, 14],
    [11, 14],
    [14, 11],
    [8, 10],
    [8, 10],
    [10, 8],
    [8, 10],
    [5, 7],
    [5, 7],
    [7, 5],
    [5, 7],
  ];
  return sizes.map(([w, h], i) => ({ id: `m${i + 1}`, x: 48 + i * 4, y: 12 + i * 3, w, h }));
}

/** Every item's left/bottom corner in inches, by id. */
export function corners(doc: WallDoc): Record<string, [number, number]> {
  return Object.fromEntries(Object.values(doc.items).map((item) => [item.id, [item.rect.x / 16, item.rect.y / 16]]));
}
