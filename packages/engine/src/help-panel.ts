// Help panel, layer 1 (proposed FR-48, awaiting the user's review).
// Offline, engine-backed help for the Godot game:
//   nextPick  - the next room to place (or spell to cast), from the stored
//               FR-47 solution, matched to the player's board up to a shift
//   solution  - the full stored solution with its FR-47 step reasons
//   runLog    - what happened so far in the player's run, from the engine's
//               own event turns, each line citing the rules involved
//   compare   - the player's layout, casts and result set against the
//               stored solution ("what could have been done better")
// Implements NFR-1: every line is written here. Godot only shows the
// result (apps/godot/scripts/help_panel_engine.gd is a checked port of
// this file; parity_test compares both on generated cases).
// Reads the stored solutions only; no rule or level data changes.

import type { LevelDef, RoomDef, SpellDef } from "./level.js";
import { enumerateSuppliedRooms } from "./placement.js";
import { roomLabel, spellLabel, type ExplanationStep } from "./solution-explain.js";
import { searchRouteFrom, winningCasts, HELP_SEARCH_MAX_NODES } from "./help-search.js";
import { validateLayout } from "./placement.js";
import { scoreLevel } from "./constraints.js";
import type { StoredSolution } from "./solution.js";

export interface HelpPlacement {
  id: string;
  x: number;
  y: number;
}

/** The stored FR-47 solution as the game has it, or the search verdict when there is none. */
export interface HelpSolution {
  status: "solved" | "unsolved";
  verdict?: string;
  orientation?: number;
  placements?: HelpPlacement[];
  casts?: Array<{ afterSteps: number; spellId: number }>;
  steps?: Array<Pick<ExplanationStep, "kind" | "text" | "rules"> & { roomId?: string; spell?: string; afterSteps?: number }>;
}

export interface HelpEvent {
  type: string;
  [k: string]: unknown;
}

export interface HelpInput {
  /** Rooms on the board now. */
  placements: HelpPlacement[];
  /** The run so far: one event list per hero action or cast, oldest first. Empty while building. */
  turns?: HelpEvent[][];
  /** True once the player pressed Play / Step (the run exists). */
  running?: boolean;
  /** Engine outcome of the run: in_progress, win, loss, stalemate. */
  outcome?: string;
  /** scoreLevel outcome, which also checks the level rules: win, loss, unresolved. */
  scoreOutcome?: string;
  /** Node budget for the next-pick route search (tests use a small one). */
  maxNodes?: number;
}

export interface HelpLine {
  text: string;
  rules: string[];
}

export interface HelpNextPick {
  /** place | move | cast | wait | done | complete | no_solution */
  kind: string;
  roomId?: string;
  room?: string;
  x?: number;
  y?: number;
  spellId?: number;
  spell?: string;
  afterSteps?: number;
  lines: HelpLine[];
}

export interface HelpPanel {
  levelId: string;
  hasSolution: boolean;
  nextPick: HelpNextPick;
  solution: { lines: HelpLine[] };
  runLog: { lines: HelpLine[] };
  compare: { lines: HelpLine[] };
}

const ROOM_RULE: Record<string, string> = { A: "FR-11", Z: "FR-12", D: "FR-13", E: "FR-14", P: "FR-15", O: "FR-16", T: "FR-17" };
const SPELL_RULE: Record<string, string> = { Attack: "FR-34", Teleport: "FR-35", Move: "FR-36", Swap: "FR-37" };
const HERO_RULE: Record<string, string> = { Warrior: "FR-20", Elf: "FR-21", Gunner: "FR-22", Mechanic: "FR-24", Princess: "FR-25" };

const NO_SOLUTION =
  "No stored solution yet for this level: the engine's search tried every legal layout and found no win, so there is nothing to suggest.";

function sortedRules(rules: string[]): string[] {
  return [...new Set(rules)].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)) || a.localeCompare(b));
}

function line(text: string, rules: string[]): HelpLine {
  return { text, rules: sortedRules(rules) };
}

interface Names {
  room: (id: string) => string;
  roomType: (id: string) => string;
  hero: (id: number) => string;
  heroRule: (id: number) => string;
  spell: (id: number) => string;
  spellRule: (id: number) => string;
}

/** Spell list in cast order; choix/repeat slots are flattened like the Godot loader does. */
function expandSpells(level: LevelDef): SpellDef[] {
  const out: SpellDef[] = [];
  const walk = (slot: unknown) => {
    const s = slot as Record<string, unknown>;
    if (s && typeof s === "object" && "type" in s && typeof s.type === "string" && !["choix", "repeat", "Repeat"].includes(s.type)) out.push(s as unknown as SpellDef);
    else if (s && Array.isArray(s.options)) for (const o of s.options) walk(o);
    else if (s && s.spell) for (let i = 0; i < Number(s.count ?? 1); i++) walk(s.spell);
  };
  for (const slot of level.spells ?? []) walk(slot);
  return out;
}

function namesOf(level: LevelDef): Names {
  const supplied = enumerateSuppliedRooms(level);
  const defs = new Map<string, RoomDef>(supplied.map((s) => [s.id, s.def as RoomDef]));
  const heroes = (level.heroes ?? []) as Array<{ type: string }>;
  const counts = new Map<string, number>();
  for (const h of heroes) counts.set(h.type, (counts.get(h.type) ?? 0) + 1);
  const seen = new Map<string, number>();
  const heroNames = heroes.map((h) => {
    const n = (seen.get(h.type) ?? 0) + 1;
    seen.set(h.type, n);
    return (counts.get(h.type) ?? 0) > 1 ? `${h.type} ${n}` : `the ${h.type}`;
  });
  const spells = expandSpells(level);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return {
    room: (id) => (defs.has(id) ? roomLabel(defs.get(id)!) : id),
    roomType: (id) => defs.get(id)?.type ?? id.split(":")[0]!,
    hero: (id) => cap(heroNames[id] ?? `hero ${id}`),
    heroRule: (id) => HERO_RULE[heroes[id]?.type ?? ""] ?? "FR-19",
    spell: (id) => (spells[id] ? spellLabel(spells[id]!) : `spell ${id}`),
    spellRule: (id) => SPELL_RULE[spells[id]?.type ?? ""] ?? "FR-32",
  };
}

const key = (x: number, y: number) => `${x},${y}`;

/** Where to put a slot, in words, from a room already on the board. */
function whereText(x: number, y: number, placed: HelpPlacement[], n: Names): string {
  if (placed.length === 0) return "anywhere on the board";
  // Nearest placed room (Manhattan), ties by id, as the reference.
  const ref = [...placed].sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - (Math.abs(b.x - x) + Math.abs(b.y - y)) || a.id.localeCompare(b.id))[0]!;
  const dx = x - ref.x;
  const dy = y - ref.y;
  const parts: string[] = [];
  if (dx !== 0) parts.push(`${Math.abs(dx)} ${Math.abs(dx) === 1 ? "slot" : "slots"} toward ${dx > 0 ? "+x" : "-x"}`);
  if (dy !== 0) parts.push(`${Math.abs(dy)} ${Math.abs(dy) === 1 ? "slot" : "slots"} toward ${dy > 0 ? "+y" : "-y"}`);
  if (parts.length === 0) return `on the slot where ${n.room(ref.id)} is now`;
  return `${parts.join(" and ")} from ${n.room(ref.id)}`;
}

interface Match {
  dx: number;
  dy: number;
  matched: Set<string>;
}

/**
 * The shift (dx, dy) of the stored solution that lines up with most of the
 * player's rooms. Ties: more rooms that touch a matched room, then the
 * smallest shift, then the shift found first in solution order.
 */
function bestShift(player: HelpPlacement[], solution: HelpPlacement[]): Match {
  const sol = new Map(solution.map((p) => [p.id, p]));
  const mine = new Map(player.map((p) => [p.id, p]));
  const candidates: Array<[number, number]> = [];
  for (const p of player) {
    const s = sol.get(p.id);
    if (s) candidates.push([p.x - s.x, p.y - s.y]);
  }
  if (candidates.length === 0) candidates.push([0, 0]);
  let best: Match | null = null;
  let bestScore = -1;
  for (const [dx, dy] of candidates) {
    const matched = new Set<string>();
    for (const p of player) {
      const s = sol.get(p.id);
      if (s && p.x === s.x + dx && p.y === s.y + dy) matched.add(p.id);
    }
    let touching = 0;
    for (const id of matched) {
      const p = mine.get(id)!;
      for (const other of matched) {
        if (other === id) continue;
        const q = mine.get(other)!;
        if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1) {
          touching++;
          break;
        }
      }
    }
    const score = matched.size * 1000 + touching;
    const better =
      best === null ||
      score > bestScore ||
      (score === bestScore && (Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy)));
    if (better) {
      best = { dx, dy, matched };
      bestScore = score;
    }
  }
  return best!;
}

function placementOrder(sol: HelpSolution): HelpPlacement[] {
  const byId = new Map((sol.placements ?? []).map((p) => [p.id, p]));
  const out: HelpPlacement[] = [];
  for (const st of sol.steps ?? []) {
    if (st.kind === "place" && st.roomId && byId.has(st.roomId)) out.push(byId.get(st.roomId)!);
  }
  for (const p of sol.placements ?? []) if (!out.some((q) => q.id === p.id)) out.push(p);
  return out;
}

function stepFor(sol: HelpSolution, roomId: string) {
  return (sol.steps ?? []).find((s) => s.kind === "place" && s.roomId === roomId);
}


/** Same layout up to a shift (and same casts)? */
function sameRoute(a: HelpPlacement[], b: HelpPlacement[]): boolean {
  if (a.length !== b.length) return false;
  const m = bestShift(a, b);
  return m.matched.size === a.length;
}

function routeAsHelp(route: StoredSolution, base: HelpSolution): HelpSolution {
  return {
    status: "solved",
    orientation: 0,
    placements: route.placements.map((p) => ({ id: p.id, x: p.x, y: p.y })),
    casts: route.casts.map((c) => ({ afterSteps: c.afterSteps, spellId: c.cast.spellId })),
    steps: base.steps,
  };
}

/** Counterfactual for a suggested room of a found route: move it to other neighbouring slots and replay. */
function routeWhy(level: LevelDef, route: StoredSolution, roomId: string, n: Names): HelpLine | null {
  const target = route.placements.find((p) => p.id === roomId);
  if (!target) return null;
  const taken = new Set(route.placements.map((p) => key(p.x, p.y)));
  const spots = new Set<string>();
  for (const p of route.placements) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const kk = key(p.x + dx, p.y + dy);
      if (!taken.has(kk)) spots.add(kk);
    }
  }
  let tried = 0;
  let failing = 0;
  for (const kk of [...spots].sort()) {
    const [x, y] = kk.split(",").map(Number) as [number, number];
    const placements = route.placements.map((p) => (p.id === roomId ? { ...p, x, y } : p));
    const layout = layoutFromPlacements(level, placements);
    if (!validateLayout(level, layout).ok) continue;
    tried++;
    const plain = scoreLevel(level, layout, { castScripts: { normal: route.casts } });
    if (plain.outcome !== "win") failing++;
  }
  void n;
  if (tried === 0) return null;
  if (failing === 0) return line(`Why: this room is part of a winning route from your rooms; the ${tried} other ${tried === 1 ? "spot" : "spots"} tried also ${tried === 1 ? "wins" : "win"}.`, ["FR-5", "FR-43"]);
  return line(`Why: this room is part of a winning route from your rooms. Moving it elsewhere loses in ${failing} of ${tried} other spots tried.`, ["FR-5", "FR-43"]);
}

function layoutFromPlacements(level: LevelDef, placements: HelpPlacement[]) {
  const defs = new Map(enumerateSuppliedRooms(level).map((s) => [s.id, s.def]));
  return { rooms: placements.map((p) => ({ id: p.id, def: defs.get(p.id)!, position: { x: p.x, y: p.y }, orientation: 0 as const })) };
}

/** Player casts, with the engine step each was cast after. */
export function playerCasts(turns: HelpEvent[][]): Array<{ afterSteps: number; spellId: number; spellType: string }> {
  const out: Array<{ afterSteps: number; spellId: number; spellType: string }> = [];
  let steps = 0;
  for (const turn of turns) {
    const cast = turn.find((e) => e.type === "cast");
    if (cast) out.push({ afterSteps: steps, spellId: Number(cast.spellId), spellType: String(cast.spellType ?? "") });
    else if (turn.length > 0 && !turn.every((e) => e.type === "stalemate")) steps++;
  }
  return out;
}

function nextPick(level: LevelDef, sol: HelpSolution, input: HelpInput, n: Names, memo?: Memo): HelpNextPick {
  if (sol.status !== "solved") {
    return { kind: "no_solution", lines: [line(NO_SOLUTION, ["FR-46", "FR-47"])] };
  }
  const order = placementOrder(sol);
  const player = input.placements;
  const shift = bestShift(player, sol.placements ?? []);
  const mine = new Map(player.map((p) => [p.id, p]));
  const occupied = new Map(player.map((p) => [key(p.x, p.y), p.id]));

  if (!input.running && player.length > 0) {
    const search = searchOnce(level, sol, input, memo);
    if (search.verdict === "found" && search.route) {
      const route = search.route;
      const storedShifted = sameRoute(route.placements, sol.placements ?? []) &&
        JSON.stringify(route.casts.map((c) => [c.afterSteps, c.cast.spellId])) === JSON.stringify((sol.casts ?? []).map((c) => [c.afterSteps, c.spellId]));
      if (!storedShifted) return routePick(level, sol, route, player, n, "new");
    } else if (search.verdict === "none" || search.verdict === "budget") {
      const fallback = storedPick(level, sol, input, n, order, player, shift, mine, occupied);
      const head = search.verdict === "none"
        ? "No completion of your current layout wins: keeping your rooms where they are, the engine tried every way to place the remaining rooms."
        : "No win found from this layout within the search limit.";
      return { ...fallback, lines: [line(head, ["FR-46", "FR-47"]), line(`Fallback, the stored solution: ${fallback.lines[0]!.text}`, fallback.lines[0]!.rules), ...fallback.lines.slice(1)] };
    }
  }

  return storedPick(level, sol, input, n, order, player, shift, mine, occupied);
}

/** Next step along a route the search found from the player's rooms (not the stored solution). */
function routePick(level: LevelDef, sol: HelpSolution, route: StoredSolution, player: HelpPlacement[], n: Names, _tag: string): HelpNextPick {
  const mine = new Map(player.map((p) => [p.id, p]));
  const occupied = new Map(player.map((p) => [key(p.x, p.y), p.id]));
  const intro = line("The engine found a winning route from the rooms you already placed (a different route from the stored solution).", ["FR-46", "FR-47"]);
  for (const rp of route.placements) {
    if (mine.has(rp.id)) continue;
    // Prefer a route room that touches a placed room.
    const touches = player.some((q) => Math.abs(q.x - rp.x) + Math.abs(q.y - rp.y) === 1);
    if (!touches && route.placements.some((o) => !mine.has(o.id) && o.id !== rp.id && player.some((q) => Math.abs(q.x - o.x) + Math.abs(q.y - o.y) === 1))) continue;
    const blocker = occupied.get(key(rp.x, rp.y));
    const lines = [intro, line(`Next, place ${n.room(rp.id)} ${whereText(rp.x, rp.y, player, n)}${blocker ? ` (${n.room(blocker)} is on that slot; move it first)` : ""}.`, ["FR-5", "FR-6", ROOM_RULE[n.roomType(rp.id)] ?? "FR-5"])];
    const why = routeWhy(level, route, rp.id, n);
    if (why) lines.push(why);
    return { kind: "place", roomId: rp.id, room: n.room(rp.id), x: rp.x, y: rp.y, lines };
  }
  const casts = route.casts.map((c) => ({ afterSteps: c.afterSteps, spellId: c.cast.spellId }));
  if (casts.length === 0) return { kind: "complete", lines: [intro, line("Your layout completes a winning route. Start the fight: the heroes all die before reaching Zorg.", ["FR-8", "FR-43"])] };
  const c = casts[0]!;
  return { kind: "complete", spellId: c.spellId, spell: n.spell(c.spellId), afterSteps: c.afterSteps, lines: [intro, line(`Your layout completes a winning route. Start the fight, then cast ${n.spell(c.spellId)} after step ${c.afterSteps}.`, ["FR-8", "FR-33", n.spellRule(c.spellId)])] };
}

function storedPick(
  level: LevelDef,
  sol: HelpSolution,
  input: HelpInput,
  n: Names,
  order: HelpPlacement[],
  player: HelpPlacement[],
  shift: Match,
  mine: Map<string, HelpPlacement>,
  occupied: Map<string, string>,
): HelpNextPick {
  void level;
  if (!input.running) {
    // A room on the board that is not where the solution puts it.
    for (const s of order) {
      const p = mine.get(s.id);
      if (p && !shift.matched.has(s.id)) {
        const tx = s.x + shift.dx;
        const ty = s.y + shift.dy;
        const blocker = occupied.get(key(tx, ty));
        const lines = [
          line(
            `${n.room(s.id)} is not where the stored solution puts it. Move it ${whereText(tx, ty, player.filter((q) => q.id !== s.id), n)}${blocker && blocker !== s.id ? ` (move ${n.room(blocker)} away first)` : ""}.`,
            ["FR-5", "FR-6", ROOM_RULE[n.roomType(s.id)] ?? "FR-5"],
          ),
        ];
        const st = stepFor(sol, s.id);
        if (st) lines.push(line(`In the solution: ${st.text}`, st.rules));
        return { kind: "move", roomId: s.id, room: n.room(s.id), x: tx, y: ty, lines };
      }
    }
    for (const s of order) {
      if (mine.has(s.id)) continue;
      const tx = s.x + shift.dx;
      const ty = s.y + shift.dy;
      const blocker = occupied.get(key(tx, ty));
      const lines = [
        line(
          `Next, place ${n.room(s.id)} ${whereText(tx, ty, player, n)}${blocker ? ` (${n.room(blocker)} is on that slot; move it first)` : ""}.`,
          ["FR-5", "FR-6", ROOM_RULE[n.roomType(s.id)] ?? "FR-5"],
        ),
      ];
      const st = stepFor(sol, s.id);
      if (st) lines.push(line(`Why: ${st.text}`, st.rules));
      return { kind: "place", roomId: s.id, room: n.room(s.id), x: tx, y: ty, lines };
    }
    const casts = sol.casts ?? [];
    if (casts.length === 0) {
      return { kind: "complete", lines: [line("Your layout matches the stored solution. Start the fight: the heroes all die before reaching Zorg.", ["FR-8", "FR-43"])] };
    }
    const c = casts[0]!;
    return {
      kind: "complete",
      spellId: c.spellId,
      spell: n.spell(c.spellId),
      afterSteps: c.afterSteps,
      lines: [line(`Your layout matches the stored solution. Start the fight, then cast ${n.spell(c.spellId)} after step ${c.afterSteps}.`, ["FR-8", "FR-33", n.spellRule(c.spellId)])],
    };
  }

  // During the run: the next stored cast, or nothing to do.
  const outcome = input.outcome ?? "in_progress";
  if (outcome !== "in_progress") {
    return { kind: "done", lines: [line("The run is over. See \"Compare with the solution\" for how it went.", ["FR-43"])] };
  }
  const layoutSame = player.length === (sol.placements ?? []).length && shift.matched.size === player.length;
  if (!layoutSame) {
    return { kind: "done", lines: [line("Your layout differs from the stored solution, so its spell timing may not apply. See \"Compare with the solution\".", ["FR-5", "FR-47"])] };
  }
  const done = playerCasts(input.turns ?? []);
  const steps = currentSteps(input.turns ?? []);
  const stored = sol.casts ?? [];
  for (let i = 0; i < stored.length; i++) {
    const c = stored[i]!;
    const d = done[i];
    if (d && d.spellId === c.spellId && d.afterSteps === c.afterSteps) continue;
    if (d) {
      return { kind: "done", lines: [line(`Your casts differ from the stored solution. See \"Compare with the solution\".`, ["FR-33", "FR-47"])] };
    }
    if (steps > c.afterSteps) {
      return { kind: "done", lines: [line(`The stored solution casts ${n.spell(c.spellId)} after step ${c.afterSteps}, which has passed. See \"Compare with the solution\".`, ["FR-33", n.spellRule(c.spellId)])] };
    }
    const st = (sol.steps ?? []).find((s) => s.kind === "cast" && s.afterSteps === c.afterSteps && (s as { spellId?: number }).spellId === c.spellId)
      ?? (sol.steps ?? []).filter((s) => s.kind === "cast")[i];
    const when = steps === c.afterSteps ? "now" : `after step ${c.afterSteps} (now at step ${steps})`;
    const lines = [line(`Cast ${n.spell(c.spellId)} ${when}.`, ["FR-32", "FR-33", n.spellRule(c.spellId)])];
    if (st) lines.push(line(`Why: ${st.text}`, st.rules));
    return { kind: steps === c.afterSteps ? "cast" : "wait", spellId: c.spellId, spell: n.spell(c.spellId), afterSteps: c.afterSteps, lines };
  }
  if (done.length > stored.length) {
    return { kind: "done", lines: [line("You cast more spells than the stored solution. See \"Compare with the solution\".", ["FR-32", "FR-47"])] };
  }
  return {
    kind: "done",
    lines: [line(stored.length ? "Every stored cast is done. Let the heroes run." : "The stored solution needs no spells. Let the heroes run.", ["FR-19", "FR-43"])],
  };
}

function currentSteps(turns: HelpEvent[][]): number {
  let steps = 0;
  for (const turn of turns) {
    if (turn.some((e) => e.type === "cast")) continue;
    if (turn.length > 0 && !turn.every((e) => e.type === "stalemate")) steps++;
  }
  return steps;
}

function fullSolution(sol: HelpSolution): { lines: HelpLine[] } {
  if (sol.status !== "solved") {
    const verdict = sol.verdict === "exhausted" ? " The search tried every legal layout." : "";
    return { lines: [line(`No stored solution yet for this level.${verdict} Nothing is shown in its place.`, ["FR-46", "FR-47"])] };
  }
  const steps = sol.steps ?? [];
  return {
    lines: steps.map((s, i) => {
      const what =
        s.kind === "orientation" ? "Orientation"
        : s.kind === "place" ? `Place ${(s as { room?: string }).room ?? s.roomId ?? "room"}`
        : s.kind === "cast" ? `Cast ${s.spell ?? "spell"} after step ${s.afterSteps}`
        : "Result";
      return line(`Step ${i + 1} of ${steps.length} (${what}): ${s.text}`, s.rules);
    }),
  };
}

function runLog(input: HelpInput, n: Names): { lines: HelpLine[] } {
  const turns = input.turns ?? [];
  if (!input.running || turns.length === 0) {
    return { lines: [line(input.running ? "The run has started; no hero has acted yet." : "No run yet. Place every room, then press Play or Step.", ["FR-8"])] };
  }
  const lines: HelpLine[] = [];
  let steps = 0;
  let turnNo = 0;
  for (const turn of turns) {
    turnNo++;
    const isCast = turn.some((e) => e.type === "cast");
    if (!isCast && turn.length > 0 && !turn.every((e) => e.type === "stalemate")) steps++;
    const parts: string[] = [];
    const rules: string[] = [];
    for (const e of turn) {
      const hid = Number(e.heroId ?? -1);
      const h = hid >= 0 ? n.hero(hid) : "";
      switch (e.type) {
        case "spawn":
          parts.push(`${h} spawns in ${n.room(String(e.roomId))}`);
          rules.push("FR-11", "FR-26");
          break;
        case "move":
          rules.push(hid >= 0 ? n.heroRule(hid) : "FR-19");
          break;
        case "enter":
          parts.push(`${h} enters ${n.room(String(e.roomId))}`);
          rules.push(ROOM_RULE[n.roomType(String(e.roomId))] ?? "FR-5");
          break;
        case "damage": {
          const amount = Number(e.amount);
          parts.push(amount < 0 ? `${h} heals ${-amount} (HP ${e.hp})` : `${h} takes ${amount} damage (HP ${e.hp})`);
          rules.push("FR-28");
          break;
        }
        case "pickup":
          parts.push(`${h} picks up ${e.amount} gold`);
          rules.push("FR-16");
          break;
        case "toll":
          parts.push(`${h} pays ${e.amount} gold to cross`);
          rules.push("FR-17");
          break;
        case "gold_drop":
          parts.push(`${h} drops ${e.amount} gold`);
          rules.push("FR-16");
          break;
        case "teleport":
          parts.push(`${h} is teleported from ${n.room(String(e.fromRoomId))} to ${n.room(String(e.toRoomId))}`);
          rules.push("FR-15");
          break;
        case "wait_room":
          parts.push(`${h} goes back to the waiting room`);
          rules.push("FR-15");
          break;
        case "death":
          parts.push(`${h} dies`);
          rules.push("FR-28");
          break;
        case "wait":
          parts.push(`${h} waits (no way forward)`);
          rules.push("FR-30");
          break;
        case "cast": {
          const sid = Number(e.spellId);
          parts.push(`you cast ${n.spell(sid)}`);
          rules.push("FR-32", "FR-33", n.spellRule(sid));
          break;
        }
        case "loss":
          parts.push(`${h} reaches Zorg's room: the level is lost`);
          rules.push("FR-12", "FR-43");
          break;
        case "win":
          parts.push("every hero is dead");
          rules.push("FR-28", "FR-43");
          break;
        case "stalemate":
          parts.push("no hero can act any more: stalemate");
          rules.push("FR-30", "FR-43");
          break;
        default:
          parts.push(String(e.type).replace(/_/g, " "));
      }
    }
    const moves = turn.filter((e) => e.type === "move");
    if (moves.length > 0 && parts.length === 0) {
      const hid = Number(moves[0]!.heroId);
      parts.push(`${n.hero(hid)} moves ${moves.length} ${moves.length === 1 ? "cell" : "cells"}`);
    }
    const label = isCast ? `Cast (after step ${steps})` : `Step ${steps}`;
    lines.push(line(`${label}: ${parts.join("; ") || "nothing happens"}.`, rules.length ? rules : ["FR-19"]));
    void turnNo;
  }
  const outcome = input.outcome ?? "in_progress";
  if (outcome === "in_progress") lines.push(line(`So far: ${steps} ${steps === 1 ? "step" : "steps"}, the run is still going.`, ["FR-26"]));
  else {
    const score = input.scoreOutcome ?? outcome;
    const words = score === "win" ? "you won" : outcome === "loss" ? "a hero reached Zorg" : outcome === "stalemate" ? "stalemate" : "every hero died, but a level rule broke";
    lines.push(line(`Result: ${words}.`, ["FR-43", "FR-44"]));
  }
  return { lines };
}

function compare(sol: HelpSolution, input: HelpInput, n: Names): { lines: HelpLine[] } {
  if (sol.status !== "solved") {
    return { lines: [line("No stored solution yet for this level, so there is nothing to compare with.", ["FR-47"])] };
  }
  const lines: HelpLine[] = [];
  const player = input.placements;
  const stored = sol.placements ?? [];
  const shift = bestShift(player, stored);
  const mine = new Map(player.map((p) => [p.id, p]));
  const wrong: string[] = [];
  const missing: string[] = [];
  for (const s of placementOrder(sol)) {
    const p = mine.get(s.id);
    if (!p) missing.push(s.id);
    else if (!shift.matched.has(s.id)) wrong.push(s.id);
  }
  if (player.length === 0) {
    lines.push(line("No rooms placed yet.", ["FR-5"]));
  } else if (wrong.length === 0 && missing.length === 0) {
    lines.push(line("Your layout matches the stored solution (a shifted copy counts as the same layout).", ["FR-5", "FR-6"]));
  } else {
    lines.push(line(`${shift.matched.size} of ${stored.length} rooms are placed as in the stored solution.`, ["FR-5", "FR-6"]));
    for (const id of wrong) {
      const s = stored.find((p) => p.id === id)!;
      lines.push(line(`${n.room(id)} is elsewhere: the solution puts it ${whereText(s.x + shift.dx, s.y + shift.dy, player.filter((q) => q.id !== id), n)}.`, ["FR-5", ROOM_RULE[n.roomType(id)] ?? "FR-5"]));
    }
    if (missing.length) lines.push(line(`Not placed yet: ${missing.map((id) => n.room(id)).join(", ")}.`, ["FR-8"]));
  }

  if (input.running) {
    const done = playerCasts(input.turns ?? []);
    const casts = sol.casts ?? [];
    if (casts.length === 0 && done.length === 0) {
      lines.push(line("The stored solution uses no spells, and you cast none.", ["FR-32"]));
    } else {
      const count = Math.max(casts.length, done.length);
      let same = 0;
      for (let i = 0; i < count; i++) {
        const c = casts[i];
        const d = done[i];
        if (c && d && c.spellId === d.spellId && c.afterSteps === d.afterSteps) {
          same++;
          lines.push(line(`Cast ${i + 1}: ${n.spell(d.spellId)} after step ${d.afterSteps}, as in the solution.`, ["FR-33", n.spellRule(d.spellId)]));
        } else if (c && d) {
          lines.push(line(`Cast ${i + 1}: you cast ${n.spell(d.spellId)} after step ${d.afterSteps}; the solution casts ${n.spell(c.spellId)} after step ${c.afterSteps}.`, ["FR-33", n.spellRule(c.spellId)]));
        } else if (c) {
          const steps = currentSteps(input.turns ?? []);
          const over = (input.outcome ?? "in_progress") !== "in_progress";
          if (over || steps > c.afterSteps) lines.push(line(`Cast ${i + 1}: the solution casts ${n.spell(c.spellId)} after step ${c.afterSteps}; you did not.`, ["FR-33", n.spellRule(c.spellId)]));
          else lines.push(line(`Cast ${i + 1}: the solution casts ${n.spell(c.spellId)} after step ${c.afterSteps}; not yet.`, ["FR-33", n.spellRule(c.spellId)]));
        } else if (d) {
          lines.push(line(`Cast ${i + 1}: you cast ${n.spell(d.spellId)} after step ${d.afterSteps}; the solution does not cast here.`, ["FR-32", n.spellRule(d.spellId)]));
        }
      }
      void same;
    }
    const outcome = input.outcome ?? "in_progress";
    if (outcome !== "in_progress") {
      const score = input.scoreOutcome ?? outcome;
      if (score === "win") lines.push(line("Your run won, like the stored solution.", ["FR-43"]));
      else lines.push(line(`Your run did not win (${outcome === "loss" ? "a hero reached Zorg" : outcome === "stalemate" ? "stalemate" : "a level rule broke"}). The stored solution wins; the differences above show what to change.`, ["FR-43", "FR-44", "FR-47"]));
    }
  }
  return { lines };
}

/** Layer 1 help for one level and the player's current board and run. */
/** The route the next-pick search found from the player's rooms, when it differs from the stored solution. */
type Memo = { done: boolean; value: ReturnType<typeof searchRouteFrom> | null };
function searchOnce(level: LevelDef, sol: HelpSolution, input: HelpInput, memo?: Memo): ReturnType<typeof searchRouteFrom> {
  if (memo?.done && memo.value) return memo.value;
  const r = searchRouteFrom(level, sol, input.placements, input.maxNodes ?? HELP_SEARCH_MAX_NODES);
  if (memo) {
    memo.done = true;
    memo.value = r;
  }
  return r;
}

function foundRoute(level: LevelDef, sol: HelpSolution, input: HelpInput, memo?: Memo): StoredSolution | null {
  if (sol.status !== "solved" || input.placements.length === 0) return null;
  const r = searchOnce(level, sol, input, memo);
  if (r.verdict !== "found" || !r.route) return null;
  const same = sameRoute(r.route.placements, sol.placements ?? []) &&
    JSON.stringify(r.route.casts.map((c) => [c.afterSteps, c.cast.spellId])) === JSON.stringify((sol.casts ?? []).map((c) => [c.afterSteps, c.spellId]));
  return same ? null : r.route;
}

function routeLines(route: StoredSolution, n: Names, label: string): HelpLine[] {
  const out: HelpLine[] = [line(label, ["FR-46", "FR-47"])];
  for (const p of route.placements) out.push(line(`${n.room(p.id)} at slot (${p.x}, ${p.y}).`, ["FR-5", ROOM_RULE[n.roomType(p.id)] ?? "FR-5"]));
  for (const c of route.casts) out.push(line(`Cast ${n.spell(c.cast.spellId)} after step ${c.afterSteps}.`, ["FR-32", "FR-33", n.spellRule(c.cast.spellId)]));
  return out;
}

export function helpPanel(level: LevelDef, sol: HelpSolution, input: HelpInput): HelpPanel {
  const n = namesOf(level);
  const memo: { done: boolean; value: ReturnType<typeof searchRouteFrom> | null } = { done: false, value: null };
  const route = foundRoute(level, sol, input, memo);
  const solution = fullSolution(sol);
  const cmp = compare(sol, input, n);
  if (route) {
    solution.lines = [...routeLines(route, n, "Route found from your current layout (keeps your placed rooms where they are):"), line("Stored solution, for reference:", ["FR-47"]), ...solution.lines];
    cmp.lines = [...cmp.lines, ...routeLines(route, n, "A winning route from your current layout (different from the stored solution):")];
  }
  return {
    levelId: level.id,
    hasSolution: sol.status === "solved",
    nextPick: nextPick(level, sol, input, n, memo),
    solution,
    runLog: runLog(input, n),
    compare: cmp,
  };
}

export function storedToHelpSolution(stored: { status: string; search?: { verdict?: string }; solution?: StoredSolution; explanation?: ExplanationStep[] }): HelpSolution {
  if (stored.status !== "solved" || !stored.solution) return { status: "unsolved", verdict: stored.search?.verdict };
  return {
    status: "solved",
    orientation: stored.solution.orientation,
    placements: stored.solution.placements,
    casts: stored.solution.casts.map((c) => ({ afterSteps: c.afterSteps, spellId: c.cast.spellId })),
    steps: stored.explanation,
  };
}
