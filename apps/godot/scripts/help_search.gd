class_name ZorgHelpSearch
extends RefCounted
## FR-48 (accepted 2027-01-02): GDScript port of
## packages/engine/src/help-search.ts. Bounded search for a winning route
## that keeps the player's placed rooms where they are and extends them.
## Node budget, not wall clock, so the parity test is deterministic.

const HELP_SEARCH_MAX_NODES := 2500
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

func winning_casts(placements: Array) -> Dictionary:
	var rooms := _rooms(placements)
	if not ZorgEngine.validate_layout(supplied, rooms)["ok"]:
		return {"win": false, "casts": []}
	if _score_no_casts(placements) == "win":
		return {"win": true, "casts": []}
	if (loaded.get("spells", []) as Array).is_empty():
		return {"win": false, "casts": []}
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
		var sorted: Array = casts.duplicate()
		# stable sort by afterSteps, as JS Array.sort
		var idx := 0
		var keyed: Array = []
		for c in sorted:
			keyed.append([int(c["afterSteps"]), idx, c])
			idx += 1
		keyed.sort_custom(func(a, b): return a[0] < b[0] if a[0] != b[0] else a[1] < b[1])
		sorted = keyed.map(func(e): return e[2])
		if _verify(placements, sorted):
			return {"win": true, "casts": sorted}
	return {"win": false, "casts": []}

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
	_dfs(ctx)
	if not (ctx["route"] as Dictionary).is_empty():
		return {"verdict": "found", "nodes": ctx["nodes"], "route": ctx["route"]}
	return {"verdict": "budget" if ctx["capped"] else "none", "nodes": ctx["nodes"]}

static func _find(arr: Array, id: String) -> Dictionary:
	for p in arr:
		if String(p["id"]) == id:
			return p
	return {}

func _dfs(ctx: Dictionary) -> bool:
	var placed: Array = ctx["placed"]
	if placed.size() == supplied.size():
		var placements: Array = placed.map(func(p): return {"id": p["id"], "x": p["x"], "y": p["y"]})
		var w := winning_casts(placements)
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
