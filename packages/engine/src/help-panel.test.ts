// Covers the help panel, layer 1 (proposed FR-48, awaiting the user's review):
// next pick, full solution, run log and compare-with-solution, each line
// citing rule IDs. Builds on the FR-47 stored solutions.
// Covers NFR-1: the panel text is engine output.
// Covers honesty for 5.5 / 5.8 (CF-019, CF-017): no stored solution, and the
// panel says so instead of suggesting anything.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseLevel } from "./loader.js";
import { layoutFromSolution, type StoredSolution } from "./solution.js";
import { castSpell, createRun, stepRun, type SimEvent } from "./simulation.js";
import { scoreLevel } from "./constraints.js";
import { helpPanel, storedToHelpSolution, playerCasts, type HelpEvent, type HelpPlacement } from "./help-panel.js";
import type { ExplanationStep } from "./solution-explain.js";

const engineRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(engineRoot, "..", "..");

function load(id: string) {
  const stored = JSON.parse(readFileSync(join(engineRoot, "fixtures", "solutions", `${id}.json`), "utf8")) as {
    status: string;
    source: string;
    search?: { verdict?: string };
    solution?: StoredSolution;
    explanation?: ExplanationStep[];
  };
  const level = parseLevel(readFileSync(join(repoRoot, stored.source), "utf8"));
  return { level, sol: storedToHelpSolution(stored), stored };
}

/** Replay a stored solution (optionally without its casts) and record the turns as Godot records them. */
function replay(id: string, withCasts = true) {
  const { level, stored } = load(id);
  const solution = stored.solution!;
  const layout = layoutFromSolution(level, solution);
  const state = createRun(level, layout);
  const turns: HelpEvent[][] = [];
  const casts = withCasts ? [...solution.casts] : [];
  for (const c of casts) if (c.afterSteps === 0) turns.push(castSpell(state, c.cast).events as HelpEvent[]);
  let guard = 0;
  while (state.outcome === "in_progress" && guard++ < 2000) {
    const before = state.stepCount;
    const ev = stepRun(state).events as SimEvent[];
    if (ev.length) turns.push(ev as HelpEvent[]);
    if (state.stepCount > before) {
      for (const c of casts) if (c.afterSteps === state.stepCount) turns.push(castSpell(state, c.cast).events as HelpEvent[]);
    }
    if (ev.length === 0) break;
  }
  const score = scoreLevel(level, layout, { castScripts: { normal: withCasts ? solution.casts : [] } });
  return { turns, outcome: state.outcome as string, scoreOutcome: score.outcome as string, placements: solution.placements as HelpPlacement[] };
}

const shift = (ps: HelpPlacement[], dx: number, dy: number) => ps.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
const allRuled = (lines: Array<{ text: string; rules: string[] }>) => lines.every((l) => l.text.length > 0 && l.rules.length > 0 && l.rules.every((r) => /^FR-\d+$/.test(r)));

describe("help panel layer 1", () => {
  it("suggests the first solution room on an empty board, with the FR-47 reason", () => {
    const { level, sol } = load("deluxe-1.1");
    const h = helpPanel(level, sol, { placements: [] });
    expect(h.nextPick.kind).toBe("place");
    expect(h.nextPick.roomId).toBe("A:0");
    expect(h.nextPick.lines[0]!.text).toBe("Next, place A anywhere on the board.");
    expect(h.nextPick.lines[1]!.text.startsWith("Why: ")).toBe(true);
    expect(allRuled(h.nextPick.lines)).toBe(true);
  });

  it("follows the solution order and treats a shifted copy as the same layout", () => {
    const { level, sol } = load("deluxe-4.3");
    const placed = shift(sol.placements!, -1, 1);
    const a = placed.find((p) => p.id === "A:0")!;
    const h = helpPanel(level, sol, { placements: [a] });
    expect(h.nextPick.kind).toBe("place");
    expect(h.nextPick.room).toBe("E(poison)");
    expect(h.nextPick.lines[0]!.text).toBe("Next, place E(poison) 1 slot toward +x from A.");
    expect([h.nextPick.x, h.nextPick.y]).toEqual([a.x + 1, a.y]);
    const full = helpPanel(level, sol, { placements: placed });
    expect(full.nextPick.kind).toBe("complete");
    expect(full.nextPick.lines[0]!.text).toContain("cast Teleport(2) after step 9");
    expect(full.compare.lines[0]!.text).toContain("matches the stored solution");
  });

  it("points out a misplaced room and where the solution puts it", () => {
    const { level, sol } = load("deluxe-4.3");
    const placed = shift(sol.placements!, 0, 0).map((p) => (p.id === "D:0" ? { ...p, y: p.y + 3 } : p));
    const h = helpPanel(level, sol, { placements: placed });
    expect(h.nextPick.kind).toBe("move");
    expect(h.nextPick.roomId).toBe("D:0");
    const d = sol.placements!.find((p) => p.id === "D:0")!;
    expect([h.nextPick.x, h.nextPick.y]).toEqual([d.x, d.y]);
    expect(h.compare.lines[0]!.text).toBe("3 of 4 rooms are placed as in the stored solution.");
    expect(h.compare.lines[1]!.text).toMatch(/^D\(11\) is elsewhere/);
  });

  it("says honestly that 5.5 and 5.8 have no stored solution", () => {
    for (const id of ["deluxe-5.5", "deluxe-5.8"]) {
      const { level, sol } = load(id);
      expect(sol.status).toBe("unsolved");
      const h = helpPanel(level, sol, { placements: [] });
      expect(h.hasSolution).toBe(false);
      expect(h.nextPick.kind).toBe("no_solution");
      expect(h.nextPick.lines[0]!.text).toContain("No stored solution yet");
      expect(h.solution.lines[0]!.text).toContain("The search tried every legal layout.");
      expect(h.compare.lines[0]!.text).toContain("nothing to compare");
    }
  });

  it("lists the full stored solution with each step's FR-47 reason", () => {
    const { level, sol } = load("deluxe-4.3");
    const h = helpPanel(level, sol, { placements: [] });
    expect(h.solution.lines).toHaveLength(sol.steps!.length);
    expect(h.solution.lines[1]!.text).toMatch(/^Step 2 of 8 \(Place A\): Heroes spawn here\./);
    expect(h.solution.lines[5]!.text).toContain("(Cast Teleport(2) after step 9)");
    expect(h.solution.lines[5]!.rules).toContain("FR-33");
    expect(allRuled(h.solution.lines)).toBe(true);
  });

  it("writes a run log from the engine's turns, with rule IDs", () => {
    const { level, sol } = load("deluxe-4.3");
    const r = replay("deluxe-4.3");
    expect(r.outcome).toBe("win");
    const h = helpPanel(level, sol, { placements: r.placements, turns: r.turns, running: true, outcome: r.outcome, scoreOutcome: r.scoreOutcome });
    const texts = h.runLog.lines.map((l) => l.text);
    expect(texts[0]).toBe("Step 1: The Warrior spawns in A; The Warrior enters A.");
    expect(texts).toContain("Cast (after step 9): you cast Teleport(2); The Warrior is teleported from D(11) to E(poison).");
    expect(texts.at(-1)).toBe("Result: you won.");
    expect(allRuled(h.runLog.lines)).toBe(true);
    expect(playerCasts(r.turns).map((c) => c.afterSteps)).toEqual([9, 10]);
  });

  it("compares casts and the result with the stored solution", () => {
    const { level, sol } = load("deluxe-4.3");
    const won = replay("deluxe-4.3");
    const same = helpPanel(level, sol, { placements: won.placements, turns: won.turns, running: true, outcome: won.outcome, scoreOutcome: won.scoreOutcome });
    expect(same.compare.lines.map((l) => l.text)).toContain("Cast 1: Teleport(2) after step 9, as in the solution.");
    expect(same.nextPick.kind).toBe("done");

    const lost = replay("deluxe-4.3", false);
    expect(lost.outcome).toBe("loss");
    const diff = helpPanel(level, sol, { placements: lost.placements, turns: lost.turns, running: true, outcome: lost.outcome, scoreOutcome: lost.scoreOutcome });
    const texts = diff.compare.lines.map((l) => l.text);
    expect(texts).toContain("Cast 1: the solution casts Teleport(2) after step 9; you did not.");
    expect(texts.at(-1)).toContain("did not win (a hero reached Zorg)");
  });

  it("during the run, names the next stored cast and when", () => {
    const { level, sol } = load("deluxe-1.4");
    const r = replay("deluxe-1.4", false);
    const h = helpPanel(level, sol, { placements: r.placements, turns: r.turns.slice(0, 1), running: true, outcome: "in_progress" });
    expect(h.nextPick.kind).toBe("cast");
    expect(h.nextPick.lines[0]!.text).toBe("Cast Attack(3) now.");
    const h0 = helpPanel(level, sol, { placements: r.placements, turns: [], running: true, outcome: "in_progress" });
    expect(h0.nextPick.kind).toBe("wait");
    expect(h0.nextPick.lines[0]!.text).toBe("Cast Attack(3) after step 1 (now at step 0).");
  });

  it("every shipped level gets four sections, each line with rule IDs", () => {
    const ids: Array<{ id: string }> = JSON.parse(readFileSync(join(repoRoot, "apps/godot/levels/index.json"), "utf8")).levels;
    for (const { id } of ids) {
      const { level, sol } = load(id);
      const h = helpPanel(level, sol, { placements: [] });
      for (const s of [h.nextPick, h.solution, h.runLog, h.compare]) expect(allRuled(s.lines), id).toBe(true);
    }
  });
});

// FR-48 follow-up (accepted 2027-01-02): next pick searches a winning route
// from the player's current layout, bounded by node/layout budgets.
describe("help panel next pick from the player's layout (FR-48)", () => {
  const godot = JSON.parse(readFileSync(join(repoRoot, "apps/godot/levels/solutions.json"), "utf8")).levels as Record<
    string,
    { status: string; placements: HelpPlacement[]; casts: Array<{ afterSteps: number; spellId: number }>; steps: Array<{ kind: string; roomId?: string }> }
  >;
  function board(id: string) {
    const { level, sol } = load(id) as { level: ReturnType<typeof parseLevel>; sol: ReturnType<typeof storedToHelpSolution> };
    const g = godot[id]!;
    if (sol.status === "solved") {
      sol.placements = g.placements;
      sol.casts = g.casts;
    }
    const order = g.steps.filter((s) => s.kind === "place").map((s) => g.placements.find((p) => p.id === s.roomId)!);
    return { level, sol: sol as typeof sol & { placements: HelpPlacement[] }, order, g };
  }

  it("finds a new winning route that keeps the player's rooms, and labels it as different from the stored solution", () => {
    let found = 0;
    for (const id of Object.keys(godot)) {
      if (godot[id]!.status !== "solved") continue;
      const { level, sol, g } = board(id);
      const golden = JSON.parse(readFileSync(join(repoRoot, `apps/godot/tests/golden/${id}.json`), "utf8"));
      const other = golden.cases.find((c: { name: string; validation?: { ok: boolean } }) => c.name !== "stored-solution" && c.validation?.ok);
      if (!other) continue;
      const panel = helpPanel(level, sol, { placements: other.placements.map((p: HelpPlacement) => ({ id: p.id, x: p.x, y: p.y })) });
      if (!panel.nextPick.lines[0]!.text.startsWith("The engine found a winning route")) continue;
      found++;
      // The player's rooms stay where they are in the route shown on Full solution.
      const routeLines = panel.solution.lines;
      expect(routeLines[0]!.text).toMatch(/^Route found from your current layout/);
      expect(routeLines.some((l) => l.text === "Stored solution, for reference:")).toBe(true);
      for (const p of other.placements as HelpPlacement[]) {
        expect(routeLines.some((l) => l.text === `${l.text.split(" at slot ")[0]} at slot (${p.x}, ${p.y}).` && l.text.includes(`(${p.x}, ${p.y})`))).toBe(true);
      }
      void g;
    }
    expect(found).toBeGreaterThan(0);
  });

  it("says so honestly when the search limit is hit, and falls back to the stored solution with a label", () => {
    const { level, sol, order } = board("deluxe-2.4");
    const off = order.slice(0, 2).map((p, i) => (i === 1 ? { ...p, x: p.x + 1, y: p.y + 1 } : { ...p }));
    const panel = helpPanel(level, sol, { placements: off });
    expect(panel.nextPick.lines[0]!.text).toBe("No win found from this layout within the search limit.");
    expect(panel.nextPick.lines[1]!.text.startsWith("Fallback, the stored solution: ")).toBe(true);
  });

  it("a tiny node budget gives the same honest budget answer", () => {
    const { level, sol, order } = board("deluxe-1.3");
    const off = order.slice(0, 2).map((p, i) => (i === 1 ? { ...p, x: p.x + 1, y: p.y + 1 } : { ...p }));
    const panel = helpPanel(level, sol, { placements: off, maxNodes: 1 });
    expect(panel.nextPick.lines[0]!.text).toBe("No win found from this layout within the search limit.");
  });

  it("says no completion wins when every completion was tried", () => {
    const { level, sol } = board("deluxe-1.1");
    const golden = JSON.parse(readFileSync(join(repoRoot, "apps/godot/tests/golden/help-panel.json"), "utf8"));
    const c = golden.cases.find((x: { levelId: string; name: string }) => x.levelId === "deluxe-1.1" && x.name === "one-misplaced");
    const panel = helpPanel(level, sol, c.input);
    expect(panel.nextPick.lines[0]!.text.startsWith("No completion of your current layout wins")).toBe(true);
  });

  it("keeps saying there is no stored solution for 5.5 and 5.8 without searching", () => {
    for (const id of ["deluxe-5.5", "deluxe-5.8"]) {
      const { level, sol } = load(id) as { level: ReturnType<typeof parseLevel>; sol: ReturnType<typeof storedToHelpSolution> };
      const t0 = performance.now();
      const panel = helpPanel(level, sol, { placements: [{ id: "A:0", x: 0, y: 0 }] });
      expect(panel.nextPick.kind).toBe("no_solution");
      expect(performance.now() - t0).toBeLessThan(200);
    }
  });

  it("uses neutral +x/+y wording instead of right/left/above/below", () => {
    const { level, sol, order } = board("deluxe-1.2");
    const panel = helpPanel(level, sol, { placements: order.slice(0, 2) });
    const text = panel.nextPick.lines.map((l) => l.text).join(" ");
    expect(text).toMatch(/toward [+-][xy]/);
    expect(text).not.toMatch(/\b(right|left|above|below) of\b/);
  });
});
