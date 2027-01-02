class_name ZorgHelpPanel
extends Control
## Help panel, layer 1 (proposed FR-48): four tabs over the engine's help
## answers - Next pick, Full solution, So far (run log) and Compare with
## the solution. Shows text only; every line and its rule IDs come from
## ZorgHelpPanelEngine, the checked port of the TS engine (NFR-1).

signal closed

const TABS := [
	["next", "Next pick"],
	["solution", "Full solution"],
	["log", "So far"],
	["compare", "Compare"],
]

var scroll: ScrollContainer
var body: VBoxContainer
var title: Label
var tab_buttons := {}
var close_button: Button
var panel_box: PanelContainer
var current := "next"
var data := {}
var level_caption := ""

func _init() -> void:
	name = "HelpPanel"
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false

	var dim := ColorRect.new()
	dim.color = Color(0, 0, 0, 0.55)
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.offset_left = -64
	dim.offset_top = -64
	dim.offset_right = 64
	dim.offset_bottom = 64
	dim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(dim)

	var center := CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(center)
	panel_box = PanelContainer.new()
	center.add_child(panel_box)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 8)
	panel_box.add_child(box)

	title = Label.new()
	title.name = "Title"
	title.add_theme_font_size_override("font_size", 22)
	title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title.autowrap_mode = TextServer.AUTOWRAP_WORD
	title.text = "Level help"
	box.add_child(title)

	var tabs := HFlowContainer.new()
	tabs.name = "Tabs"
	tabs.add_theme_constant_override("h_separation", 6)
	tabs.add_theme_constant_override("v_separation", 6)
	box.add_child(tabs)
	for t in TABS:
		var b := Button.new()
		b.name = "Tab_" + String(t[0])
		b.text = t[1]
		b.toggle_mode = true
		b.custom_minimum_size = Vector2(96, ZorgHud.TARGET)
		var key := String(t[0])
		b.pressed.connect(func() -> void: show_tab(key))
		tabs.add_child(b)
		tab_buttons[key] = b

	scroll = ScrollContainer.new()
	scroll.name = "Scroll"
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	box.add_child(scroll)
	body = VBoxContainer.new()
	body.name = "Body"
	body.add_theme_constant_override("separation", 8)
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(body)

	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_END
	box.add_child(row)
	close_button = Button.new()
	close_button.name = "Close"
	close_button.text = "Close"
	close_button.custom_minimum_size = Vector2(120, ZorgHud.TARGET)
	close_button.pressed.connect(close_panel)
	row.add_child(close_button)

## `area` is the HUD root size in UI units, inside the safe area.
func open(area: Vector2, panel: Dictionary, caption: String, tab := "") -> void:
	data = panel
	level_caption = caption
	var w := minf(680.0, area.x - 40.0)
	scroll.custom_minimum_size = Vector2(w, maxf(120.0, area.y - 250.0))
	scroll.custom_minimum_size.y = minf(scroll.custom_minimum_size.y, 520.0)
	title.custom_minimum_size.x = w
	show_tab(tab if tab != "" else "next")
	visible = true

func show_tab(key: String) -> void:
	current = key
	for k in tab_buttons:
		(tab_buttons[k] as Button).set_pressed_no_signal(k == key)
	var heading := ""
	for t in TABS:
		if t[0] == key:
			heading = t[1]
	title.text = "Level help: %s%s" % [heading, "" if level_caption == "" else "  ·  " + level_caption]
	for c in body.get_children():
		body.remove_child(c)
		c.queue_free()
	var section: Dictionary
	match key:
		"next": section = data.get("nextPick", {})
		"solution": section = data.get("solution", {})
		"log": section = data.get("runLog", {})
		_: section = data.get("compare", {})
	var width: float = scroll.custom_minimum_size.x - 24.0
	for l in section.get("lines", []):
		var text := Label.new()
		text.text = String(l["text"])
		text.autowrap_mode = TextServer.AUTOWRAP_WORD
		text.custom_minimum_size.x = width
		text.mouse_filter = Control.MOUSE_FILTER_IGNORE
		body.add_child(text)
		var rules: Array = l.get("rules", [])
		if not rules.is_empty():
			var r := Label.new()
			r.text = "Rules: " + " ".join(rules)
			r.add_theme_font_size_override("font_size", 14)
			r.add_theme_color_override("font_color", Color(1.0, 0.92, 0.45))
			r.autowrap_mode = TextServer.AUTOWRAP_WORD
			r.custom_minimum_size.x = width
			r.mouse_filter = Control.MOUSE_FILTER_IGNORE
			body.add_child(r)
	scroll.scroll_vertical = 0

## Lines shown now, for the smoke test.
func shown_lines() -> Array:
	var out: Array = []
	for c in body.get_children():
		if c is Label:
			out.append((c as Label).text)
	return out

func close_panel() -> void:
	if not visible:
		return
	visible = false
	closed.emit()
