import { sx } from '@salon/geometry';
import { resizedAboutCenter } from '../../doc/items';
import { checkPolygonSides, cornerRadiusOf, OBJECT_SHAPE_NAMES, OBJECT_SHAPES, polygonSides, regularPointsFor, shapeChange, type ObjectShape } from '../../doc/objects';
import type { ObjectItem } from '../../doc/types';
import { WALL_OBJECT_CATEGORY_NOUN } from '../../doc/wallObjects';
import { checkCornerRadius } from '../../doc/validate';
import { Section, WholeNumberField } from './fields';
import { FieldRow, PlacementFields, SELECT_CLASS, type ItemFieldsProps } from './itemFields';
import { LengthField } from './LengthField';

/** Position and size. A circle is as wide as it is tall, so it has one Diameter field, like a round mirror. */
export function ObjectPlacement({ item, unit, change, position }: ItemFieldsProps<ObjectItem>) {
  return <PlacementFields item={item} unit={unit} change={change} position={position} diameter={item.shape === 'circle'} />;
}

/**
 * An object's shape and what goes with it: the corner radius of a rounded rectangle, the
 * number of sides of a polygon (which draws it afresh as a regular one), and how far the
 * piece stands out from the wall. The depth is recorded and shown; nothing acts on it (A-24).
 */
export function ObjectStyle({ item, unit, change }: ItemFieldsProps<ObjectItem>) {
  const { rect } = item;
  const setShape = (shape: ObjectShape): void => {
    const { patch, squareSide } = shapeChange(item, shape);
    // A circle takes the shorter side, about the same centre.
    change(squareSide === null ? patch : { ...patch, rect: resizedAboutCenter(rect, squareSide, squareSide) });
  };
  return (
    <Section title="Object">
      {item.catalogRef !== null && (
        <p data-testid="catalogue-piece" className="text-xs text-muted-foreground">
          {item.catalogRef.name} · {WALL_OBJECT_CATEGORY_NOUN[item.catalogRef.category]}
        </p>
      )}
      <FieldRow label="Shape">
        {(labelId) => (
          <select
            aria-labelledby={labelId}
            value={item.shape}
            onChange={(e) => {
              const shape = OBJECT_SHAPES.find((s) => s === e.target.value);
              if (shape !== undefined) setShape(shape);
            }}
            className={SELECT_CLASS}
          >
            {OBJECT_SHAPES.map((shape) => (
              // Going round means resizing to a square, which a locked piece can't do.
              <option key={shape} value={shape} disabled={shape === 'circle' && item.locked && rect.w !== rect.h}>
                {OBJECT_SHAPE_NAMES[shape]}
              </option>
            ))}
          </select>
        )}
      </FieldRow>
      {item.shape === 'roundedRect' && (
        <LengthField
          label="Corner radius"
          value={sx(Math.round(cornerRadiusOf(item)))}
          unit={unit}
          allowZero
          validate={checkCornerRadius(rect, unit)}
          onCommit={(cornerRadius) => change({ cornerRadius })}
        />
      )}
      {item.shape === 'polygon' && (
        <WholeNumberField label="Sides" value={polygonSides(item)} validate={checkPolygonSides} onCommit={(sides) => change({ points: regularPointsFor(sides, item.rotation) })} />
      )}
      <LengthField
        label="Projection from wall"
        value={item.depth ?? sx(0)}
        unit={unit}
        allowZero
        // Nothing typed is no depth at all, which is how an object starts.
        onCommit={(depth) => change({ depth: depth === 0 ? null : depth })}
      />
    </Section>
  );
}
