import { sx } from '@salon/geometry';
import { FRAME_COLORS } from '../../doc/framing';
import { resizedAboutCenter } from '../../doc/items';
import type { MirrorItem, Sx } from '../../doc/types';
import { checkBandFits, type Check } from '../../doc/validate';
import { Section } from './fields';
import { FieldRow, PlacementFields, type ItemFieldsProps } from './itemFields';
import { LengthField } from './LengthField';
import { PaletteField } from './PaletteField';
import { Segmented, SegmentedItem } from '../../ui/Segmented';

const SHAPES = [
  { value: 'rect', text: 'Rect', name: 'Rectangle' },
  { value: 'round', text: 'Round', name: 'Round' },
  { value: 'oval', text: 'Oval', name: 'Oval' },
] as const;

const NO_GLASS = 'The frame leaves no glass';

const glassLeft = (apply: (v: Sx) => { w: Sx; h: Sx; frameWidth: Sx }): Check =>
  checkBandFits(NO_GLASS, (v) => {
    const { w, h, frameWidth } = apply(v);
    return { size: { w, h }, band: frameWidth };
  });

export function MirrorPlacement({ item, unit, change, position }: ItemFieldsProps<MirrorItem>) {
  const { rect, frameWidth } = item;
  return (
    <PlacementFields
      item={item}
      unit={unit}
      change={change}
      position={position}
      diameter={item.shape === 'round'}
      checkWidth={glassLeft((w) => ({ w, h: item.shape === 'round' ? w : rect.h, frameWidth }))}
      checkHeight={glassLeft((h) => ({ w: rect.w, h, frameWidth }))}
    />
  );
}

/** Shape, frame width and frame colour. */
export function MirrorStyle({ item, unit, change }: ItemFieldsProps<MirrorItem>) {
  const { rect } = item;
  const setShape = (shape: MirrorItem['shape']): void => {
    if (shape !== 'round' || rect.w === rect.h) return change({ shape });
    // A round mirror is as wide as it is tall: it takes the shorter side, about the same centre.
    const side = sx(Math.min(rect.w, rect.h));
    change({ shape, rect: resizedAboutCenter(rect, side, side) });
  };
  return (
    <Section title="Mirror">
      <FieldRow label="Shape">
        {(labelId) => (
          <Segmented
            type="single"
            aria-labelledby={labelId}
            value={item.shape}
            // Radix reports '' when the pressed item is pressed again; one shape is always on.
            onValueChange={(value) => {
              const shape = SHAPES.find((s) => s.value === value);
              if (shape !== undefined) setShape(shape.value);
            }}
          >
            {SHAPES.map((s) => (
              <SegmentedItem
                key={s.value}
                value={s.value}
                // Going round means resizing to a square, which a locked mirror can't do.
                disabled={s.value === 'round' && item.locked && rect.w !== rect.h}
                aria-label={s.name}
              >
                {s.text}
              </SegmentedItem>
            ))}
          </Segmented>
        )}
      </FieldRow>
      <LengthField
        label="Frame width"
        limit="band"
        value={item.frameWidth}
        unit={unit}
        allowZero
        validate={glassLeft((frameWidth) => ({ w: rect.w, h: rect.h, frameWidth }))}
        onCommit={(frameWidth) => change({ frameWidth })}
      />
      <PaletteField label="Frame colour" palette={FRAME_COLORS} value={item.frameColor} onCommit={(frameColor) => change({ frameColor })} />
    </Section>
  );
}
