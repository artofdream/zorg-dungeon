#!/usr/bin/env node
// Help panel, (FR-48): records what the TS engine's
// helpPanel() answers for a fixed set of boards and runs of every shipped
// level, into apps/godot/tests/golden/help-panel.json. The Godot parity
// test replays the same inputs through the GDScript port
// (apps/godot/scripts/help_panel_engine.gd) and fails on any difference
// (NFR-1: Godot only presents engine answers).
//   pnpm --filter @zorg/engine build
//   node packages/engine/scripts/help-panel-golden.mjs          # write
//   node packages/engine/scripts/help-panel-golden.mjs --check  # fail on drift

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseLevel } from "../dist/loader.js";
import { layoutFromSolution } from "../dist/solution.js";
import { castSpell, createRun, stepRun } from "../dist/simulation.js";
import { scoreLevel } from "../dist/constraints.js";
import { helpPanel, storedToHelpSolution } from "../dist/help-panel.js";

const here = dirname(fileURLToPath(import.meta.url));
const engineRoot = join(here, "..");
const repo = join(engineRoot, "..", "..");
const OUT = "apps/godot/tests/golden/help-panel.json";

const GODOT = JSON.parse(readFileSync(join(repo, "apps/godot/levels/solutions.json"), "utf8"));
const index = JSON.parse(readFileSync(join(repo, "apps/godot/levels/index.json"), "utf8")).levels;

function load(id) {
  const stored = JSON.parse(readFileSync(join(engineRoot, "fixtures", "solutions", `${id}.json`), "utf8"));
  const level = parseLevel(readFileSync(join(repo, stored.source), "utf8"));
  const sol = storedToHelpSolution(stored);
  // The Godot board copy (levels/solutions.json) shifts the stored layout
  // onto its board slots; the game reads that copy, so record against it.
  const g = GODOT.levels[id];
  if (sol.status === "solved" && g?.status === "solved") {
    sol.placements = g.placements;
    sol.casts = g.casts;
    sol.steps = g.steps;
  }
  return { level, sol, stored };
}

const shift = (ps, dx, dy) => ps.map((p) => ({ id: p.id, x: p.x + dx, y: p.y + dy }));

/** Turns as Godot records them: one event list per hero action or cast. */
function replay(level, solution, layout, casts, stopAfter = Infinity) {
  const state = createRun(level, layout);
  const turns = [];
  for (const c of casts) if (c.afterSteps === 0) turns.push(castSpell(state, c.cast).events);
  let actions = turns.length ? 0 : 0;
  let guard = 0;
  while (state.outcome === "in_progress" && guard++ < 2000 && actions < stopAfter) {
    const before = state.stepCount;
    const ev = stepRun(state).events;
    if (ev.length) {
      turns.push(ev);
      actions++;
    }
    if (state.stepCount > before) {
      for (const c of casts) if (c.afterSteps === state.stepCount) turns.push(castSpell(state, c.cast).events);
    }
    if (ev.length === 0) break;
  }
  if (state.outcome === "in_progress" && actions >= stopAfter) return { turns, outcome: "in_progress", scoreOutcome: "unresolved" };
  if (state.outcome === "in_progress") state.outcome = "stalemate";
  const score = scoreLevel(level, layout, { castScripts: { normal: casts } });
  return { turns, outcome: state.outcome, scoreOutcome: score.outcome };
}

function layoutOf(level, placements, suppliedIds) {
  const sol = { levelId: level.id, orientation: 0, placements, casts: [] };
  void suppliedIds;
  return layoutFromSolution(level, sol);
}

const cases = [];
function add(id, name, level, sol, input) {
  cases.push({ levelId: id, name, input, expect: helpPanel(level, sol, input) });
}

for (const { id } of index) {
  const { level, sol, stored } = load(id);
  if (sol.status !== "solved") {
    add(id, "unsolved-empty", level, sol, { placements: [] });
    add(id, "unsolved-running", level, sol, { placements: [], turns: [], running: true, outcome: "in_progress" });
    continue;
  }
  const P = sol.placements;
  const order = (sol.steps ?? []).filter((s) => s.kind === "place").map((s) => P.find((p) => p.id === s.roomId));
  const S = shift(P, -1, 1);
  const Sorder = order.map((o) => S.find((p) => p.id === o.id));
  add(id, "empty", level, sol, { placements: [] });
  add(id, "first-two-shifted", level, sol, { placements: Sorder.slice(0, 2) });
  // One room moved off the solution, all rooms down.
  const wrong = S.map((p, i) => (i === Math.min(2, S.length - 1) ? { ...p, y: p.y - 2 } : p));
  add(id, "one-misplaced", level, sol, { placements: wrong });
  add(id, "all-placed", level, sol, { placements: S });

  const layout = layoutOf(level, P);
  const won = replay(level, stored.solution, layout, stored.solution.casts);
  add(id, "run-won", level, sol, { placements: P, turns: won.turns, running: true, outcome: won.outcome, scoreOutcome: won.scoreOutcome });
  const mid = replay(level, stored.solution, layout, stored.solution.casts, 3);
  add(id, "run-mid", level, sol, { placements: P, turns: mid.turns, running: true, outcome: mid.outcome });
  const atCast = stored.solution.casts[0]?.afterSteps;
  if (atCast !== undefined) {
    const before = replay(level, stored.solution, layout, [], Math.max(0, atCast - 1));
    add(id, "run-before-cast", level, sol, { placements: P, turns: before.turns, running: true, outcome: "in_progress" });
    const now = replay(level, stored.solution, layout, [], atCast);
    add(id, "run-at-cast", level, sol, { placements: P, turns: now.turns, running: true, outcome: "in_progress" });
  }
  const nocast = replay(level, stored.solution, layout, []);
  add(id, "run-no-casts", level, sol, { placements: P, turns: nocast.turns, running: true, outcome: nocast.outcome, scoreOutcome: nocast.scoreOutcome });
  // A different layout that is legal: use the level's first golden case that is not the solution.
  const golden = JSON.parse(readFileSync(join(repo, `apps/godot/tests/golden/${id}.json`), "utf8"));
  const other = golden.cases.find((c) => c.name !== "stored-solution" && c.validation?.ok && c.turns && JSON.stringify(c.placements.map((p) => [p.id, p.x, p.y]).sort()) !== JSON.stringify(P.map((p) => [p.id, p.x, p.y]).sort()));
  if (other) {
    const placements = other.placements.map((p) => ({ id: p.id, x: p.x, y: p.y }));
    const run = replay(level, stored.solution, layoutOf(level, placements), []);
    add(id, "other-layout-run", level, sol, { placements, turns: run.turns, running: true, outcome: run.outcome, scoreOutcome: run.scoreOutcome });
    add(id, "other-layout-build", level, sol, { placements });
  }
  // FR-48 re-search: two rooms down, the second one slot off in both axes.
  if (order.length >= 3) {
    const off = order.slice(0, 2).map((p, i) => (i === 1 ? { ...p, x: p.x + 1, y: p.y + 1 } : { ...p }));
    add(id, "two-rooms-off", level, sol, { placements: off });
    add(id, "two-rooms-off-budget-3", level, sol, { placements: off, maxNodes: 3 });
    add(id, "prefix-three-budget-1", level, sol, { placements: order.slice(0, 3), maxNodes: 1 });
  }
}

const text = JSON.stringify({ generatedBy: "packages/engine/scripts/help-panel-golden.mjs", cases }, null, 1) + "\n";
const abs = join(repo, OUT);
if (process.argv.includes("--check")) {
  const current = existsSync(abs) ? readFileSync(abs, "utf8") : "";
  if (current !== text) {
    console.error(`DRIFT: ${OUT} differs from the TS engine output. Re-run without --check and commit.`);
    process.exit(1);
  }
  console.log(`ok: ${OUT} matches the TS engine (${cases.length} cases)`);
} else {
  writeFileSync(abs, text);
  console.log(`wrote ${OUT} (${cases.length} cases)`);
}
