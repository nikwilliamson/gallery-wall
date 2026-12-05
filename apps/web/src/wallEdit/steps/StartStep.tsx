import { wallBounds } from '@salon/geometry';
import { useId, useMemo, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { areaList } from '../../doc/areas';
import { formatDocSize } from '../../doc/display';
import { fixtureBody, fixtureList } from '../../doc/fixtures';
import { PREBUILT_ROOMS, prebuiltRoom, type RoomId } from '../../doc/rooms';
import { DEFAULT_WALL_HEIGHT, DEFAULT_WALL_WIDTH } from '../../doc/defaults';
import type { Rect, UnitSystem, WallDoc } from '../../doc/types';
import { cancelGesture } from '../../interaction/gesture';
import { startFromRoom, wallIsUntouched } from '../../store/actions/onboarding';
import { historyIsOnlyUnitSwitches, type DocState } from '../../store/docStore';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { SECTION, SECTION_TITLE } from '../../ui/headings';
import { wallEditStore } from '../useWallEditStore';

/** The id of the room grid's heading: "Start with a prebuilt room" on the room and wall-features steps lands here. */
export const ROOMS_HEADING_ID = 'setup-rooms-heading';

type Choice = RoomId | 'blank';

/**
 * Whether the wall holds work that start-again would drop: it has been changed
 * (`wallIsUntouched`), or has steps to undo or redo other than unit switches. Undo or redo
 * steps are work too, even when the wall now looks as it came.
 */
const holdsWork = (state: Pick<DocState, 'doc' | 'undoStack' | 'redoStack'>): boolean =>
  !wallIsUntouched(state.doc) || !historyIsOnlyUnitSwitches(state);

/** The start-again question for each choice, once the wall has been changed. Room names go in quotes: "the Above the sofa" would not read. */
function confirmCopy(choice: Choice, unit: UnitSystem): { title: string; description: string } {
  const lost = 'Your changes are lost. You cannot undo this.';
  if (choice === 'blank') {
    const size = formatDocSize(DEFAULT_WALL_WIDTH, DEFAULT_WALL_HEIGHT, unit);
    return { title: 'Start again with a blank wall?', description: `This replaces the wall, its features and its pieces with a blank ${size} wall. ${lost}` };
  }
  const { name } = prebuiltRoom(choice);
  return { title: `Start again with “${name}”?`, description: `This replaces the wall, its features and its pieces with “${name}”. ${lost}` };
}

/**
 * A small drawing of a room's wall, to scale: the wall's outline, its wall features (each
 * one's body, without casing), its areas (a keep-clear area shaded, a layout area dashed) and
 * the things pre-placed on it (a TV, shelves). Decorative: the card says the same in words.
 */
function RoomDrawing({ doc }: { doc: WallDoc }) {
  const { width, heightLeft, heightRight } = doc.wall;
  const top = Math.max(heightLeft, heightRight);
  const pad = Math.max(width, top) * 0.03;
  // The doc measures up from the floor; the drawing down from the top.
  const box = (r: Rect, key: string, className: string, dashed = false) => (
    <rect
      key={key}
      x={r.x}
      y={top - r.y - r.h}
      width={r.w}
      height={r.h}
      className={className}
      vectorEffect="non-scaling-stroke"
      strokeDasharray={dashed ? '3 2' : undefined}
    />
  );
  return (
    <svg aria-hidden viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${top + 2 * pad}`} preserveAspectRatio="xMidYMid meet" className="h-16 w-full">
      <polygon
        points={`0,${top} 0,${top - heightLeft} ${width},${top - heightRight} ${width},${top}`}
        className="fill-background stroke-muted-foreground"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {areaList(doc).map((area) =>
        area.kind === 'clear'
          ? box(area.rect, area.id, 'fill-muted-foreground/15 stroke-none')
          : box(area.rect, area.id, 'fill-none stroke-primary/60', true),
      )}
      {fixtureList(doc).map((f) => box(fixtureBody(f), f.id, 'fill-muted stroke-muted-foreground'))}
      {doc.itemOrder.map((id) => {
        const item = doc.items[id];
        return item === undefined ? null : box(item.rect, id, 'fill-foreground/60 stroke-none');
      })}
    </svg>
  );
}

/**
 * Step 0, onboarding only: where the wall starts from. "Create your room" (the primary
 * choice) makes it a blank 12' × 8' wall and goes to the room step; a prebuilt room replaces
 * it with that room and goes to the look step, the room and wall-features steps being done
 * already (Back still reaches them). Once the wall holds work (`holdsWork`), either choice
 * asks first, since the changes go and cannot be undone, and "Keep this wall" comes first,
 * going on to the room step with the wall as it is.
 */
export function StartStep() {
  const unit = useDocStore((s) => s.doc.displayUnit);
  // Follows the doc and both history stacks, so "Keep this wall" comes and goes with them.
  const touched = useDocStore(holdsWork);
  // Each room's drawing and size come from a document of its own, made once while the step is open.
  const rooms = useMemo(() => PREBUILT_ROOMS.map((room) => ({ room, doc: room.create() })), []);
  const [asking, setAsking] = useState(false);
  // The last question stays in place while its dialog closes, so the text does not change mid-fade.
  const [asked, setAsked] = useState<Choice>('blank');
  /** True once a choice has been made: the step is leaving, so the dialog gives focus back to nothing (the next step's heading takes it). */
  const went = useRef(false);
  const ids = useId();
  const createDetail = `${ids}-create`;
  const keepDetail = `${ids}-keep`;

  const start = (choice: Choice): void => {
    cancelGesture();
    went.current = true;
    startFromRoom({ doc: docStore, ui: uiStore, wallEdit: wallEditStore }, choice);
    wallEditStore.getState().showStep(choice === 'blank' ? 'basics' : 'look');
  };
  const pick = (choice: Choice): void => {
    if (!holdsWork(docStore.getState())) return start(choice);
    setAsked(choice);
    setAsking(true);
  };
  const question = confirmCopy(asked, unit);

  return (
    <>
      <div className="flex flex-col">
        {touched && (
          <div className={SECTION}>
            <Button
              variant="outline"
              className="w-full"
              aria-describedby={keepDetail}
              onClick={() => wallEditStore.getState().showStep('basics')}
            >
              Keep this wall
            </Button>
            <p id={keepDetail} className="text-xs text-muted-foreground">
              Carry on with the room you have.
            </p>
          </div>
        )}
        <div className={touched ? `${SECTION} border-t` : SECTION}>
          <Button className="w-full" aria-describedby={createDetail} onClick={() => pick('blank')}>
            Create your room
          </Button>
          <p id={createDetail} className="text-xs text-muted-foreground">
            Measure your wall and add what is on it.
          </p>
        </div>
        <section aria-labelledby={ROOMS_HEADING_ID} className={`${SECTION} border-t`}>
          <h3 id={ROOMS_HEADING_ID} tabIndex={-1} className={`${SECTION_TITLE} scroll-mt-3 outline-none`}>
            Start with a prebuilt room
          </h3>
          <p className="text-xs text-muted-foreground">A ready-made wall with its features and areas in place.</p>
          <ul aria-labelledby={ROOMS_HEADING_ID} className="grid grid-cols-2 gap-2">
            {rooms.map(({ room, doc }) => {
              const bounds = wallBounds(doc.wall);
              const nameId = `${ids}-${room.id}-name`;
              const detailId = `${ids}-${room.id}-detail`;
              return (
                <li key={room.id} className="flex">
                  <button
                    type="button"
                    data-room={room.id}
                    aria-labelledby={nameId}
                    aria-describedby={detailId}
                    onClick={() => pick(room.id)}
                    className="flex w-full flex-col gap-1.5 rounded-md border border-input p-2 text-left outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/70"
                  >
                    <RoomDrawing doc={doc} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span id={nameId} className="text-sm font-medium">
                        {room.name}
                      </span>
                      <span id={detailId} className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                        <span className="tabular-nums">{formatDocSize(bounds.w, bounds.h, unit)}</span>
                        <span>{room.blurb}</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent onCloseAutoFocus={(e) => went.current && e.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{question.title}</AlertDialogTitle>
            <AlertDialogDescription>{question.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction size="sm" onClick={() => start(asked)}>
              Start again
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
