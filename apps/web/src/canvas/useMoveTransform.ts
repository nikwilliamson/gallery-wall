import { useCallback, type RefCallback } from 'react';
import { transientStore } from '../store/useTransientStore';

/**
 * Keeps the moving layer on the pointer. The returned ref goes on the layer's `<g>`: while
 * that element is mounted, every change of the drag offset in the transient store is
 * written straight to its `transform` attribute (and to the floor-bound group's, which
 * cancels the vertical part for doors). No React render is involved, which is what keeps a
 * frame of a drag down to an attribute update whatever the size of the selection.
 */
export function useMoveTransform(): RefCallback<SVGGElement> {
  return useCallback((el: SVGGElement | null) => {
    if (el === null) return;
    const floorBound = el.querySelector(':scope > [data-part="floor-bound"]');
    let last: { x: number; y: number } | null = null;
    const apply = (): void => {
      const offset = transientStore.getState().moveOffset;
      if (offset === last) return;
      last = offset;
      // Wall y points up and svg y down, so the vertical part changes sign.
      el.setAttribute('transform', `translate(${offset.x} ${-offset.y})`);
      floorBound?.setAttribute('transform', `translate(0 ${offset.y})`);
    };
    apply();
    return transientStore.subscribe(apply);
  }, []);
}
