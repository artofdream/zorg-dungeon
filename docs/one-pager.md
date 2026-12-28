# Zorg's Dungeon Maker, on one page

**Mission:** Let players build a dungeon, then watch scripted heroes try to get through it, with the same layout and spells always producing the same result.

## 1. What we are building

Why it matters: the player is on the other side of the usual adventure. In Zorg's Dungeon Maker, you build a dungeon and then try to stop heroes from reaching Zorg.

| What it is | Details |
| --- | --- |
| A two-phase puzzle game | First build the dungeon; then use spells while heroes move through it |
| One set of rules, two ways to play | A 2D web version and a 3D Godot version show the same game |

| What it is not | Details |
| --- | --- |
| Not a game of unpredictable hero behaviour | Heroes follow fixed priorities; the same choices give the same outcome |
| Not open to AI changing results | Any future AI for heroes or monsters must stay in a sandbox and cannot change a win or loss |

## 2. Why

Why it matters: a puzzle is only fair if players can reason about what will happen. The game is translated from a French design manual, and its first requirement is determinism: the same layout, heroes and sequence of spells must always reproduce the same outcome.

## 3. The problem we're solving

Why it matters: working out a level by hand is hard once rooms, heroes and spells interact. The original manual describes roughly 130 levels, five kinds of heroes, eight single-use spells, mirror worlds and extra winning conditions.

Parts of that manual are incomplete or contradictory. The project records those gaps and sets them aside rather than guessing new rules.

## 4. How

Why it matters: keeping the rules separate from the graphics means both versions of the game agree on who wins.

### Architecture

The TypeScript engine decides every turn, score, win and loss. Tests compare the Godot copy with recordings from that engine. A separate knowledge site publishes the guide and evidence.

```mermaid
flowchart TD
  data["Level data<br/>Rooms, heroes, spells and constraints"]
  eng["TypeScript rules engine<br/>packages/engine: no user interface"]
  web["Web Maker<br/>Vite, React and 2D canvas"]
  par["Recorded results<br/>Parity tests check that both versions agree"]
  godot["Godot 4.7.2 port<br/>3D view with a GDScript copy of the needed rules"]
  data --> eng
  eng -->|"events"| web
  eng -->|"records"| par
  par -->|"checks"| godot
```

### How a level plays

The player loses as soon as any hero reaches Zorg.

```mermaid
flowchart LR
  a["Build<br/>Place every supplied room"]
  b["Heroes enter<br/>One at a time, toward Zorg"]
  c["Cast spells<br/>Each spell works once"]
  d["Win or lose<br/>All heroes stopped and conditions met"]
  a --> b
  b --> c
  c -->|"next turn"| b
  b --> d
```

## 5. Functionalities and gaps

Why it matters: most of the game rules are covered by automated tests, but the project's evidence ledger does not record any requirement as verified on a live device or server. Here, Works means the ledger marks the feature Simulated, meaning proven by automated tests. Status is as of main 2dac939, 28 December 2026.

| What works today | Status |
| --- | --- |
| Place rooms on a grid, with checks for connections and orientation | Works |
| Damage, elemental, portal, gold and toll rooms | Works |
| Warrior, Elf, Mechanic and Princess movement | Works |
| Eight single-use spells | Works |
| Scoring, mirror worlds, a search for winning spell sequences, and a level generator | Works |
| Web Maker and Godot port, with tests that check matching results | Works |

| Gaps | Status |
| --- | --- |
| Godot port covers thirteen levels; its evidence is automated and headless testing | Partial |
| Gunner: the meaning of the optional third value, read as a shot-duration limit, is deferred | Partial |
| Contract progression: the source does not say how points unlock contracts | Missing |
| Room type C is undefined in the source; contracts 11 to 15 have no level content | Missing |
| Complete English terminology and pluggable content types remain Unknown in the ledger | Missing |
| Some levels with known source problems are quarantined from the main test set | Partial |

## 6. Specifications

Why it matters: the requirement counts show how much of the written specification has automated evidence.

### Requirements in the honesty ledger

57 requirements: 47 functional and 10 non-functional.

| Item | Count |
|---|---:|
| Simulated | 53 |
| Unknown | 4 |

| Specification | Current state |
| --- | --- |
| Stack | TypeScript monorepo with pnpm 9.12.0; Vite and React; Godot 4.7.2 with GDScript |
| Interfaces | Web Maker, Godot browser preview, itch.io copy, static knowledge site |
| Godot exports | Debug builds for Linux, Windows, web and Android |
| Tests | Vitest for TypeScript; custom headless Godot tests; governance checks |
| Publishing | Game deployments wait for a person to approve production |
| Licence and art | MIT licence; CC0 KayKit models; other licensed art stays out of the public repo |

## Sources

Why it matters: every statement above can be traced back to this repository. Based on this repository at commit `2dac939`, read on 28 December 2026. The status words here are a simplified reading view; [[STATUS_LEDGER]] remains the authority for status, and [[GAME_SPEC]] for the rules.

- [README.md](../README.md)
- [GAME_SPEC.md](../GAME_SPEC.md)
- [AGENTS.md](../AGENTS.md)
- [docs/STATUS_LEDGER.md](STATUS_LEDGER.md)
