# How to play Zorg's Dungeon Maker

This is a plain-English guide to the two versions of the game: the **web Maker** (`apps/web`) and the **Godot version** (`apps/godot`, which runs in a browser, on a desktop, or on an Android phone). Each version has a short video walkthrough below, with captions. Formal IDs such as [[FR-5]] point to the rule that applies in [[GAME_SPEC]]. If this page and the spec disagree, the spec wins. For the full rules in plain words, see [[PLAYER_GUIDE]]; for a kid-friendly version, see [[LEARN]].

> [!NOTE]
> The videos and screenshots are real gameplay recorded from `main` at `63d0d7e`. The web Maker was recorded in a browser, and the Godot version on the Godot 4.7.2 desktop build, plus a short Android phone clip. The same rules engine decides every outcome in both versions ([[NFR-1]]). The video voice is text-to-speech. This page shows how to play; it does not promote anything to Live in [[STATUS_LEDGER]].

## Video walkthroughs

One captioned walkthrough for each version of the game. Pick the one you play. Captions are on by default, and you can also download the MP4 or the caption file.

::videos web godot

## The goal

You build a dungeon out of the rooms a level gives you. Then heroes walk through it on their own, one at a time ([[FR-26]]). You win when every hero has died and nobody has entered Zorg's room ([[FR-43]]). You lose the moment any hero steps into Zorg's room (`Z`, which the web Maker calls the exit) ([[FR-12]]). If nothing can change any more, the fight ends in a stalemate.

Every level has two phases:

1. **Build.** Put every room on the board so they form one connected dungeon. Rooms must share a full side; touching at a corner doesn't count ([[FR-5]], [[FR-6]]). Every room's doors face the same way, and that direction comes from the start room `A` ([[FR-7]], [[NFR-6]]). You can't start the fight until the layout is legal ([[FR-8]]).
2. **Fight.** Heroes follow fixed rules and never roll dice. For example, a Warrior takes the shortest path to Zorg and breaks ties by going right, then up, then left, then down ([[FR-20]], [[FR-31]]). You can cast one-time spells, but only between finished hero actions ([[FR-32]], [[FR-33]]).

| Room | What it does | Rule |
|---|---|---|
| `A` Start | Heroes appear here. | [[FR-11]] |
| `Z` Zorg / Exit | If a hero enters, you lose immediately. | [[FR-12]] |
| `D(x)` Danger | Deals `x` damage each time a hero enters. A negative `x` heals. | [[FR-13]] |
| `E(elem)` Element | Fire does 1 damage per entry. Water can't be crossed. Ice makes heroes slide. Poison gives +1 HP on the first visit, then −3 HP on every visit after. | [[FR-14]] |
| `P`, `O`, `T` | Portal, gold and toll rooms. | [[FR-15]]–[[FR-17]] |

## The web Maker

▶ Prefer to watch? See the [Web Maker walkthrough (5:14)](#video-walkthroughs).

![Campaign page](media/how-to-play/shots/web-01-landing.jpg)

**Pick a level.** The campaign page has a **How to play** box, **Start here — Difficulty 1** and **Start here — Generate Difficulty 1** buttons, a **Practice dungeon** generator for Difficulty 1 to 4, and level cards grouped by Difficulty. Each card lists the heroes you'll face. Contract names are only labels; spending points to unlock contracts isn't built ([[FR-4]]).

![Level screen](media/how-to-play/shots/web-02-level-screen.jpg)

**The level screen.**
- **Left:** the heroes and spells, the room list (tray), **Doors face**, and **Place rooms in a line**.
- **Middle:** the board.
- **Right:** **Validation** and **Fight**.

**Placing rooms** ([[FR-5]]–[[FR-8]]):
- Select a room in the list, then click a cell to drop it there.
- Click a placed room to pick it up again.
- Cells marked **Next** with a green outline touch rooms that are already on the board.
- If rooms only meet at a corner, Validation says **Start fight stays off until the rooms make one connected dungeon**.
- **Doors face right / up / left / down** turns every room's doors at once ([[FR-7]]).
- **Place rooms in a line** lays out Start, the other rooms, then the Exit in a row.


**The fight.** Press **Start fight**.
- **Step** lets one hero act.
- **Run** plays the rest of the fight.
- **What happened** tells you each event in plain words, such as "Warrior entered the dungeon" or "Warrior walked right".
- **Heroes** shows each hero's HP.
- **Technical log (raw events)** shows the engine's raw events.
- **Back to Maker** returns to building, and your rooms stay where they were.
- The fight ends with one of three messages:
  - "You stopped them before they reached the exit!" (a win)
  - "A hero reached the exit — you lose."
  - "Stalemate — nothing further changes."

![Fight with the event feed](media/how-to-play/shots/web-04-fight-feed.jpg)

**Spells** ([[FR-32]]–[[FR-34]]). Example: **Low Blow** (in the No Difficulty group) gives one Warrior with 4 HP, one `D(2)` room and one `Attack(3)` spell.
- Without the spell, the Warrior reaches the exit ([[FR-12]]).
- **To win:** press **Start fight**, press **Step** once so the Warrior enters, pick **Attack · 3 damage**, press the **Cast** button, then press **Run**. The danger room finishes the job.
- If you try to cast before the first Step, the Maker shows "Press Step at least once before casting" ([[FR-33]]).
- A cast spell is marked spent ([[FR-32]]).

![Casting Attack](media/how-to-play/shots/web-06-cast-attack.jpg)

**Help.** **Learn the rules** and **Player guide** open the help pages. **EN** and **FR** switch the language. The web Maker has **no Show a solution button** and **no 3D camera**; those are only in the Godot version.

## The Godot version

▶ Prefer to watch? See the [Godot version walkthrough (6:03)](#video-walkthroughs).


**Screens.**
- **Top left:** the goal ("Goal: every hero dies before reaching Zorg's room.") and a status line.
- **Top right:** **?** (help) and the **Level** button, which opens the level picker.
- **Bottom left:** the room tray.
- **Bottom right:** **Undo**, **Play**, **Step** and **Build**.
- **Right edge:** the camera pad.
- The first time you play, a hint points to **?**. Press **Got it** to close it.


**Building** ([[FR-5]]–[[FR-8]]).
- **Placing a room:** drag a room from the tray onto the board, or tap it and then tap a square.
- **Ghost colours** while you place a room:
  - Green: the room will land there.
  - Orange: the spot is free but doesn't touch any room yet.
  - Red: you can't place it there, for example off the board. Dropping it on red shows "Can't place here: …".
- **Moving and removing:** drag a placed room to move it. Tap a placed room to send it back to the tray.
- **Undo:** **Undo**, Backspace or Ctrl+Z takes back the last room.
- **Keyboard only:** Tab moves between buttons, Enter picks up a room, the arrow keys move it, Enter drops it and Esc cancels.
- **Play** and **Step** unlock when the dungeon is complete and connected.

![Orange ghost](media/how-to-play/shots/godot-03-orange-ghost.jpg)

**Camera.** The camera only changes how you see the board. It never affects who wins ([[NFR-1]]).

| | Mouse / keys | Touch |
|---|---|---|
| Zoom | Zoom +/− buttons, mouse wheel, `+`/`−` | pinch |
| Tilt | Tilt buttons, Ctrl (or Shift) + wheel, `W`/`S` | Tilt buttons |
| Spin freely | right-drag or middle-drag | two-finger twist |
| Turn 90° | `< 90°` / `90° >` buttons, `Q`/`E` | buttons |
| Pan | left-drag | one finger |
| Fit | Fit button, `F` | double-tap |
| Overview / follow hero (during a run) | View button, `C` | View button |

Hover over a camera button (or long-press it on a phone) to see its name. Once you zoom, pan or spin, the camera stops fitting the board by itself until you press **Fit**.

![Spinning the camera](media/how-to-play/shots/godot-05-spin.jpg)

**Running.**
- **Step** (or Space) plays one turn. The turn line, for example "Turn 1: Warrior 1 appears in A:0, enters A:0", says what happened.
- Each hero has an HP label.
- **Play** runs the rest of the fight.
- **View** switches between showing the whole board and following the hero.
- **Build** goes back to building, and your rooms stay where they were.
- The run ends with one of these messages:
  - "You win! Every hero died and the rules hold." This shows **Next level >**.
  - "You lose: a hero reached Zorg."
  - "Not won yet: a hero is stuck and can't move." (the Godot wording for a stalemate)


**Spells** ([[FR-32]]–[[FR-34]]).
- The spell bar stays disabled until a hero has finished at least one action. Its tooltip says why ([[FR-33]]).
- After one Step, unused spells glow, and a one-time hint says "Cast a spell between steps to hit the heroes".
- Hovering over **Attack** highlights the heroes it will hit and shows the damage. Click it to cast.
- Each spell works once ([[FR-32]]).
- On level 1.4 (Low Blow): Step, Attack, then Play wins. Play without the spell loses.

![Attack hover](media/how-to-play/shots/godot-09-attack-hover.jpg)

**Show a solution** ([[FR-47]]).
1. Open **?** and press **Show a solution**.
2. Confirm with **Clear board and show**, because this clears your board.

The game then builds the engine's stored solution one room at a time and plays it, casting each spell at the stored step. A caption explains each step:
- what the step does, for example "The Warrior takes 2 damage here"
- why it's needed, for example "Elsewhere it fails: the Warrior reaches Zorg at step 9"
- which rules are involved, as tags such as FR-13

**Pause** (or **Play**), **Next** and **Stop** sit on the caption, and Back or Esc stops the replay. On level 4.3 the solution casts `Teleport(2)` twice to send the Warrior back to the poison room ([[FR-35]]).

Levels that the search hasn't solved show "No stored solution yet for this level: the engine's search has not found one." This currently applies to 5.5 and 5.8 (see [[FINDINGS]] CF-019).

![Solution caption](media/how-to-play/shots/godot-10-solution-caption.jpg)
![No stored solution](media/how-to-play/shots/godot-12-no-solution.jpg)

**Help.** **?** lists what each room and element floor does, using the wording of the game rules. Esc (or Android Back) closes popups. If no popup is open, Esc asks "Quit Zorg?". When the game is embedded on itch.io, there's no Quit option.


## What's different between the two versions

| | Web Maker | Godot version |
|---|---|---|
| Board | Flat grid of labelled cells (`x,y`) | 3D dungeon with heroes, torches and walls |
| Place a room | Select it in the list, then click a cell | Drag it, or tap it and then tap a square, or use the keyboard (Tab, Enter, arrow keys) |
| Remove a room | Click it | Tap it (back to the tray), or Undo / Backspace / Ctrl+Z |
| Where you can place | Green "Next" cells, plus the Validation panel | Green, orange and red ghosts, plus the status line |
| Door direction | **Doors face** buttons | No control in the game; every room uses the same facing ([[FR-7]]) |
| Quick layout | **Place rooms in a line** | none (use **Show a solution** to see one) |
| Fight controls | Start fight, Step, Run, Back to Maker | Play, Step (Space), Build, Undo |
| Story of the fight | **What happened** feed + Technical log | Turn line + HP labels + View (follow hero) |
| Spells | Pick the spell, then the **Cast** button | Spell bar icon (hover to preview, click to cast) |
| Camera | none | Zoom, tilt, spin, 90° turns, pan, Fit, View |
| Show a solution ([[FR-47]]) | no | yes |
| Levels | The authored campaign by Difficulty, plus generated practice dungeons | 13 Deluxe levels in the level picker |
| Language | EN / FR switch | English |

## Credits

- Videos and screenshots: gameplay captured from this repository's own builds. Game art is CC0 (see `apps/godot/CREDITS.md`).
- Voice: Piper text-to-speech, voice `en_GB-cori-high` (public domain).
- Music: an original synth pad generated for these videos.

How these videos are made, and how to make them in another language: [video guide pipeline](docs/VIDEO_GUIDE_PIPELINE.md).
