// Package sandbox proves a small bounded state-transition model. It is not a
// general simulator: game code owns rules, actions, effects and persistence.
package sandbox

import (
	"fmt"
	"regexp"
)

var keyRE = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`)

type Component struct {
	ID     string `json:"id"`
	ItemID string `json:"itemId"`
}
type MissionRule struct {
	ID                string   `json:"id"`
	Requires          []string `json:"requires"`
	RequiredComponent string   `json:"requiredComponent"`
}
type Rules struct {
	Version        int                    `json:"version"`
	Width          int                    `json:"width"`
	Height         int                    `json:"height"`
	MaxPlacements  int                    `json:"maxPlacements"`
	Inventory      map[string]int         `json:"inventory"`
	Components     map[string]Component   `json:"components"`
	Missions       map[string]MissionRule `json:"missions"`
	AllowedActions []string               `json:"allowedActions"`
}
type Placement struct {
	ID          string `json:"id"`
	ComponentID string `json:"componentId"`
	X           int    `json:"x"`
	Y           int    `json:"y"`
}
type State struct {
	Version   int                  `json:"version"`
	Inventory map[string]int       `json:"inventory"`
	Placed    map[string]Placement `json:"placed"`
	Completed map[string]bool      `json:"completed"`
}
type Action struct {
	Kind        string `json:"kind"`
	InstanceID  string `json:"instanceId"`
	ComponentID string `json:"componentId"`
	X           int    `json:"x"`
	Y           int    `json:"y"`
	MissionID   string `json:"missionId"`
}

func allowed(values []string, k string) bool {
	for _, v := range values {
		if v == k {
			return true
		}
	}
	return false
}
func ValidateRules(r Rules) error {
	if r.Version != 1 || r.Width < 1 || r.Height < 1 || r.Width > 512 || r.Height > 512 || r.MaxPlacements < 1 || r.MaxPlacements > 1024 || r.MaxPlacements > r.Width*r.Height || len(r.Inventory) > 256 || len(r.Components) > 256 || len(r.Missions) > 256 {
		return fmt.Errorf("sandbox: invalid limits/version")
	}
	for k, n := range r.Inventory {
		if !keyRE.MatchString(k) || n < 0 || n > 10000 {
			return fmt.Errorf("sandbox: invalid inventory definition")
		}
	}
	for k, c := range r.Components {
		if k != c.ID || !keyRE.MatchString(k) {
			return fmt.Errorf("sandbox: invalid component ID")
		}
		if _, ok := r.Inventory[c.ItemID]; !ok {
			return fmt.Errorf("sandbox: component item missing")
		}
	}
	for _, v := range r.AllowedActions {
		if v != "place" && v != "remove" && v != "complete" {
			return fmt.Errorf("sandbox: unsupported rule operation")
		}
	}
	marks := map[string]int{}
	var visit func(string) error
	visit = func(k string) error {
		if marks[k] == 1 {
			return fmt.Errorf("sandbox: cyclic mission order")
		}
		if marks[k] == 2 {
			return nil
		}
		m, ok := r.Missions[k]
		if !ok || m.ID != k || !keyRE.MatchString(k) || r.Components[m.RequiredComponent].ID == "" {
			return fmt.Errorf("sandbox: invalid mission prerequisite/component")
		}
		marks[k] = 1
		for _, p := range m.Requires {
			if err := visit(p); err != nil {
				return err
			}
		}
		marks[k] = 2
		return nil
	}
	for k := range r.Missions {
		if err := visit(k); err != nil {
			return err
		}
	}
	return nil
}
func Initial(r Rules) (State, error) {
	if err := ValidateRules(r); err != nil {
		return State{}, err
	}
	s := State{Version: 1, Inventory: map[string]int{}, Placed: map[string]Placement{}, Completed: map[string]bool{}}
	for k, v := range r.Inventory {
		s.Inventory[k] = v
	}
	return s, nil
}
func Validate(r Rules, s State) error {
	if err := ValidateRules(r); err != nil {
		return err
	}
	if s.Version != 1 || len(s.Inventory) != len(r.Inventory) || len(s.Placed) > r.MaxPlacements || s.Placed == nil || s.Completed == nil {
		return fmt.Errorf("sandbox: invalid state")
	}
	counts := map[string]int{}
	for k, n := range s.Inventory {
		if _, ok := r.Inventory[k]; !ok || n < 0 {
			return fmt.Errorf("sandbox: invalid inventory")
		}
		counts[k] = n
	}
	occupied := map[[2]int]bool{}
	for key, p := range s.Placed {
		c, ok := r.Components[p.ComponentID]
		cell := [2]int{p.X, p.Y}
		if !ok || p.ID != key || !keyRE.MatchString(key) || p.X < 0 || p.Y < 0 || p.X >= r.Width || p.Y >= r.Height || occupied[cell] {
			return fmt.Errorf("sandbox: invalid placement")
		}
		occupied[cell] = true
		counts[c.ItemID]++
	}
	for k, n := range r.Inventory {
		if counts[k] != n {
			return fmt.Errorf("sandbox: inventory conservation broken")
		}
	}
	for key, done := range s.Completed {
		m, ok := r.Missions[key]
		if !ok || !done {
			return fmt.Errorf("sandbox: invalid completed mission")
		}
		for _, p := range m.Requires {
			if !s.Completed[p] {
				return fmt.Errorf("sandbox: mission prerequisite not completed")
			}
		}
	}
	return nil
}
func clone(s State) State {
	n := State{Version: s.Version, Inventory: map[string]int{}, Placed: map[string]Placement{}, Completed: map[string]bool{}}
	for k, v := range s.Inventory {
		n.Inventory[k] = v
	}
	for k, v := range s.Placed {
		n.Placed[k] = v
	}
	for k, v := range s.Completed {
		n.Completed[k] = v
	}
	return n
}

// Transition returns a new state; rejection leaves the original state untouched.
func Transition(r Rules, s State, a Action) (State, error) {
	if err := Validate(r, s); err != nil {
		return State{}, err
	}
	if !allowed(r.AllowedActions, a.Kind) {
		return State{}, fmt.Errorf("sandbox: action not allowed")
	}
	n := clone(s)
	switch a.Kind {
	case "place":
		c, ok := r.Components[a.ComponentID]
		if !ok || !keyRE.MatchString(a.InstanceID) || n.Placed[a.InstanceID].ID != "" || a.X < 0 || a.Y < 0 || a.X >= r.Width || a.Y >= r.Height || n.Inventory[c.ItemID] < 1 || len(n.Placed) >= r.MaxPlacements || a.MissionID != "" {
			return State{}, fmt.Errorf("sandbox: placement precondition failed")
		}
		for _, p := range n.Placed {
			if p.X == a.X && p.Y == a.Y {
				return State{}, fmt.Errorf("sandbox: occupied cell")
			}
		}
		n.Inventory[c.ItemID]--
		n.Placed[a.InstanceID] = Placement{a.InstanceID, a.ComponentID, a.X, a.Y}
	case "remove":
		p, ok := n.Placed[a.InstanceID]
		if !ok || a.ComponentID != "" || a.MissionID != "" || a.X != 0 || a.Y != 0 {
			return State{}, fmt.Errorf("sandbox: invalid removal")
		}
		n.Inventory[r.Components[p.ComponentID].ItemID]++
		delete(n.Placed, a.InstanceID)
	case "complete":
		m, ok := r.Missions[a.MissionID]
		if !ok || n.Completed[m.ID] || a.InstanceID != "" || a.ComponentID != "" || a.X != 0 || a.Y != 0 {
			return State{}, fmt.Errorf("sandbox: invalid mission completion")
		}
		for _, p := range m.Requires {
			if !n.Completed[p] {
				return State{}, fmt.Errorf("sandbox: mission order precondition failed")
			}
		}
		found := false
		for _, p := range n.Placed {
			if p.ComponentID == m.RequiredComponent {
				found = true
				break
			}
		}
		if !found {
			return State{}, fmt.Errorf("sandbox: required component not placed")
		}
		n.Completed[m.ID] = true
	default:
		return State{}, fmt.Errorf("sandbox: unknown action")
	}
	if err := Validate(r, n); err != nil {
		return State{}, err
	}
	return n, nil
}
