// FR-48 (accepted 2027-01-02): next pick finds a winning route from the
// player's current layout. The rooms already on the board stay where they
// are; the search extends them with the remaining rooms (FR-47 search
// ideas: depth-first over connected placements, and the FR-46 target-free
// cast search with repeat-state pruning for levels with spells).
// NFR-4: bounded by a node budget, so the panel stays responsive.
// NFR-1: the engine decides; Godot only shows the answer.

import type { LevelDef } from "./level.js";
import { enumerateSuppliedRooms, validateLayout, type DungeonLayout } from "./placement.js";
import { scoreLevel } from "./constraints.js";
import { verifySolution, type StoredSolution } from "./solution.js";
import { canCastNow, castSpell, createRun, stepRun, type SimulationState } from "./simulation.js";
import { SpellCastError } from "./spells.js";
import type { HelpPlacement, HelpSolution } from "./help-panel.js";

/** Node budget for one next-pick search (one node = one room placed in the search tree). */
export const HELP_SEARCH_MAX_NODES = 2500;

export interface RouteSearchResult {
  /** found = a winning completion; none = every completion tried, none wins; budget = node budget hit; invalid = the placed rooms overlap or are unknown. */
  verdict: "found" | "none" | "budget" | "invalid";
  nodes: number;
  route?: StoredSolution;
}

const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const k = (x: number, y: number) => `${x},${y}`;

function layoutOf(level: LevelDef, placements: HelpPlacement[]): DungeonLayout {
  const defs = new Map(enumerateSuppliedRooms(level).map((s) => [s.id, s.def]));
  return {
    rooms: placements.map((p) => ({ id: p.id, def: defs.get(p.id)!, position: { x: p.x, y: p.y }, orientation: 0 })),
  } as DungeonLayout;
}

type Cast = { afterSteps: number; spellId: number };

/**
 * Canonical state key shared with the GDScript port: every field except the
 * event log, the level and stepCount, object keys sorted, Maps as sorted
 * [key, value] lists, integral numbers printed without a decimal point.
 */
export function canonicalKey(state: object): string {
  const { events, level, stepCount, ...rest } = state as Record<string, unknown>;
  void events;
  void level;
  void stepCount;
  const norm = (v: unknown): unknown => {
    if (v instanceof Map) return [...v.entries()].map(([a, b]) => [norm(a), norm(b)]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    if (v instanceof Set) return [...v].map(norm).sort();
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(v as object).sort()) o[k] = norm((v as Record<string, unknown>)[k]);
      return o;
    }
    return v;
  };
  return JSON.stringify(norm(rest));
}

/**
 * FR-46 style cast search written so the GDScript port can copy it step for
 * step: depth-first over "cast an unused spell now, or let the heroes act",
 * identical unused spells tried once, branches that reach a state already
 * stood on are dropped (the run is deterministic), bounded by maxRuns
 * branches and maxSteps actions. Returns the first plan whose run ends in a
 * run win (level rules are checked afterwards by the caller).
 */
export function portableCastSearch(level: LevelDef, layout: DungeonLayout, maxRuns = 3000, maxSteps = 300, stallSteps = 40): Cast[] | undefined {
  let runs = 0;
  const stood = new Set<string>();
  const explored = new Set<string>();
  const progress = (st: SimulationState) => {
    let s = "";
    for (const h of st.heroes) s += `${h.hp},${h.dead ? 1 : 0},${h.gold.length};`;
    for (const [, g] of st.roomGold) s += `${g},`;
    return s;
  };
  const dfs = (state: SimulationState, seq: Cast[]): Cast[] | undefined => {
    let prog = progress(state);
    let progAt = state.stepCount;
    for (;;) {
      if (state.outcome !== "in_progress") return state.outcome === "win" ? seq : undefined;
      const here = canonicalKey(state);
      if (stood.has(here)) return undefined;
      stood.add(here);
      if (state.stepCount >= maxSteps) return undefined;
      const now = progress(state);
      if (now !== prog) {
        prog = now;
        progAt = state.stepCount;
      } else if (state.stepCount - progAt >= stallSteps) return undefined;
      if (canCastNow(state)) {
        const tried = new Set<string>();
        for (let id = 0; id < state.spells.length; id++) {
          const spell = state.spells[id]!;
          if (spell.consumed) continue;
          const key = JSON.stringify(spell.def);
          if (tried.has(key)) continue;
          tried.add(key);
          if (runs >= maxRuns) return undefined;
          runs += 1;
          const { events: _ev, level: lv, ...rest } = state;
          void _ev;
          const next = { ...(structuredClone(rest) as Omit<SimulationState, "events" | "level">), level: lv, events: [] } as SimulationState;
          try {
            castSpell(next, { spellId: id });
          } catch (err) {
            if (err instanceof SpellCastError) continue;
            throw err;
          }
          const fp = canonicalKey(next);
          if (explored.has(fp)) continue;
          explored.add(fp);
          const found = dfs(next, [...seq, { afterSteps: next.stepCount, spellId: id }]);
          if (found) return found;
        }
      }
      const before = state.stepCount;
      const { events } = stepRun(state);
      if (events.length === 0 && state.stepCount === before) return undefined;
    }
  };
  return dfs(createRun(level, layout), []);
}

/** Does this complete layout win, with or without spells? Returns the casts if so. */
export function winningCasts(level: LevelDef, placements: HelpPlacement[]): { win: boolean; casts: Cast[] } {
  const layout = layoutOf(level, placements);
  if (!validateLayout(level, layout).ok) return { win: false, casts: [] };
  const score = scoreLevel(level, layout, {});
  if (score.outcome === "win") return { win: true, casts: [] };
  if ((level.spells?.length ?? 0) === 0) return { win: false, casts: [] };
  const base = portableCastSearch(level, layout);
  if (!base) return { win: false, casts: [] };
  const mk = (casts: Cast[]): StoredSolution => ({
    levelId: level.id,
    orientation: 0,
    placements,
    casts: casts.map((c) => ({ afterSteps: c.afterSteps, cast: { spellId: c.spellId } })),
  });
  // A run win is not always a level win (FR-43/FR-44 constraints, e.g. 4.3).
  // If a level rule breaks there, try moving each cast to a neighbouring
  // step (bounded, deterministic).
  const tries: Cast[][] = [base];
  for (let i = 0; i < base.length; i++) {
    for (const d of [-1, 1, -2, 2, -3, 3, 4, 5, 6, 7, 8]) {
      const at = base[i]!.afterSteps + d;
      if (at < 1) continue;
      tries.push(base.map((c, j) => (j === i ? { ...c, afterSteps: at } : c)));
    }
  }
  for (const casts of tries) {
    const sorted = [...casts].sort((a, b) => a.afterSteps - b.afterSteps);
    if (verifySolution(level, mk(sorted)).ok) return { win: true, casts: sorted };
  }
  return { win: false, casts: [] };
}

/**
 * Search a winning completion of the player's placed rooms, keeping them
 * fixed. Options that continue the stored solution (shifted to best match
 * the placed rooms) are tried first, so a player on the stored route gets
 * it back at once and the search stays small.
 */
export function searchRouteFrom(
  level: LevelDef,
  sol: HelpSolution,
  fixed: HelpPlacement[],
  maxNodes = HELP_SEARCH_MAX_NODES,
): RouteSearchResult {
  const supplied = enumerateSuppliedRooms(level);
  const ids = new Set(supplied.map((s) => s.id));
  const seenIds = new Set<string>();
  const seenPos = new Set<string>();
  for (const p of fixed) {
    if (!ids.has(p.id) || seenIds.has(p.id) || seenPos.has(k(p.x, p.y))) return { verdict: "invalid", nodes: 0 };
    seenIds.add(p.id);
    seenPos.add(k(p.x, p.y));
  }
  if (fixed.length === 0) return { verdict: "invalid", nodes: 0 };

  // Guide shift: the shift of the stored solution that lines up most placed rooms.
  let gdx = 0;
  let gdy = 0;
  const stored = sol.status === "solved" ? (sol.placements ?? []) : [];
  if (stored.length) {
    let best = -1;
    for (const p of fixed) {
      const sp = stored.find((q) => q.id === p.id);
      if (!sp) continue;
      const dx = p.x - sp.x;
      const dy = p.y - sp.y;
      let m = 0;
      for (const q of fixed) {
        const sq = stored.find((z) => z.id === q.id);
        if (sq && q.x === sq.x + dx && q.y === sq.y + dy) m++;
      }
      if (m > best) {
        best = m;
        gdx = dx;
        gdy = dy;
      }
    }
  }

  const placed: Array<HelpPlacement & { def: unknown }> = fixed.map((p) => ({ ...p, def: supplied.find((s) => s.id === p.id)!.def }));
  const used = new Set(fixed.map((p) => p.id));
  let nodes = 0;
  let capped = false;
  let route: StoredSolution | undefined;

  const dfs = (): boolean => {
    if (placed.length === supplied.length) {
      const placements = placed.map((p) => ({ id: p.id, x: p.x, y: p.y }));
      const w = winningCasts(level, placements);
      if (w.win) {
        route = {
          levelId: level.id,
          orientation: 0,
          placements,
          casts: w.casts.map((c) => ({ afterSteps: c.afterSteps, cast: { spellId: c.spellId } })),
        };
        return true;
      }
      return false;
    }
    const occ = new Set(placed.map((p) => k(p.x, p.y)));
    const seen = new Set<string>();
    const cands: Array<[number, number]> = [];
    for (const p of placed) {
      for (const [dx, dy] of DIRS) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (!occ.has(k(x, y)) && !seen.has(k(x, y))) {
          seen.add(k(x, y));
          cands.push([x, y]);
        }
      }
    }
    const opts: Array<{ id: string; def: unknown; x: number; y: number; good: number }> = [];
    for (const s of supplied) {
      if (used.has(s.id)) continue;
      for (const [x, y] of cands) {
        const t = stored.find((q) => q.id === s.id);
        opts.push({ id: s.id, def: s.def, x, y, good: t && x === t.x + gdx && y === t.y + gdy ? 0 : 1 });
      }
    }
    // Stable: guided options first, others in generation order.
    const ordered = [...opts.filter((o) => o.good === 0), ...opts.filter((o) => o.good === 1)];
    for (const o of ordered) {
      nodes++;
      if (nodes > maxNodes) {
        capped = true;
        return false;
      }
      used.add(o.id);
      placed.push({ id: o.id, def: o.def, x: o.x, y: o.y });
      const r = dfs();
      placed.pop();
      used.delete(o.id);
      if (r || capped) return r;
    }
    return false;
  };
  dfs();
  if (route) return { verdict: "found", nodes, route };
  return { verdict: capped ? "budget" : "none", nodes };
}
