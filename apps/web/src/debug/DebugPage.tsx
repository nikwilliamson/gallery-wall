import { fixtures, validatePlacements, type LayoutFixture } from '@salon/layout';
import { useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '../worker/handleRequest';
import { runLayout, runLayoutMany } from '../worker/layoutClient';
import { isSuperseded, type LayoutJob, type LayoutOutcome } from '../worker/protocol';
import { Controls, type RunnableMode } from './Controls';
import './debug.css';
import { parseFixtureJson, serializeFixture } from './fixtureJson';
import { DEFAULT_PARAMS, isRepeat, parseParams, violatingIds, type ParamText } from './params';
import { RunStatus, runSummary, variantIndexOf, type SeedRun } from './RunStatus';
import { WallView } from './WallView';

const CUSTOM = 'custom';
const firstFixture = fixtures[0];

export function DebugPage() {
  if (firstFixture === undefined) throw new Error('@salon/layout exports no fixtures');

  const [fixture, setFixture] = useState<LayoutFixture>(firstFixture);
  const [picked, setPicked] = useState('0');
  const [json, setJson] = useState(() => serializeFixture(firstFixture));
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [mode, setMode] = useState<RunnableMode | null>(null);
  const [paramText, setParamText] = useState<ParamText>(DEFAULT_PARAMS);
  const [runCount, setRunCount] = useState(0);
  const [runs, setRuns] = useState<readonly SeedRun[] | null>(null);
  const [running, setRunning] = useState(false);
  const generation = useRef(0);

  const params = useMemo(() => parseParams(paramText), [paramText]);

  // Every run goes through the worker. Changing the fixture or any control re-runs the current mode.
  useEffect(() => {
    if (mode === null || !params.ok) return;
    const { gap, anchorY, rowAlign, seed, seeds } = params.value;
    const { items, obstacles, zone } = fixture;
    const seedList = Array.from({ length: seeds }, (_, i) => seed + i);
    const jobs = seedList.map(
      (s): LayoutJob => ({ items, obstacles, zone, opts: { mode, gap, anchorY, rowAlign, seed: s } }),
    );

    const mine = ++generation.current;
    setRunning(true);

    const start = (): Promise<LayoutOutcome[]> => {
      const only = jobs.length === 1 ? jobs[0] : undefined;
      return only !== undefined ? runLayout(only).then((outcome) => [outcome]) : runLayoutMany(jobs);
    };
    // Creating the worker can throw (e.g. blocked by a CSP); show that like any other engine error.
    const outcomes = new Promise<LayoutOutcome[]>((resolve) => resolve(start())).catch((e: unknown) =>
      jobs.map((_, i): LayoutOutcome => ({ jobId: -1 - i, ok: false, error: errorMessage(e) })),
    );

    void outcomes.then((list) => {
      if (mine !== generation.current) return; // A newer run owns the display.
      const next: SeedRun[] = [];
      list.forEach((response, i) => {
        const s = seedList[i];
        if (s === undefined || isSuperseded(response)) return;
        const violations =
          response.ok && response.result.ok
            ? validatePlacements(items, response.result.placements, obstacles, zone, gap)
            : [];
        next.push({ seed: s, response, violations });
      });
      setRuns(next);
      setRunning(false);
    });
  }, [fixture, mode, params, runCount]);

  const showFixture = (next: LayoutFixture, pickedValue: string) => {
    setFixture(next);
    setPicked(pickedValue);
    setRuns(null);
    setJsonError(null);
  };

  const pick = (value: string) => {
    const next = fixtures[Number(value)];
    if (next === undefined) return;
    showFixture(next, value);
    setJson(serializeFixture(next));
  };

  const applyJson = () => {
    const parsed = parseFixtureJson(json);
    if (parsed.ok) showFixture(parsed.fixture, CUSTOM);
    else setJsonError(parsed.error);
  };

  const main = runs?.[0];
  const mainPlacements = main?.response.ok === true && main.response.result.ok ? main.response.result.placements : [];
  const anchorY = params.ok ? params.value.anchorY : undefined;
  // Salon's seeds wrap around at its pool size; a wrapped cell repeats an earlier one and is dimmed.
  const variantIndexes = (runs ?? []).map(variantIndexOf);

  return (
    <main className="debug">
      <h1>Salon debug</h1>
      <p className="lede">Layout engine test bench. Fixture lengths are whole sixteenths of an inch; y points up.</p>

      <div className="bench">
        <section className="panel" aria-label="Fixture source">
          <div className="field">
            <label htmlFor="debug-fixture">Fixture</label>
            <select id="debug-fixture" value={picked} onChange={(e) => pick(e.target.value)}>
              {fixtures.map((f, i) => (
                <option key={f.name} value={String(i)}>
                  {f.name}
                </option>
              ))}
              {picked === CUSTOM && <option value={CUSTOM}>Custom (edited JSON)</option>}
            </select>
          </div>
          <label>
            Fixture JSON
            <textarea
              value={json}
              spellCheck={false}
              rows={22}
              onChange={(e) => setJson(e.target.value)}
            />
          </label>
          <button type="button" onClick={applyJson}>
            Apply JSON
          </button>
          {jsonError !== null && (
            <p className="alert" role="alert" data-testid="json-error">
              {jsonError}
            </p>
          )}
        </section>

        <section className="panel" aria-label="Layout">
          <Controls
            mode={mode}
            params={paramText}
            onChange={(patch) => setParamText((current) => ({ ...current, ...patch }))}
            onRun={(next) => {
              setMode(next);
              setRunCount((n) => n + 1);
            }}
          />
          {!params.ok && (
            <p className="alert" role="alert" data-testid="param-error">
              {params.error}
            </p>
          )}

          <div className="result" aria-live="polite" aria-busy={running}>
            {main === undefined ? (
              <p className="hint">{running ? 'Running…' : 'Pick a mode to run the engine.'}</p>
            ) : (
              <RunStatus run={main} />
            )}
          </div>

          <div className="wall">
            <WallView
              fixture={fixture}
              placements={mainPlacements}
              violating={main === undefined ? undefined : violatingIds(main.violations)}
              anchorY={anchorY}
              label={`Wall: ${fixture.name}`}
            />
          </div>

          {runs !== null && runs.length > 1 && (
            <section aria-label="Contact sheet">
              <h2>Contact sheet</h2>
              <ul className="sheet" data-testid="contact-sheet">
                {runs.map((run, position) => (
                  <li key={run.seed} style={isRepeat(variantIndexes, position) ? { opacity: 0.45 } : undefined}>
                    <figure
                      data-testid="sheet-cell"
                      data-seed={run.seed}
                      data-variant={variantIndexes[position]}
                      data-repeat={isRepeat(variantIndexes, position) ? 'true' : undefined}
                    >
                      <WallView
                        fixture={fixture}
                        placements={
                          run.response.ok && run.response.result.ok ? run.response.result.placements : []
                        }
                        violating={violatingIds(run.violations)}
                        anchorY={anchorY}
                        itemTestId="sheet-item"
                        label={`Seed ${run.seed}`}
                      />
                      <figcaption>
                        seed {run.seed} · {runSummary(run)}
                        {isRepeat(variantIndexes, position) && ' · repeat'}
                      </figcaption>
                    </figure>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
