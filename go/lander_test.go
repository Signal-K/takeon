package takeon

import "testing"

func TestUpgradeStructureChargesHoldAndChecksReach(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}
	lander := &Structure{
		ID:     "lander-1",
		Type:   "lander-viking",
		Pos:    g.rover.Pos,
		Buffer: map[string]float64{},
	}
	g.structures = append(g.structures, lander)

	// No parts in the hold: the core must refuse and charge nothing.
	if g.UpgradeStructure("lander-1") {
		t.Fatal("upgrade accepted with an empty hold")
	}
	if lander.Progress != nil {
		t.Fatal("failed upgrade moved progress")
	}

	g.SeedCargo(map[string]float64{"iron": 3, "copper": 2})
	if !g.UpgradeStructure("lander-1") {
		t.Fatal("upgrade refused with the tier cost in the hold")
	}
	if lander.Progress == nil || *lander.Progress != 1.0/LanderLevels {
		t.Fatalf("progress = %v, want %v", lander.Progress, 1.0/LanderLevels)
	}
	if g.rover.Cargo["iron"] != 0 || g.rover.Cargo["copper"] != 0 {
		t.Fatalf("tier cost not spent: %v", g.rover.Cargo)
	}

	// Out of reach: a lander three tiles away cannot be worked on.
	far := &Structure{ID: "lander-2", Type: "lander-viking", Pos: Vec2{g.rover.Pos.X + 3, g.rover.Pos.Y}}
	g.structures = append(g.structures, far)
	g.SeedCargo(map[string]float64{"iron": 3, "copper": 2})
	if g.UpgradeStructure("lander-2") {
		t.Fatal("upgrade accepted at three tiles")
	}
	if g.rover.Cargo["iron"] != 3 {
		t.Fatal("distant upgrade spent cargo")
	}

	// A plain structure has no modules to fit.
	shed := &Structure{ID: "shed", Type: "solar-array", Pos: g.rover.Pos}
	g.structures = append(g.structures, shed)
	if g.UpgradeStructure("shed") {
		t.Fatal("upgrade accepted on a structure without lander tiers")
	}
}

func TestUpgradeStructureIsADispatchedCommand(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}
	lander := &Structure{ID: "lander-1", Type: "lander-pathfinder", Pos: g.rover.Pos, Buffer: map[string]float64{}}
	g.structures = append(g.structures, lander)
	g.SeedCargo(map[string]float64{"iron": 2, "silica": 1})
	res, err := g.Command("upgradeStructure", "lander-1")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := res.(bool); !ok {
		t.Fatalf("command reply = %v, want true", res)
	}
	if lander.Progress == nil || *lander.Progress != 1.0/LanderLevels {
		t.Fatalf("progress = %v after command", lander.Progress)
	}
}

func TestUpgradeStructureStopsAtTopLevel(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}
	lander := &Structure{
		ID:     "lander-1",
		Type:   "lander-pathfinder",
		Pos:    g.rover.Pos,
		Buffer: map[string]float64{},
	}
	g.structures = append(g.structures, lander)
	g.SeedCargo(map[string]float64{
		"iron": 20, "silica": 20, "copper": 20, "iron-plate": 20, "titanium": 20, "alloy": 20,
	})
	fitted := 0
	for g.UpgradeStructure("lander-1") {
		fitted++
		if fitted > LanderLevels {
			t.Fatal("upgrade loop did not stop")
		}
	}
	if fitted != LanderLevels-1 {
		t.Fatalf("fitted %d tiers, want %d", fitted, LanderLevels-1)
	}
	if *lander.Progress < 0.75 {
		t.Fatalf("progress = %v after full build-out", *lander.Progress)
	}
}
