package takeon

import "testing"

// Friction rises with bulk density and stays inside its band.
func TestFrictionFollowsDensity(t *testing.T) {
	light := frictionForDensity(1300)
	heavy := frictionForDensity(4500)
	if !(heavy > light) {
		t.Fatalf("dense ground must resist more: dust %.3f, ore %.3f", light, heavy)
	}
	if frictionForDensity(0) != 1 {
		t.Fatalf("unknown density must stay neutral, got %v", frictionForDensity(0))
	}
	for _, d := range []float64{-5, 1, 400, 1500, 2600, 4200, 9000} {
		f := frictionForDensity(d)
		if f < FrictionMin || f > FrictionMax {
			t.Fatalf("friction(%.0f) = %.3f outside [%.2f,%.2f]", d, f, FrictionMin, FrictionMax)
		}
	}
}

// A move onto a dense rock tile costs more energy than the same move onto
// loose regolith, with the same slope and weather.
func TestDenseTileCostsMoreEnergy(t *testing.T) {
	g, err := NewGame(4212, "mars")
	if err != nil {
		t.Fatal(err)
	}
	size := g.world.Size
	var sx, sy, dir int
	found := false
	for y := 1; y < size-1 && !found; y++ {
		for x := 1; x < size-1 && !found; x++ {
			h := g.world.Height(x, y)
			if h <= 0 {
				continue
			}
			for d := 0; d < 4; d++ {
				if g.world.Height(x+dirs[d].X, y+dirs[d].Y) == h {
					sx, sy, dir = x, y, d
					found = true
					break
				}
			}
		}
	}
	if !found {
		t.Skip("no flat tile pair on this body")
	}

	tx, ty := sx+dirs[dir].X, sy+dirs[dir].Y
	h := g.world.Height(tx, ty)
	cost := func(mat int) float64 {
		g.world.Set(tx, ty, h, mat)
		g.rover.Pos = Vec2{sx, sy}
		g.rover.MoveFrom = nil
		g.rover.Mining = nil
		g.rover.Battery = g.stats.BatteryCapacity
		if !g.Move(dir) {
			t.Fatalf("move onto material %d refused", mat)
		}
		return g.stats.BatteryCapacity - g.rover.Battery
	}

	loose := cost(Regolith)
	dense := cost(Rock)
	if !(dense > loose) {
		t.Fatalf("rock tile should cost more than regolith: %.4f vs %.4f", dense, loose)
	}
	if got, want := g.FrictionAt(tx, ty), frictionForDensity(materials[Rock].Density); got != want {
		t.Fatalf("FrictionAt = %.4f, want %.4f", got, want)
	}
}
