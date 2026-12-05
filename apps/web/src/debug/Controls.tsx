import type { LayoutMode } from '@salon/layout';
import { MAX_SEEDS, type ParamText, type RowAlign } from './params';

export type RunnableMode = LayoutMode;

interface ControlsProps {
  readonly mode: RunnableMode | null;
  readonly params: ParamText;
  readonly onRun: (mode: RunnableMode) => void;
  readonly onChange: (patch: Partial<ParamText>) => void;
}

const ROW_ALIGNS: readonly RowAlign[] = ['center', 'top', 'bottom'];

function isRowAlign(value: string): value is RowAlign {
  return (ROW_ALIGNS as readonly string[]).includes(value);
}

export function Controls({ mode, params, onRun, onChange }: ControlsProps) {
  return (
    <div className="controls">
      <div className="modes" role="group" aria-label="Layout mode">
        <button type="button" aria-pressed={mode === 'grid'} onClick={() => onRun('grid')}>
          Grid
        </button>
        <button type="button" aria-pressed={mode === 'mixed'} title="Each seed picks a layout from the pool (seed mod count)" onClick={() => onRun('mixed')}>
          Mixed
        </button>
        <button type="button" aria-pressed={mode === 'organic'} title="Each seed picks a layout from the pool (seed mod count)" onClick={() => onRun('organic')}>
          Organic
        </button>
        <button type="button" aria-pressed={mode === 'row'} onClick={() => onRun('row')}>
          Row
        </button>
        <button
          type="button"
          aria-pressed={mode === 'symmetric'}
          title="Mirrored pairs about a vertical axis; falls back to Salon, with a warning, when the pieces cannot be mirrored"
          onClick={() => onRun('symmetric')}
        >
          Symmetric
        </button>
      </div>

      <label>
        Gap (in)
        <input
          type="number"
          min="0"
          step="0.125"
          value={params.gap}
          onChange={(e) => onChange({ gap: e.target.value })}
        />
      </label>
      <label>
        Anchor Y (in)
        <input
          type="number"
          min="0"
          step="0.5"
          value={params.anchorY}
          onChange={(e) => onChange({ anchorY: e.target.value })}
        />
      </label>
      <label>
        Row align
        <select
          value={params.rowAlign}
          onChange={(e) => {
            if (isRowAlign(e.target.value)) onChange({ rowAlign: e.target.value });
          }}
        >
          {ROW_ALIGNS.map((align) => (
            <option key={align} value={align}>
              {align}
            </option>
          ))}
        </select>
      </label>
      <label>
        Seed
        <input
          type="number"
          min="0"
          step="1"
          value={params.seed}
          onChange={(e) => onChange({ seed: e.target.value })}
        />
      </label>
      <label>
        Seeds
        <input
          type="number"
          min="1"
          max={MAX_SEEDS}
          step="1"
          value={params.seeds}
          onChange={(e) => onChange({ seeds: e.target.value })}
        />
      </label>
    </div>
  );
}
