// Package authoring defines game-owned scene/level records. The host supplies
// its trusted registry; manifests never register executable behavior themselves.
package authoring

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"regexp"

	takeon "github.com/Signal-K/takeon-go"
)

const Version = 1

var id = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$`)

type ValueSpec struct {
	Kind    string   `json:"kind"`
	Min     float64  `json:"min"`
	Max     float64  `json:"max"`
	Choices []string `json:"choices"`
}
type ParamSpec map[string]ValueSpec
type Template struct {
	Params         ParamSpec `json:"params"`
	Cameras        []string  `json:"cameras"`
	Styles         []string  `json:"styles"`
	AllowedActions []string  `json:"allowedActions"`
	AllowedObjects []string  `json:"allowedObjects"`
	View           string    `json:"view"`
}
type Registry struct {
	GameID          string                              `json:"gameId"`
	Version         string                              `json:"version"`
	ModuleRevision  string                              `json:"moduleRevision"`
	Templates       map[string]Template                 `json:"templates"`
	Objects         map[string]ParamSpec                `json:"objects"`
	Actions         map[string]ParamSpec                `json:"actions"`
	ScienceDatasets map[string]takeon.ScienceProvenance `json:"scienceDatasets"`
}
type Params map[string]json.RawMessage
type Position struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

func (p *Position) UnmarshalJSON(data []byte) error {
	var v struct {
		X *float64 `json:"x"`
		Y *float64 `json:"y"`
		Z *float64 `json:"z"`
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(&v); err != nil {
		return err
	}
	if v.X == nil || v.Y == nil || v.Z == nil {
		return fmt.Errorf("authoring: object position coordinates required")
	}
	*p = Position{*v.X, *v.Y, *v.Z}
	return nil
}

type Object struct {
	ID         string   `json:"id"`
	Template   string   `json:"template"`
	Position   Position `json:"position"`
	Parameters Params   `json:"parameters"`
}
type Scene struct {
	ID         string   `json:"id"`
	Template   string   `json:"template"`
	SiteID     string   `json:"siteId"`
	Camera     string   `json:"camera"`
	Style      string   `json:"style"`
	Parameters Params   `json:"parameters"`
	Objects    []Object `json:"objects"`
}
type Action struct {
	Operation  string `json:"operation"`
	Parameters Params `json:"parameters"`
}
type Level struct {
	ID      string   `json:"id"`
	SceneID string   `json:"sceneId"`
	Actions []Action `json:"actions"`
}
type Site struct {
	BodyID string            `json:"bodyId"`
	Site   takeon.SharedSite `json:"site"`
}
type Manifest struct {
	SchemaVersion   int                  `json:"schemaVersion"`
	GameID          string               `json:"gameId"`
	ModuleRevision  string               `json:"moduleRevision"`
	RegistryVersion string               `json:"registryVersion"`
	System          takeon.SystemRequest `json:"system"`
	Sites           []Site               `json:"sites"`
	Scenes          []Scene              `json:"scenes"`
	Levels          []Level              `json:"levels"`
}

func Decode[T any](data []byte) (T, error) {
	var result T
	if len(data) > 4<<20 {
		return result, fmt.Errorf("authoring: document too large")
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(&result); err != nil {
		return result, err
	}
	var extra any
	if err := d.Decode(&extra); err != io.EOF {
		return result, fmt.Errorf("authoring: expected one JSON document")
	}
	return result, nil
}
func contains(a []string, v string) bool {
	for _, s := range a {
		if s == v {
			return true
		}
	}
	return false
}
func paramsValid(p Params, spec ParamSpec, objects map[string]string, datasets map[string]takeon.ScienceProvenance) error {
	if p == nil || len(p) != len(spec) {
		return fmt.Errorf("parameters must match registered fields exactly")
	}
	for k, v := range spec {
		raw, ok := p[k]
		if !ok || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
			return fmt.Errorf("missing parameter %s", k)
		}
		switch v.Kind {
		case "integer", "number":
			var n float64
			if json.Unmarshal(raw, &n) != nil || math.IsInf(n, 0) || math.IsNaN(n) || n < v.Min || n > v.Max || (v.Kind == "integer" && math.Trunc(n) != n) {
				return fmt.Errorf("invalid numeric parameter %s", k)
			}
		case "boolean":
			var b bool
			if json.Unmarshal(raw, &b) != nil || len(v.Choices) > 0 && !contains(v.Choices, fmt.Sprint(b)) {
				return fmt.Errorf("invalid boolean parameter %s", k)
			}
		case "enum", "object", "dataset":
			var name string
			if json.Unmarshal(raw, &name) != nil {
				return fmt.Errorf("invalid reference %s", k)
			}
			if v.Kind == "enum" && !contains(v.Choices, name) || v.Kind == "object" && (objects[name] == "" || len(v.Choices) > 0 && !contains(v.Choices, objects[name])) {
				return fmt.Errorf("unregistered value %s", k)
			}
			if v.Kind == "dataset" {
				d, ok := datasets[name]
				if !ok || d.Provider == "" || d.DatasetID == "" || d.SubjectID == "" || d.Revision == "" || d.Attribution == "" || d.License == "" || (d.DataKind != "observed" && d.DataKind != "synthetic-training") {
					return fmt.Errorf("unverified dataset %s", k)
				}
			}
		default:
			return fmt.Errorf("invalid registered parameter kind %s", v.Kind)
		}
	}
	return nil
}
func Validate(m Manifest, r Registry) error {
	if m.SchemaVersion != Version || m.GameID != r.GameID || m.ModuleRevision != r.ModuleRevision || m.RegistryVersion != r.Version {
		return fmt.Errorf("authoring: schema, module or registry pin mismatch")
	}
	system, err := takeon.GenerateSystemManifest(m.System)
	if err != nil {
		return err
	}
	bodies := map[string]takeon.SystemBody{}
	for _, b := range system.Bodies {
		bodies[b.ID] = b
	}
	if len(m.Sites) > 256 || len(m.Scenes) > 256 || len(m.Levels) > 1024 || len(m.Sites) == 0 || len(m.Scenes) == 0 || len(m.Levels) == 0 {
		return fmt.Errorf("authoring: manifest size invalid")
	}
	sites := map[string]Site{}
	for _, s := range m.Sites {
		b, ok := bodies[s.BodyID]
		if !ok || b.TemplateID != s.Site.BodyID || s.Site.UniverseID != m.System.UniverseID || s.Site.LoreRevision != m.System.LoreRevision || s.Site.Seed != b.Seed || sites[s.Site.SiteID].Site.SiteID != "" {
			return fmt.Errorf("authoring: inconsistent site %s", s.Site.SiteID)
		}
		if err := s.Site.Validate(); err != nil {
			return err
		}
		sites[s.Site.SiteID] = s
	}
	sceneObjects := map[string]map[string]string{}
	sceneTemplates := map[string]Template{}
	for _, s := range m.Scenes {
		t, ok := r.Templates[s.Template]
		site, siteOK := sites[s.SiteID]
		if !ok || !siteOK || !id.MatchString(s.ID) || sceneObjects[s.ID] != nil || !contains(t.Cameras, s.Camera) || !contains(t.Styles, s.Style) || t.View == "surface" && !bodies[site.BodyID].Landable || len(s.Objects) > 256 {
			return fmt.Errorf("authoring: invalid scene %s", s.ID)
		}
		objects := map[string]string{}
		for _, o := range s.Objects {
			_, ok := r.Objects[o.Template]
			if !ok || !contains(t.AllowedObjects, o.Template) || !id.MatchString(o.ID) || objects[o.ID] != "" {
				return fmt.Errorf("authoring: invalid object %s", o.ID)
			}
			for _, p := range []float64{o.Position.X, o.Position.Y, o.Position.Z} {
				if math.IsNaN(p) || math.IsInf(p, 0) || math.Abs(p) > 100000 {
					return fmt.Errorf("authoring: invalid object position")
				}
			}
			objects[o.ID] = o.Template
		}
		if err := paramsValid(s.Parameters, t.Params, objects, r.ScienceDatasets); err != nil {
			return fmt.Errorf("scene %s: %w", s.ID, err)
		}
		for _, o := range s.Objects {
			if err := paramsValid(o.Parameters, r.Objects[o.Template], objects, r.ScienceDatasets); err != nil {
				return fmt.Errorf("object %s: %w", o.ID, err)
			}
		}
		sceneObjects[s.ID] = objects
		sceneTemplates[s.ID] = t
	}
	levels := map[string]bool{}
	for _, l := range m.Levels {
		objects, ok := sceneObjects[l.SceneID]
		if !ok || !id.MatchString(l.ID) || levels[l.ID] || len(l.Actions) == 0 || len(l.Actions) > 64 {
			return fmt.Errorf("authoring: invalid level %s", l.ID)
		}
		levels[l.ID] = true
		for _, a := range l.Actions {
			spec, ok := r.Actions[a.Operation]
			if !ok || !contains(sceneTemplates[l.SceneID].AllowedActions, a.Operation) {
				return fmt.Errorf("authoring: operation not registered for scene: %s", a.Operation)
			}
			if err := paramsValid(a.Parameters, spec, objects, r.ScienceDatasets); err != nil {
				return fmt.Errorf("operation %s: %w", a.Operation, err)
			}
		}
	}
	return nil
}
func Digest(m Manifest) (string, error) {
	b, err := json.Marshal(m)
	if err != nil {
		return "", err
	}
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:]), nil
}

// Proposal is an inert, reviewable diff. It cannot delete or rename existing
// content or alter registry, module, system, sites or existing scene bindings.
// The trusted host previews Candidate then commits it only with user approval.
type Proposal struct {
	SchemaVersion int     `json:"schemaVersion"`
	BaseDigest    string  `json:"baseDigest"`
	AddScenes     []Scene `json:"addScenes"`
	AddLevels     []Level `json:"addLevels"`
	ReplaceLevels []Level `json:"replaceLevels"`
}

func Candidate(base Manifest, p Proposal, r Registry) (Manifest, error) {
	if err := Validate(base, r); err != nil {
		return Manifest{}, err
	}
	hash, _ := Digest(base)
	if p.SchemaVersion != Version || p.BaseDigest != hash || len(p.AddScenes)+len(p.AddLevels)+len(p.ReplaceLevels) == 0 || len(p.AddScenes)+len(p.AddLevels)+len(p.ReplaceLevels) > 64 {
		return Manifest{}, fmt.Errorf("authoring: stale or invalid proposal")
	}
	data, _ := json.Marshal(base)
	next, err := Decode[Manifest](data)
	if err != nil {
		return Manifest{}, err
	}
	next.Scenes = append(next.Scenes, p.AddScenes...)
	next.Levels = append(next.Levels, p.AddLevels...)
	replaced := map[string]bool{}
	for _, repl := range p.ReplaceLevels {
		found := false
		for i, old := range base.Levels {
			if old.ID == repl.ID && old.SceneID == repl.SceneID && !replaced[repl.ID] {
				next.Levels[i] = repl
				found = true
				replaced[repl.ID] = true
				break
			}
		}
		if !found {
			return Manifest{}, fmt.Errorf("authoring: replacement must preserve existing level and scene ID")
		}
	}
	if err := Validate(next, r); err != nil {
		return Manifest{}, err
	}
	return next, nil
}

// ValidateComponentTemplate validates a reusable object definition without
// allowing unresolved object references. The host owns executable factories.
func ValidateComponentTemplate(r Registry, template string, p Params) error {
	spec, ok := r.Objects[template]
	if !ok {
		return fmt.Errorf("authoring: unregistered component template %s", template)
	}
	return paramsValid(p, spec, map[string]string{}, r.ScienceDatasets)
}
