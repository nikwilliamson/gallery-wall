import { expect, test, type Page } from '@playwright/test';
import { canvasSettled, clearSavedWalls, gotoBlankWall } from '../helpers';

/**
 * Spike S3: what one frame of a drag costs on a wall with 200 pieces, snapping on
 * (docs/spikes/S3-snapping.md). The wall is built by cloning one saved frame 200 times in
 * IndexedDB; one piece is then dragged across it, one pointer move per animation frame,
 * with Chrome tracing on. Reported per move: all main-thread work until the next move
 * ("frame": script, style, layout, paint, commit), the pointermove dispatch alone
 * ("handler") and the rendering part of the frame.
 */

const SX = 16;
const WALL = { w: 320, h: 120 };
const COLS = 25;
const ROWS = 8;
const MOVES = 120;

interface TraceEvent {
  name: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  args?: { data?: { type?: string } };
}

/** Replaces the saved wall's items with a 25 x 8 grid of copies of its one frame, on a bigger wall. */
async function seedWall(page: Page): Promise<void> {
  await page.evaluate(
    ({ sx, wall, cols, rows }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('salon');
        open.onerror = () => reject(open.error ?? new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction('docs', 'readwrite');
          const store = tx.objectStore('docs');
          const all = store.getAll();
          all.onsuccess = () => {
            const doc = all.result[0];
            const template = Object.values(doc.items)[0] as { rect: { w: number; h: number } };
            doc.wall.width = wall.w * sx;
            doc.wall.heightLeft = wall.h * sx;
            doc.wall.heightRight = wall.h * sx;
            doc.items = {};
            doc.itemOrder = [];
            for (let row = 0; row < rows; row++) {
              for (let col = 0; col < cols; col++) {
                const id = `perf-${row}-${col}`;
                const rect = { ...template.rect, x: (6 + col * 12) * sx, y: (10 + row * 13) * sx };
                doc.items[id] = { ...template, id, label: id, rect };
                doc.itemOrder.push(id);
              }
            }
            store.put(doc, doc.id);
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error ?? new Error('put failed'));
        };
      }),
    { sx: SX, wall: WALL, cols: COLS, rows: ROWS },
  );
}

const nextFrame = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

function stats(values: number[]): { mean: number; p95: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, v) => sum + v, 0) / Math.max(1, sorted.length);
  return { mean, p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0, max: sorted.at(-1) ?? 0 };
}

const RENDERING = new Set(['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'Commit']);

function analyse(events: TraceEvent[]): { frame: number[]; handler: number[]; rendering: number[] } {
  const moves = events.filter((e) => e.name === 'EventDispatch' && e.ph === 'X' && e.args?.data?.type === 'pointermove');
  const first = moves[0];
  if (first === undefined) throw new Error('no pointermove in the trace');
  const main = events.filter((e) => e.pid === first.pid && e.tid === first.tid && e.ph === 'X');
  const tasks = main.filter((e) => e.name === 'RunTask');
  const rendering = main.filter((e) => RENDERING.has(e.name));
  const within = (list: TraceEvent[], from: number, to: number): number =>
    list.filter((e) => e.ts >= from && e.ts < to).reduce((sum, e) => sum + (e.dur ?? 0), 0) / 1000;
  /** When the task running at `ts` started. */
  const taskStart = (ts: number): number => tasks.reduce((best, t) => (t.ts <= ts && t.ts > best ? t.ts : best), 0) || ts;
  const out = { frame: [] as number[], handler: [] as number[], rendering: [] as number[] };
  moves.forEach((move, i) => {
    const next = moves[i + 1];
    if (next === undefined) return;
    // From the task that carries this move to the task that carries the next.
    const start = taskStart(move.ts);
    const end = taskStart(next.ts);
    out.frame.push(within(tasks, start, end));
    out.handler.push((move.dur ?? 0) / 1000);
    out.rendering.push(within(rendering, start, end));
  });
  return out;
}

/** S3_DEBUG=1: where the main thread's time went, by trace event name, per pointer move. */
function breakdown(events: TraceEvent[]): string {
  const moves = events.filter((e) => e.name === 'EventDispatch' && e.ph === 'X' && e.args?.data?.type === 'pointermove');
  const first = moves[0];
  const last = moves.at(-1);
  if (first === undefined || last === undefined) return 'no moves';
  const totals = new Map<string, number>();
  for (const e of events) {
    if (e.pid !== first.pid || e.tid !== first.tid || e.ph !== 'X' || e.ts < first.ts || e.ts > last.ts) continue;
    totals.set(e.name, (totals.get(e.name) ?? 0) + (e.dur ?? 0) / 1000);
  }
  return [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([name, ms]) => `    ${name.padEnd(28)} ${(ms / moves.length).toFixed(3)} ms/move`)
    .join('\n');
}

test('S3: frame cost of dragging one piece across a wall of 200', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await clearSavedWalls(page);
  // The blank wall, as when these numbers were first recorded: no wall features, nothing but the 200 pieces.
  await gotoBlankWall(page);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await page.getByRole('region', { name: 'Library' }).locator('[data-piece="frame:8x10"]').click();
  await expect(page.locator('svg [data-kind="item"]')).toHaveCount(1);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await seedWall(page);
  await page.reload();
  await expect(page.locator('svg [data-kind="item"]')).toHaveCount(COLS * ROWS);
  await canvasSettled(page);

  const wall = await page.locator('svg [data-layer="wall"] [data-part="surface"]').boundingBox();
  if (wall === null) throw new Error('the wall is not drawn');
  const px = wall.width / WALL.w;
  const at = (xIn: number, yIn: number) => ({ x: wall.x + xIn * px, y: wall.y + (WALL.h - yIn) * px });

  // S3_SNAP=off holds Cmd/Ctrl for the whole drag: the same frame without the guides.
  const snapping = process.env.S3_SNAP !== 'off';
  const all = { frame: [] as number[], handler: [] as number[], rendering: [] as number[] };
  const lines: string[] = [];
  const line = (name: string, values: number[]): string => {
    const s = stats(values);
    return `${name.padEnd(10)} mean ${s.mean.toFixed(2)} ms   p95 ${s.p95.toFixed(2)} ms   max ${s.max.toFixed(2)} ms`;
  };

  // Three drags of a piece from column 1, each 250" right with a slow rise, so it crosses every kind of line.
  for (const row of [4, 2, 6]) {
    const from = at(6 + 12 + 4, 10 + row * 13 + 5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    if (!snapping) await page.keyboard.down('ControlOrMeta');
    await page.mouse.move(from.x + 6, from.y, { steps: 3 });
    await expect(page.locator('svg [data-layer="moving"]')).toHaveCount(1);
    // S3_CLEAR=1 lifts the piece clear of the grid first, so no collision changes during the measured part.
    const lift = process.env.S3_CLEAR ? (8 - row) * 13 * px + 2 * px : 0;
    if (lift > 0) await page.mouse.move(from.x + 6, from.y - lift, { steps: 3 });

    // S3_PROFILE=1: a sampling CPU profile of the drag in place of the trace numbers (best
    // against an unminified build: `vite build --minify false`, then `vite preview`).
    const profiler = process.env.S3_PROFILE ? await page.context().newCDPSession(page) : null;
    if (profiler !== null) {
      await profiler.send('Profiler.enable');
      await profiler.send('Profiler.setSamplingInterval', { interval: 100 });
      await profiler.send('Profiler.start');
    }
    await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
    for (let i = 1; i <= MOVES; i++) {
      await page.mouse.move(from.x + 6 + (i * 250 * px) / MOVES, from.y - lift - (i * 5 * px) / MOVES);
      await nextFrame(page);
    }
    const guides = await page.locator('svg [data-layer="guides"] [data-guide]').count();
    const trace = JSON.parse((await browser.stopTracing()).toString('utf8')) as { traceEvents: TraceEvent[] };
    if (profiler !== null) {
      const { profile } = await profiler.send('Profiler.stop');
      const self = new Map<string, number>();
      const dt = profile.timeDeltas ?? [];
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      (profile.samples ?? []).forEach((id, i) => {
        const frame = byId.get(id)?.callFrame;
        if (frame === undefined) return;
        const key = `${frame.functionName || '(anonymous)'} ${frame.url.split('/').pop() ?? ''}:${frame.lineNumber}`;
        self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
      });
      const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 30);
      console.log(top.map(([name, ms]) => `    ${(ms / MOVES).toFixed(3)} ms/move  ${name}`).join('\n'));
    }
    await page.mouse.up();
    if (!snapping) await page.keyboard.up('ControlOrMeta');

    if (process.env.S3_DEBUG) console.log(breakdown(trace.traceEvents));
    const run = analyse(trace.traceEvents);
    all.frame.push(...run.frame);
    all.handler.push(...run.handler);
    all.rendering.push(...run.rendering);
    lines.push(`  drag from row ${row}: frame mean ${stats(run.frame).mean.toFixed(2)} ms, p95 ${stats(run.frame).p95.toFixed(2)} ms (${guides} guides showing at the end)`);
  }

  console.log(
    [
      `S3 drag over ${COLS * ROWS} pieces, snapping ${snapping ? 'on' : 'off'}, ${all.frame.length} moves (${Math.round(wall.width)} px wall, ${px.toFixed(2)} px/in)`,
      line('frame', all.frame),
      line('handler', all.handler),
      line('rendering', all.rendering),
      ...lines,
    ].join('\n'),
  );
  expect(all.frame.length).toBeGreaterThan(MOVES);
});
