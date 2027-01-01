package takeon

import (
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"
)

func sampleSharedSite() SharedSite {
	return SharedSite{Version: 1, UniverseID: "star-sailors", SiteID: "moon:demo", BodyID: "moon", LoreRevision: "preview-1", StyleVersion: 1, Seed: 1969, Latitude: 0, Longitude: 179}
}
func TestSharedWorldContract(t *testing.T) {
	q := SharedWorldRequest{Site: sampleSharedSite(), StepDegrees: 1, Width: 3, Height: 3, View: "surface"}
	a, err := GenerateSharedWorld(q)
	if err != nil {
		t.Fatal(err)
	}
	q.View = "orbit"
	b, err := GenerateSharedWorld(q)
	if err != nil {
		t.Fatal(err)
	}
	if a.Site != b.Site || !reflect.DeepEqual(a.Patch, b.Patch) || a.DataKind != "stylized-game-field" || len(a.Patch.Patch) != 9 {
		t.Fatal("world continuity lost")
	}
	if !a.Patch.Center.Observed {
		t.Fatal("measured elevation flag lost")
	}
	q.Site.BodyID = "jupiter"
	q.Site.SiteID = "jupiter:demo"
	if _, err = GenerateSharedWorld(q); err != nil {
		t.Fatal(err)
	}
	q.View = "surface"
	if _, err = GenerateSharedWorld(q); err == nil {
		t.Fatal("gas giant landable")
	}
	q.Site = sampleSharedSite()
	q.Site.StyleVersion = 999
	if _, err = GenerateSharedWorld(q); err == nil {
		t.Fatal("unknown version accepted")
	}
	q.Site = sampleSharedSite()
	q.Site.Longitude = 180
	if _, err = GenerateSharedWorld(q); err == nil {
		t.Fatal("noncanonical longitude accepted")
	}
}
func TestSciencePublicShape(t *testing.T) {
	c := ScienceChallenge{1, "challenge-1", "minii", "moon:demo", "position", true, ScienceProvenance{"fixture", "dataset", "subject", "v1", "Author", "CC0", "synthetic-training"}, []ScienceAsset{{"frame-1", "image/png", strings.Repeat("0", 64)}}}
	s := ScienceSubmission{1, "challenge-1", "retry-1", "feature", []ScienceMark{{"frame-1", 0.5, 0.9}}}
	if err := ValidateSubmission(c, s); err != nil {
		t.Fatal(err)
	}
	s.Marks[0].X = math.NaN()
	if ValidateSubmission(c, s) == nil {
		t.Fatal("invalid normalized mark accepted")
	}
	s.Marks[0].X = .5
	s.Marks[0].AssetID = "other-frame"
	if ValidateSubmission(c, s) == nil {
		t.Fatal("unscoped asset accepted")
	}
	c.Training = false
	if c.Validate() == nil {
		t.Fatal("synthetic data labelled live")
	}
	b, _ := json.Marshal(c)
	for _, k := range []string{"answer", "expected", "correct", "ownerId"} {
		if strings.Contains(string(b), k) {
			t.Fatalf("private %s leaked", k)
		}
	}
}

func TestSharedSiteJSONCoordinatesRequired(t *testing.T) {
	b, _ := json.Marshal(sampleSharedSite())
	for _, field := range []string{`"seed":1969`, `"latitude":0`, `"longitude":179`} {
		bad := strings.Replace(string(b), field, strings.Split(field, ":")[0]+":null", 1)
		var site SharedSite
		if err := json.Unmarshal([]byte(bad), &site); err == nil {
			t.Fatalf("null %s accepted", field)
		}
	}
}
