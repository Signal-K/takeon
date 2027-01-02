class_name TakeOnSharedWorld
extends RefCounted
## Renderer-independent import. The host owns mesh, collision, input, scenes.
## This radius is stylized, not physical elevation; use the source provenance.

static func read_manifest(path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return {}
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if not parsed is Dictionary:
		return {}
	var manifest: Dictionary = parsed
	if manifest.get("version") != 1 or manifest.get("dataKind") != "stylized-game-field":
		return {}
	if not manifest.get("site") is Dictionary or not manifest.get("patch") is Dictionary or not manifest.get("profile") is Dictionary:
		return {}
	var site: Dictionary = manifest.get("site", {})
	var patch: Dictionary = manifest.get("patch", {})
	var profile: Dictionary = manifest.get("profile", {})
	if site.get("version") != 1 or site.get("siteId", "") == "" or site.get("universeId", "") == "" or site.get("loreRevision", "") == "" or site.get("styleVersion") != 1:
		return {}
	if site.get("bodyId") != patch.get("bodyId") or site.get("bodyId") != profile.get("id") or site.get("seed") != patch.get("seed") or site.get("styleVersion") != patch.get("styleVersion") or site.get("latitude") != patch.get("latitude") or site.get("longitude") != patch.get("longitude"):
		return {}
	if manifest.get("view") not in ["surface", "orbit"] or (manifest.get("view") == "surface" and profile.get("landable") != true):
		return {}
	if not patch.get("width") is float or not patch.get("height") is float or not patch.get("patch") is Array:
		return {}
	var w := int(patch.get("width", 0))
	var h := int(patch.get("height", 0))
	var cells: Array = patch.get("patch", [])
	if w < 1 or h < 1 or w > 255 or h > 255 or w % 2 != 1 or h % 2 != 1 or cells.size() != w * h:
		return {}
	for cell in cells:
		if not cell is Dictionary or not cell.get("radius") is float or not is_finite(cell.radius) or cell.radius <= 0 or not cell.get("biome") is String or not cell.get("observedElevation") is bool:
			return {}
	return manifest
