class_name ZorgHelpDialog
extends Control
## "?" room legend. Wording stays in ZorgHelp. This node only shows it.
## Also holds the FR-47 "Show a solution" button (two taps: confirm first).
## It does not read the rules engine and does not decide an outcome (NFR-1).

signal closed
## FR-47: the player confirmed "Show a solution" (second tap).
signal solution_requested
## Help panel, layer 1 (proposed FR-48): open the level help panel.
signal help_panel_requested

var help_panel_button: Button

var scroll: ScrollContainer
var legend: VBoxContainer
var solution_button: Button
var solution_note: Label

## Full-rect anchors before the node enters the tree. set_anchors_preset()
## inside _ready leaves the overlay at 0×0.
func _init() -> void:
	name = "HelpDialog"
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
	var panel := PanelContainer.new()
	center.add_child(panel)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 10)
	panel.add_child(box)

	var title := Label.new()
	title.add_theme_font_size_override("font_size", 22)
	title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title.text = "Rooms (from the game rules)"
	box.add_child(title)

	scroll = ScrollContainer.new()
	scroll.name = "Scroll"
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	box.add_child(scroll)
	legend = VBoxContainer.new()
	legend.add_theme_constant_override("separation", 8)
	legend.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(legend)
	ZorgHelp.fill(legend, 520)

	# FR-47: Show a solution, with a confirm (it clears the board).
	solution_note = Label.new()
	solution_note.name = "SolutionNote"
	solution_note.add_theme_font_size_override("font_size", 14)
	solution_note.mouse_filter = Control.MOUSE_FILTER_IGNORE
	solution_note.autowrap_mode = TextServer.AUTOWRAP_WORD
	solution_note.visible = false
	solution_note.text = "This clears your board, then builds and plays the engine's stored solution step by step."
	box.add_child(solution_note)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	row.alignment = BoxContainer.ALIGNMENT_END
	box.add_child(row)
	solution_button = Button.new()
	solution_button.name = "ShowSolution"
	solution_button.custom_minimum_size = Vector2(120, ZorgHud.TARGET)
	solution_button.pressed.connect(_on_solution_pressed)
	row.add_child(solution_button)
	help_panel_button = Button.new()
	help_panel_button.name = "LevelHelp"
	help_panel_button.text = "Level help"
	help_panel_button.custom_minimum_size = Vector2(120, ZorgHud.TARGET)
	help_panel_button.pressed.connect(func() -> void:
		close_dialog()
		help_panel_requested.emit())
	row.add_child(help_panel_button)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	var close := Button.new()
	close.text = "Close"
	close.custom_minimum_size = Vector2(64, ZorgHud.TARGET)
	close.custom_minimum_size.x = 120
	close.size_flags_horizontal = Control.SIZE_SHRINK_END
	close.pressed.connect(close_dialog)
	row.add_child(close)
	_reset_solution_confirm()

func _reset_solution_confirm() -> void:
	solution_button.text = "Show a solution"
	solution_note.visible = false

func _on_solution_pressed() -> void:
	if not solution_note.visible:
		solution_note.visible = true
		solution_button.text = "Clear board and show"
		return
	_reset_solution_confirm()
	close_dialog()
	solution_requested.emit()

## `area` is the HUD root size in UI units, inside the safe area.
func open(area: Vector2) -> void:
	scroll.custom_minimum_size = Vector2(minf(680.0, area.x - 60.0), maxf(140.0, area.y - 210.0))
	ZorgHelp.fill(legend, scroll.custom_minimum_size.x - 160.0)
	solution_note.custom_minimum_size.x = scroll.custom_minimum_size.x
	_reset_solution_confirm()
	visible = true

func close_dialog() -> void:
	if not visible:
		return
	visible = false
	closed.emit()
