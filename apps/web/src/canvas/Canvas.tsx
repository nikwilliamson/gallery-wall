import { fixtureRect, wallBounds } from '@salon/geometry';
import { Minus, PersonStanding, Plus, Sofa } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { selectCollisions, severityByItem } from '../doc/collisions';
import { describeWall, formatDocSize } from '../doc/display';
import { fixtureList } from '../doc/fixtures';
import { isFeatureOffWall } from '../doc/offWall';
import { groupOf } from '../doc/groups';
import type { GroupId } from '../doc/types';
import type { SelectableId } from '../store/uiStore';
import { CANVAS_SURFACE_ID, canvasTabOrder, firstMember, leaveGroupStep, nextInTabOrder, selectionAnnouncement } from '../interaction/canvasFocus';
import { canEditFixtures, liveEnteredGroup } from '../interaction/selection';
import { useDocStore } from '../store/useDocStore';
import { useTransientStore } from '../store/useTransientStore';
import { uiStore, useUiStore } from '../store/useUiStore';
import { useWallEditStore, wallEditStore } from '../wallEdit/useWallEditStore';
import { GestureOverlay } from './layers/GestureOverlay';
import { LockBadge, OffWallMark } from './layers/GuidesLayer';
import { cueX, SCALE_CUE_KINDS, type ScaleCueKind } from './scaleCue';
import { setCanvasSurface } from './surface';
import { canvasTheme } from './theme';
import { useCanvasPointer } from './useCanvasPointer';
import { useMoveTransform } from './useMoveTransform';
import { usePanZoom } from './usePanZoom';
import { useScaleCueDrag } from './useScaleCueDrag';
import { fitToView, visibleSvgBox, zoomAt, type Size, type ZoomLimits } from './viewport';
import { WallSvg } from './WallSvg';
import { Segmented, SegmentedItem } from '../ui/Segmented';
import { CHIP_SEGMENT_ON, CHIP_SEGMENTS } from '../ui/states';
import { CanvasChip } from '../ui/CanvasChip';

/** Clear space around the wall at fit-to-view, in screen pixels. */
const FIT_PADDING_PX = 32;
/** Zoom range, as multiples of the fit-to-view zoom (25% to 3200%). */
const MIN_ZOOM_OF_FIT = 0.25;
const MAX_ZOOM_OF_FIT = 32;
/** One press of the zoom buttons. */
const BUTTON_ZOOM_STEP = 1.25;

const CUE_BUTTONS: Record<ScaleCueKind, { label: string; tip: string; Icon: typeof Sofa }> = {
  person: { label: 'Person', tip: "Show a 6' person for scale", Icon: PersonStanding },
  sofa: { label: 'Sofa', tip: 'Show an 84" sofa for scale', Icon: Sofa },
};

/**
 * The scale cue switch (WALL-6): none, a person or a sofa. One of a pair is on at most, and
 * pressing the one that is on turns it off.
 */
function ScaleCueToggle() {
  const kind = useUiStore((s) => s.scaleCue.kind);
  return (
    <Segmented
      type="single"
      variant="default"
      aria-label="Scale cue"
      className={CHIP_SEGMENTS}
      value={kind ?? ''}
      onValueChange={(value) => {
        const ui = uiStore.getState();
        ui.setScaleCue({ ...ui.scaleCue, kind: SCALE_CUE_KINDS.find((k) => k === value) ?? null });
      }}
    >
      {SCALE_CUE_KINDS.map((k) => {
        const { label, tip, Icon } = CUE_BUTTONS[k];
        return (
          <Tooltip key={k}>
            <TooltipTrigger asChild>
              {/* The tooltip writes its own data-state on this button, so the pressed look is keyed on aria-checked. */}
              <SegmentedItem value={k} aria-label={label} className={`size-7 min-w-0 px-0 ${CHIP_SEGMENT_ON}`}>
                <Icon />
              </SegmentedItem>
            </TooltipTrigger>
            <TooltipContent>{kind === k ? 'Hide the scale cue' : tip}</TooltipContent>
          </Tooltip>
        );
      })}
    </Segmented>
  );
}

/**
 * The centre pane: the wall SVG plus zoom and pan. Owns the viewport (kept in the UI store)
 * and re-fits the wall whenever the pane is resized or the wall changes size.
 * The zoom readout is relative to fit-to-view: 100% means the whole wall just fits.
 */
export function Canvas() {
  const doc = useDocStore((s) => s.doc);
  const viewport = useUiStore((s) => s.viewport);
  const selection = useUiStore((s) => s.selection);
  const keyObjectId = useUiStore((s) => s.keyObjectId);
  const enteredGroupId = useUiStore((s) => s.enteredGroupId);
  const notice = useUiStore((s) => s.notice);
  const cue = useUiStore((s) => s.scaleCue);
  // Outside the wall-features step the wall features are locked.
  const fixturesEditable = useWallEditStore(canEditFixtures);
  // The empty-wall hint is for planning: a setup step says what to do itself.
  const planning = useWallEditStore((s) => s.mode === 'planning');
  // The drag's offset, the guides, the marquee and the library ghost are deliberately not
  // read here: they change on every pointer move, and the moving layer and the overlay
  // follow them without this re-rendering.
  const moving = useTransientStore((s) => s.moving);
  const moveCollisions = useTransientStore((s) => s.moveCollisions);
  const hoverLockedId = useTransientStore((s) => s.hoverLockedId);
  // A resize redraws its one piece on every frame, so the wall does follow this.
  const resizing = useTransientStore((s) => s.resizing);
  const resizeCollisions = useTransientStore((s) => s.resizeCollisions);
  const movingRef = useMoveTransform();
  const surface = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Size | null>(null);

  const { w: wallW, h: wallH } = wallBounds(doc.wall);

  useLayoutEffect(() => {
    const el = surface.current;
    if (el === null) return;
    const measure = (): void => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setView((prev) => (prev?.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Gestures that start in the library need to find the wall under the pointer.
  useEffect(() => {
    setCanvasSurface(surface.current);
    return () => setCanvasSurface(null);
  }, []);

  const fit = useMemo(
    () => (view === null ? null : fitToView({ x: 0, y: 0, w: wallW, h: wallH }, view, FIT_PADDING_PX)),
    [view, wallW, wallH],
  );
  const limits = useMemo<ZoomLimits>(() => {
    const zoom = fit?.zoom ?? 1;
    return { min: zoom * MIN_ZOOM_OF_FIT, max: zoom * MAX_ZOOM_OF_FIT };
  }, [fit]);

  // First load, pane resize and wall resize all land here.
  useLayoutEffect(() => {
    if (fit !== null) uiStore.getState().setViewport(fit);
  }, [fit]);
  // Another wall of the same size was opened: the viewport was dropped with the old wall, and nothing above changed.
  useLayoutEffect(() => {
    if (fit !== null && viewport === null) uiStore.getState().setViewport(fit);
  }, [fit, viewport]);

  const { spaceHeld, panning, spaceDown, handlers: panHandlers } = usePanZoom(surface, limits);
  // While space is held the primary button pans, so it does not select or move anything.
  const objectHandlers = useCanvasPointer(view, !spaceHeld);
  // A press on the scale cue slides it along the floor and is nothing else: no selection, no marquee.
  const cueDrag = useScaleCueDrag(wallW);
  const handlers = {
    onPointerDown(e: ReactPointerEvent<HTMLElement>): void {
      // With Space down (wherever focus was when it went down) or the middle button, the press pans and is nothing else.
      if (!spaceDown() && cueDrag.onPointerDown(e)) return;
      if (panHandlers.onPointerDown(e)) return;
      objectHandlers.onPointerDown(e);
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>): void {
      if (cueDrag.onPointerMove(e)) return;
      panHandlers.onPointerMove(e);
      objectHandlers.onPointerMove(e);
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>): void {
      if (cueDrag.onPointerUp(e)) return;
      panHandlers.onPointerUp(e);
      objectHandlers.onPointerUp(e);
    },
    onPointerCancel(e: ReactPointerEvent<HTMLElement>): void {
      if (cueDrag.onPointerCancel(e)) return;
      panHandlers.onPointerCancel(e);
      objectHandlers.onPointerCancel(e);
    },
    onPointerLeave: objectHandlers.onPointerLeave,
    onDoubleClick: objectHandlers.onDoubleClick,
  };

  // What a screen reader is told about the last selection made from the keyboard. It is written by the key handlers only,
  // and dropped when the selection changes any other way, so a click, a drag or an edit never re-announces.
  const [announced, setAnnounced] = useState('');
  const keyed = useRef<readonly string[] | null>(null);
  useEffect(() => {
    if (selection !== keyed.current) setAnnounced('');
  }, [selection]);

  const pick = (id: string, enterGroup: string | null | undefined, prefix = ''): void => {
    const ui = uiStore.getState();
    const access = wallEditStore.getState();
    // An area or a wall feature is never in a group: picking one leaves whatever group was entered.
    const isUnit = doc.items[id as keyof typeof doc.items] !== undefined || groupOf(doc, id) !== undefined;
    if (enterGroup !== undefined) ui.setEnteredGroup(enterGroup as GroupId | null);
    else if (!isUnit) ui.setEnteredGroup(null);
    ui.setSelection([id as SelectableId]);
    keyed.current = uiStore.getState().selection;
    setAnnounced(prefix + selectionAnnouncement(doc, [id], access));
  };

  // Tab and Shift+Tab walk the pieces, areas and (on the wall-features step) wall features; Enter on a selected group steps into it.
  // Only while the canvas itself has focus, so a key aimed at a field, a menu or a dialog is never taken. Past either end
  // of a group's members the walk leaves the group; past either end of the wall the key is left alone and focus moves on.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>): void => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const ui = uiStore.getState();
    const access = wallEditStore.getState();
    if (e.key === 'Enter' && !e.shiftKey) {
      const [only] = ui.selection;
      if (ui.selection.length !== 1 || only === undefined || groupOf(doc, only) === undefined) return;
      const member = firstMember(doc, access, only);
      if (member === null) return;
      e.preventDefault();
      pick(member, only, `Entered ${groupOf(doc, only)?.name ?? 'group'}. `);
      return;
    }
    if (e.key !== 'Tab') return;
    const entered = liveEnteredGroup(doc, ui.enteredGroupId);
    let next: { id: string; enteredGroupId?: string | null } | null = null;
    const id = nextInTabOrder(canvasTabOrder(doc, access, ui.enteredGroupId), ui.selection, e.shiftKey);
    if (id !== null) next = { id };
    else if (entered !== null && ui.selection.length > 0) next = leaveGroupStep(doc, access, entered, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    pick(next.id, next.enteredGroupId);
  };

  const zoomBy = (factor: number): void => {
    if (view === null) return;
    const centre = { x: view.width / 2, y: view.height / 2 };
    uiStore.getState().updateViewport((vp) => zoomAt(vp, view, centre, factor, limits));
  };
  const fitNow = (): void => {
    if (fit !== null) uiStore.getState().setViewport(fit);
  };

  const ready = view !== null && viewport !== null && fit !== null;
  const percent = ready ? Math.round((viewport.zoom / fit.zoom) * 100) : 100;
  const cursor = panning ? 'cursor-grabbing' : spaceHeld ? 'cursor-grab' : 'cursor-default';
  // A locked wall feature does not drag, so it does not show the move cursor the fixtures layer gives it.
  const fixtureCursor = fixturesEditable ? '' : '[&_[data-kind=fixture]]:cursor-default';
  // The lock badge on each selected wall feature while they are locked.
  const lockedFixtures = fixturesEditable ? [] : fixtureList(doc).filter((f) => (selection as readonly string[]).includes(f.id));
  // Wall features the wall no longer holds (it was made smaller under them): flagged, in either mode.
  const offWall = useMemo(() => fixtureList(doc).filter((f) => isFeatureOffWall(f, wallBounds(doc.wall))), [doc]);
  const enteredName = enteredGroupId === null ? null : (groupOf(doc, enteredGroupId)?.name ?? null);
  const cueKind = cue.kind;
  const cueAt = cueKind === null ? null : (cueDrag.previewX ?? cueX(cueKind, cue[cueKind], wallW));
  // The same object from render to render while the cue stays put, so the wall is not redrawn for it.
  const scaleCue = useMemo(() => (cueKind === null || cueAt === null ? null : { kind: cueKind, x: cueAt }), [cueKind, cueAt]);
  const pieces = doc.itemOrder.length;
  const label = describeWall(doc.name, wallW, wallH, doc.displayUnit, pieces, severityByItem(selectCollisions(doc)).size);
  // A wall that has been set up and has nothing on it yet says what to do next, while planning only.
  const showHint = ready && pieces === 0 && planning && notice === null;

  return (
    <div className="relative h-full min-h-0 overflow-hidden bg-canvas">
      <div
        ref={surface}
        id={CANVAS_SURFACE_ID}
        role="group"
        aria-label="Wall canvas"
        aria-describedby="canvas-help"
        tabIndex={0}
        data-testid="canvas"
        data-wall-setup={fixturesEditable ? 'true' : undefined}
        className={`absolute inset-0 touch-none outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${cursor} ${fixtureCursor}`}
        onKeyDown={onKeyDown}
        {...handlers}
      >
        {ready && (
          <WallSvg
            doc={doc}
            mode="edit"
            viewBox={visibleSvgBox(viewport, view, wallH)}
            width={view.width}
            height={view.height}
            pxPerUnit={viewport.zoom}
            selection={selection}
            keyObjectId={keyObjectId}
            enteredGroupId={enteredGroupId}
            moving={moving}
            movingRef={movingRef}
            resizing={resizing}
            collisions={moveCollisions ?? resizeCollisions}
            hoverLockedId={hoverLockedId}
            scaleCue={scaleCue}
            label={label}
            overlay={
              <>
                {offWall.map((f) => (
                  <OffWallMark key={f.id} id={f.id} rect={fixtureRect(f)} wallHeight={wallH} theme={canvasTheme} pxPerUnit={viewport.zoom} />
                ))}
                {lockedFixtures.map((f) => (
                  <LockBadge
                    key={f.id}
                    id={f.id}
                    rect={fixtureRect(f)}
                    title="Part of the wall"
                    wallHeight={wallH}
                    theme={canvasTheme}
                    pxPerUnit={viewport.zoom}
                  />
                ))}
                <GestureOverlay doc={doc} selection={selection} fixturesEditable={fixturesEditable} wallHeight={wallH} theme={canvasTheme} pxPerUnit={viewport.zoom} />
              </>
            }
          />
        )}
      </div>

      {/* For a screen reader arriving at the canvas: where the same pieces can be worked from the keyboard. */}
      <p id="canvas-help" className="sr-only">
        A drawing of the wall. Press Tab to select the next piece, area or wall feature, Enter to step into a selected group, and the arrow keys to move it. Press ? for the keyboard
        shortcuts.
      </p>
      <p aria-live="polite" data-testid="canvas-selection-live" className="sr-only">
        {announced}
      </p>

      {showHint && (
        <CanvasChip
          data-testid="empty-hint"
          className="pointer-events-none absolute top-3 left-1/2 max-w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 px-3 py-1.5 text-center"
        >
          Click a size to add a frame, or drag it onto the wall.
        </CanvasChip>
      )}

      {/* Why the last command was refused. It goes when the selection next changes. */}
      {notice !== null && (
        <CanvasChip
          role="status"
          data-testid="canvas-notice"
          className="pointer-events-none absolute top-3 left-1/2 max-w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 px-3 py-1.5 text-center text-foreground"
        >
          {notice}
        </CanvasChip>
      )}

      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-1.5 text-xs">
        <CanvasChip data-testid="wall-size" className="tabular-nums">
          {formatDocSize(wallW, wallH, doc.displayUnit)}
        </CanvasChip>
        {/* A quiet reminder of the state: wall features can be changed now. */}
        {fixturesEditable && (
          <CanvasChip tone="accent" data-testid="wall-edit-tag">
            Editing wall features
          </CanvasChip>
        )}
        {/* A quiet reminder that clicks now pick this group's pieces one at a time. */}
        {enteredName !== null && (
          <CanvasChip data-testid="entered-group-tag">
            In <span className="text-foreground">{enteredName}</span> · Esc to leave
          </CanvasChip>
        )}
      </div>

      <div className="absolute right-3 bottom-3 flex items-center gap-1.5">
      <ScaleCueToggle />
      <div
        role="group"
        aria-label="Zoom"
        className="flex items-center gap-0.5 rounded-lg border bg-background p-0.5 shadow-xs"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Zoom out"
              disabled={!ready || viewport.zoom <= limits.min}
              onClick={() => zoomBy(1 / BUTTON_ZOOM_STEP)}
            >
              <Minus />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Zoom out</TooltipContent>
        </Tooltip>
        <output
          aria-label="Zoom level"
          title="100% fits the whole wall in view"
          data-testid="zoom-level"
          className="w-12 text-center text-xs tabular-nums"
        >
          {percent}%
        </output>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Zoom in"
              disabled={!ready || viewport.zoom >= limits.max}
              onClick={() => zoomBy(BUTTON_ZOOM_STEP)}
            >
              <Plus />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Zoom in</TooltipContent>
        </Tooltip>
        <Button variant="ghost" size="sm" aria-label="Fit wall to view" className="h-7" onClick={fitNow}>
          Fit
        </Button>
      </div>
      </div>
    </div>
  );
}
