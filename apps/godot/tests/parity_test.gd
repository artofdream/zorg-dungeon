extends SceneTree
## Headless parity check (ADR-0008). For every level in levels/index.json,
## replays each placement in its tests/golden/<id>.json through the GDScript
## engine and fails unless
## validation codes, every turn's events, the run outcome and the score match
## the TypeScript engine's recording exactly. Cases with `casts` also check
## each cast's result (ok or the FR-32/FR-33 refusal) and, after every turn,
## whether a cast would be allowed (FR-33 window). FR-47: each level's
## stored solution (levels/solutions.json) must replay to a win too.
##   godot --headless --path apps/godot --script res://tests/parity_test.gd

const INDEX_PATH := "res://levels/index.json"

func _init() -> void:
	var failures := 0
	var total := 0
	for entry in _read(INDEX_PATH)["levels"]:
		var r := _check_level(entry)
		failures += r.x
		total += r.y
	print("parity: %d/%d cases match the TS engine" % [total - failures, total])
	var tick_fail := _check_ticks()
	var gold_fail := _check_gold_portals()
	var sol_fail := _check_solutions()
	var help_fail := _check_help_panel()
	quit(1 if failures > 0 or tick_fail > 0 or gold_fail > 0 or sol_fail > 0 or help_fail > 0 else 0)

## Help panel, layer 1 (proposed FR-48): the GDScript port
## (scripts/help_panel_engine.gd) must give exactly the TS engine's panel
## (packages/engine/src/help-panel.ts) for every recorded case.
func _check_help_panel() -> int:
	var data := _read("res://tests/golden/help-panel.json")
	var solutions: Dictionary = _read("res://levels/solutions.json")["levels"]
	var files := {}
	for entry in _read(INDEX_PATH)["levels"]:
		files[String(entry["id"])] = entry["file"]
	var bad := 0
	var cases: Array = data["cases"]
	for c in cases:
		var id := String(c["levelId"])
		var loaded := ZorgEngine.load_level(_read(files[id]))
		var hp := ZorgHelpPanelEngine.new(loaded)
		var got: Dictionary = hp.panel(id, solutions.get(id, {}), c["input"])
		if _eq(got, c["expect"]):
			continue
		bad += 1
		printerr("FAIL help panel ", id, " ", c["name"], ": got ", JSON.stringify(got), " want ", JSON.stringify(c["expect"]))
	print("help panel: %d/%d cases match the TS engine" % [cases.size() - bad, cases.size()])
	return bad

## FR-47: every stored solution Show a solution plays (levels/solutions.json)
## is the golden "stored-solution" case of its level, and ZorgEngine replays
## it to a level win. Unsolved levels must have no such case.
func _check_solutions() -> int:
	var data := _read("res://levels/solutions.json")
	var bad := 0
	var solved := 0
	for entry in _read(INDEX_PATH)["levels"]:
		var id := String(entry["id"])
		var sol: Dictionary = data["levels"].get(id, {})
		var golden: Dictionary = _read(entry["golden"])
		var case_ := {}
		for c in golden["cases"]:
			if c["name"] == "stored-solution":
				case_ = c
		if String(sol.get("status", "")) != "solved":
			if not case_.is_empty() or sol.is_empty():
				bad += 1
				printerr("FAIL solution ", id, ": unsolved entry missing or a stored-solution case exists")
			continue
		solved += 1
		var problems: Array = []
		if case_.is_empty():
			problems.append("no stored-solution golden case")
		elif not _eq(case_["placements"], sol["placements"]) or not _eq(case_.get("casts", []), sol["casts"]):
			problems.append("solutions.json differs from the golden case")
		var loaded := ZorgEngine.load_level(_read(entry["file"]))
		var by_id := {}
		for s in loaded["supplied"]:
			by_id[s["id"]] = s
		var rooms: Array = []
		for p in sol["placements"]:
			rooms.append(ZorgEngine.make_room(by_id[p["id"]], int(p["x"]), int(p["y"]), int(sol["orientation"])))
		var state := ZorgEngine.create_run(loaded, rooms)
		ZorgEngine.run_turns(state, sol["casts"])
		var sc := ZorgEngine.score(loaded, state)
		if String(sc["outcome"]) != "win":
			problems.append("ZorgEngine outcome %s, not win" % sc["outcome"])
		var placed_steps := 0
		for st in sol["steps"]:
			if String(st["text"]).is_empty() or (st["rules"] as Array).is_empty():
				problems.append("step without text or rule IDs")
				break
			if st["kind"] == "place":
				placed_steps += 1
		if placed_steps != sol["placements"].size():
			problems.append("%d place steps for %d rooms" % [placed_steps, sol["placements"].size()])
		if problems.is_empty():
			print("PASS solution ", id)
		else:
			bad += 1
			printerr("FAIL solution ", id, ": ", "; ".join(problems))
	print("solutions: %d/%d stored solutions replay to a win in ZorgEngine" % [solved - bad, solved])
	return bad

## FR-17 FIFO toll table (gold.ts payToll) and FR-15 portal formulas
## (portals.ts evalPortalIndex). No shipped run that ends pays a toll, so the
## table is the toll's parity check.
func _check_gold_portals() -> int:
	var data := _read("res://tests/golden/gold-portals.json")
	var bad := 0
	for t in data["tolls"]:
		var piles := {"O:0": 0, "O:1": 2}
		var purse: Array = (t["purse"] as Array).duplicate()
		var paid = ZorgEngine.pay_toll(piles, purse, int(t["cost"]))
		var ok := (paid == null and t["paid"] == null) or (paid != null and t["paid"] != null and _eq(paid, t["paid"]))
		if not ok or not _eq(purse, t["purseAfter"]) or not _eq(piles, t["pilesAfter"]):
			bad += 1
			printerr("FAIL toll ", t["purse"], " cost ", t["cost"], ": got ", paid, " ", purse, " ", piles)
	print("tolls: %d/%d FIFO payments match the TS engine" % [data["tolls"].size() - bad, data["tolls"].size()])
	var pbad := 0
	for p in data["portals"]:
		var got = ZorgEngine.portal_index(p["formula"], int(p["i"]))
		var want = p["value"]
		if not ((got == null and typeof(want) == TYPE_STRING) or (got != null and typeof(want) != TYPE_STRING and _eq(got, want))):
			pbad += 1
			printerr("FAIL portal ", p["formula"], " i=", p["i"], ": got ", got, " want ", want)
	print("portals: %d/%d formula values match the TS engine" % [data["portals"].size() - pbad, data["portals"].size()])
	return bad + pbad

## FR-14 tick table (elements.ts elementalTick). Poison has no shipped
## fixture yet, so this table is its only parity check.
func _check_ticks() -> int:
	var ticks: Array = _read("res://tests/golden/elements.json")["ticks"]
	var bad := 0
	for t in ticks:
		var got := ZorgEngine.elemental_tick(t["element"], t["immunities"], t["visited"])
		if not _eq(got, t["tick"]):
			bad += 1
			printerr("FAIL tick ", t["element"], " ", t["immunities"], " visited=", t["visited"], ": got ", got, " want ", t["tick"])
	print("elements: %d/%d ticks match the TS engine" % [ticks.size() - bad, ticks.size()])
	return bad

func _check_level(entry: Dictionary) -> Vector2i:
	var failures := 0
	var loaded := ZorgEngine.load_level(_read(entry["file"]))
	if not loaded["ok"]:
		printerr("FAIL ", entry["id"], " load_level: ", loaded["error"])
		return Vector2i(1, 1)
	var golden: Dictionary = _read(entry["golden"])
	var by_id := {}
	for s in loaded["supplied"]:
		by_id[s["id"]] = s
	for c in golden["cases"]:
		var rooms: Array = []
		for p in c["placements"]:
			rooms.append(ZorgEngine.make_room(by_id[p["id"]], int(p["x"]), int(p["y"]), int(c["orientation"])))
		var report := ZorgEngine.validate_layout(loaded["supplied"], rooms)
		var problems: Array = []
		if report["ok"] != c["validation"]["ok"] or not _eq(report["codes"], c["validation"]["codes"]):
			problems.append("validation %s != %s" % [report["codes"], c["validation"]["codes"]])
		if report["ok"] and c.has("turns"):
			var state := ZorgEngine.create_run(loaded, rooms)
			var run := ZorgEngine.run_turns(state, c.get("casts", []))
			var turns: Array = run["turns"]
			if c.has("casts"):
				if not _eq(run["castLog"], c["castLog"]):
					problems.append("cast log %s != %s" % [JSON.stringify(run["castLog"]), JSON.stringify(c["castLog"])])
				if not _eq(run["castWindow"], c["castWindow"]):
					problems.append("cast window %s != %s" % [run["castWindow"], c["castWindow"]])
			if turns.size() != c["turns"].size():
				problems.append("turn count %d != %d" % [turns.size(), c["turns"].size()])
			for i in mini(turns.size(), c["turns"].size()):
				if not _eq(turns[i], c["turns"][i]):
					problems.append("turn %d: %s != %s" % [i, JSON.stringify(turns[i]), JSON.stringify(c["turns"][i])])
					break
			if state["outcome"] != c["runOutcome"]:
				problems.append("run outcome %s != %s" % [state["outcome"], c["runOutcome"]])
			var sc := ZorgEngine.score(loaded, state)
			if not _eq(sc, c["score"]):
				problems.append("score %s != %s" % [JSON.stringify(sc), JSON.stringify(c["score"])])
		if problems.is_empty():
			print("PASS ", entry["id"], " ", c["name"])
		else:
			failures += 1
			printerr("FAIL ", entry["id"], " ", c["name"], ": ", "; ".join(problems))
	return Vector2i(failures, golden["cases"].size())

func _read(path: String) -> Dictionary:
	var text := FileAccess.get_file_as_string(path)
	var data = JSON.parse_string(text)
	if typeof(data) != TYPE_DICTIONARY:
		printerr("cannot parse ", path)
		quit(1)
		return {}
	return data

## Deep equality; numbers compare by value (JSON gives floats, the engine ints).
func _eq(a, b) -> bool:
	var na := typeof(a) == TYPE_INT or typeof(a) == TYPE_FLOAT
	var nb := typeof(b) == TYPE_INT or typeof(b) == TYPE_FLOAT
	if na or nb:
		return na and nb and float(a) == float(b)
	if typeof(a) == TYPE_ARRAY and typeof(b) == TYPE_ARRAY:
		if a.size() != b.size():
			return false
		for i in a.size():
			if not _eq(a[i], b[i]):
				return false
		return true
	if typeof(a) == TYPE_DICTIONARY and typeof(b) == TYPE_DICTIONARY:
		if a.size() != b.size():
			return false
		for k in a.keys():
			if not b.has(k) or not _eq(a[k], b[k]):
				return false
		return true
	if (typeof(a) == TYPE_STRING or typeof(a) == TYPE_STRING_NAME) and (typeof(b) == TYPE_STRING or typeof(b) == TYPE_STRING_NAME):
		return str(a) == str(b)
	return typeof(a) == typeof(b) and a == b
