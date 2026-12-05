import { WallSummaryRows } from '../../panels/inspector/WallView';

/** Step 6, onboarding only: the wall's four facts as they now stand, read-only, before Finish. */
export function DoneStep() {
  return (
    <div className="flex flex-col">
      <WallSummaryRows />
    </div>
  );
}
