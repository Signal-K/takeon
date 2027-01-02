package authoring_test

import (
	"encoding/json"
	takeon "github.com/Signal-K/takeon-go"
	a "github.com/Signal-K/takeon-go/authoring"
	"github.com/Signal-K/takeon-go/authoring/example"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func fixture(t *testing.T, name string) (a.Manifest, a.Registry) {
	t.Helper()
	b, e := os.ReadFile(filepath.Join("..", "..", "examples", "game-owned", name+".json"))
	if e != nil {
		t.Fatal(e)
	}
	m, e := a.Decode[a.Manifest](b)
	if e != nil {
		t.Fatal(e)
	}
	r, e := example.Registry(name)
	if e != nil {
		t.Fatal(e)
	}
	if e = a.Validate(m, r); e != nil {
		t.Fatal(e)
	}
	return m, r
}
func TestGameOwnedFixtures(t *testing.T) {
	l, _ := fixture(t, "landnam")
	h, _ := fixture(t, "hm")
	m, _ := fixture(t, "minii")
	if l.Sites[0] != h.Sites[0] || l.Scenes[0].Camera == h.Scenes[0].Camera || l.Scenes[0].Style == h.Scenes[0].Style || m.Scenes[0].Style == h.Scenes[0].Style {
		t.Fatal("same site should retain identity, different art/camera")
	}
}
func TestProposalsAndRejections(t *testing.T) {
	m, r := fixture(t, "landnam")
	hash, _ := a.Digest(m)
	l := m.Levels[0]
	b, _ := json.Marshal(l)
	modified, _ := a.Decode[a.Level](b)
	modified.Actions[0].Parameters["quota"] = json.RawMessage("3")
	p := a.Proposal{SchemaVersion: 1, BaseDigest: hash, ReplaceLevels: []a.Level{modified}}
	n, e := a.Candidate(m, p, r)
	if e != nil || string(n.Levels[0].Actions[0].Parameters["quota"]) != "3" || string(m.Levels[0].Actions[0].Parameters["quota"]) != "2" {
		t.Fatal("proposal invalid or mutated base", e)
	}
	for _, bad := range []string{"999", "-1", "0.5", "null"} {
		p.ReplaceLevels[0].Actions[0].Parameters["quota"] = json.RawMessage(bad)
		if _, e = a.Candidate(m, p, r); e == nil {
			t.Fatal("accepted out-of-range quota", bad)
		}
	}
	p.ReplaceLevels[0].Actions[0].Parameters["quota"] = json.RawMessage("3")
	p.ReplaceLevels[0].Actions[0].Parameters["target"] = json.RawMessage(`"ridge-rock"`)
	if _, e = a.Candidate(m, p, r); e == nil {
		t.Fatal("accepted incorrect object type")
	}
	p.ReplaceLevels[0].Actions[0].Parameters["target"] = json.RawMessage(`"iron-1"`)
	p.ReplaceLevels[0].Actions[0].Operation = "shell"
	if _, e = a.Candidate(m, p, r); e == nil {
		t.Fatal("accepted forbidden operation")
	}
	p.ReplaceLevels[0].Actions[0].Operation = "collect-ore"
	p.BaseDigest = "stale"
	if _, e = a.Candidate(m, p, r); e == nil {
		t.Fatal("stale diff accepted")
	}
	p.BaseDigest = hash
	p.ReplaceLevels[0].ID = "renamed"
	if _, e = a.Candidate(m, p, r); e == nil {
		t.Fatal("renamed existing level")
	}
	raw, _ := json.Marshal(p)
	raw = []byte(strings.Replace(string(raw), `"schemaVersion":1`, `"schemaVersion":1,"exec":"bad"`, 1))
	if _, e = a.Decode[a.Proposal](raw); e == nil {
		t.Fatal("unknown executable field accepted")
	}
}
func TestMiniiDatasetCannotBeInvented(t *testing.T) {
	m, r := fixture(t, "minii")
	m.Levels[0].Actions[0].Parameters["dataset"] = json.RawMessage(`"fake-discovery"`)
	if a.Validate(m, r) == nil {
		t.Fatal("invented science dataset accepted")
	}
	schema, _ := json.Marshal(a.ProposalSchema(m, r))
	if !strings.Contains(string(schema), "training-lightcurve-v1") || strings.Contains(string(schema), "goldAnswer") || strings.Contains(string(schema), "fake-discovery") {
		t.Fatal("bad structured output schema")
	}
}
func TestWorldGenerationGolden(t *testing.T) {
	for _, name := range []string{"solar", "fictional"} {
		root := filepath.Join("..", "..", "examples", "game-owned", name+"-system-")
		req, _ := os.ReadFile(root + "request.json")
		q, e := a.Decode[takeon.SystemRequest](req)
		if e != nil {
			t.Fatal(e)
		}
		got, e := takeon.GenerateSystemManifest(q)
		if e != nil {
			t.Fatal(e)
		}
		raw, _ := os.ReadFile(root + "golden.json")
		want, e := a.Decode[takeon.SystemManifest](raw)
		if e != nil || !reflect.DeepEqual(got, want) {
			t.Fatal("system golden mismatch", name, e)
		}
		seen := map[string]bool{}
		for _, b := range got.Bodies {
			if seen[b.ID] || b.ParentID != "" && !seen[b.ParentID] {
				t.Fatal("unstable hierarchy", b.ID)
			}
			seen[b.ID] = true
		}
		if name == "fictional" && got.DataKind != "fictional-seeded" {
			t.Fatal("fictional contamination")
		}
	}
}
