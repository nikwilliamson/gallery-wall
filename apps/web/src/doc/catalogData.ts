/**
 * The retailer frame list, built into a catalogue. The only module that imports the
 * inventory for the catalogue; nothing imports this statically, `loadCatalog` fetches it on
 * first use so the list stays out of the main bundle.
 */
import { buildCatalog, type Catalog } from './catalog';
import { inventory } from './inventoryData';
import { inventoryRows } from './inventory';

export const CATALOG: Catalog = buildCatalog(inventoryRows(inventory));
