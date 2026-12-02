import { RotateCw, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { layoutSession } from '../../app/layoutSession';
import { sharedValue } from '../../doc/bulk';
import { formatDocSize } from '../../doc/display';
import { isGroupLocked, memberUnits, unitOf, withEffectiveLocks } from '../../doc/groups';
import { describeSalonSeed, describeSymmetricSeed, LAYOUT_MODE_NAMES, shuffleBlockedReason } from '../../doc/layoutMessages';
import type { Group, LayoutMode } from '../../doc/types';
import { moveGroupTo, removeGroup, renameGroup, ungroupSelection } from '../../store/actions/groups';
import { setOwned } from '../../store/actions/items';
import { runAutoLayout } from '../../store/actions/layout';
import { setItemsLocked } from '../../store/actions/selection';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { ArrangeSection } from './ArrangeSection';
import { BulkFields } from './BulkFields';
import { CheckField, Section, TextField } from './fields';
import { LAYOUT_MODES, LayoutRunStatus } from './LayoutRunStatus';
import { PositionFields } from './PositionFields';

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * A group's own layout (GROUP-3, A-15): one click arranges the group's direct members
 * inside the box the group takes up now, and the result is put back over the box's
 * center. The mode is saved on the group, so each group on a wall can have its own. The
 * gap and row alignment are the ones set under "Arrange automatically".
 */
function GroupLayout({ group, pinned }: { group: Group; pinned: string | null }) {
  const doc = useDocStore((s) => s.doc);
  const revision = useDocStore((s) => s.revision);
  const layout = useUiStore((s) => s.layout);
  const mine = layout.status !== 'idle' && layout.groupId === group.id ? layout : ({ status: 'idle' } as const);
  const members = memberUnits(doc, group.id);
  const blocked = pinned ?? (members.length < 2 ? 'A group needs two or more members to arrange.' : null);
  const variants = mine.status === 'done' && mine.revision === revision && mine.summary.mode === group.layoutMode ? mine.summary.variants : undefined;
  // Shuffle shows the next layout of the mode the group was last arranged with: Salon's, or Symmetric's when it has more than one.
  const never = 'Arrange the group with Salon or Symmetric first, then shuffle for another layout.';
  const shuffleBlocked = blocked ?? shuffleBlockedReason(group.layoutMode, variants, never);
  const shuffleMode: LayoutMode = group.layoutMode === 'symmetric' ? 'symmetric' : 'salon';
  const run = (mode: LayoutMode, shuffle = false): void => {
    void runAutoLayout(layoutSession, uiStore, { kind: 'group', id: group.id }, mode, { shuffle });
  };

  return (
    <Section title="Layout">
      <p className="text-xs text-muted-foreground">Arranges this group’s {count(members.length, 'member', 'members')} where the group is now. The rest of the wall stays put.</p>
      <div role="group" aria-label="Group layout" className="grid grid-cols-2 gap-1">
        {LAYOUT_MODES.map(({ mode, name, Icon, title }) => (
          <span key={mode} title={blocked ?? title} className="contents">
            <Button
              variant="outline"
              size="sm"
              // The mode this group was last arranged with.
              data-last={group.layoutMode === mode ? 'true' : undefined}
              className="px-1.5 data-[last=true]:border-primary/40 data-[last=true]:bg-primary/5 data-[last=true]:text-primary"
              disabled={blocked !== null}
              onClick={() => run(mode)}
            >
              <Icon data-icon="inline-start" />
              {name}
            </Button>
          </span>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span title={shuffleBlocked ?? (shuffleMode === 'symmetric' ? 'Show the next mirrored layout' : 'Show the next Salon layout')}>
          <Button variant="outline" size="sm" disabled={shuffleBlocked !== null} onClick={() => run(shuffleMode, true)}>
            <Shuffle data-icon="inline-start" />
            Shuffle
          </Button>
        </span>
        <p data-testid="group-layout-hint" className="min-w-0 text-xs text-muted-foreground">
          {group.layoutMode === null
            ? 'No layout yet'
            : group.layoutMode === 'salon'
              ? `Salon · ${describeSalonSeed(group.layoutSeed, variants)}`
              : group.layoutMode === 'symmetric'
                ? `Symmetric · ${describeSymmetricSeed(group.layoutSeed, variants)}`
                : `Arranged as ${LAYOUT_MODE_NAMES[group.layoutMode]}`}
        </p>
      </div>
      <LayoutRunStatus layout={mine} revision={revision} unit={doc.displayUnit} />
    </Section>
  );
}

/**
 * Shown in the inspector when one group is selected: its name, how many members it has,
 * its combined size and position (typing a position moves the whole group), Lock, Arrange
 * against the wall or the layout area, its own layout, the style its pieces share, and
 * Ungroup and Remove.
 */
export function GroupInspector({ group }: { group: Group }) {
  const doc = useDocStore((s) => s.doc);
  const unit = unitOf(doc, group.id);
  if (unit === null || unit.kind !== 'group') return null;
  const members = memberUnits(doc, group.id);
  const nested = members.filter((member) => member.kind === 'group').length;
  const heldByParent = !group.locked && isGroupLocked(doc, group.id);
  const lockedPieces = unit.leaves.filter((leaf) => leaf.locked).length;
  const owned = sharedValue(unit.leaves.map((leaf) => leaf.owned === true));
  // Why the group does not move, if it does not: for the fields and the layout buttons.
  const pinned = group.locked
    ? 'This group is locked. Unlock it to move or arrange its pieces.'
    : heldByParent
      ? 'The group this one is in is locked.'
      : lockedPieces > 0
        ? `${count(lockedPieces, 'piece in this group is', 'pieces in this group are')} locked, so the group stays where it is.`
        : null;

  return (
    // Keyed so a draft typed for one group never lands on the next one selected.
    <div key={group.id} data-inspector-for={group.id} data-testid="group-inspector">
      <section aria-labelledby="group-heading" className="flex flex-col gap-2.5 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="group-heading" className="min-w-0 truncate text-sm font-medium">
            {group.name}
          </h3>
          <span className="shrink-0 text-xs text-muted-foreground">Group</span>
        </div>
        <TextField label="Name" value={group.name} onCommit={(name) => renameGroup(docStore, group.id, name)} />
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 text-xs tabular-nums">
          <dt className="text-muted-foreground">Members</dt>
          <dd data-testid="group-members">
            {count(members.length, 'member', 'members')}
            {nested > 0 && ` (${count(nested, 'group', 'groups')}, ${count(unit.leaves.length, 'piece', 'pieces')} in all)`}
          </dd>
          <dt className="text-muted-foreground">Size</dt>
          <dd data-testid="group-size">{formatDocSize(unit.rect.w, unit.rect.h, doc.displayUnit)}</dd>
        </dl>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <CheckField
            label="Locked"
            title="Pins the group and every piece in it, in place and relative to each other. Their colours and mats can still be changed."
            checked={group.locked}
            onChange={(locked) => setItemsLocked(docStore, [group.id], locked)}
          />
          <CheckField
            label="I already have these"
            title="Leaves every piece in the group off the shopping list (File → Shopping list)."
            checked={owned.kind === 'same' && owned.value}
            mixed={owned.kind === 'mixed'}
            onChange={(on) => setOwned(docStore, [group.id], on)}
          />
        </div>
        {/* The group's bounding box, measured the way this group's own reference says. */}
        <PositionFields id={group.id} rect={unit.rect} allowNegative disabled={unit.pinned} onMove={(to) => moveGroupTo(docStore, group.id, to)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" title="Dissolve the group; its pieces stay where they are (Shift+Cmd/Ctrl+G)" onClick={() => ungroupSelection(docStore, uiStore)}>
            Ungroup
          </Button>
          <span title="A group doesn’t rotate. Double-click it to rotate a piece inside it.">
            <Button variant="outline" size="sm" disabled aria-description="A group doesn’t rotate. Double-click it to rotate a piece inside it.">
              <RotateCw data-icon="inline-start" />
              Rotate 90°
            </Button>
          </span>
        </div>
        {pinned !== null && (
          <p data-testid="locked-note" className="text-xs text-muted-foreground">
            {pinned} Style still changes.
          </p>
        )}
      </section>
      <ArrangeSection ids={[group.id]} />
      <GroupLayout group={group} pinned={group.locked || heldByParent ? pinned : null} />
      <BulkFields items={withEffectiveLocks(doc, unit.leaves)} unit={doc.displayUnit} />
      <div className="border-t p-3">
        {/* Works on a locked group too: a lock guards against the Delete key, not this button. */}
        <Button variant="outline" size="sm" title="Remove the group and every piece in it" onClick={() => removeGroup(docStore, uiStore, group.id)}>
          Remove
        </Button>
      </div>
    </div>
  );
}
