import { wallBounds } from '@salon/geometry';
import { useId, type ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DEFAULT_TRIM } from '../../doc/defaults';
import { checkRailThickness, checkTrimHeight } from '../../doc/validate';
import { setTrim } from '../../store/actions/wall';
import { docStore, useDocStore } from '../../store/useDocStore';
import { CheckField } from './fields';
import { FIELD_LABEL, FIELD_ROW, LengthField } from './LengthField';

function TrimGroup({
  name,
  on,
  onToggle,
  children,
}: {
  name: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-2">
      <CheckField strong label={name} checked={on} onChange={onToggle} />
      {on && <div className="ml-[1.375rem] flex flex-col gap-2">{children}</div>}
    </div>
  );
}

/**
 * Baseboard, crown and chair rail: each can be switched on and off, sized, and set to count
 * as a keep-out or not. Used by the inspector's wall settings and by the wall wizard.
 */
export function TrimFields() {
  const wall = useDocStore((s) => s.doc.wall);
  const unit = useDocStore((s) => s.doc.displayUnit);
  const ctx = { wall: wallBounds(wall), unit };
  const { baseboard, crown, chairRail } = wall.trim;
  const modeId = useId();

  return (
    <div className="flex flex-col gap-3">
      <TrimGroup
        name="Baseboard"
        on={baseboard !== null}
        onToggle={(on) => setTrim(docStore, 'baseboard', on ? DEFAULT_TRIM.baseboard : null)}
      >
        {baseboard !== null && (
          <>
            <LengthField
              label="Baseboard height"
              value={baseboard.height}
              unit={unit}
              validate={checkTrimHeight('The baseboard', ctx)}
              onCommit={(height) => setTrim(docStore, 'baseboard', { ...baseboard, height })}
            />
            <CheckField
              label="Counts as keep-out"
              checked={baseboard.keepOut}
              onChange={(keepOut) => setTrim(docStore, 'baseboard', { ...baseboard, keepOut })}
            />
          </>
        )}
      </TrimGroup>

      <TrimGroup
        name="Crown"
        on={crown !== null}
        onToggle={(on) => setTrim(docStore, 'crown', on ? DEFAULT_TRIM.crown : null)}
      >
        {crown !== null && (
          <>
            <LengthField
              label="Crown depth"
              value={crown.depth}
              unit={unit}
              validate={checkTrimHeight('The crown', ctx)}
              onCommit={(depth) => setTrim(docStore, 'crown', { ...crown, depth })}
            />
            <CheckField
              label="Counts as keep-out"
              checked={crown.keepOut}
              onChange={(keepOut) => setTrim(docStore, 'crown', { ...crown, keepOut })}
            />
          </>
        )}
      </TrimGroup>

      <TrimGroup
        name="Chair rail"
        on={chairRail !== null}
        onToggle={(on) => setTrim(docStore, 'chairRail', on ? DEFAULT_TRIM.chairRail : null)}
      >
        {chairRail !== null && (
          <>
            <div className={FIELD_ROW}>
              <Label id={modeId} className={FIELD_LABEL}>
                Mode
              </Label>
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                spacing={0}
                aria-labelledby={modeId}
                value={chairRail.mode}
                // Radix reports '' when the pressed item is pressed again; one mode is always on.
                onValueChange={(mode) => {
                  if (mode === 'rail' || mode === 'wainscot') setTrim(docStore, 'chairRail', { ...chairRail, mode });
                }}
              >
                <ToggleGroupItem value="rail" className="data-[state=on]:bg-primary/10 data-[state=on]:text-primary">
                  Rail
                </ToggleGroupItem>
                <ToggleGroupItem value="wainscot" className="data-[state=on]:bg-primary/10 data-[state=on]:text-primary">
                  Wainscot
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <LengthField
              label={chairRail.mode === 'rail' ? 'Chair rail height' : 'Wainscot height'}
              value={chairRail.height}
              unit={unit}
              validate={checkTrimHeight(chairRail.mode === 'rail' ? 'The chair rail' : 'The wainscot', ctx)}
              onCommit={(height) => setTrim(docStore, 'chairRail', { ...chairRail, height })}
            />
            {chairRail.mode === 'rail' && (
              <LengthField
                label="Rail thickness"
                value={chairRail.thickness}
                unit={unit}
                validate={checkRailThickness(chairRail.height, unit)}
                onCommit={(thickness) => setTrim(docStore, 'chairRail', { ...chairRail, thickness })}
              />
            )}
            <CheckField
              label="Counts as keep-out"
              checked={chairRail.keepOut}
              onChange={(keepOut) => setTrim(docStore, 'chairRail', { ...chairRail, keepOut })}
            />
          </>
        )}
      </TrimGroup>
    </div>
  );
}
