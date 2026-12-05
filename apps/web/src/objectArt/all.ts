import { ART as baskets } from './baskets';
import { ART as clocks } from './clocks';
import { ART as found } from './found';
import { ART as lighting } from './lighting';
import { ART as mirrors } from './mirrors';
import { ART as plants } from './plants';
import { ART as plates } from './plates';
import { ART as sculptures } from './sculptures';
import { ART as signs } from './signs';
import { ART as surface } from './surface';
import { ART as surfaceMore } from './surfaceMore';
import { ART as textiles } from './textiles';
import type { ObjectArtSet } from './types';

/** Every drawing by catalogue id. Reached only through `loadObjectArt` (its own chunk). */
export const OBJECT_ART: ObjectArtSet = { ...mirrors, ...plates, ...baskets, ...sculptures, ...lighting, ...clocks, ...textiles, ...plants, ...signs, ...found, ...surface, ...surfaceMore };
