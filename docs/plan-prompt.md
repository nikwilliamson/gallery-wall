Read docs/PRD.md in full. It's the spec for "Salon", a browser-based gallery wall planner. Every decision in its Decisions section is final; don't reopen them.

Produce an implementation plan for v0 (Engine) and v1 (Planner) as defined in the Phasing section. v1.5 and v2 are out of scope except where a v0/v1 choice would make them expensive later. Call those out.

## Locked stack
- Vite + React 19 + TypeScript (strict, no `any`), pnpm
- pnpm workspace: `packages/geometry` (units, rects, collision), `packages/layout` (auto-distribute engine), `apps/web` (UI). Packages have zero React/DOM deps.
- Rendering: SVG via React. UI chrome: shadcn/ui (Radix + Tailwind).
- State: Zustand + Immer, undo/redo via Immer patches
- Units: integer sixteenths of an inch internally, formatted at the edge (imperial fractional / metric)
- Layout engine runs in a Web Worker; pure functions `(items, obstacles, zone, opts) => placements`, deterministic with a seed
- Persistence: IndexedDB autosave + JSON import/export; share links encode the doc in the URL fragment
- Tests: Vitest for packages (high coverage on geometry + layout), Playwright smoke tests for the web app
- Deploy: GitHub Pages via GitHub Actions, hash routing, Vite `base` set to the repo path

## Work in passes: audit → plan → sequence
1. **Audit the spec.** List every requirement from the PRD as a checklist with a stable ID (e.g. WALL-1, LAYOUT-4). Flag anything ambiguous, contradictory or underspecified, and propose a resolution for each.
2. **Architecture.**
   - Repo/folder structure
   - The core TypeScript types: the wall document, item discriminated union by `type`, hangPoints, groups, constraints. Include the actual type definitions.
   - Module boundaries, and how the store, worker and SVG canvas talk to each other
   - Interaction model for drag, multi-select, marquee, snapping and align/distribute (pointer events, hit-testing, where snap math lives)
3. **Milestones.** Break v0 and v1 into small milestones, each shippable and testable on its own. For each, give:
   - Scope (requirement IDs covered)
   - Files/modules touched
   - Acceptance criteria as concrete test cases
   - Rough size (S/M/L)
   v0 must end with the gate: 12 items placed around 3 fixtures with zero overlaps, proven by a Vitest test. v1 ends when a printed hang guide can be used on a real wall.
4. **Risks and spikes.** Identify the riskiest pieces and propose a time-boxed spike for each before the milestone that depends on it. At minimum:
   - Salon packing quality
   - Hang-point math for wire vs D-ring vs cleat
   - Snapping performance with many guides
   - Client-side PDF generation at true 1:1 scale

## Rules for the plan
- Don't write implementation code beyond type definitions and function signatures.
- Prefer boring, explainable algorithms over clever ones. For Salon, start from the PRD's skyline/maxrects suggestion and justify any deviation.
- Every milestone has to keep `main` deployable to GitHub Pages.
- Write the finished plan to docs/PLAN.md.
- End with a short list of questions for me, only ones that actually change the plan.
