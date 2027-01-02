class_name ZorgHelpSearch
extends RefCounted
## FR-48 (accepted 2027-01-02): GDScript port of
## packages/engine/src/help-search.ts. Bounded search for a winning route
## that keeps the player's placed rooms where they are and extends them.
## Node budget, not wall clock, so the parity test is deterministic.

const HELP_SEARCH_MAX_NODES := 6
const HELP_REPAIR_MAX_LAYOUTS := 16
const HELP_CAST_SEARCH_MAX := 2
const DIRS := [Vector2i(1, 0), Vector2i(0, 1), Vector2i(-1, 0), Vector2i(0, -1)]

var loaded: Dictionary
var supplied: Array

func _init(loaded_: Dictionary) -> void:
	loaded = loaded_
	supplied = loaded_.get("supplied", [])

static func _key(x: int, y: int) -> String:
	return "%d,%d" % [x, y]

func _rooms(placements: Array) -> Array:
	var defs := {}
	for s in supplied:
		defs[String(s["id"])] = s["def"]
	var rooms: Array = []
	for p in placements:
		rooms.append({"id": String(p["id"]), "def": defs[String(p["id"])], "x": int(p["x"]), "y": int(p["y"]), "orientation": 0})
	return rooms

static func _num(v) -> String:
	if v is float and v == floor(v) and absf(v) < 1e15:
		return str(int(v))
	return JSON.stringify(v)

## Canonical key, same text as canonicalKey() in help-search.ts.
static func canonical(v) -> String:
	if v is Dictionary:
		var keys: Array = v.keys().map(func(k): return String(k))
		keys.sort()
		var parts: Array = []
		for k in keys:
			var val = v[k] if v.has(k) else v.get(StringName(k))
			parts.append(JSON.stringify(k) + ":" + canonical(val))
		return "{" + ",".join(parts) + "}"
	if v is Array:
		return "[" + ",".join(v.map(func(e): return canonical(e))) + "]"
	if v == null:
		return "null"
	if v is bool:
		return "true" if v else "false"
	if v is int or v is float:
		return _num(v)
	return JSON.stringify(str(v))

static func state_key(state: Dictionary) -> String:
	var rest := {}
	for k in state.keys():
		if k == "events" or k == "level" or k == "stepCount":
			continue
		rest[k] = state[k]
	return canonical(rest)

var _runs := 0
var _stood := {}
var _explored := {}

static func _progress(st: Dictionary) -> String:
	var s := ""
	for h in st["heroes"]:
		s += "%s,%d,%d;" % [_num(h["hp"]), 1 if h["dead"] else 0, (h["gold"] as Array).size()]
	for g in st["roomGold"].values():
		s += "%s," % _num(g)
	return s

func _clone(state: Dictionary) -> Dictionary:
	var c := {}
	for k in state.keys():
		if k == "events":
			continue
		c[k] = state[k] if k == "level" else _deep(state[k])
	c["events"] = []
	return c

static func _deep(v):
	if v is Dictionary or v is Array:
		return v.duplicate(true)
	return v

func _cast_dfs(state: Dictionary, seq: Array):
	var prog := _progress(state)
	var prog_at := int(state["stepCount"])
	while true:
		if String(state["outcome"]) != "in_progress":
			return seq if String(state["outcome"]) == "win" else null
		var here := state_key(state)
		if _stood.has(here):
			return null
		_stood[here] = true
		if int(state["stepCount"]) >= 300:
			return null
		var now := _progress(state)
		if now != prog:
			prog = now
			prog_at = int(state["stepCount"])
		elif int(state["stepCount"]) - prog_at >= 40:
			return null
		if ZorgEngine.can_cast_now(state):
			var tried := {}
			var spells: Array = state["spells"]
			for id in spells.size():
				var spell: Dictionary = spells[id]
				if spell["consumed"]:
					continue
				var key := JSON.stringify(spell["def"])
				if tried.has(key):
					continue
				tried[key] = true
				if _runs >= 3000:
					return null
				_runs += 1
				var next := _clone(state)
				var r := ZorgEngine.cast_spell(next, id)
				if not r["ok"]:
					continue
				var fp := state_key(next)
				if _explored.has(fp):
					continue
				_explored[fp] = true
				var s2 := seq.duplicate()
				s2.append({"afterSteps": int(next["stepCount"]), "spellId": id})
				var found = _cast_dfs(next, s2)
				if found != null:
					return found
		var before := int(state["stepCount"])
		var ev := ZorgEngine.step_run(state)
		if ev.is_empty() and int(state["stepCount"]) == before:
			return null
	return null

## Replay casts and score, like verifySolution: legal layout and level win.
func _verify(placements: Array, casts: Array) -> bool:
	var rooms := _rooms(placements)
	if not ZorgEngine.validate_layout(supplied, rooms)["ok"]:
		return false
	var st := ZorgEngine.create_run(loaded, rooms)
	if st.has("error"):
		return false
	var script: Array = casts.map(func(c): return {"afterSteps": int(c["afterSteps"]), "spellId": int(c["spellId"])})
	ZorgEngine.run_turns(st, script, 300)
	return String(ZorgEngine.score(loaded, st)["outcome"]) == "win"

func _score_no_casts(placements: Array) -> String:
	var rooms := _rooms(placements)
	var st := ZorgEngine.create_run(loaded, rooms)
	if st.has("error"):
		return "invalid"
	ZorgEngine.run_turns(st, [], 10000)
	return String(ZorgEngine.score(loaded, st)["outcome"])

var _hint: Array = []
var _cast_left := -1
var _cast_skipped := false

static func _stable_by_step(casts: Array) -> Array:
	var keyed: Array = []
	var idx := 0
	for c in casts:
		keyed.append([int(c["afterSteps"]), idx, c])
		idx += 1
	keyed.sort_custom(func(a, b): return a[0] < b[0] if a[0] != b[0] else a[1] < b[1])
	return keyed.map(func(e): return e[2])

func _flat(casts: Array) -> Array:
	return casts.map(func(c): return {"afterSteps": int(c["afterSteps"]), "spellId": int(c["spellId"])})

func winning_casts(placements: Array, hint: Array = []) -> Dictionary:
	var rooms := _rooms(placements)
	if not ZorgEngine.validate_layout(supplied, rooms)["ok"]:
		return {"win": false, "casts": []}
	if _score_no_casts(placements) == "win":
		return {"win": true, "casts": []}
	if (loaded.get("spells", []) as Array).is_empty():
		return {"win": false, "casts": []}
	if not hint.is_empty():
		var hint_tries: Array = [hint]
		for i in hint.size():
			for d in [-1, 1, -2, 2, -3, 3]:
				var at: int = int(hint[i]["afterSteps"]) + d
				if at < 1:
					continue
				var t: Array = []
				for j in hint.size():
					t.append({"afterSteps": at, "spellId": int(hint[j]["spellId"])} if j == i else hint[j])
				hint_tries.append(t)
		for casts in hint_tries:
			var sorted := _stable_by_step(casts)
			if _verify(placements, sorted):
				return {"win": true, "casts": _flat(sorted)}
	if _cast_left == 0:
		_cast_skipped = true
		return {"win": false, "casts": []}
	if _cast_left > 0:
		_cast_left -= 1
	_runs = 0
	_stood = {}
	_explored = {}
	var found_seq = _cast_dfs(ZorgEngine.create_run(loaded, rooms), [])
	if found_seq == null:
		return {"win": false, "casts": []}
	var base: Array = found_seq
	var tries: Array = [base]
	for i in base.size():
		for d in [-1, 1, -2, 2, -3, 3, 4, 5, 6, 7, 8]:
			var at: int = int(base[i]["afterSteps"]) + d
			if at < 1:
				continue
			var t: Array = []
			for j in base.size():
				t.append({"afterSteps": at, "spellId": int(base[j]["spellId"])} if j == i else base[j])
			tries.append(t)
	for casts in tries:
		var sorted := _stable_by_step(casts)
		if _verify(placements, sorted):
			return {"win": true, "casts": _flat(sorted)}
	return {"win": false, "casts": []}

func _route_of(level_id: String, lay: Array, casts: Array) -> Dictionary:
	return {"placements": lay.map(func(p): return {"id": p["id"], "x": p["x"], "y": p["y"]}), "casts": _flat(casts)}

static func _free_spots(lay: Array) -> Array:
	var occ := {}
	for p in lay:
		occ[_key(int(p["x"]), int(p["y"]))] = true
	var out: Array = []
	var seen := {}
	for p in lay:
		for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var x: int = int(p["x"]) + d.x
			var y: int = int(p["y"]) + d.y
			var kk := _key(x, y)
			if not occ.has(kk) and not seen.has(kk):
				seen[kk] = true
				out.append([x, y])
	return out

static func _layout_key(lay: Array) -> String:
	var parts: Array = lay.map(func(p): return "%s@%d,%d" % [p["id"], int(p["x"]), int(p["y"])])
	parts.sort()
	return ";".join(parts)

static func _copy(lay: Array) -> Array:
	return lay.map(func(p): return {"id": p["id"], "x": int(p["x"]), "y": int(p["y"])})

## Port of repairRoute() in help-search.ts. Returns a route or {}.
func repair_route(level_id: String, sol: Dictionary, fixed: Array, max_layouts: int, counter: Dictionary) -> Dictionary:
	var stored: Array = sol.get("placements", []) if String(sol.get("status", "")) == "solved" else []
	if stored.is_empty() or fixed.is_empty():
		return {}
	var shifts: Array = []
	for p in fixed:
		var sp := _find(stored, String(p["id"]))
		if not sp.is_empty():
			shifts.append([int(p["x"]) - int(sp["x"]), int(p["y"]) - int(sp["y"])])
	var fixed_ids := {}
	for p in fixed:
		fixed_ids[String(p["id"])] = true
	for sh in shifts:
		var dx: int = sh[0]
		var dy: int = sh[1]
		var base: Array = stored.map(func(q): return {"id": String(q["id"]), "x": int(q["x"]) + dx, "y": int(q["y"]) + dy})
		var layout: Array = _copy(fixed)
		var occ := {}
		for p in layout:
			occ[_key(p["x"], p["y"])] = true
		var displaced: Array = []
		for b in base:
			if fixed_ids.has(b["id"]):
				continue
			if occ.has(_key(b["x"], b["y"])):
				displaced.append(b)
			else:
				layout.append({"id": b["id"], "x": b["x"], "y": b["y"]})
				occ[_key(b["x"], b["y"])] = true
		var rc := {"found": {}}
		if _repair_rec(level_id, layout, displaced, 0, max_layouts, counter, rc) and not (rc["found"] as Dictionary).is_empty():
			return rc["found"]
		if int(counter["n"]) >= max_layouts:
			return {}
		var start: Array = _copy(fixed)
		var occ2 := {}
		for p in start:
			occ2[_key(p["x"], p["y"])] = true
		var waiting: Array = []
		for b in base:
			if fixed_ids.has(b["id"]):
				continue
			if occ2.has(_key(b["x"], b["y"])):
				waiting.append(b)
			else:
				start.append({"id": b["id"], "x": b["x"], "y": b["y"]})
				occ2[_key(b["x"], b["y"])] = true
		var seeds: Array = []
		_fill(start, waiting, 0, seeds)
		var seen_l := {}
		for sd in seeds:
			seen_l[_layout_key(sd)] = true
		var frontier: Array = seeds
		var found := {}
		for depth in 3:
			if not found.is_empty():
				break
			var next: Array = []
			for lay in frontier:
				if int(counter["n"]) >= max_layouts:
					break
				counter["n"] = int(counter["n"]) + 1
				var w := winning_casts(lay, _hint)
				if w["win"]:
					found = _route_of(level_id, lay, w["casts"])
					break
				if depth == 2:
					continue
				for m in lay.size():
					if fixed_ids.has(String(lay[m]["id"])):
						continue
					var rest: Array = []
					for j in lay.size():
						if j != m:
							rest.append(lay[j])
					for s in _free_spots(rest):
						var moved: Array = rest.duplicate()
						moved.append({"id": lay[m]["id"], "x": s[0], "y": s[1]})
						var kk := _layout_key(moved)
						if seen_l.has(kk):
							continue
						seen_l[kk] = true
						next.append(moved)
			frontier = next
		if not found.is_empty():
			return found
		if int(counter["n"]) >= max_layouts:
			return {}
	return {}

func _fill(lay: Array, waiting: Array, i: int, seeds: Array) -> void:
	if i == waiting.size():
		seeds.append(_copy(lay))
		return
	for s in _free_spots(lay):
		lay.append({"id": waiting[i]["id"], "x": s[0], "y": s[1]})
		_fill(lay, waiting, i + 1, seeds)
		lay.pop_back()
		if seeds.size() > 200:
			return

func _repair_rec(level_id: String, layout: Array, displaced: Array, i: int, max_layouts: int, counter: Dictionary, rc: Dictionary) -> bool:
	if int(counter["n"]) >= max_layouts:
		return false
	if i == displaced.size():
		counter["n"] = int(counter["n"]) + 1
		var w := winning_casts(layout, _hint)
		if not w["win"]:
			return false
		rc["found"] = _route_of(level_id, layout, w["casts"])
		return true
	var d: Dictionary = displaced[i]
	var spots := {}
	for p in layout:
		for dd in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var x: int = int(p["x"]) + dd.x
			var y: int = int(p["y"]) + dd.y
			if not layout.any(func(q): return int(q["x"]) == x and int(q["y"]) == y):
				spots[_key(x, y)] = [x, y]
	var arr: Array = []
	var idx := 0
	for s in spots.values():
		arr.append({"s": s, "idx": idx, "d": absi(int(s[0]) - int(d["x"])) + absi(int(s[1]) - int(d["y"]))})
		idx += 1
	arr.sort_custom(func(a, b): return a["d"] < b["d"] if a["d"] != b["d"] else a["idx"] < b["idx"])
	for e in arr:
		var s: Array = e["s"]
		layout.append({"id": d["id"], "x": s[0], "y": s[1]})
		var r := _repair_rec(level_id, layout, displaced, i + 1, max_layouts, counter, rc)
		layout.pop_back()
		if r:
			return true
		if int(counter["n"]) >= max_layouts:
			return false
	return false

func search_route_from(level_id: String, sol: Dictionary, fixed: Array, max_nodes: int = HELP_SEARCH_MAX_NODES) -> Dictionary:
	var ids := {}
	for s in supplied:
		ids[String(s["id"])] = true
	var seen_ids := {}
	var seen_pos := {}
	for p in fixed:
		var pid := String(p["id"])
		var pk := _key(int(p["x"]), int(p["y"]))
		if not ids.has(pid) or seen_ids.has(pid) or seen_pos.has(pk):
			return {"verdict": "invalid", "nodes": 0}
		seen_ids[pid] = true
		seen_pos[pk] = true
	if fixed.is_empty():
		return {"verdict": "invalid", "nodes": 0}
	var stored: Array = sol.get("placements", []) if String(sol.get("status", "")) == "solved" else []
	var gdx := 0
	var gdy := 0
	if not stored.is_empty():
		var best := -1
		for p in fixed:
			var sp := _find(stored, String(p["id"]))
			if sp.is_empty():
				continue
			var dx := int(p["x"]) - int(sp["x"])
			var dy := int(p["y"]) - int(sp["y"])
			var m := 0
			for q in fixed:
				var sq := _find(stored, String(q["id"]))
				if not sq.is_empty() and int(q["x"]) == int(sq["x"]) + dx and int(q["y"]) == int(sq["y"]) + dy:
					m += 1
			if m > best:
				best = m
				gdx = dx
				gdy = dy
	var ctx := {
		"placed": fixed.map(func(p): return {"id": String(p["id"]), "x": int(p["x"]), "y": int(p["y"])}),
		"used": seen_ids.duplicate(),
		"nodes": 0,
		"capped": false,
		"route": {},
		"max": max_nodes,
		"stored": stored,
		"gdx": gdx,
		"gdy": gdy,
		"level_id": level_id,
	}
	_hint = []
	for c in sol.get("casts", []) if sol.get("casts") != null else []:
		_hint.append({"afterSteps": int(c["afterSteps"]), "spellId": int(c["spellId"])})
	_cast_left = HELP_CAST_SEARCH_MAX
	_cast_skipped = false
	_dfs(ctx)
	if not (ctx["route"] as Dictionary).is_empty():
		_cast_left = -1
		return {"verdict": "found", "nodes": ctx["nodes"], "route": ctx["route"]}
	var repaired := repair_route(level_id, sol, fixed, HELP_REPAIR_MAX_LAYOUTS, {"n": 0})
	var skipped := _cast_skipped
	_cast_left = -1
	if not repaired.is_empty():
		return {"verdict": "found", "nodes": ctx["nodes"], "route": repaired}
	return {"verdict": "budget" if (ctx["capped"] or skipped) else "none", "nodes": ctx["nodes"]}

static func _find(arr: Array, id: String) -> Dictionary:
	for p in arr:
		if String(p["id"]) == id:
			return p
	return {}

func _dfs(ctx: Dictionary) -> bool:
	var placed: Array = ctx["placed"]
	if placed.size() == supplied.size():
		var placements: Array = placed.map(func(p): return {"id": p["id"], "x": p["x"], "y": p["y"]})
		var w := winning_casts(placements, _hint)
		if w["win"]:
			ctx["route"] = {"placements": placements, "casts": (w["casts"] as Array).map(func(c): return {"afterSteps": int(c["afterSteps"]), "spellId": int(c["spellId"])})}
			return true
		return false
	var occ := {}
	for p in placed:
		occ[_key(p["x"], p["y"])] = true
	var seen := {}
	var cands: Array = []
	for p in placed:
		for d in DIRS:
			var x: int = p["x"] + d.x
			var y: int = p["y"] + d.y
			var kk := _key(x, y)
			if not occ.has(kk) and not seen.has(kk):
				seen[kk] = true
				cands.append(Vector2i(x, y))
	var good: Array = []
	var bad: Array = []
	var stored: Array = ctx["stored"]
	for s in supplied:
		var sid := String(s["id"])
		if (ctx["used"] as Dictionary).has(sid):
			continue
		for c in cands:
			var t := _find(stored, sid)
			var is_good: bool = not t.is_empty() and c.x == int(t["x"]) + int(ctx["gdx"]) and c.y == int(t["y"]) + int(ctx["gdy"])
			(good if is_good else bad).append({"id": sid, "x": c.x, "y": c.y})
	var ordered := good + bad
	for o in ordered:
		ctx["nodes"] = int(ctx["nodes"]) + 1
		if int(ctx["nodes"]) > int(ctx["max"]):
			ctx["capped"] = true
			return false
		(ctx["used"] as Dictionary)[o["id"]] = true
		placed.append(o)
		var r := _dfs(ctx)
		placed.pop_back()
		(ctx["used"] as Dictionary).erase(o["id"])
		if r or ctx["capped"]:
			return r
	return false
