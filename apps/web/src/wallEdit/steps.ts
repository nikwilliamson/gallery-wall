/**
 * The seven steps of setting up a wall, in order, and the words each one opens with. A wall
 * being set up (`onboarding`) walks through them with Back and Next; once it is set up, the
 * right sidebar's Edit buttons open one of four of them on its own (`edit`). Which step is
 * open is in `wallEditStore.ts`; the panel that shows it is `SetupPanel.tsx`.
 */

export type SetupStep = 'start' | 'basics' | 'features' | 'look' | 'import' | 'pieces' | 'done';

/** The steps that can be opened on their own, from the right sidebar, once the wall is set up. */
export type EditableStep = 'basics' | 'features' | 'look' | 'pieces';

export const STEP_ORDER: readonly SetupStep[] = ['start', 'basics', 'features', 'look', 'import', 'pieces', 'done'];

/** Each step's title and its one-sentence intro. */
export const STEP_COPY: Record<SetupStep, { title: string; intro: string }> = {
  start: { title: 'Start', intro: 'Measure your own wall, or start from a prebuilt room.' },
  basics: { title: 'Room basics', intro: 'Name the wall, then give its size, colour, trim and spacing.' },
  features: {
    title: 'Wall features and areas',
    intro: 'Add the doors, windows and switches on this wall so pieces go around them, and mark areas to arrange or keep clear.',
  },
  look: { title: 'Set up your look', intro: 'Choose the style, layout, size and density that Arrange and Fill follow.' },
  import: { title: 'Import your frames', intro: 'Optional: bring in the frames you already own.' },
  pieces: { title: 'Add your gallery pieces', intro: 'Add the pieces you already own: each goes on the wall as you add it.' },
  done: { title: 'Your room is ready', intro: 'Check what you have set up, then start planning.' },
};

/** The step's place in the count: `start` is 0 and not counted, `done` is 6, the last of "Step n of 6". */
export const stepNumber = (s: SetupStep): number => STEP_ORDER.indexOf(s);

/** The step's id for the sidebar button that opens it on its own: focus goes back there when the step closes. */
export const editButtonId = (step: EditableStep): string => `setup-edit-${step}`;
