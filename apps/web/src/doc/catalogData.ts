/**
 * The retailer frame list, parsed and built into a catalogue. The only module that imports
 * the CSV for the catalogue; nothing imports this statically, `loadCatalog` fetches it on
 * first use so the list stays out of the main bundle.
 */
import csv from '../../../../items/frameInventory.csv?raw';
import { buildCatalog, type Catalog } from './catalog';
import { parseFrameCatalog } from './frameCatalog';

export const CATALOG: Catalog = buildCatalog(parseFrameCatalog(csv));
