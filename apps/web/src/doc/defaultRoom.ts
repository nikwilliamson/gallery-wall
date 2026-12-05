/**
 * The default wall is the Living room (`rooms/livingRoom.ts`); this module keeps its old
 * names so no caller changes. A brand-new wall now starts blank (`createEmptyDoc`), in onboarding.
 */
import { createLivingRoom } from './rooms/livingRoom';

export { DEFAULT_ROOM_BASEBOARD, DEFAULT_ROOM_HEIGHT, DEFAULT_ROOM_WIDTH } from './rooms/livingRoom';
export { createLivingRoom as createDefaultWall };
