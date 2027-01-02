// Package example supplies review fixtures only. Real game repos own their
// trusted registries, asset keys, scenes, and runtime implementations.
package example

import (
	"fmt"
	takeon "github.com/Signal-K/takeon-go"
	a "github.com/Signal-K/takeon-go/authoring"
)

const ModuleRevision = "takeon-authoring/v1-review"

func number(min, max float64) a.ValueSpec  { return a.ValueSpec{Kind: "number", Min: min, Max: max} }
func integer(min, max float64) a.ValueSpec { return a.ValueSpec{Kind: "integer", Min: min, Max: max} }
func enum(v ...string) a.ValueSpec         { return a.ValueSpec{Kind: "enum", Choices: v} }
func Registry(game string) (a.Registry, error) {
	r := a.Registry{GameID: game, Version: "1", ModuleRevision: ModuleRevision}
	switch game {
	case "landnam":
		r.Templates = map[string]a.Template{"mining-field": {Params: a.ParamSpec{"terrain": enum("regolith", "crater", "ridge"), "rocket": enum("starter", "surveyor"), "speed": number(1, 30)}, Cameras: []string{"arcade-side"}, Styles: []string{"landnam-painted"}, View: "surface", AllowedActions: []string{"collect-ore", "meteor-hazard", "return-haul"}, AllowedObjects: []string{"ore", "rock"}}}
		r.Objects = map[string]a.ParamSpec{"ore": {"material": enum("iron", "silica", "copper"), "quantity": integer(1, 20)}, "rock": {"size": number(.1, 10)}}
		r.Actions = map[string]a.ParamSpec{"collect-ore": {"target": a.ValueSpec{Kind: "object", Choices: []string{"ore"}}, "quota": integer(1, 20), "laserChargeSeconds": number(.1, 4)}, "meteor-hazard": {"ratePerMinute": integer(0, 12)}, "return-haul": {}}
	case "hm":
		r.Templates = map[string]a.Template{"rover-course": {Params: a.ParamSpec{"distanceM": number(20, 500), "gravity": number(.01, 4)}, Cameras: []string{"rover-follow"}, Styles: []string{"hm-diorama"}, View: "surface", AllowedActions: []string{"drive-to", "plant-flag"}, AllowedObjects: []string{"route-marker", "flag-zone"}}}
		r.Objects = map[string]a.ParamSpec{"route-marker": {}, "flag-zone": {"radiusM": number(.5, 10)}}
		r.Actions = map[string]a.ParamSpec{"drive-to": {"target": a.ValueSpec{Kind: "object", Choices: []string{"route-marker"}}}, "plant-flag": {"target": a.ValueSpec{Kind: "object", Choices: []string{"flag-zone"}}, "payloadRequired": a.ValueSpec{Kind: "boolean", Choices: []string{"true"}}}}
	case "minii":
		r.Templates = map[string]a.Template{"observatory": {Params: a.ParamSpec{"instrument": enum("lightcurve", "asteroid-tracker")}, Cameras: []string{"instrument-j"}, Styles: []string{"minii-observatory"}, View: "orbit", AllowedActions: []string{"inspect-evidence"}, AllowedObjects: []string{"readout"}}}
		r.Objects = map[string]a.ParamSpec{"readout": {}}
		r.Actions = map[string]a.ParamSpec{"inspect-evidence": {"dataset": a.ValueSpec{Kind: "dataset"}, "readout": a.ValueSpec{Kind: "object", Choices: []string{"readout"}}}}
		// Synthetic training fixture is intentionally not a live observation or an answer key.
		r.ScienceDatasets = map[string]takeon.ScienceProvenance{"training-lightcurve-v1": {Provider: "TakeOn fixture", DatasetID: "synthetic-demo", SubjectID: "demo-lightcurve", Revision: "1", Attribution: "TakeOn test data", License: "CC0", DataKind: "synthetic-training"}}
	default:
		return a.Registry{}, fmt.Errorf("unknown game fixture %s", game)
	}
	return r, nil
}
