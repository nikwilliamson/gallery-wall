import { inflate, type Rect } from '@salon/geometry';
import type { LayoutFixture, Placement } from '@salon/layout';
import { debugTheme, type WallTheme } from './theme';

interface WallViewProps {
  readonly fixture: LayoutFixture;
  readonly placements?: readonly Placement[];
  /** Items drawn in the violation color. */
  readonly violating?: ReadonlySet<string>;
  /** Draws a horizontal line at this height, in sixteenths. */
  readonly anchorY?: number;
  readonly theme?: WallTheme;
  /** Test id put on each placed item rect. The contact sheet passes its own so counts stay per view. */
  readonly itemTestId?: string;
  readonly label: string;
}

/** Room around the wall so clearance halos that spill past its edges stay visible. */
const MARGIN = 64;

export function WallView({
  fixture,
  placements = [],
  violating,
  anchorY,
  theme = debugTheme,
  itemTestId = 'item',
  label,
}: WallViewProps) {
  const { wall, zone, obstacles, items } = fixture;
  const wallTop = wall.y + wall.h;
  // Wall coordinates have +y up; SVG has +y down. This is the only place that flips.
  const flip = (r: Rect) => ({ x: r.x, y: wallTop - r.y - r.h, width: r.w, height: r.h });
  const flipY = (y: number) => wallTop - y;

  const sizes = new Map(items.map((item) => [item.id, item]));
  const viewBox = [wall.x - MARGIN, -MARGIN, wall.w + 2 * MARGIN, wall.h + 2 * MARGIN].join(' ');

  return (
    <svg viewBox={viewBox} role="img" aria-label={label} xmlns="http://www.w3.org/2000/svg">
      <rect
        {...flip(wall)}
        fill={theme.wallFill}
        stroke={theme.wallStroke}
        strokeWidth={theme.wallStrokeWidth}
      />

      {obstacles.map((o) => (
        <g key={o.id} data-kind="obstacle" data-id={o.id}>
          <rect
            {...flip(inflate(o.rect, o.clearance))}
            fill="none"
            stroke={theme.haloStroke}
            strokeWidth={theme.thinLineWidth}
            strokeDasharray={theme.dash}
          />
          <rect
            {...flip(o.rect)}
            data-role={o.role}
            fill={o.role === 'piece' ? theme.pieceFill : theme.obstacleFill}
            stroke={theme.obstacleStroke}
            strokeWidth={theme.thinLineWidth}
          />
        </g>
      ))}

      <rect
        {...flip(zone)}
        data-kind="zone"
        fill="none"
        stroke={theme.zoneStroke}
        strokeWidth={theme.lineWidth}
        strokeDasharray={theme.dash}
      />

      {anchorY !== undefined && (
        <line
          data-kind="anchor"
          x1={wall.x}
          x2={wall.x + wall.w}
          y1={flipY(anchorY)}
          y2={flipY(anchorY)}
          stroke={theme.anchorStroke}
          strokeWidth={theme.thinLineWidth}
        />
      )}

      {placements.map((p, index) => {
        const item = sizes.get(p.id);
        if (item === undefined) return null; // Reported by the validator as an unknown placement.
        const bad = violating?.has(p.id) === true;
        const box = flip({ x: p.x, y: p.y, w: item.w, h: item.h });
        const fontSize = Math.min(theme.maxLabelSize, item.h * 0.5, item.w / (Math.max(p.id.length, 1) * 0.62));
        return (
          // The index keeps keys unique when a broken engine places an id twice.
          <g key={`${p.id}:${index}`} data-kind="item" data-id={p.id}>
            <rect
              {...box}
              data-testid={itemTestId}
              data-violation={bad ? 'true' : undefined}
              fill={bad ? theme.violationFill : theme.itemFill}
              stroke={bad ? theme.violationStroke : theme.itemStroke}
              strokeWidth={theme.thinLineWidth}
            />
            <text
              x={box.x + box.width / 2}
              y={box.y + box.height / 2}
              fontSize={fontSize}
              fontFamily={theme.fontFamily}
              textAnchor="middle"
              dominantBaseline="central"
              fill={bad ? theme.violationLabel : theme.itemLabel}
            >
              {p.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
