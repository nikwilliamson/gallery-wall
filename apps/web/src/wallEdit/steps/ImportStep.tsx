import { SECTION } from '../../ui/headings';

/** Step 4, a placeholder until frames can be imported here: what it will do, and where to import a scan meanwhile. */
export function ImportStep() {
  return (
    <div className={SECTION}>
      <span data-part="coming-soon" className="self-start rounded-sm bg-muted px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium text-muted-foreground">
        Coming soon
      </span>
      <p className="text-sm text-muted-foreground">This step will bring in the frames you own, measured from a scan, ready to hang.</p>
      <p className="text-sm text-muted-foreground">Until then, import a scan file with Import, at the top of the page.</p>
    </div>
  );
}
