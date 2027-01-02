package sandbox

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"reflect"
	"testing"
)

func rules() Rules {
	return Rules{Version: 1, Width: 4, Height: 4, MaxPlacements: 8, Inventory: map[string]int{"foundation": 2, "tank": 2}, Components: map[string]Component{"pad": {"pad", "foundation"}, "fuel": {"fuel", "tank"}}, Missions: map[string]MissionRule{"build-pad": {"build-pad", nil, "pad"}, "prepare-fuel": {"prepare-fuel", []string{"build-pad"}, "fuel"}}, AllowedActions: []string{"place", "remove", "complete"}}
}
func TestTransitions(t *testing.T) {
	r := rules()
	s, e := Initial(r)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = Transition(r, s, Action{Kind: "complete", MissionID: "prepare-fuel"}); e == nil {
		t.Fatal("out-of-order accepted")
	}
	s, e = Transition(r, s, Action{Kind: "place", InstanceID: "a", ComponentID: "pad", X: 1, Y: 1})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = Transition(r, s, Action{Kind: "place", InstanceID: "b", ComponentID: "fuel", X: 1, Y: 1}); e == nil {
		t.Fatal("overlap accepted")
	}
	s, e = Transition(r, s, Action{Kind: "complete", MissionID: "build-pad"})
	if e != nil {
		t.Fatal(e)
	}
	s, e = Transition(r, s, Action{Kind: "remove", InstanceID: "a"})
	if e != nil || s.Inventory["foundation"] != 2 {
		t.Fatal("inventory not restored", e)
	}
	if _, e = Transition(r, s, Action{Kind: "shell"}); e == nil {
		t.Fatal("unknown action accepted")
	}
}
func TestSeededReplayInvariants(t *testing.T) {
	r := rules()
	for seed := int64(0); seed < 64; seed++ {
		run := func() State {
			random := rand.New(rand.NewSource(seed))
			s, _ := Initial(r)
			for j := 0; j < 200; j++ {
				a := Action{}
				switch random.Intn(3) {
				case 0:
					a = Action{Kind: "place", InstanceID: fmt.Sprintf("p%d", random.Intn(12)), ComponentID: []string{"pad", "fuel", "invalid"}[random.Intn(3)], X: random.Intn(6) - 1, Y: random.Intn(6) - 1}
				case 1:
					a = Action{Kind: "remove", InstanceID: fmt.Sprintf("p%d", random.Intn(12))}
				case 2:
					a = Action{Kind: "complete", MissionID: []string{"build-pad", "prepare-fuel"}[random.Intn(2)]}
				}
				before, _ := json.Marshal(s)
				n, e := Transition(r, s, a)
				after, _ := json.Marshal(s)
				if string(before) != string(after) {
					t.Fatal("transition mutated input")
				}
				if e == nil {
					s = n
				}
				if e = Validate(r, s); e != nil {
					t.Fatal(e)
				}
			}
			return s
		}
		if !reflect.DeepEqual(run(), run()) {
			t.Fatalf("nondeterministic replay seed %d", seed)
		}
	}
}
