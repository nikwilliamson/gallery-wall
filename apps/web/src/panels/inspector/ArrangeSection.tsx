import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { selectionUnits } from '../../doc/groups';
import { alignPlan, alignReference, distributePlan, type AlignEdge, type AlignTarget, type DistributeBy } from '../../interaction/arrange';
import { alignSelection, distributeSelection } from '../../store/actions/arrange';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { Section } from './fields';
import { FIELD_LABEL, FIELD_ROW } from './LengthField';

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
/** The align shortcut for a letter, as this platform writes it. */
const chord = (letter: string): string => (isMac ? `⌥⇧${letter}` : `Alt+Shift+${letter}`);

/** The six aligns, in two rows: across the wall, then up and down it. */
const ALIGNS: ReadonlyArray<ReadonlyArray<{ edge: AlignEdge; name: string; letter: string; Icon: LucideIcon }>> = [
  [
    { edge: 'left', name: 'Align left edges', letter: 'L', Icon: AlignStartVertical },
    { edge: 'center-x', name: 'Align centres', letter: 'C', Icon: AlignCenterVertical },
    { edge: 'right', name: 'Align right edges', letter: 'R', Icon: AlignEndVertical },
  ],
  [
    { edge: 'top', name: 'Align top edges', letter: 'T', Icon: AlignStartHorizontal },
    { edge: 'center-y', name: 'Align middles', letter: 'M', Icon: AlignCenterHorizontal },
    { edge: 'bottom', name: 'Align bottom edges', letter: 'B', Icon: AlignEndHorizontal },
  ],
];

/**
 * An icon button with a tooltip. When it cannot be used it stays focusable and hoverable
 * (`aria-disabled`, not `disabled`), so the tooltip can say why.
 */
function IconAction({
  name,
  hint,
  blocked,
  onClick,
  children,
}: {
  name: string;
  /** Shown after the name while the action is available: its shortcut, or what it does. */
  hint?: string;
  /** Why the action is not available, or null when it is. */
  blocked: string | null;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={name}
          aria-disabled={blocked !== null || undefined}
          aria-description={blocked ?? undefined}
          data-blocked={blocked ?? undefined}
          className={blocked !== null ? 'cursor-not-allowed opacity-45 hover:bg-background active:translate-y-0' : undefined}
          onClick={() => {
            if (blocked === null) onClick();
          }}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {blocked !== null ? `${name}: ${blocked.charAt(0).toLowerCase()}${blocked.slice(1)}` : hint === undefined ? name : `${name} (${hint})`}
      </TooltipContent>
    </Tooltip>
  );
}

/** A two-way choice set out like the other inspector rows. */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; text: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className={FIELD_ROW}>
      <Label className={FIELD_LABEL}>{label}</Label>
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        spacing={0}
        aria-label={label}
        value={value}
        // Radix reports '' when the pressed item is pressed again; one choice is always on.
        onValueChange={(next) => {
          const option = options.find((o) => o.value === next);
          if (option !== undefined) onChange(option.value);
        }}
      >
        {options.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value} className="px-2 text-xs data-[state=on]:bg-primary/10 data-[state=on]:text-primary">
            {o.text}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

const TARGETS: ReadonlyArray<{ value: AlignTarget; text: string }> = [
  { value: 'wall', text: 'Wall' },
  { value: 'area', text: 'Layout area' },
];
const SPACINGS: ReadonlyArray<{ value: DistributeBy; text: string }> = [
  { value: 'gaps', text: 'Gaps' },
  { value: 'centers', text: 'Centres' },
];

/**
 * Align and distribute (SNAP-3, SNAP-4), for any selection that has a gallery piece in it.
 * Several pieces align to their bounds, or to the key object once one is picked; a single
 * piece aligns to the wall or the layout area. A group counts as one piece: its bounding
 * box is what lines up, and its members move together. What is possible, and why not when it is
 * not, comes from the same plans the commands apply (`interaction/arrange.ts`).
 */
export function ArrangeSection({ ids }: { ids: readonly string[] }) {
  const doc = useDocStore((s) => s.doc);
  const keyObjectId = useUiStore((s) => s.keyObjectId);
  const alignTarget = useUiStore((s) => s.alignTarget);
  const distributeBy = useUiStore((s) => s.distributeBy);
  const items = selectionUnits(doc, ids);
  if (items.length === 0) return null;

  const reference = alignReference(doc, ids, keyObjectId, alignTarget);
  const align = alignPlan(doc, ids, keyObjectId, 'left', alignTarget);
  const alignBlocked = align.ok ? null : align.reason;
  const distribute = distributePlan(doc, ids, 'x', distributeBy);
  const distributeBlocked = distribute.ok ? null : distribute.reason;
  const key = reference?.kind === 'key' ? items.find((item) => item.id === keyObjectId) : undefined;

  return (
    <Section title="Arrange">
      <div className={`${FIELD_ROW} items-start`}>
        <Label className={`${FIELD_LABEL} pt-1.5`}>Align</Label>
        <div role="group" aria-label="Align" className="flex flex-col gap-1">
          {ALIGNS.map((row, i) => (
            <div key={i} className="flex gap-1">
              {row.map(({ edge, name, letter, Icon }) => (
                <IconAction key={edge} name={name} hint={chord(letter)} blocked={alignBlocked} onClick={() => alignSelection(docStore, uiStore, edge)}>
                  <Icon />
                </IconAction>
              ))}
            </div>
          ))}
        </div>
      </div>
      {items.length === 1 ? (
        <Choice label="Align to" value={alignTarget} options={TARGETS} onChange={(target) => uiStore.getState().setAlignTarget(target)} />
      ) : (
        <p data-testid="align-reference" className="text-xs text-muted-foreground">
          {key !== undefined ? (
            <>
              Aligns to <span className="text-foreground">{key.name}</span>, the key object, which stays put. Click it again to let it go.
            </>
          ) : (
            'Aligns to the edges of the selection. Click a selected piece again to align to it instead.'
          )}
        </p>
      )}
      <div className={FIELD_ROW}>
        <Label className={FIELD_LABEL}>Distribute</Label>
        <div role="group" aria-label="Distribute" className="flex gap-1">
          <IconAction
            name="Distribute horizontally"
            hint={distributeBy === 'gaps' ? 'equal gaps' : 'equal centre spacing'}
            blocked={distributeBlocked}
            onClick={() => distributeSelection(docStore, uiStore, 'x')}
          >
            <AlignHorizontalSpaceBetween />
          </IconAction>
          <IconAction
            name="Distribute vertically"
            hint={distributeBy === 'gaps' ? 'equal gaps' : 'equal centre spacing'}
            blocked={distributeBlocked}
            onClick={() => distributeSelection(docStore, uiStore, 'y')}
          >
            <AlignVerticalSpaceBetween />
          </IconAction>
        </div>
      </div>
      <Choice label="Equal" value={distributeBy} options={SPACINGS} onChange={(by) => uiStore.getState().setDistributeBy(by)} />
    </Section>
  );
}
