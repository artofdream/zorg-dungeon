class_name ZorgHelpPanelEngine
extends RefCounted
## Help panel, layer 1 (proposed FR-48): GDScript port of
## packages/engine/src/help-panel.ts. The TS engine is the source of the
## wording; apps/godot/tests/parity_test.gd replays
## tests/golden/help-panel.json (written by
## packages/engine/scripts/help-panel-golden.mjs) through this file and
## fails on any difference, so the panel shows what the engine says (NFR-1).
## Reads the stored FR-47 solutions (levels/solutions.json) only.

const ROOM_RULE := {"A": "FR-11", "Z": "FR-12", "D": "FR-13", "E": "FR-14", "P": "FR-15", "O": "FR-16", "T": "FR-17"}
const SPELL_RULE := {"Attack": "FR-34", "Teleport": "FR-35", "Move": "FR-36", "Swap": "FR-37"}
const HERO_RULE := {"Warrior": "FR-20", "Elf": "FR-21", "Gunner": "FR-22", "Mechanic": "FR-24", "Princess": "FR-25"}
const NO_SOLUTION := "No stored solution yet for this level: the engine's search tried every legal layout and found no win, so there is nothing to suggest."

var supplied: Array
var level: Dictionary
var spells: Array

func _init(loaded: Dictionary) -> void:
	supplied = loaded.get("supplied", [])
	level = loaded.get("level", {})
	spells = loaded.get("spells", [])

static func _rule_num(r: String) -> int:
	return int(r.substr(3))

func _sorted_rules(rules: Array) -> Array:
	var uniq: Array = []
	for r in rules:
		if not uniq.has(r):
			uniq.append(r)
	uniq.sort_custom(func(a: String, b: String) -> bool:
		if _rule_num(a) != _rule_num(b):
			return _rule_num(a) < _rule_num(b)
		return a < b)
	return uniq

func _line(text: String, rules: Array) -> Dictionary:
	return {"text": text, "rules": _sorted_rules(rules)}

func _def(id: String) -> Dictionary:
	for s in supplied:
		if String(s["id"]) == id:
			return s["def"]
	return {}

func room(id: String) -> String:
	var d := _def(id)
	if d.is_empty():
		return id
	match String(d["type"]):
		"D": return "D(%s)" % _n(d["damage"])
		"E": return "E(%s)" % String(d["element"])
		"P": return "P(%s, %s)" % [_n(d["entries"]), String(d["formula"])]
		"O": return "O(%s)" % _n(d["gold"])
		"T": return "T(%s, %s)" % [_n(d["cost"]), String(d["element"])]
	return String(d["type"])

func room_type(id: String) -> String:
	var d := _def(id)
	return String(d["type"]) if not d.is_empty() else id.split(":")[0]

static func _n(v) -> String:
	return str(int(v)) if (v is float or v is int) else str(v)

func _heroes() -> Array:
	return level.get("heroes", [])

func hero(id: int) -> String:
	var heroes := _heroes()
	if id < 0 or id >= heroes.size():
		return "Hero %d" % id
	var counts := {}
	for h in heroes:
		counts[h["type"]] = int(counts.get(h["type"], 0)) + 1
	var seen := {}
	var names: Array = []
	for h in heroes:
		var t := String(h["type"])
		seen[t] = int(seen.get(t, 0)) + 1
		names.append("%s %d" % [t, seen[t]] if int(counts[t]) > 1 else "the %s" % t)
	var s := String(names[id])
	return s.substr(0, 1).to_upper() + s.substr(1)

func hero_rule(id: int) -> String:
	var heroes := _heroes()
	if id < 0 or id >= heroes.size():
		return "FR-19"
	return HERO_RULE.get(String(heroes[id]["type"]), "FR-19")

func spell(id: int) -> String:
	if id < 0 or id >= spells.size():
		return "spell %d" % id
	var d: Dictionary = spells[id]
	match String(d["type"]):
		"Attack": return "Attack(%s)" % _n(d["damage"])
		"Teleport": return "Teleport(%s)" % _n(d["steps"])
	return String(d["type"])

func spell_rule(id: int) -> String:
	if id < 0 or id >= spells.size():
		return "FR-32"
	return SPELL_RULE.get(String(spells[id]["type"]), "FR-32")

static func _key(x: int, y: int) -> String:
	return "%d,%d" % [x, y]

static func _plural(n: int) -> String:
	return "slot" if n == 1 else "slots"

func where_text(x: int, y: int, placed: Array) -> String:
	if placed.is_empty():
		return "anywhere on the board"
	var sorted := placed.duplicate()
	sorted.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var da := absi(int(a["x"]) - x) + absi(int(a["y"]) - y)
		var db := absi(int(b["x"]) - x) + absi(int(b["y"]) - y)
		if da != db:
			return da < db
		return String(a["id"]) < String(b["id"]))
	var ref: Dictionary = sorted[0]
	var dx := x - int(ref["x"])
	var dy := y - int(ref["y"])
	var parts: Array = []
	if dx != 0:
		parts.append("%d %s toward %s" % [absi(dx), _plural(absi(dx)), "+x" if dx > 0 else "-x"])
	if dy != 0:
		parts.append("%d %s toward %s" % [absi(dy), _plural(absi(dy)), "+y" if dy > 0 else "-y"])
	if parts.is_empty():
		return "on the slot where %s is now" % room(String(ref["id"]))
	return "%s from %s" % [" and ".join(parts), room(String(ref["id"]))]

func best_shift(player: Array, solution: Array) -> Dictionary:
	var sol := {}
	for p in solution:
		sol[String(p["id"])] = p
	var mine := {}
	for p in player:
		mine[String(p["id"])] = p
	var candidates: Array = []
	for p in player:
		var id := String(p["id"])
		if sol.has(id):
			candidates.append([int(p["x"]) - int(sol[id]["x"]), int(p["y"]) - int(sol[id]["y"])])
	if candidates.is_empty():
		candidates.append([0, 0])
	var best := {}
	var best_score := -1
	for c in candidates:
		var dx: int = c[0]
		var dy: int = c[1]
		var matched := {}
		for p in player:
			var id := String(p["id"])
			if sol.has(id) and int(p["x"]) == int(sol[id]["x"]) + dx and int(p["y"]) == int(sol[id]["y"]) + dy:
				matched[id] = true
		var touching := 0
		for id in matched.keys():
			var p: Dictionary = mine[id]
			for other in matched.keys():
				if other == id:
					continue
				var q: Dictionary = mine[other]
				if absi(int(p["x"]) - int(q["x"])) + absi(int(p["y"]) - int(q["y"])) == 1:
					touching += 1
					break
		var score := matched.size() * 1000 + touching
		var better: bool = best.is_empty() or score > best_score
		if not better and score == best_score:
			better = absi(dx) + absi(dy) < absi(int(best["dx"])) + absi(int(best["dy"]))
		if better:
			best = {"dx": dx, "dy": dy, "matched": matched}
			best_score = score
	return best

static func placement_order(sol: Dictionary) -> Array:
	var by_id := {}
	for p in sol.get("placements", []):
		by_id[String(p["id"])] = p
	var out: Array = []
	for st in sol.get("steps", []):
		if String(st.get("kind", "")) == "place" and st.has("roomId") and by_id.has(String(st["roomId"])):
			out.append(by_id[String(st["roomId"])])
	for p in sol.get("placements", []):
		var seen := false
		for q in out:
			if String(q["id"]) == String(p["id"]):
				seen = true
		if not seen:
			out.append(p)
	return out

static func step_for(sol: Dictionary, room_id: String) -> Dictionary:
	for s in sol.get("steps", []):
		if String(s.get("kind", "")) == "place" and String(s.get("roomId", "")) == room_id:
			return s
	return {}

static func _is_cast(turn: Array) -> bool:
	for e in turn:
		if String(e["type"]) == "cast":
			return true
	return false

static func _all_stalemate(turn: Array) -> bool:
	for e in turn:
		if String(e["type"]) != "stalemate":
			return false
	return true

static func player_casts(turns: Array) -> Array:
	var out: Array = []
	var steps := 0
	for turn in turns:
		var cast := {}
		for e in turn:
			if String(e["type"]) == "cast":
				cast = e
				break
		if not cast.is_empty():
			out.append({"afterSteps": steps, "spellId": int(cast["spellId"]), "spellType": String(cast.get("spellType", ""))})
		elif turn.size() > 0 and not _all_stalemate(turn):
			steps += 1
	return out

static func current_steps(turns: Array) -> int:
	var steps := 0
	for turn in turns:
		if _is_cast(turn):
			continue
		if turn.size() > 0 and not _all_stalemate(turn):
			steps += 1
	return steps

static func _without(placed: Array, id: String) -> Array:
	var out: Array = []
	for q in placed:
		if String(q["id"]) != id:
			out.append(q)
	return out

static func _find(placed: Array, id: String) -> Dictionary:
	for p in placed:
		if String(p["id"]) == id:
			return p
	return {}

func next_pick(sol: Dictionary, input: Dictionary) -> Dictionary:
	if String(sol.get("status", "")) != "solved":
		return {"kind": "no_solution", "lines": [_line(NO_SOLUTION, ["FR-46", "FR-47"])]}
	var order := placement_order(sol)
	var player: Array = input.get("placements", [])
	var stored_pl: Array = sol.get("placements", [])
	var shift := best_shift(player, stored_pl)
	var occupied := {}
	for p in player:
		occupied[_key(int(p["x"]), int(p["y"]))] = String(p["id"])
	if not bool(input.get("running", false)) and not player.is_empty():
		var search := _search_once(sol, input)
		var verdict := String(search["verdict"])
		if verdict == "found":
			var route: Dictionary = search["route"]
			if not _same_route(route, sol):
				return _route_pick(route, player)
		elif verdict == "none" or verdict == "budget":
			var fallback := _stored_pick(sol, input, order, player, shift, occupied)
			var head := "No completion of your current layout wins: keeping your rooms where they are, the engine tried every way to place the remaining rooms." if verdict == "none" else "No win found from this layout within the search limit."
			var fl: Array = fallback["lines"]
			var lines: Array = [_line(head, ["FR-46", "FR-47"]), _line("Fallback, the stored solution: %s" % fl[0]["text"], fl[0]["rules"])]
			lines.append_array(fl.slice(1))
			var out := fallback.duplicate()
			out["lines"] = lines
			return out
	return _stored_pick(sol, input, order, player, shift, occupied)

func _same_route(route: Dictionary, sol: Dictionary) -> bool:
	var a: Array = route["placements"]
	var b: Array = sol.get("placements", [])
	if a.size() != b.size():
		return false
	if best_shift(a, b)["matched"].size() != a.size():
		return false
	var ca: Array = (route["casts"] as Array).map(func(c): return [int(c["afterSteps"]), int(c["spellId"])])
	var cb: Array = (sol.get("casts", []) as Array).map(func(c): return [int(c["afterSteps"]), int(c["spellId"])])
	return JSON.stringify(ca) == JSON.stringify(cb)

func _route_pick(route: Dictionary, player: Array) -> Dictionary:
	var mine := {}
	for p in player:
		mine[String(p["id"])] = true
	var occupied := {}
	for p in player:
		occupied[_key(int(p["x"]), int(p["y"]))] = String(p["id"])
	var intro := _line("The engine found a winning route from the rooms you already placed (a different route from the stored solution).", ["FR-46", "FR-47"])
	var rps: Array = route["placements"]
	for rp in rps:
		var rid := String(rp["id"])
		if mine.has(rid):
			continue
		var rx := int(rp["x"])
		var ry := int(rp["y"])
		var touches: bool = player.any(func(q): return absi(int(q["x"]) - rx) + absi(int(q["y"]) - ry) == 1)
		var other_touches: bool = rps.any(func(o): return not mine.has(String(o["id"])) and String(o["id"]) != rid and player.any(func(q): return absi(int(q["x"]) - int(o["x"])) + absi(int(q["y"]) - int(o["y"])) == 1))
		if not touches and other_touches:
			continue
		var blocker := String(occupied.get(_key(rx, ry), ""))
		var extra := " (%s is on that slot; move it first)" % room(blocker) if blocker != "" else ""
		var lines: Array = [intro, _line("Next, place %s %s%s." % [room(rid), where_text(rx, ry, player), extra], ["FR-5", "FR-6", ROOM_RULE.get(room_type(rid), "FR-5")])]
		var why := _route_why(route, rid)
		if not why.is_empty():
			lines.append(why)
		return {"kind": "place", "roomId": rid, "room": room(rid), "x": rx, "y": ry, "lines": lines}
	var casts: Array = route["casts"]
	if casts.is_empty():
		return {"kind": "complete", "lines": [intro, _line("Your layout completes a winning route. Start the fight: the heroes all die before reaching Zorg.", ["FR-8", "FR-43"])]}
	var c: Dictionary = casts[0]
	var cid := int(c["spellId"])
	return {"kind": "complete", "spellId": cid, "spell": spell(cid), "afterSteps": int(c["afterSteps"]),
		"lines": [intro, _line("Your layout completes a winning route. Start the fight, then cast %s after step %d." % [spell(cid), int(c["afterSteps"])], ["FR-8", "FR-33", spell_rule(cid)])]}

func _rooms_of(placements: Array) -> Array:
	var rooms: Array = []
	for p in placements:
		rooms.append({"id": String(p["id"]), "def": _def(String(p["id"])), "x": int(p["x"]), "y": int(p["y"]), "orientation": 0})
	return rooms

func _route_why(route: Dictionary, room_id: String) -> Dictionary:
	var rps: Array = route["placements"]
	var taken := {}
	for p in rps:
		taken[_key(int(p["x"]), int(p["y"]))] = true
	var spots := {}
	for p in rps:
		for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var kk := _key(int(p["x"]) + d.x, int(p["y"]) + d.y)
			if not taken.has(kk):
				spots[kk] = true
	var keys: Array = spots.keys()
	keys.sort()
	var tried := 0
	var failing := 0
	var script: Array = (route["casts"] as Array).map(func(c): return {"afterSteps": int(c["afterSteps"]), "spellId": int(c["spellId"])})
	for kk in keys:
		var xy: PackedStringArray = String(kk).split(",")
		var x := int(xy[0])
		var y := int(xy[1])
		var placements: Array = rps.map(func(p): return {"id": p["id"], "x": x, "y": y} if String(p["id"]) == room_id else p)
		var rooms := _rooms_of(placements)
		if not ZorgEngine.validate_layout(supplied, rooms)["ok"]:
			continue
		tried += 1
		var st := ZorgEngine.create_run({"level": level, "supplied": supplied, "spells": spells}, rooms)
		if st.has("error"):
			failing += 1
			continue
		ZorgEngine.run_turns(st, script, 10000)
		if String(ZorgEngine.score({"level": level, "supplied": supplied, "spells": spells}, st)["outcome"]) != "win":
			failing += 1
	if tried == 0:
		return {}
	if failing == 0:
		return _line("Why: this room is part of a winning route from your rooms; the %d other %s tried also %s." % [tried, "spot" if tried == 1 else "spots", "wins" if tried == 1 else "win"], ["FR-5", "FR-43"])
	return _line("Why: this room is part of a winning route from your rooms. Moving it elsewhere loses in %d of %d other spots tried." % [failing, tried], ["FR-5", "FR-43"])

func _stored_pick(sol: Dictionary, input: Dictionary, order: Array, player: Array, shift: Dictionary, occupied: Dictionary) -> Dictionary:
	var stored_pl: Array = sol.get("placements", [])
	if not bool(input.get("running", false)):
		for s in order:
			var sid := String(s["id"])
			var p := _find(player, sid)
			if not p.is_empty() and not shift["matched"].has(sid):
				var tx := int(s["x"]) + int(shift["dx"])
				var ty := int(s["y"]) + int(shift["dy"])
				var blocker := String(occupied.get(_key(tx, ty), ""))
				var extra := ""
				if blocker != "" and blocker != sid:
					extra = " (move %s away first)" % room(blocker)
				var lines: Array = [_line("%s is not where the stored solution puts it. Move it %s%s." % [room(sid), where_text(tx, ty, _without(player, sid)), extra],
					["FR-5", "FR-6", ROOM_RULE.get(room_type(sid), "FR-5")])]
				var st := step_for(sol, sid)
				if not st.is_empty():
					lines.append(_line("In the solution: %s" % st["text"], st["rules"]))
				return {"kind": "move", "roomId": sid, "room": room(sid), "x": tx, "y": ty, "lines": lines}
		for s in order:
			var sid := String(s["id"])
			if not _find(player, sid).is_empty():
				continue
			var tx := int(s["x"]) + int(shift["dx"])
			var ty := int(s["y"]) + int(shift["dy"])
			var blocker := String(occupied.get(_key(tx, ty), ""))
			var extra := " (%s is on that slot; move it first)" % room(blocker) if blocker != "" else ""
			var lines: Array = [_line("Next, place %s %s%s." % [room(sid), where_text(tx, ty, player), extra],
				["FR-5", "FR-6", ROOM_RULE.get(room_type(sid), "FR-5")])]
			var st := step_for(sol, sid)
			if not st.is_empty():
				lines.append(_line("Why: %s" % st["text"], st["rules"]))
			return {"kind": "place", "roomId": sid, "room": room(sid), "x": tx, "y": ty, "lines": lines}
		var casts: Array = sol.get("casts", [])
		if casts.is_empty():
			return {"kind": "complete", "lines": [_line("Your layout matches the stored solution. Start the fight: the heroes all die before reaching Zorg.", ["FR-8", "FR-43"])]}
		var c: Dictionary = casts[0]
		var cid := int(c["spellId"])
		return {"kind": "complete", "spellId": cid, "spell": spell(cid), "afterSteps": int(c["afterSteps"]),
			"lines": [_line("Your layout matches the stored solution. Start the fight, then cast %s after step %d." % [spell(cid), int(c["afterSteps"])], ["FR-8", "FR-33", spell_rule(cid)])]}

	var outcome := String(input.get("outcome", "in_progress"))
	if outcome != "in_progress":
		return {"kind": "done", "lines": [_line("The run is over. See \"Compare with the solution\" for how it went.", ["FR-43"])]}
	var layout_same: bool = player.size() == stored_pl.size() and shift["matched"].size() == player.size()
	if not layout_same:
		return {"kind": "done", "lines": [_line("Your layout differs from the stored solution, so its spell timing may not apply. See \"Compare with the solution\".", ["FR-5", "FR-47"])]}
	var turns: Array = input.get("turns", [])
	var done := player_casts(turns)
	var steps := current_steps(turns)
	var stored: Array = sol.get("casts", [])
	for i in stored.size():
		var c: Dictionary = stored[i]
		var cid := int(c["spellId"])
		var after := int(c["afterSteps"])
		var d: Dictionary = done[i] if i < done.size() else {}
		if not d.is_empty() and int(d["spellId"]) == cid and int(d["afterSteps"]) == after:
			continue
		if not d.is_empty():
			return {"kind": "done", "lines": [_line("Your casts differ from the stored solution. See \"Compare with the solution\".", ["FR-33", "FR-47"])]}
		if steps > after:
			return {"kind": "done", "lines": [_line("The stored solution casts %s after step %d, which has passed. See \"Compare with the solution\"." % [spell(cid), after], ["FR-33", spell_rule(cid)])]}
		var st := {}
		for s in sol.get("steps", []):
			if String(s.get("kind", "")) == "cast" and int(s.get("afterSteps", -1)) == after and int(s.get("spellId", -1)) == cid:
				st = s
				break
		if st.is_empty():
			var cast_steps: Array = (sol.get("steps", []) as Array).filter(func(s): return String(s.get("kind", "")) == "cast")
			if i < cast_steps.size():
				st = cast_steps[i]
		var when := "now" if steps == after else "after step %d (now at step %d)" % [after, steps]
		var lines: Array = [_line("Cast %s %s." % [spell(cid), when], ["FR-32", "FR-33", spell_rule(cid)])]
		if not st.is_empty():
			lines.append(_line("Why: %s" % st["text"], st["rules"]))
		return {"kind": "cast" if steps == after else "wait", "spellId": cid, "spell": spell(cid), "afterSteps": after, "lines": lines}
	if done.size() > stored.size():
		return {"kind": "done", "lines": [_line("You cast more spells than the stored solution. See \"Compare with the solution\".", ["FR-32", "FR-47"])]}
	return {"kind": "done", "lines": [_line("Every stored cast is done. Let the heroes run." if stored.size() > 0 else "The stored solution needs no spells. Let the heroes run.", ["FR-19", "FR-43"])]}

func full_solution(sol: Dictionary) -> Dictionary:
	if String(sol.get("status", "")) != "solved":
		var verdict := " The search tried every legal layout." if String(sol.get("verdict", "")) == "exhausted" else ""
		return {"lines": [_line("No stored solution yet for this level.%s Nothing is shown in its place." % verdict, ["FR-46", "FR-47"])]}
	var steps: Array = sol.get("steps", [])
	var lines: Array = []
	for i in steps.size():
		var s: Dictionary = steps[i]
		var kind := String(s["kind"])
		var what := "Result"
		if kind == "orientation":
			what = "Orientation"
		elif kind == "place":
			what = "Place %s" % String(s.get("room", s.get("roomId", "room")))
		elif kind == "cast":
			what = "Cast %s after step %s" % [String(s.get("spell", "spell")), _n(s.get("afterSteps", 0))]
		lines.append(_line("Step %d of %d (%s): %s" % [i + 1, steps.size(), what, s["text"]], s["rules"]))
	return {"lines": lines}

func run_log(input: Dictionary) -> Dictionary:
	var turns: Array = input.get("turns", [])
	var running := bool(input.get("running", false))
	if not running or turns.is_empty():
		return {"lines": [_line("The run has started; no hero has acted yet." if running else "No run yet. Place every room, then press Play or Step.", ["FR-8"])]}
	var lines: Array = []
	var steps := 0
	for turn in turns:
		var is_cast := _is_cast(turn)
		if not is_cast and turn.size() > 0 and not _all_stalemate(turn):
			steps += 1
		var parts: Array = []
		var rules: Array = []
		for e in turn:
			var hid := int(e.get("heroId", -1))
			var h := hero(hid) if hid >= 0 else ""
			match String(e["type"]):
				"spawn":
					parts.append("%s spawns in %s" % [h, room(String(e["roomId"]))])
					rules.append_array(["FR-11", "FR-26"])
				"move":
					rules.append(hero_rule(hid) if hid >= 0 else "FR-19")
				"enter":
					parts.append("%s enters %s" % [h, room(String(e["roomId"]))])
					rules.append(ROOM_RULE.get(room_type(String(e["roomId"])), "FR-5"))
				"damage":
					var amount := int(e["amount"])
					parts.append("%s heals %d (HP %s)" % [h, -amount, _n(e["hp"])] if amount < 0 else "%s takes %d damage (HP %s)" % [h, amount, _n(e["hp"])])
					rules.append("FR-28")
				"pickup":
					parts.append("%s picks up %s gold" % [h, _n(e["amount"])])
					rules.append("FR-16")
				"toll":
					parts.append("%s pays %s gold to cross" % [h, _n(e["amount"])])
					rules.append("FR-17")
				"gold_drop":
					parts.append("%s drops %s gold" % [h, _n(e["amount"])])
					rules.append("FR-16")
				"teleport":
					parts.append("%s is teleported from %s to %s" % [h, room(String(e["fromRoomId"])), room(String(e["toRoomId"]))])
					rules.append("FR-15")
				"wait_room":
					parts.append("%s goes back to the waiting room" % h)
					rules.append("FR-15")
				"death":
					parts.append("%s dies" % h)
					rules.append("FR-28")
				"wait":
					parts.append("%s waits (no way forward)" % h)
					rules.append("FR-30")
				"cast":
					var sid := int(e["spellId"])
					parts.append("you cast %s" % spell(sid))
					rules.append_array(["FR-32", "FR-33", spell_rule(sid)])
				"loss":
					parts.append("%s reaches Zorg's room: the level is lost" % h)
					rules.append_array(["FR-12", "FR-43"])
				"win":
					parts.append("every hero is dead")
					rules.append_array(["FR-28", "FR-43"])
				"stalemate":
					parts.append("no hero can act any more: stalemate")
					rules.append_array(["FR-30", "FR-43"])
				_:
					parts.append(String(e["type"]).replace("_", " "))
		var moves: Array = turn.filter(func(e): return String(e["type"]) == "move")
		if moves.size() > 0 and parts.is_empty():
			var hid := int(moves[0].get("heroId", -1))
			parts.append("%s moves %d %s" % [hero(hid), moves.size(), "cell" if moves.size() == 1 else "cells"])
		var label := "Cast (after step %d)" % steps if is_cast else "Step %d" % steps
		lines.append(_line("%s: %s." % [label, "; ".join(parts) if parts.size() > 0 else "nothing happens"], rules if rules.size() > 0 else ["FR-19"]))
	var outcome := String(input.get("outcome", "in_progress"))
	if outcome == "in_progress":
		lines.append(_line("So far: %d %s, the run is still going." % [steps, "step" if steps == 1 else "steps"], ["FR-26"]))
	else:
		var score := String(input.get("scoreOutcome", outcome))
		var words := "you won" if score == "win" else ("a hero reached Zorg" if outcome == "loss" else ("stalemate" if outcome == "stalemate" else "every hero died, but a level rule broke"))
		lines.append(_line("Result: %s." % words, ["FR-43", "FR-44"]))
	return {"lines": lines}

func compare(sol: Dictionary, input: Dictionary) -> Dictionary:
	if String(sol.get("status", "")) != "solved":
		return {"lines": [_line("No stored solution yet for this level, so there is nothing to compare with.", ["FR-47"])]}
	var lines: Array = []
	var player: Array = input.get("placements", [])
	var stored: Array = sol.get("placements", [])
	var shift := best_shift(player, stored)
	var wrong: Array = []
	var missing: Array = []
	for s in placement_order(sol):
		var sid := String(s["id"])
		if _find(player, sid).is_empty():
			missing.append(sid)
		elif not shift["matched"].has(sid):
			wrong.append(sid)
	if player.is_empty():
		lines.append(_line("No rooms placed yet.", ["FR-5"]))
	elif wrong.is_empty() and missing.is_empty():
		lines.append(_line("Your layout matches the stored solution (a shifted copy counts as the same layout).", ["FR-5", "FR-6"]))
	else:
		lines.append(_line("%d of %d rooms are placed as in the stored solution." % [shift["matched"].size(), stored.size()], ["FR-5", "FR-6"]))
		for id in wrong:
			var s := _find(stored, id)
			lines.append(_line("%s is elsewhere: the solution puts it %s." % [room(id), where_text(int(s["x"]) + int(shift["dx"]), int(s["y"]) + int(shift["dy"]), _without(player, id))],
				["FR-5", ROOM_RULE.get(room_type(id), "FR-5")]))
		if missing.size() > 0:
			var names: Array = missing.map(func(id): return room(id))
			lines.append(_line("Not placed yet: %s." % ", ".join(names), ["FR-8"]))
	if bool(input.get("running", false)):
		var turns: Array = input.get("turns", [])
		var done := player_casts(turns)
		var casts: Array = sol.get("casts", [])
		if casts.is_empty() and done.is_empty():
			lines.append(_line("The stored solution uses no spells, and you cast none.", ["FR-32"]))
		else:
			var count := maxi(casts.size(), done.size())
			for i in count:
				var c: Dictionary = casts[i] if i < casts.size() else {}
				var d: Dictionary = done[i] if i < done.size() else {}
				if not c.is_empty() and not d.is_empty() and int(c["spellId"]) == int(d["spellId"]) and int(c["afterSteps"]) == int(d["afterSteps"]):
					lines.append(_line("Cast %d: %s after step %d, as in the solution." % [i + 1, spell(int(d["spellId"])), int(d["afterSteps"])], ["FR-33", spell_rule(int(d["spellId"]))]))
				elif not c.is_empty() and not d.is_empty():
					lines.append(_line("Cast %d: you cast %s after step %d; the solution casts %s after step %d." % [i + 1, spell(int(d["spellId"])), int(d["afterSteps"]), spell(int(c["spellId"])), int(c["afterSteps"])], ["FR-33", spell_rule(int(c["spellId"]))]))
				elif not c.is_empty():
					var steps := current_steps(turns)
					var over := String(input.get("outcome", "in_progress")) != "in_progress"
					if over or steps > int(c["afterSteps"]):
						lines.append(_line("Cast %d: the solution casts %s after step %d; you did not." % [i + 1, spell(int(c["spellId"])), int(c["afterSteps"])], ["FR-33", spell_rule(int(c["spellId"]))]))
					else:
						lines.append(_line("Cast %d: the solution casts %s after step %d; not yet." % [i + 1, spell(int(c["spellId"])), int(c["afterSteps"])], ["FR-33", spell_rule(int(c["spellId"]))]))
				elif not d.is_empty():
					lines.append(_line("Cast %d: you cast %s after step %d; the solution does not cast here." % [i + 1, spell(int(d["spellId"])), int(d["afterSteps"])], ["FR-32", spell_rule(int(d["spellId"]))]))
		var outcome := String(input.get("outcome", "in_progress"))
		if outcome != "in_progress":
			var score := String(input.get("scoreOutcome", outcome))
			if score == "win":
				lines.append(_line("Your run won, like the stored solution.", ["FR-43"]))
			else:
				var why := "a hero reached Zorg" if outcome == "loss" else ("stalemate" if outcome == "stalemate" else "a level rule broke")
				lines.append(_line("Your run did not win (%s). The stored solution wins; the differences above show what to change." % why, ["FR-43", "FR-44", "FR-47"]))
	return {"lines": lines}

## Same shape as helpPanel() in packages/engine/src/help-panel.ts.
func _found_route(sol: Dictionary, input: Dictionary) -> Dictionary:
	var player: Array = input.get("placements", [])
	if String(sol.get("status", "")) != "solved" or player.is_empty():
		return {}
	var r := _search_once(sol, input)
	if String(r["verdict"]) != "found":
		return {}
	var route: Dictionary = r["route"]
	return {} if _same_route(route, sol) else route

func _route_lines(route: Dictionary, label: String) -> Array:
	var out: Array = [_line(label, ["FR-46", "FR-47"])]
	for p in route["placements"]:
		out.append(_line("%s at slot (%d, %d)." % [room(String(p["id"])), int(p["x"]), int(p["y"])], ["FR-5", ROOM_RULE.get(room_type(String(p["id"])), "FR-5")]))
	for c in route["casts"]:
		var cid := int(c["spellId"])
		out.append(_line("Cast %s after step %d." % [spell(cid), int(c["afterSteps"])], ["FR-32", "FR-33", spell_rule(cid)]))
	return out

var _memo: Dictionary = {}
var _memo_done := false

## One route search per panel() call, shared by Next pick, Full solution and Compare.
func _search_once(sol: Dictionary, input: Dictionary) -> Dictionary:
	if _memo_done:
		return _memo
	var player: Array = input.get("placements", [])
	_memo = preload("res://scripts/help_search.gd").new({"supplied": supplied, "level": level, "spells": spells}).search_route_from(String(level.get("id", "")), sol, player, int(input.get("maxNodes", 6)))
	_memo_done = true
	return _memo

func panel(level_id: String, sol: Dictionary, input: Dictionary) -> Dictionary:
	_memo_done = false
	_memo = {}
	var route := _found_route(sol, input)
	var solution := full_solution(sol)
	var cmp := compare(sol, input)
	if not route.is_empty():
		var sl: Array = _route_lines(route, "Route found from your current layout (keeps your placed rooms where they are):")
		sl.append(_line("Stored solution, for reference:", ["FR-47"]))
		sl.append_array(solution["lines"])
		solution["lines"] = sl
		var cl: Array = cmp["lines"].duplicate()
		cl.append_array(_route_lines(route, "A winning route from your current layout (different from the stored solution):"))
		cmp["lines"] = cl
	return {
		"levelId": level_id,
		"hasSolution": String(sol.get("status", "")) == "solved",
		"nextPick": next_pick(sol, input),
		"solution": solution,
		"runLog": run_log(input),
		"compare": cmp,
	}
