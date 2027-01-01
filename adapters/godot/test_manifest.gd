extends SceneTree
const Adapter = preload("res://shared_world.gd")

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2:
		quit(1)
		return
	var world := Adapter.read_manifest(args[0])
	var invalid := Adapter.read_manifest(args[1])
	if world.is_empty() or not invalid.is_empty():
		printerr("shared manifest import/rejection failed")
		quit(1)
		return
	if world.site.siteId != "moon:demo" or world.patch.patch.size() != 9 or world.patch.center.observedElevation != true:
		printerr("world identity or provenance lost")
		quit(1)
		return
	print("Godot shared manifest import: site, 9 cells, observed elevation flag, invalid version rejected")
	quit()
