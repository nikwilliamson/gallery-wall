import { sx } from '@salon/geometry';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatDocSize } from '../../doc/display';
import { resizedAboutCenter } from '../../doc/items';
import {
  clampTvUtility,
  defaultTvUtility,
  parseDiagonal,
  TV_PRESETS,
  TV_UTILITY_NAMES,
  TV_UTILITY_SIZES,
  tvAspectOf,
  tvAtDiagonal,
  tvDiagonalName,
  tvOuterSize,
  tvPresetFor,
  tvScreenOf,
  tvUtilityFits,
  tvWithBezel,
  type TvUtilityKind,
} from '../../doc/tv';
import type { Rect, Sx, TvItem } from '../../doc/types';
import { checkTvBezel, checkTvDiagonal, checkTvSide, checkTvUtility } from '../../doc/validate';
import { Section } from './fields';
import { FieldRow, PlacementFields, SELECT_CLASS, type ItemFieldsProps } from './itemFields';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';

const CUSTOM = 'custom';
const TOGGLE_ITEM = 'px-2 data-[state=on]:bg-primary/10 data-[state=on]:text-primary';

/**
 * A diagonal in inches, whatever the wall's display unit: that is how TVs are sold. Like a
 * length field, typing makes a draft that is checked and committed on Enter or blur.
 */
function DiagonalField({
  value,
  disabled,
  validate,
  onCommit,
}: {
  value: number;
  disabled: boolean;
  validate: (diagonalInches: number) => string | null;
  onCommit: (diagonalInches: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const discard = (): void => {
    setDraft(null);
    setError(null);
  };
  const commit = (): void => {
    if (draft === null) return;
    const parsed = parseDiagonal(draft);
    const problem = parsed === null ? 'Enter a diagonal in inches, like 65' : validate(parsed);
    if (parsed === null || problem !== null) return setError(problem);
    discard();
    if (parsed !== value) onCommit(parsed);
  };
  return (
    <div className={FIELD_ROW}>
      <Label htmlFor={id} className={FIELD_LABEL}>
        Diagonal
      </Label>
      <Input
        id={id}
        value={draft ?? tvDiagonalName(value)}
        inputMode="decimal"
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        data-draft={draft !== null}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? `${id}-error` : undefined}
        className="h-7 text-sm tabular-nums md:text-sm"
        onChange={(e) => {
          setDraft(e.target.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') discard();
        }}
      />
      {error !== null && (
        <p id={`${id}-error`} role="alert" className="col-start-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The size as a TV is bought (a preset or a diagonal), then position and outer size, and the screen that leaves. */
export function TvPlacement({ item, unit, change }: ItemFieldsProps<TvItem>) {
  const { rect, bezel, utility, locked } = item;
  const preset = tvPresetFor(rect.w, rect.h, bezel);
  const screen = tvScreenOf(rect.w, rect.h, bezel);

  const choosePreset = (value: string): void => {
    const diagonal = TV_PRESETS.find((d) => String(d) === value);
    if (diagonal === undefined) return;
    // A preset is 16:9, whatever shape the TV had been pulled to.
    const outer = tvOuterSize(diagonal, bezel);
    change({ rect: resizedAboutCenter(rect, outer.w, outer.h), diagonalInches: diagonal });
  };

  return (
    <>
      <FieldRow label="Size preset">
        {(labelId) => (
          <select
            aria-labelledby={labelId}
            value={preset === null ? CUSTOM : String(preset)}
            disabled={locked}
            onChange={(e) => choosePreset(e.target.value)}
            className={SELECT_CLASS}
          >
            {/* "Custom" is what a TV is when it is no preset; it is not something to choose. */}
            <option value={CUSTOM} disabled={preset !== null}>
              Custom
            </option>
            {TV_PRESETS.map((d) => (
              <option key={d} value={d}>
                {tvDiagonalName(d)}
              </option>
            ))}
          </select>
        )}
      </FieldRow>
      <DiagonalField
        value={item.diagonalInches}
        disabled={locked}
        validate={checkTvDiagonal(bezel, tvAspectOf(rect.w, rect.h, bezel), utility)}
        onCommit={(diagonal) => change(tvAtDiagonal(item, diagonal))}
      />
      <PlacementFields
        item={item}
        unit={unit}
        change={change}
        checkWidth={checkTvSide(bezel, utility, (w) => ({ w, h: rect.h }))}
        checkHeight={checkTvSide(bezel, utility, (h) => ({ w: rect.w, h }))}
      />
      <p data-testid="tv-screen" className="text-xs text-muted-foreground tabular-nums">
        Screen: {screen === null ? 'none' : formatDocSize(screen.w, screen.h, unit)}
      </p>
    </>
  );
}

const MOUNTS = [
  { value: 'flat', text: 'Flat' },
  { value: 'tilt', text: 'Tilt' },
] as const;

/** Flat or tilt. `value` null: several TVs are selected and they differ. */
export function MountField({ value, onChange }: { value: TvItem['mount'] | null; onChange: (mount: TvItem['mount']) => void }) {
  return (
    <FieldRow label="Mount">
      {(labelId) => (
        <div className="flex items-center gap-2">
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            spacing={0}
            aria-labelledby={labelId}
            value={value ?? ''}
            data-mixed={value === null ? 'true' : undefined}
            // Radix reports '' when the pressed item is pressed again; a TV always has a mount.
            onValueChange={(next) => {
              const mount = MOUNTS.find((m) => m.value === next);
              if (mount !== undefined && mount.value !== value) onChange(mount.value);
            }}
          >
            {MOUNTS.map((m) => (
              <ToggleGroupItem key={m.value} value={m.value} className={TOGGLE_ITEM}>
                {m.text}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {value === null && <span className="text-xs text-muted-foreground">Mixed</span>}
        </div>
      )}
    </FieldRow>
  );
}

const NONE = 'none';
const UTILITY_KINDS: readonly TvUtilityKind[] = ['outlet', 'cableBox'];

/** Bezel and mount, and what is on the wall behind the TV. */
export function TvStyle({ item, unit, change }: ItemFieldsProps<TvItem>) {
  const { rect, bezel, utility, locked } = item;
  const behindId = useId();
  const [behindError, setBehindError] = useState<string | null>(null);

  const setBehind = (value: string): void => {
    setBehindError(null);
    if (value === NONE) return change({ utility: null });
    const kind = UTILITY_KINDS.find((k) => k === value);
    if (kind === undefined || kind === utility?.kind) return;
    // Switching from one to the other keeps the place, as near as the new size allows.
    const next = utility === null ? defaultTvUtility(kind, rect) : clampTvUtility({ kind, offset: { ...utility.offset, ...TV_UTILITY_SIZES[kind] } }, rect);
    if (!tvUtilityFits(next.offset, rect)) {
      const { w, h } = TV_UTILITY_SIZES[kind];
      return setBehindError(`This TV is too small to cover ${kind === 'outlet' ? 'an outlet' : 'a cable box'} (${formatDocSize(w, h, unit)})`);
    }
    change({ utility: next });
  };
  const moved = (to: Partial<Rect>): Rect => ({ ...(utility?.offset ?? { x: sx(0), y: sx(0), w: sx(0), h: sx(0) }), ...to });

  return (
    <Section title="TV">
      <LengthField
        label="Bezel"
        limit="band"
        value={bezel}
        unit={unit}
        allowZero
        // Unlocked, the outline grows with the bezel; a locked TV keeps its outline and gives up screen.
        validate={checkTvBezel((b) => (locked ? rect : { w: sx(rect.w + 2 * (b - bezel)), h: sx(rect.h + 2 * (b - bezel)) }))}
        onCommit={(next: Sx) => {
          const patch = tvWithBezel(item, next);
          if (patch !== null) change(patch);
        }}
      />
      <MountField value={item.mount} onChange={(mount) => change({ mount })} />
      <div className="flex flex-col gap-1">
        <Label id={behindId} className={FIELD_LABEL}>
          Outlet or cable box behind it
        </Label>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          aria-labelledby={behindId}
          value={utility?.kind ?? NONE}
          className="self-start"
          // Radix reports '' when the pressed item is pressed again; one choice is always on.
          onValueChange={(value) => {
            if (value !== '') setBehind(value);
          }}
        >
          <ToggleGroupItem value={NONE} className={TOGGLE_ITEM}>
            None
          </ToggleGroupItem>
          {UTILITY_KINDS.map((kind) => (
            <ToggleGroupItem key={kind} value={kind} className={TOGGLE_ITEM}>
              {TV_UTILITY_NAMES[kind]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {behindError !== null && (
          <p role="alert" className="text-xs text-destructive">
            {behindError}
          </p>
        )}
      </div>
      {utility !== null && (
        <>
          <LengthField
            label="From left"
            value={utility.offset.x}
            unit={unit}
            allowZero
            validate={checkTvUtility(utility, rect, unit, (x) => moved({ x }))}
            onCommit={(x) => change({ utility: { ...utility, offset: moved({ x }) } })}
          />
          <LengthField
            label="From bottom"
            value={utility.offset.y}
            unit={unit}
            allowZero
            validate={checkTvUtility(utility, rect, unit, (y) => moved({ y }))}
            onCommit={(y) => change({ utility: { ...utility, offset: moved({ y }) } })}
          />
          <p data-testid="tv-utility-size" className="text-xs text-muted-foreground tabular-nums">
            Drawn {formatDocSize(utility.offset.w, utility.offset.h, unit)}, measured from the TV’s left and bottom edges to its own.
          </p>
        </>
      )}
    </Section>
  );
}
