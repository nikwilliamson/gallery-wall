import { useRef } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { shortcutSections, type ChordText } from '../interaction/keymap';
import { uiStore, useUiStore } from '../store/useUiStore';
import { isApplePlatform } from './platform';

function Keys({ chord }: { chord: ChordText }) {
  return (
    <kbd className="rounded-sm border bg-muted px-1.5 py-0.5 font-sans text-xs whitespace-nowrap text-foreground">
      {/* Symbols for the eye, words for a screen reader. */}
      <span aria-hidden>{chord.text}</span>
      <span className="sr-only">{chord.spoken}</span>
    </kbd>
  );
}

/** What the keyboard does that is not a chord in the keymap: moving about the Layers panel, and the mouse's modifier keys. */
const other = (mac: boolean): ReadonlyArray<{ title: string; rows: ReadonlyArray<[string, string]> }> => [
  {
    title: 'In the Layers panel',
    rows: [
      ['Move between rows', '↑ ↓ Home End'],
      ['Select the row in focus', 'Enter or Space'],
      ['Move the selected piece or area', 'Arrow keys, as above'],
      ['Let go, so the arrows move between rows again', 'Esc'],
    ],
  },
  {
    title: 'With the mouse',
    rows: [
      ['Pan', 'Space + drag, or middle button'],
      ['Zoom', 'Scroll or pinch'],
      ['Add to or take from the selection', 'Shift + click'],
      ['Duplicate while dragging', `${mac ? 'Option' : 'Alt'} + drag`],
      ['Drag without snapping', `Hold ${mac ? 'Command' : 'Ctrl'}`],
    ],
  },
];

/**
 * Every keyboard shortcut, read off the keymap table (`shortcutSections`) so the dialog
 * cannot drift from what the keys do, with the modifier names of this platform. Opened with
 * `?` or from the File menu.
 */
export function ShortcutsDialog() {
  const open = useUiStore((s) => s.shortcutsOpen);
  const mac = isApplePlatform();
  const sections = shortcutSections(mac);
  /** What had focus when the dialog opened: a Layers row, the canvas, the File button. Focus goes back there. */
  const opener = useRef<Element | null>(null);
  return (
    <Dialog open={open} onOpenChange={(next) => uiStore.getState().setShortcutsOpen(next)}>
      <DialogContent
        data-testid="shortcuts"
        className="max-h-[min(40rem,calc(100dvh-2rem))] overflow-y-auto sm:max-w-xl"
        // The dialog has no trigger button for focus to return to (it opens from a key), so it is put back by hand.
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const was = opener.current;
          opener.current = null;
          if (was instanceof HTMLElement && was.isConnected && was !== document.body) was.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>They act on whatever is selected, on the wall or in Layers.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {sections.map(({ section, rows }) => (
            <section key={section} aria-labelledby={`shortcuts-${section}`} className="break-inside-avoid">
              <h3 id={`shortcuts-${section}`} className="mb-1.5 text-xs font-medium text-muted-foreground">
                {section}
              </h3>
              <dl className="flex flex-col gap-1.5">
                {rows.map((row) => (
                  <div key={row.label} data-shortcut={row.label} className="flex items-start justify-between gap-3">
                    <dt className="min-w-0 text-sm">{row.label}</dt>
                    <dd className="flex shrink-0 flex-wrap justify-end gap-1">
                      {row.chords.map((chord) => (
                        <Keys key={chord.text} chord={chord} />
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          {other(mac).map(({ title, rows }) => (
            <section key={title} aria-labelledby={`shortcuts-${title}`}>
              <h3 id={`shortcuts-${title}`} className="mb-1.5 text-xs font-medium text-muted-foreground">
                {title}
              </h3>
              <dl className="flex flex-col gap-1.5">
                {rows.map(([label, keys]) => (
                  <div key={label} className="flex items-start justify-between gap-3">
                    <dt className="min-w-0 text-sm">{label}</dt>
                    <dd className="shrink-0 text-right text-xs text-muted-foreground">{keys}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
