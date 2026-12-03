/**
 * A fill as SVG text (pure: no files). The spaces are outlined, obstacles drawn grey (a keep-clear one hatched, a
 * staying piece darker) with their clearance dashed, the must-use frames inked, additions tinted by size band, and
 * the centreline dashed. Exactly one `<rect` per space, obstacle and frame; everything else is a path, line or text.
 */
import { SIZE_BAND_LARGE_ABOVE, SIZE_BAND_SMALL_BELOW, type FillRequest, type FillResult } from '../src';

const IN = 16;
/** Pixels per inch. */
const SCALE = 5;
const MARGIN = 24;
const BAND_TINT = { small: '#fdeccc', medium: '#d6e9d2', large: '#c7d8f0' } as const;

const px = (v: number): string => (+((v / IN) * SCALE).toFixed(2)).toString();
const inches = (v: number): string => (+(v / IN).toFixed(2)).toString();
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function band(w: number, h: number): keyof typeof BAND_TINT {
  const long = Math.max(w, h);
  return long < SIZE_BAND_SMALL_BELOW ? 'small' : long > SIZE_BAND_LARGE_ABOVE ? 'large' : 'medium';
}

export function renderFillSvg(req: FillRequest, result: FillResult, title: string): string {
  const frames = result.ok
    ? [
        ...result.placements.map((p) => {
          const f = req.mustUse.find((m) => m.id === p.id)!;
          return { x: p.x, y: p.y, w: f.w, h: f.h, own: true };
        }),
        ...result.additions.map((a) => ({ x: a.x, y: a.y, w: a.w, h: a.h, own: false })),
      ]
    : [];
  const boxes = [...req.spaces.map((s) => s.rect), ...req.obstacles.map((o) => o.rect), ...frames];
  const x0 = Math.min(...boxes.map((b) => b.x));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  const width = Math.max(480, Math.ceil(((x1 - x0) / IN) * SCALE) + 2 * MARGIN); // wide enough for the caption
  const height = Math.ceil(((y1 - y0) / IN) * SCALE) + 2 * MARGIN + 20;
  const X = (x: number): string => px(x - x0 + MARGIN * (IN / SCALE));
  const Y = (y: number): string => px(y1 - y + MARGIN * (IN / SCALE));
  const box = (b: { x: number; y: number; w: number; h: number }, attrs: string): string =>
    `<rect x="${X(b.x)}" y="${Y(b.y + b.h)}" width="${px(b.w)}" height="${px(b.h)}" ${attrs}/>`;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif" style="background:#f6f3ec">`,
    `<defs><pattern id="keep-clear" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V8" stroke="#b9a8a8" stroke-width="2"/></pattern></defs>`,
  );
  for (const s of req.spaces) out.push(box(s.rect, 'fill="none" stroke="#5a9a5a" stroke-width="1" stroke-dasharray="6 4"'));
  for (const o of req.obstacles) {
    const c = o.clearance;
    const r = o.rect;
    if (c > 0) {
      out.push(`<path d="M${X(r.x - c)} ${Y(r.y - c)}H${X(r.x + r.w + c)}V${Y(r.y + r.h + c)}H${X(r.x - c)}Z" fill="none" stroke="#c88" stroke-dasharray="3 3"/>`);
    }
    const style = o.role === 'void' ? 'fill="url(#keep-clear)" stroke="#a99"' : o.role === 'piece' ? 'fill="#777" stroke="#444"' : 'fill="#cfcfcf" stroke="#999"';
    out.push(box(r, style));
  }
  const line = Y(req.options.anchorY);
  out.push(`<path d="M0 ${line}H${width}" stroke="#3366cc" stroke-dasharray="6 4" fill="none"/>`);
  for (const f of frames) {
    out.push(box(f, f.own ? 'fill="#1f2a44" stroke="#0b1020" stroke-width="2"' : `fill="${BAND_TINT[band(f.w, f.h)]}" stroke="#333" stroke-width="1"`));
    if (!f.own && f.w >= 7 * IN && f.h >= 5 * IN) {
      out.push(`<text x="${(+X(f.x + f.w / 2)).toFixed(1)}" y="${(+Y(f.y + f.h / 2) + 3).toFixed(1)}" text-anchor="middle" font-size="9" fill="#333">${inches(f.w)}x${inches(f.h)}</text>`);
    }
  }
  const note = result.ok
    ? `entry ${result.variants.index + 1}/${result.variants.count}, ${result.additions.length} added, $${(result.costCents / 100).toFixed(0)}`
    : `failed: ${result.reason}`;
  out.push(`<text x="${MARGIN}" y="${height - 8}" font-size="12" fill="#222">${esc(`${title} - ${note}`)}</text>`, '</svg>');
  return out.join('\n');
}
