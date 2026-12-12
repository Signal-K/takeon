package takeon

import "testing"

// The arm tier is paid for out of the hold, and the core decides. The first
// tier costs one iron plate and one copper.
func TestUpgradeArmChargesHold(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}

	g.SeedCargo(map[string]float64{"iron-plate": 1})
	if g.UpgradeArm() {
		t.Fatal("arm upgrade accepted with no copper in the hold")
	}
	if g.arm != 0 {
		t.Fatalf("arm = %d after a refused upgrade", g.arm)
	}
	if g.rover.Cargo["iron-plate"] != 1 {
		t.Fatalf("refused upgrade spent cargo: %v", g.rover.Cargo)
	}

	g.SeedCargo(map[string]float64{"iron-plate": 1, "copper": 1})
	if !g.UpgradeArm() {
		t.Fatal("arm upgrade refused with the tier cost in the hold")
	}
	if g.arm != 1 {
		t.Fatalf("arm = %d, want 1", g.arm)
	}
	if g.rover.Cargo["iron-plate"] != 0 || g.rover.Cargo["copper"] != 0 {
		t.Fatalf("tier cost not spent: %v", g.rover.Cargo)
	}
}

func TestUpgradeArmIsADispatchedCommand(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}

	res, err := g.Command("upgradeArm", "")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := res.(bool); ok {
		t.Fatal("command accepted with an empty hold")
	}

	g.SeedCargo(map[string]float64{"iron-plate": 1, "copper": 1})
	res, err = g.Command("upgradeArm", "")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := res.(bool); !ok {
		t.Fatalf("command reply = %v, want true", res)
	}
	if g.arm != 1 {
		t.Fatalf("arm = %d after the command", g.arm)
	}
	if g.HostState().Rover.Upgrades.Arm != 1 {
		t.Fatal("host state does not carry the arm tier")
	}

	listed := false
	for _, c := range Capabilities().Commands {
		if c == "upgradeArm" {
			listed = true
		}
	}
	if !listed {
		t.Fatal("upgradeArm is not in the capability command list")
	}
}

func TestUpgradeArmStopsAtMaxLevel(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}
	g.SeedCargo(map[string]float64{
		"iron-plate": 20,
		"copper":     20,
		"alloy":      20,
		"titanium":   20,
	})
	fitted := 0
	for g.UpgradeArm() {
		fitted++
		if fitted > 5 {
			t.Fatal("arm upgrade loop did not stop")
		}
	}
	if fitted != ArmLevels-1 {
		t.Fatalf("fitted %d tiers, want %d", fitted, ArmLevels-1)
	}
	if g.arm != ArmLevels-1 {
		t.Fatalf("arm = %d after full build-out, want %d", g.arm, ArmLevels-1)
	}
}
