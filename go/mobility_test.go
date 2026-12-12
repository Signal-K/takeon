package takeon

import "testing"

// The mobility kit is paid for out of the hold, and the core decides. The
// first tier costs two iron plates and one alloy.
func TestUpgradeMobilityChargesHold(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}

	g.SeedCargo(map[string]float64{"iron-plate": 2})
	if g.UpgradeMobility() {
		t.Fatal("upgrade accepted with no alloy in the hold")
	}
	if g.mobility != 0 {
		t.Fatalf("mobility = %d after a refused upgrade", g.mobility)
	}
	if g.rover.Cargo["iron-plate"] != 2 {
		t.Fatalf("refused upgrade spent cargo: %v", g.rover.Cargo)
	}

	g.SeedCargo(map[string]float64{"iron-plate": 2, "alloy": 1})
	if !g.UpgradeMobility() {
		t.Fatal("upgrade refused with the tier cost in the hold")
	}
	if g.mobility != 1 {
		t.Fatalf("mobility = %d, want 1", g.mobility)
	}
	if g.rover.Cargo["iron-plate"] != 0 || g.rover.Cargo["alloy"] != 0 {
		t.Fatalf("tier cost not spent: %v", g.rover.Cargo)
	}
}

func TestUpgradeMobilityIsADispatchedCommand(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}

	res, err := g.Command("upgradeMobility", "")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := res.(bool); ok {
		t.Fatal("command accepted with an empty hold")
	}

	g.SeedCargo(map[string]float64{"iron-plate": 2, "alloy": 1})
	res, err = g.Command("upgradeMobility", "")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := res.(bool); !ok {
		t.Fatalf("command reply = %v, want true", res)
	}
	if g.mobility != 1 {
		t.Fatalf("mobility = %d after the command", g.mobility)
	}

	// A host must be able to find the command in the capability list.
	listed := false
	for _, c := range Capabilities().Commands {
		if c == "upgradeMobility" {
			listed = true
		}
	}
	if !listed {
		t.Fatal("upgradeMobility is not in the capability command list")
	}
}

func TestUpgradeMobilityStopsAtMaxLevel(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}
	g.SeedCargo(map[string]float64{
		"iron-plate": 20,
		"alloy":      20,
		"titanium":   20,
	})
	fitted := 0
	for g.UpgradeMobility() {
		fitted++
		if fitted > 5 {
			t.Fatal("upgrade loop did not stop")
		}
	}
	if fitted != 3 {
		t.Fatalf("fitted %d tiers, want 3", fitted)
	}
	if g.mobility != 3 {
		t.Fatalf("mobility = %d after full fit-out, want 3", g.mobility)
	}
	if g.rover.Cargo["iron-plate"] != 11 {
		t.Fatalf("iron-plate left = %v, want 11", g.rover.Cargo["iron-plate"])
	}
}
