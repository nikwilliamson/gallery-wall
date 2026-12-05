import { layoutGrid } from './grid';
import { layoutMixed } from './look/mixed';
import { layoutOrganic } from './look/organic';
import { layoutRow } from './row';
import { layoutSalon } from './salon/layout';
import { layoutSymmetric } from './symmetric/layout';
import type { LayoutFn } from './types';

/**
 * Auto-distribute entry point. Pure and deterministic: the same arguments
 * always produce the same result. A successful result always satisfies
 * `validatePlacements`; when the items can't fit, the result is a failure,
 * never a placement that breaks a gap or clearance.
 */
export const distribute: LayoutFn = (items, obstacles, zone, opts) => {
  switch (opts.mode) {
    case 'row':
      return layoutRow(items, obstacles, zone, opts);
    case 'grid':
      return layoutGrid(items, obstacles, zone, opts);
    case 'salon':
      return layoutSalon(items, obstacles, zone, opts);
    case 'symmetric':
      return layoutSymmetric(items, obstacles, zone, opts);
    case 'mixed':
      return layoutMixed(items, obstacles, zone, opts);
    case 'organic':
      return layoutOrganic(items, obstacles, zone, opts);
  }
};
