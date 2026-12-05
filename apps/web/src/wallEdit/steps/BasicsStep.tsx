import { TextField } from '../../panels/inspector/fields';
import { WALL_NAME_MAX_LENGTH } from '../../doc/limits';
import { docStore, useDocStore } from '../../store/useDocStore';
import { SECTION } from '../../ui/headings';
import { RoomSections } from '../WallControls';

/** The wall's name: a draft, committed on Enter or blur. An empty name is not a name: the old one stays. */
function NameField() {
  const name = useDocStore((s) => s.doc.name);
  return (
    <TextField
      label="Name"
      value={name}
      maxLength={WALL_NAME_MAX_LENGTH}
      onCommit={(next) =>
        docStore.getState().commit('Rename wall', (d) => {
          d.name = next;
        })
      }
    />
  );
}

/** Step 1, the room: the wall's name, then its size and colour, trim and spacing. */
export function BasicsStep() {
  return (
    <div className="flex flex-col">
      <div className={SECTION}>
        <NameField />
      </div>
      <div className="border-t">
        <RoomSections />
      </div>
    </div>
  );
}
