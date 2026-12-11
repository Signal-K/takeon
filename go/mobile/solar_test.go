package mobile

import (
	"encoding/json"
	"fmt"
	takeon "github.com/Signal-K/takeon-go"
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	if _, err := takeon.LoadImageryFS(os.DirFS("../data")); err != nil {
		fmt.Fprintf(os.Stderr, "imagery: %v\n", err)
		os.Exit(1)
	}
	os.Exit(m.Run())
}

func TestSolarMobile(t *testing.T) {
	value, err := SolarSampleJSON("mars", 42, 10, 20)
	if err != nil {
		t.Fatal(err)
	}
	var got takeon.SolarSample
	if err = json.Unmarshal([]byte(value), &got); err != nil {
		t.Fatal(err)
	}
	want, err := takeon.SampleSolarBody("mars", 42, 10, 20)
	if err != nil || got != want {
		t.Fatalf("mobile mismatch %+v %+v %v", got, want, err)
	}
	styled, err := StyledSolarSampleJSON("mars", 42, 10, 20)
	if err != nil {
		t.Fatal(err)
	}
	patch, err := StyledSolarPatchJSON("mars", 42, 10, 20, 1, 2, 2)
	if err != nil {
		t.Fatal(err)
	}
	var one takeon.StyledSolarSample
	var many []takeon.StyledSolarSample
	if json.Unmarshal([]byte(styled), &one) != nil || json.Unmarshal([]byte(patch), &many) != nil || len(many) != 4 || one != many[0] {
		t.Fatal("styled mobile patch mismatch")
	}
	landingJSON, err := SolarLandingJSON("mars", 42, 10, 20, 1, 3, 3)
	if err != nil {
		t.Fatal(err)
	}
	var landing takeon.SolarLanding
	if json.Unmarshal([]byte(landingJSON), &landing) != nil || landing.Center != one {
		t.Fatal("mobile landing mismatch")
	}
	versionedSample, err := VersionedStyledSolarSampleJSON(1, "mars", 42, 10, 20)
	if err != nil || versionedSample != styled {
		t.Fatal("saved orbital sample differs from current mobile sample")
	}
	if _, err = VersionedStyledSolarSampleJSON(2, "mars", 42, 10, 20); err == nil {
		t.Fatal("orbital sample accepted unknown style version")
	}
	versioned, err := VersionedSolarLandingJSON(1, "mars", 42, 10, 20, 1, 3, 3)
	if err != nil || versioned != landingJSON {
		t.Fatal("saved landing differs from current mobile landing")
	}
	if _, err = VersionedSolarLandingJSON(2, "mars", 42, 10, 20, 1, 3, 3); err == nil {
		t.Fatal("unknown style version accepted")
	}
	if _, err = SolarSampleJSON("mars", -1, 0, 0); err == nil {
		t.Fatal("negative seed accepted")
	}
	if _, err = SolarPatchJSON("jupiter", 42, 0, 0, 1, 2, 2); err == nil {
		t.Fatal("gas surface accepted")
	}
}
