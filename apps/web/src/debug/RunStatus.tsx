import type { Violation } from '@salon/layout';
import type { LayoutResponse } from '../worker/protocol';
import { badgeText, describeViolation, fmtInches, variantLabel } from './params';

export interface SeedRun {
  readonly seed: number;
  readonly response: LayoutResponse;
  /** From `validatePlacements` on the main thread. Empty unless the layout succeeded. */
  readonly violations: readonly Violation[];
}

/** Which ranked layout a successful Salon run returned; undefined for failures and the other modes. */
export function variantIndexOf(run: SeedRun): number | undefined {
  return run.response.ok && run.response.result.ok ? run.response.result.variants?.index : undefined;
}

/** One-line status for a contact sheet caption. */
export function runSummary(run: SeedRun): string {
  if (!run.response.ok) return 'error';
  if (!run.response.result.ok) return 'does not fit';
  const variant = variantLabel(run.response.result.variants);
  const badge = badgeText(run.violations.length);
  return variant === '' ? badge : `${badge} · ${variant}`;
}

/** Full status for one run: badge and violations, fit failure, or engine error. */
export function RunStatus({ run }: { readonly run: SeedRun }) {
  const { response, violations } = run;
  if (!response.ok) {
    return (
      <p className="alert" role="alert" data-testid="engine-error">
        Engine error: {response.error}
      </p>
    );
  }

  const { result, ms } = response;
  const time = <span className="time">{ms.toFixed(1)} ms</span>;

  if (!result.ok) {
    const { gapThatFits, zoneGrowth } = result.suggestion;
    return (
      <div className="status" data-testid="fit-failure">
        <p>
          <span className="badge badge-bad">Does not fit</span> {time}
        </p>
        {result.reason === 'blocked' ? (
          <p>
            The arrangement is small enough for the zone, but fixtures leave too little clear space.
            {result.unplaced.length > 0 && ` Unplaced: ${result.unplaced.join(', ')}.`}
          </p>
        ) : (
          <>
            <p>
              Overflow: {fmtInches(result.overflowW)} wide, {fmtInches(result.overflowH)} tall.
              {result.unplaced.length > 0 && ` Unplaced: ${result.unplaced.join(', ')}.`}
            </p>
            <p>
              Suggestion:{' '}
              {gapThatFits === null ? 'no gap makes it fit' : `a gap of ${fmtInches(gapThatFits)} fits`};{' '}
              {zoneGrowth === null
                ? 'zone growth unknown'
                : `or grow the zone by ${fmtInches(zoneGrowth.w)} wide and ${fmtInches(zoneGrowth.h)} tall`}
              .
            </p>
          </>
        )}
      </div>
    );
  }

  const clean = violations.length === 0;
  return (
    <div className="status">
      <p>
        <span className={clean ? 'badge badge-good' : 'badge badge-bad'} data-testid="overlap-badge">
          {badgeText(violations.length)}
        </span>{' '}
        {time}
        {result.variants !== undefined && (
          <span className="variant" data-testid="variant-label">
            {' · '}
            {variantLabel(result.variants)}
          </span>
        )}
      </p>
      {!clean && (
        <ul className="violations">
          {violations.map((v, i) => (
            <li key={i}>{describeViolation(v)}</li>
          ))}
        </ul>
      )}
      {result.warnings.length > 0 && (
        <ul className="warnings">
          {result.warnings.map((w, i) => (
            <li key={i}>
              {w.code}: {w.detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
