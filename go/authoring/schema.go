package authoring

import "sort"

// ProposalSchema returns a strict structured-output shape. It exposes only the
// trusted registry's keys, never implementations, credential fields or answer
// keys. Cross-reference and range checks remain in Candidate/Validate.
func ProposalSchema(base Manifest, r Registry) map[string]any {
	str := map[string]any{"type": "string"}
	num := map[string]any{"type": "number"}
	obj := func(p map[string]any) map[string]any {
		keys := make([]string, 0, len(p))
		for k := range p {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		return map[string]any{"type": "object", "properties": p, "required": keys, "additionalProperties": false}
	}
	array := func(item any) map[string]any { return map[string]any{"type": "array", "items": item} }
	enum := func(values []string) map[string]any { return map[string]any{"type": "string", "enum": values} }
	union := func(items []any) any {
		if len(items) == 0 {
			return map[string]any{"type": "null"}
		}
		if len(items) == 1 {
			return items[0]
		}
		return map[string]any{"anyOf": items}
	}
	keysOf := func(m map[string]ParamSpec) []string {
		keys := make([]string, 0, len(m))
		for k := range m {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		return keys
	}
	param := func(spec ParamSpec) any {
		p := map[string]any{}
		for k, v := range spec {
			switch v.Kind {
			case "enum":
				p[k] = enum(v.Choices)
			case "dataset":
				keys := make([]string, 0, len(r.ScienceDatasets))
				for key := range r.ScienceDatasets {
					keys = append(keys, key)
				}
				sort.Strings(keys)
				p[k] = enum(keys)
			case "boolean":
				if len(v.Choices) > 0 {
					vals := []bool{}
					for _, v := range v.Choices {
						vals = append(vals, v == "true")
					}
					p[k] = map[string]any{"type": "boolean", "enum": vals}
				} else {
					p[k] = map[string]any{"type": "boolean"}
				}
			case "object":
				p[k] = str
			default:
				p[k] = map[string]any{"type": v.Kind}
			}
		}
		return obj(p)
	}
	sceneNames := make([]string, 0, len(r.Templates))
	for k := range r.Templates {
		sceneNames = append(sceneNames, k)
	}
	sort.Strings(sceneNames)
	siteIDs := make([]string, 0, len(base.Sites))
	for _, s := range base.Sites {
		siteIDs = append(siteIDs, s.Site.SiteID)
	}
	scenes := []any{}
	for _, name := range sceneNames {
		t := r.Templates[name]
		objects := []any{}
		for _, name := range t.AllowedObjects {
			objects = append(objects, obj(map[string]any{"id": str, "template": enum([]string{name}), "position": obj(map[string]any{"x": num, "y": num, "z": num}), "parameters": param(r.Objects[name])}))
		}
		scenes = append(scenes, obj(map[string]any{"id": str, "template": enum([]string{name}), "siteId": enum(siteIDs), "camera": enum(t.Cameras), "style": enum(t.Styles), "parameters": param(t.Params), "objects": array(union(objects))}))
	}
	actions := []any{}
	for _, name := range keysOf(r.Actions) {
		actions = append(actions, obj(map[string]any{"operation": enum([]string{name}), "parameters": param(r.Actions[name])}))
	}
	level := obj(map[string]any{"id": str, "sceneId": str, "actions": array(union(actions))})
	existing := []any{}
	for _, l := range base.Levels {
		existing = append(existing, obj(map[string]any{"id": enum([]string{l.ID}), "sceneId": enum([]string{l.SceneID}), "actions": array(union(actions))}))
	}
	hash, _ := Digest(base)
	return obj(map[string]any{"schemaVersion": map[string]any{"type": "integer", "enum": []int{Version}}, "baseDigest": enum([]string{hash}), "addScenes": array(union(scenes)), "addLevels": array(level), "replaceLevels": array(union(existing))})
}
