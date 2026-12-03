/**
 * The tint for a piece's opening: one of `tints`, picked by a hash of the piece's id, so a
 * piece keeps its tint from render to render, across reloads and in the PNG export.
 */
export function artTint(id: string, tints: readonly string[]): string {
  // FNV-1a, 32-bit.
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return tints[(hash >>> 0) % tints.length] ?? '';
}
