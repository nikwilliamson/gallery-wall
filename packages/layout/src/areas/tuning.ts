/**
 * Every number in the multi-area split that was chosen by judgement, in one place, in the manner
 * of salon/tuning.ts. Each says what it trades off. Areas are measured in square sixteenths.
 */

/**
 * An area left with fewer pieces than this (but more than none) hands them to another area that
 * has room for them. One frame alone in an area reads as a stray, not a group (the design guide:
 * each group needs its own anchor and a mix of scale). Higher empties more areas; 1 turns it off.
 */
export const MIN_AREA_PIECES = 2;

/**
 * A set of matching frames (same size, same pair key) stays in one area when the area's remaining
 * share, plus this share of its fair share, holds the whole set. Higher keeps more sets together
 * at the cost of a less even split between areas; 0 splits a set as soon as it overruns the share.
 */
export const SET_SHARE_SLACK = 0.25;

/**
 * Straggler hand-off and scale mix: an area may take another area's pieces only while its planned frame
 * area (each frame with half a gap around it) stays under this share of its clear space. Salon
 * packs comfortably up to about two thirds of a region; past that the receiving area may fail and
 * have to give pieces back through repair. Lower hands off less.
 */
export const MAX_PLANNED_FILL = 0.6;

/**
 * Repair budget: at most this many moves per area, all areas together, when an area's arrangement
 * fails. Every move costs up to two engine calls (the receiving area, then the failing one again),
 * so this is what bounds a failing run. Higher rescues more tight walls, slower failures.
 */
export const REPAIR_MOVES_PER_AREA = 2;
