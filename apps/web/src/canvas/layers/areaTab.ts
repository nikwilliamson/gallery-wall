/**
 * Where an area's name tab goes (`AreasLayer`). Pure: SVG units, +y down, the wall's top
 * edge at `wallTop` (0 on the canvas).
 */

/**
 * The top of the tab of an area whose outline's top edge is at `areaTop`. The tab sits just
 * ABOVE the outline, its bottom on the outline's top edge, so frames hung inside the area
 * never cover it. An area that reaches so near the ceiling that the tab would run off the
 * top of the wall gets it just inside instead, at the outline's top edge.
 */
export function areaTabTop(areaTop: number, tabHeight: number, wallTop = 0): { y: number; outside: boolean } {
  const above = areaTop - tabHeight;
  return above >= wallTop ? { y: above, outside: true } : { y: areaTop, outside: false };
}
