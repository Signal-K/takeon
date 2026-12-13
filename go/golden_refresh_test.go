package takeon

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// Re-baseline tool for the scripted-run fixtures.
//
// golden/run.json and golden/run_long.json were recorded from the old TS
// engine. Exact fields (position, cargo, edits, status) still have to match
// that recording exactly. Float fields (time, battery, durability, fuel,
// moveT, cargoUsed) move whenever the cost model changes on purpose — for
// example the per-tile friction pass, where a rock tile now costs more than
// regolith. When that happens, run:
//
//	TAKEON_REFRESH_GOLDEN=1 go test -run TestRefreshGoldens
//
// then read `git diff golden/` before you commit. This is a tool, not a
// check: it never runs in a normal `go test ./...`.
func TestRefreshGoldens(t *testing.T) {
	if os.Getenv("TAKEON_REFRESH_GOLDEN") != "1" {
		t.Skip("set TAKEON_REFRESH_GOLDEN=1 to rewrite the golden float fields")
	}
	refreshScriptedRun(t)
	refreshLongRun(t)
}

func readDocs(t *testing.T, name string) (string, []map[string]any) {
	t.Helper()
	path := filepath.Join("..", "golden", name)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var docs []map[string]any
	if err := json.Unmarshal(raw, &docs); err != nil {
		t.Fatal(err)
	}
	return path, docs
}

func writeDocs(t *testing.T, path string, docs []map[string]any) {
	t.Helper()
	out, err := json.Marshal(docs)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, out, 0o644); err != nil {
		t.Fatal(err)
	}
}

func snapsOf(t *testing.T, doc map[string]any) []any {
	t.Helper()
	snaps, ok := doc["snapshots"].([]any)
	if !ok {
		t.Fatal("snapshot list missing")
	}
	return snaps
}

func patchSnapshot(t *testing.T, snaps []any, si *int, g *Game) {
	t.Helper()
	if *si >= len(snaps) {
		t.Fatalf("more snapshots than the fixture holds (index %d)", *si)
	}
	m := snaps[*si].(map[string]any)
	*si++
	s := g.State()
	m["time"] = s.Time
	m["battery"] = s.Rover.Battery
	m["durability"] = s.Rover.Durability
	m["fuel"] = s.Rover.Fuel
	m["moveT"] = s.Rover.MoveT
	m["cargoUsed"] = s.Rover.CargoUsed
}

func refreshScriptedRun(t *testing.T) {
	path, docs := readDocs(t, "run.json")
	var runs []struct {
		Body   string
		Seed   int64
		Script []goldOrder
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &runs); err != nil {
		t.Fatal(err)
	}
	for i, run := range runs {
		g, err := NewGame(run.Seed, run.Body)
		if err != nil {
			t.Fatal(err)
		}
		snaps := snapsOf(t, docs[i])
		si := 0
		patchSnapshot(t, snaps, &si, g)
		for tk := 0; tk < 100; tk++ {
			for _, o := range run.Script {
				if o.Tick != tk {
					continue
				}
				if o.Op == "move" {
					g.Move(o.Dir)
				} else {
					g.Drill()
				}
			}
			g.Tick()
			if (tk+1)%10 == 0 {
				patchSnapshot(t, snaps, &si, g)
			}
		}
		if si != len(snaps) {
			t.Fatalf("%s: patched %d of %d snapshots", run.Body, si, len(snaps))
		}
	}
	writeDocs(t, path, docs)
}

func refreshLongRun(t *testing.T) {
	path, docs := readDocs(t, "run_long.json")
	var runs []struct {
		Body string
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &runs); err != nil {
		t.Fatal(err)
	}
	for i, run := range runs {
		body, err := GetBody(run.Body)
		if err != nil {
			t.Fatal(err)
		}
		g, err := NewGame(body.Seed, run.Body)
		if err != nil {
			t.Fatal(err)
		}
		snaps := snapsOf(t, docs[i])
		si := 0
		for tk := 0; tk < 2400; tk++ {
			if tk == 300 && run.Body == "mars" {
				g.StartWeather("dust-devil", -1, -1)
			}
			if tk == 300 && run.Body == "moon" {
				g.StartWeather("meteor-shower", -1, -1)
			}
			if tk%40 == 0 {
				g.Move((tk / 40) % 4)
			}
			if tk%40 == 20 {
				g.Drill()
			}
			g.Tick()
			if (tk+1)%100 == 0 {
				patchSnapshot(t, snaps, &si, g)
			}
		}
		if si != len(snaps) {
			t.Fatalf("%s: patched %d of %d snapshots", run.Body, si, len(snaps))
		}
	}
	writeDocs(t, path, docs)
}
