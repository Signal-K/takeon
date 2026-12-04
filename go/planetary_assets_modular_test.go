//go:build solar_modular && !engine_minimal

package takeon

import (
	"os"
	"testing"
)

func TestModularAssetsCanRecoverAfterMissingAndLoadBodiesIndependently(t *testing.T) {
	if _, err := SampleObservedSurface("mars", 0, 0); err == nil {
		t.Fatal("missing Mars data should fail")
	}
	for _, name := range []string{"mars.jpg", "mars_mola.png", "mercury.jpg"} {
		data, err := os.ReadFile("data/planetary/" + name)
		if err != nil {
			t.Fatal(err)
		}
		InstallPlanetaryAsset(name, data)
	}
	mars, err := SampleObservedSurface("mars", 0, 0)
	if err != nil || mars.ElevationMeters == nil {
		t.Fatalf("Mars elevation missing: %v", err)
	}
	if _, err := SampleObservedSurface("mercury", 0, 0); err != nil {
		t.Fatalf("Mercury requires only its own data: %v", err)
	}
	if _, err := SampleObservedSurface("venus", 0, 0); err == nil {
		t.Fatal("Venus was not installed")
	}
}
