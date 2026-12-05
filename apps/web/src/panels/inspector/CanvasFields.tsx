import { sx } from '@salon/geometry';
import { DEFAULT_FLOATER, FLOATER_GAP, floaterFits as roomForFloater, FRAME_COLORS } from '../../doc/framing';
import type { CanvasItem, Sx } from '../../doc/types';
import { checkBandFits, type Check } from '../../doc/validate';
import { CheckField, Section } from './fields';
import { PlacementFields, type ItemFieldsProps } from './itemFields';
import { LengthField } from './LengthField';
import { PaletteField } from './PaletteField';

const NO_ROOM = 'The floater frame leaves no room for the canvas';

/** The floater frame and its shadow gap have to leave some canvas in the middle. */
const floaterFits = (apply: (v: Sx) => { w: Sx; h: Sx; width: Sx }): Check =>
  checkBandFits(NO_ROOM, (v) => {
    const { w, h, width } = apply(v);
    return { size: { w, h }, band: width + FLOATER_GAP };
  });

export function CanvasPlacement({ item, unit, change, position }: ItemFieldsProps<CanvasItem>) {
  const { rect, floater } = item;
  const check = (apply: (v: Sx) => { w: Sx; h: Sx }): Check | undefined =>
    floater === null ? undefined : floaterFits((v) => ({ ...apply(v), width: floater.width }));
  return (
    <PlacementFields
      item={item}
      unit={unit}
      change={change}
      position={position}
      checkWidth={check((w) => ({ w, h: rect.h }))}
      checkHeight={check((h) => ({ w: rect.w, h }))}
    />
  );
}

/** Depth, and the optional floater frame. */
export function CanvasStyle({ item, unit, change }: ItemFieldsProps<CanvasItem>) {
  const { rect, floater } = item;
  const roomForDefault = roomForFloater(rect, DEFAULT_FLOATER.width);
  return (
    <Section title="Canvas">
      <LengthField
        label="Depth"
        value={item.depth ?? sx(0)}
        unit={unit}
        allowZero
        onCommit={(depth) => change({ depth })}
      />
      <CheckField
        label="Floater frame"
        checked={floater !== null}
        onChange={(on) => change({ floater: on && roomForDefault ? { ...DEFAULT_FLOATER } : null })}
      />
      {floater !== null && (
        <>
          <LengthField
            label="Floater width"
            limit="band"
            value={floater.width}
            unit={unit}
            validate={floaterFits((width) => ({ w: rect.w, h: rect.h, width }))}
            onCommit={(width) => change({ floater: { ...floater, width } })}
          />
          <PaletteField
            label="Floater colour"
            palette={FRAME_COLORS}
            value={floater.color}
            onCommit={(color) => change({ floater: { ...floater, color } })}
          />
        </>
      )}
    </Section>
  );
}
