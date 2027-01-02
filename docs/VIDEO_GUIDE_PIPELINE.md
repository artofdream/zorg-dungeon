# Video guide pipeline: how the How to play videos are made

This runbook explains how the captioned How to play guide videos were made, so the work can be repeated or extended (for example, another language). It covers the English originals (November 2026) and the French versions (January 2027). It is a companion note; it does not change any rule or any status in [[STATUS_LEDGER]].

The player-facing pages are [[HOW_TO_PLAY]] (English) and the French page built from `docs/fr/HOW_TO_PLAY.md`.

## Overview: French versions

The French videos reuse the English footage, so the narration is made to
fit that footage. The user approves new videos before they are published.

```mermaid
flowchart TD
    Footage["Recorded footage and cue marks<br/>reuse English build-work clips"]
    Script["French script (script_fr.py)<br/>same chapters, cues and FR-5, FR-31, NFR-1 IDs"]
    Piper["Piper fr_FR-siwis-medium<br/>offline voice lines and durations.json"]
    Retime["Compare each voice line<br/>with the next cue"]
    Shorten["Shorten the French line<br/>or raise speaking speed"]
    Assemble["Assemble and encode with ffmpeg<br/>French cards, burned-in captions, synth pad<br/>1080p MP4 and SRT"]
    Final["ffmpeg encode for the site<br/>720p MP4 and poster"]
    Captions["SRT converted to VTT<br/>srt2vtt.py"]
    Review["User reviews the videos"]
    Knowledge["French knowledge page<br/>fr/how-to-play.html<br/>MP4 player with VTT captions"]

    Footage --> Assemble
    Script --> Piper
    Piper --> Retime
    Retime -->|"line runs too long"| Shorten
    Shorten --> Script
    Retime -->|"timing fits"| Assemble
    Script -->|"caption and card text"| Assemble
    Assemble -->|"master MP4"| Final
    Assemble -->|"SRT"| Captions
    Final --> Review
    Captions --> Review
    Review -->|"approved"| Knowledge

    classDef good fill:#123c2a,stroke:#3fb950,color:#e6edf3
    class Knowledge good
```

## 1. What the videos are

| Video | Length | Language | Voice |
|---|---|---|---|
| `guide-web-en.mp4` | 5:14 | English | Piper `en_GB-cori-high` (public domain) |
| `guide-godot-en.mp4` | 6:03 | English | Piper `en_GB-cori-high` (public domain) |
| `guide-web-fr.mp4` | 5:14 | French narration and captions | Piper `fr_FR-siwis-medium` (CC BY 4.0, SIWIS / University of Edinburgh) |
| `guide-godot-fr.mp4` | 6:03 | French narration and captions | Piper `fr_FR-siwis-medium` (CC BY 4.0, SIWIS / University of Edinburgh) |

Each video is: an intro card, then eight chapters (a chapter card with the title, subtitle and rule IDs, then gameplay with burned-in captions), then an end card with the credits. A quiet generated synth pad plays under the voice. There is no recorded or licensed music, and no game sound effects.

The published files live in the repository at `apps/knowledge/media/how-to-play/`: the `.mp4`, a `.vtt` caption file and a `-poster.jpg` for each video, plus the screenshots in `shots/`.

## 2. Source footage and where it lives

The footage was recorded once for the English guides, from `main` at `63d0d7e`:

- **Web Maker:** the `apps/web` Vite build, served locally and driven in Chrome through the DevTools protocol, on a virtual screen (Xvfb, 1920×1080). A cursor ring and key badges were drawn into the page.
- **Godot version:** the native Godot 4.7.2 desktop build on Xvfb, driven with `xdotool`. The cursor ring was drawn afterwards from the input log. One short Android phone clip (the debug build) is composited into a phone frame for the last Godot chapter.
- **Clips:** one raw clip per chapter, `raw/<chapter>.mkv`, with a marks file `raw/<chapter>.json` that lists the time of each narration line's cue (for example `{"m": "goal", "t": 9.5}`).

On the work machine these files are in `/workspace/zorg-guide/`:

| Path | Contents |
|---|---|
| `raw/` | raw chapter clips (`w1`–`w8`, `g1`–`g8`, `g7n`) and their marks |
| `build-work/<chapter>-pic.mp4` | the finished picture for each chapter (scaled, cursor ring drawn, Godot splices done), without voice or captions |
| `build-work/<chapter>-frame.png`, `web-bg.png`, `godot-bg.png`, `*-end.png` | background frames for the chapter, intro and end cards |
| `script.py` | the English narration, chapter titles and rule IDs |
| `assemble.py`, `calm.py`, `tts.py` | assembly, synth pad and English voice scripts |
| `vo/` | English voice lines |

These working files are **not** in the repository. If they are lost, the published English MP4s in `apps/knowledge/media/how-to-play/` still exist, but a new language version would need the footage to be recorded again, because the English videos have English captions burned in.

The French versions **reuse the same footage and the same cut**: `assemble_fr.py` reads the English `build-work/<chapter>-pic.mp4` clips and card backgrounds directly, so nothing is re-recorded.

## 3. Translation approach and terminology

- The French script (`script_fr.py`) keeps the English structure exactly: the same chapters, the same cue names (marks) and the same FR/NFR IDs on each line and chapter card.
- The translation aims for natural spoken French and uses **tu**, like the French companion pages.
- Terminology comes from `docs/fr/PLAYER_GUIDE.md` and the web app's French strings (`apps/web/src/locales/fr.ts`): Guerrier, PV, salle de danger, donjon d'entraînement, Difficulté, impasse, réserve (tray), plateau, Téléport.
- **Button labels stay in English**, in « » quotes, because the game UI in the footage is English (the Godot version is English only, and the web Maker was recorded in English). For example: « Start fight », « Step », « Run », « Back to Maker », « Show a solution ». Level names such as Foundations and Low Blow are kept as shown.
- Lines that came out longer than the English ones were shortened so the narration stays on its cue (see section 6).

## 4. Piper install and voice generation

Piper is offline text-to-speech. The Piper program used for the English guides was no longer on the work machine in January 2027, so it was installed again in a local Python virtual environment:

```bash
cd /workspace/zorg-guide-fr
python3 -m venv .venv
.venv/bin/pip install piper-tts        # installs the "piper" command (version 1.9.3)
```

The voice models are in `/workspace/zorg-video/voices/`. The French voice is `fr_FR-siwis-medium.onnx` with its `fr_FR-siwis-medium.onnx.json` config. It is licensed CC BY 4.0 and must be credited to **SIWIS / University of Edinburgh**. The credit is on the end card, in the page footer and in the Credits section of the French page.

Each line is generated with:

```bash
echo "Voici la version web de Zorg's Dungeon Maker, appelée le Maker." | \
  .venv/bin/piper -m /workspace/zorg-video/voices/fr_FR-siwis-medium.onnx \
  --length-scale 1.0 --sentence-silence 0.35 -f vo/w1-intro.wav
```

`tts_fr.py` does this for every line and writes `vo/<chapter>-<mark>.wav`, `vo/<version>-intro.wav`, `vo/<version>-outro.wav` and `vo/durations.json`. The English guides used `--length-scale 1.1` with the cori voice; the French voice at 1.0 already matched the English timing closely, so 1.0 was kept.

## 5. Assembly

`assemble_fr.py` is a copy of the English `assemble.py` with French card text and the French script. Run it once per version:

```bash
cd /workspace/zorg-guide-fr
python3 assemble_fr.py web      # -> guide-web-fr-1080.mp4 + guide-web-fr.srt
python3 assemble_fr.py godot    # -> guide-godot-fr-1080.mp4 + guide-godot-fr.srt
```

What it does, per chapter:

1. Draws the chapter card (Pillow) with the French title, subtitle and rule IDs, 2.8 s long.
2. Places each voice line at its cue: `start = max(mark + 0.25, end of previous line + 0.35)`. If a line runs long, the next one starts later instead of overlapping.
3. Burns the captions into the picture with an ASS subtitle file (DejaVu Sans 38, white on a translucent box). Each line is split into sentences, and each sentence gets a share of the line's time by length.
4. If the narration runs past the end of the clip, the last frame is held (`tpad`).
5. Joins intro, chapters and end card, then mixes in the synth pad from `calm.py` (generated, no samples), ducked under the voice, and normalises loudness to −16 LUFS.

Encoding during assembly: H.264, CRF 18, 1920×1080, 30 fps, AAC 192 kb/s, 48 kHz.

Card text in French: "COMMENT JOUER", "Le Maker web" / "La Version Godot", "MAKER WEB · CHAPITRE n", and on the end card "Construis le donjon. Arrête chaque héros." with the voice credit.

## 6. Retiming

French narration is often longer than English, so after generating the voice a small check compares each line with the gap to the next cue. In this run the totals were almost the same as English (web about 191 s of speech against 195 s, Godot about 231 s against 230 s), but two lines pushed the next line late:

- web chapter 4, "diag": shortened to "Clique sur une case pour la poser. Les salles doivent partager un côté entier, pas un coin : « Start fight » reste désactivé."
- Godot chapter 6, "build": shortened to "« Build » te ramène en arrière. Tes salles restent."

After that, the largest drift was about 0.5 s. If a line is still too long, shorten the text first; raising the speaking speed (`--length-scale` below 1.0) is the fallback.

## 7. Final encode (720p) and captions

The site uses 720p files of about 10–13 MB:

```bash
ffmpeg -i guide-web-fr-1080.mp4 -vf scale=1280:720:flags=lanczos \
  -c:v libx264 -preset slow -crf 25 -pix_fmt yuv420p \
  -c:a aac -b:a 96k -ar 48000 -movflags +faststart \
  -map 0:v -map 0:a -map_metadata 0 -map_chapters 0 guide-web-fr.mp4
```

The Godot video has more motion, so it uses `-crf 28` to stay under 13 MB (CRF 25 gave 15.9 MB, CRF 27 gave 13.7 MB, CRF 28 gave 12.9 MB). The web video at CRF 25 is 11.2 MB.

The `.srt` is written by the assembly script, with the same timing as the burned-in captions. The `.vtt` is the same file with a `WEBVTT` header and dots instead of commas in the timestamps (`srt2vtt.py`).

The poster is the intro card, taken 2 s in:

```bash
ffmpeg -ss 2 -i guide-web-fr.mp4 -frames:v 1 -q:v 3 guide-web-fr-poster.jpg
```

## 8. How the knowledge page embeds the videos

- The French page source is `docs/fr/HOW_TO_PLAY.md`, built to `fr/how-to-play.html` by `apps/knowledge/scripts/build.mjs`, the same way as the other French pages (`docs/fr/PLAYER_GUIDE.md` and so on).
- A line `::videos web godot` under the `## Vidéos` heading is replaced by both players side by side (stacked on phones), each with its poster, a French caption track (`srclang="fr"`, on by default) and MP4 / caption download links. Later sections link back to `#videos` instead of embedding the videos again.
- The build fails if the `## Vidéos` section, the `::videos` line, the media files, the citations of FR-5, FR-31 and NFR-1, the SIWIS credit, or the "la spécification gagne" note are missing.
- Image paths in the French Markdown start with `../media/` because the page is in `fr/`.
- The How to play menu entry has a French link (`frHref`), and both How to play pages have the EN/FR switch. `how-to-play.html` was added to the list of French twin pages, so a link to it from a French page stays on the French side.
- The French guide (`docs/fr/PLAYER_GUIDE.md`) links to the page.

## 9. Checks

- `node apps/knowledge/scripts/build.mjs` (builds the site and checks internal links)
- `node apps/knowledge/scripts/check-links.mjs apps/knowledge/dist`
- `node scripts/check-docs-graph.mjs`
- Video checks: duration, 1280×720, loudness about −16 LUFS, and still frames of the intro, chapter cards, captions and end card.
- Page checks in Chrome at desktop width (1280 px) and at 375 px: both videos load with their French track and poster, images load, and there is no horizontal scrolling.
- CI: the `knowledge-check` workflow builds the site on pull requests that touch `docs/` or `apps/knowledge/`.

## 10. Problems hit and fixes

| Problem | Fix |
|---|---|
| The Piper program from the English run was gone (its virtual environment no longer existed). | Reinstalled `piper-tts` in a new virtual environment (section 4). The voice models were still present. |
| The French end-card title was wider than the frame and was cut off on both sides. | Reduced the title font from 80 to 62. |
| Two French lines were longer than the gap to the next cue. | Shortened the two lines (section 6). |
| The Godot video was 15.9 MB at CRF 25. | Re-encoded at CRF 28 (12.9 MB). |
| A Markdown link to `how-to-play.html` on the French guide pointed to the English page. | Added `how-to-play.html` to the French twin pages in the build. |
| An assembly run was interrupted halfway. | Re-ran the assembly; it takes a few minutes per version and can simply be run again. |

## 11. Rules for this material

- No licensed Humble, Zenva or Packt material, and no Humble music, in the videos or on the knowledge site.
- Do not mention the Play Store in the videos or on the knowledge site.
- New videos are reviewed by the user before they are published.
