// Package bridge is the versioned renderer-free JSON boundary for all JS hosts.
package bridge

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	takeon "github.com/Signal-K/takeon-go"
	"github.com/Signal-K/takeon-go/authoring"
	"math"
)

type SolarRequest struct {
	StyleVersion *int    `json:"styleVersion,omitempty"`
	ID           string  `json:"id"`
	Seed         uint32  `json:"seed"`
	Latitude     float64 `json:"latitude"`
	Longitude    float64 `json:"longitude"`
	Step         float64 `json:"step"`
	Width        int     `json:"width"`
	Height       int     `json:"height"`
}

type Request struct {
	System      *takeon.SystemRequest      `json:"system"`
	Authoring   json.RawMessage            `json:"authoring"`
	SharedWorld *takeon.SharedWorldRequest `json:"sharedWorld"`
	Solar       *SolarRequest              `json:"solar"`
	Location    *takeon.LocationSpec       `json:"location"`
	Module      *takeon.WorldState         `json:"module"`
	Mission     *takeon.Mission            `json:"mission"`
	Base        takeon.Vec2f               `json:"base"`
	Tile        takeon.Vec2f               `json:"tile"`
	Gain        takeon.Gain                `json:"gain"`
	Raw         json.RawMessage            `json:"raw"`

	VoxelsB64 string `json:"voxelsBase64"`
	Voxels   []int                   `json:"voxels"`
	Op       string                  `json:"op"`
	EngineID int                     `json:"engineId"`
	Seed     uint32                  `json:"seed"`
	BodyID   string                  `json:"bodyId"`
	DT       float64                 `json:"dt"`
	Kind     string                  `json:"kind"`
	Arg      int                     `json:"arg"`
	Text     string                  `json:"text"`
	X        int                     `json:"x"`
	Y        int                     `json:"y"`
	W        int                     `json:"w"`
	H        int                     `json:"h"`
	Snapshot string                  `json:"snapshot"`
	Cargo    map[string]float64      `json:"cargo"`
	Config   *takeon.HostData        `json:"config"`
	Host     *takeon.HostView        `json:"host"`
	Flight   *takeon.FlightConfig    `json:"flight"`
	FX       float64                 `json:"fx"`
	FY       float64                 `json:"fy"`
	Progress *float64                `json:"progress"`
	Craft    *takeon.FlightCraftLook `json:"craft"`
	State    *takeon.FlightState     `json:"state"`
	Sites    int                     `json:"sites"`
	FW       float64                 `json:"fw"`
	FH       float64                 `json:"fh"`
}
type response struct {
	OK    bool   `json:"ok"`
	Value any    `json:"value,omitempty"`
	Error string `json:"error,omitempty"`
}
type Session struct {
	engines map[int]*takeon.Game
	flights map[int]*takeon.Flight
	next    int
}

// flight is the space flight boundary. Kind selects the call; EngineID names
// the flight, so flights and rover games share one id space.
func (s *Session) flight(r Request) (any, error) {
	if r.Kind == "hudOf" {
		// Pure read of a state the host already holds.
		if r.State == nil {
			return nil, fmt.Errorf("takeon: flight state required")
		}
		return takeon.FlightHUDOf(*r.State, r.Sites), nil
	}
	if r.Kind == "touchOf" {
		if r.State == nil {
			return nil, fmt.Errorf("takeon: flight state required")
		}
		x, y := takeon.FlightTouchSteer(*r.State, r.FX, r.FY)
		return []float64{x, y}, nil
	}
	if r.Kind == "create" || r.Kind == "restore" {
		var f *takeon.Flight
		var err error
		if r.Kind == "restore" {
			f, err = takeon.RestoreFlight([]byte(r.Snapshot))
		} else if r.Flight == nil {
			err = fmt.Errorf("takeon: flight config required")
		} else {
			f, err = takeon.NewFlight(*r.Flight)
		}
		if err != nil {
			return nil, err
		}
		if s.flights == nil {
			s.flights = map[int]*takeon.Flight{}
		}
		s.next++
		s.flights[s.next] = f
		return s.next, nil
	}
	f := s.flights[r.EngineID]
	if f == nil {
		return nil, fmt.Errorf("takeon: unknown or disposed flight %d", r.EngineID)
	}
	switch r.Kind {
	case "dispose":
		delete(s.flights, r.EngineID)
		return true, nil
	case "step":
		// One call per frame: the held nudge and, for a host-paced flight, the
		// trip clock ride along with the step.
		f.Steer(r.FX, r.FY)
		if r.Progress != nil {
			f.SetProgress(*r.Progress)
		}
		return f.Step(r.DT)
	case "steer":
		f.Steer(r.FX, r.FY)
		return true, nil
	case "boost":
		return f.Boost(), nil
	case "mark":
		return f.Mark(), nil
	case "state":
		return f.State(), nil
	case "snapshot":
		v, err := f.Snapshot()
		return string(v), err
	case "craft":
		if r.Craft == nil {
			return nil, fmt.Errorf("takeon: craft look required")
		}
		return true, f.SetCraft(*r.Craft)
	case "draw":
		return f.Draw(r.FW, r.FH, r.DT), nil
	case "hud":
		return f.HUD(), nil
	case "touch":
		f.SteerToward(r.FX, r.FY)
		return true, nil
	}
	return nil, fmt.Errorf("takeon: unknown flight operation %q", r.Kind)
}

func (s *Session) Call(input string) string {
	var req Request
	var out response
	if err := json.Unmarshal([]byte(input), &req); err != nil {
		out.Error = "invalid request: " + err.Error()
	} else {
		v, err := s.dispatch(req)
		if err != nil {
			out.Error = err.Error()
		} else {
			out.OK = true
			out.Value = v
		}
	}
	b, err := json.Marshal(out)
	if err != nil {
		return `{"ok":false,"error":"could not encode response"}`
	}
	return string(b)
}
func (s *Session) dispatch(r Request) (any, error) {
	if r.Op == "systemManifest" {
		if r.System == nil {
			return nil, fmt.Errorf("takeon: system request required")
		}
		return takeon.GenerateSystemManifest(*r.System)
	}
	if r.Op == "authoringValidate" || r.Op == "authoringCandidate" || r.Op == "authoringSchema" {
		input, err := authoring.Decode[struct {
			Manifest authoring.Manifest  `json:"manifest"`
			Registry authoring.Registry  `json:"registry"`
			Proposal *authoring.Proposal `json:"proposal"`
		}](r.Authoring)
		if err != nil {
			return nil, err
		}
		if err = authoring.Validate(input.Manifest, input.Registry); err != nil {
			return nil, err
		}
		switch r.Op {
		case "authoringCandidate":
			if input.Proposal == nil {
				return nil, fmt.Errorf("takeon: proposal required")
			}
			return authoring.Candidate(input.Manifest, *input.Proposal, input.Registry)
		case "authoringSchema":
			return authoring.ProposalSchema(input.Manifest, input.Registry), nil
		default:
			return authoring.Digest(input.Manifest)
		}
	}

	if r.Op == "sharedWorld" {
		if r.SharedWorld == nil {
			return nil, fmt.Errorf("takeon: shared world request required")
		}
		return takeon.GenerateSharedWorld(*r.SharedWorld)
	}
	if r.Op == "module" {
		switch r.Kind {
		case "demo":
			return takeon.DemoMission(), nil
		case "create":
			m := takeon.DemoMission()
			if r.Mission != nil {
				m = *r.Mission
			}
			return takeon.NewWorldState(r.Base, m), nil
		case "parse":
			raw := r.Raw
			var str string
			if json.Unmarshal(raw, &str) == nil {
				raw = []byte(str)
			}
			return takeon.ParseWorldState(raw, r.Base), nil
		}
		if r.Module == nil {
			return nil, fmt.Errorf("takeon: module state required")
		}
		switch r.Kind {
		case "explore":
			return r.Module.Explore(r.Tile, r.Gain), nil
		case "bank":
			return r.Module.ReturnToBase(), nil
		case "reset":
			return r.Module.Reset(), nil
		case "progress":
			return r.Module.Progress(), nil
		case "serialize":
			return r.Module.Serialize()
		}
		return nil, fmt.Errorf("takeon: unknown module operation")
	}
	if r.Op == "observedSolarPatch" {
		if r.Solar == nil {
			return nil, fmt.Errorf("takeon: solar request required")
		}
		q := r.Solar
		return takeon.SampleObservedPatch(q.ID, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
	}
	if r.Op == "solarProfiles" {
		return takeon.SolarProfiles(), nil
	}
	if r.Op == "solarSample" || r.Op == "solarPatch" || r.Op == "styledSolarSample" || r.Op == "styledSolarPatch" || r.Op == "solarLanding" || r.Op == "solarOrbit" {
		if r.Solar == nil {
			return nil, fmt.Errorf("takeon: solar request required")
		}
		q := r.Solar
		if r.Op == "solarOrbit" {
			version := takeon.SolarStyleVersion
			if q.StyleVersion != nil {
				version = *q.StyleVersion
			}
			return takeon.PrepareVersionedSolarOrbit(version, q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
		}
		if r.Op == "solarLanding" {
			if q.StyleVersion != nil {
				return takeon.PrepareVersionedSolarLanding(*q.StyleVersion, q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
			}
			return takeon.PrepareSolarLanding(q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
		}
		if r.Op == "styledSolarSample" {
			if q.StyleVersion != nil {
				return takeon.SampleVersionedStyledSolarBody(*q.StyleVersion, q.ID, q.Seed, q.Latitude, q.Longitude)
			}
			return takeon.SampleStyledSolarBody(q.ID, q.Seed, q.Latitude, q.Longitude)
		}
		if r.Op == "styledSolarPatch" {
			return takeon.SampleStyledSolarPatch(q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
		}
		if r.Op == "solarSample" {
			return takeon.SampleSolarBody(q.ID, q.Seed, q.Latitude, q.Longitude)
		}
		return takeon.SampleSolarPatch(q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
	}
	if r.Op == "location" {
		if r.Location == nil {
			return nil, fmt.Errorf("takeon: location spec required")
		}
		return takeon.GenerateLocation(*r.Location)
	}
	if r.Op == "flight" {
		return s.flight(r)
	}
	if r.Op == "capabilities" {
		return takeon.Capabilities(), nil
	}
	if r.Op == "create" {
		var e *takeon.Game
		var err error
		if r.Config != nil {
			e, err = takeon.NewConfiguredGame(int64(r.Seed), *r.Config)
		} else {
			e, err = takeon.NewGame(int64(r.Seed), r.BodyID)
		}
		if err != nil {
			return nil, err
		}
		if s.engines == nil {
			s.engines = map[int]*takeon.Game{}
		}
		s.next++
		s.engines[s.next] = e
		return s.next, nil
	}
	if r.Op == "biome" {
		if r.Config == nil || r.Config.Body == nil {
			return nil, fmt.Errorf("takeon: body required")
		}
		return takeon.SelectBiome(r.Config.Body, r.X, r.Y, int64(r.Seed)), nil
	}
	if r.Op == "anomalies" {
		if r.Config == nil || r.Config.Body == nil {
			return nil, fmt.Errorf("takeon: body required")
		}
		b := r.Config.Body
		w := takeon.NewVoxelWorld(b.Size, b.MaxHeight)
		if r.VoxelsB64 != "" {
			raw, err := base64.StdEncoding.DecodeString(r.VoxelsB64)
			if err != nil {
				return nil, err
			}
			if err := w.ImportBytes(raw); err != nil {
				return nil, err
			}
		} else {
			if len(r.Voxels) != b.Size*b.Size*b.MaxHeight {
				return nil, fmt.Errorf("takeon: invalid world data")
			}
			if err := w.ImportVoxels(r.Voxels); err != nil {
				return nil, err
			}
		}

		return takeon.GenerateAnomalies(b, w, int64(r.Seed)), nil
	}
	if r.Op == "terrain" {
		if r.Config == nil || r.Config.Body == nil {
			return nil, fmt.Errorf("takeon: body data required")
		}
		e, err := takeon.NewConfiguredGame(int64(r.Seed), *r.Config)
		if err != nil {
			return nil, err
		}
		return e.WorldData(), nil
	}
	if r.Op == "stats" {
		if r.Config == nil || r.Config.Spec == nil {
			return nil, fmt.Errorf("takeon: spec required")
		}
		return takeon.ComputeStatsWithCatalog(*r.Config.Spec, r.Config.Parts), nil
	}
	e := s.engines[r.EngineID]
	if e == nil {
		return nil, fmt.Errorf("takeon: unknown or disposed engine %d", r.EngineID)
	}
	switch r.Op {
	case "dispose":
		delete(s.engines, r.EngineID)
		return true, nil
	case "step":
		if math.IsNaN(r.DT) || math.IsInf(r.DT, 0) || r.DT < 0 || r.DT > 60 {
			return nil, fmt.Errorf("takeon: dt must be between 0 and 60 seconds")
		}
		v, err := e.Step(r.DT)
		return json.RawMessage(v), err
	case "order":
		if r.Kind == "move" && (r.Arg < 0 || r.Arg > 3) {
			return nil, fmt.Errorf("takeon: direction must be 0..3")
		}
		return e.Order(r.Kind, r.Arg)
	case "orderMine":
		if r.X < 0 || r.Y < 0 || r.X > 65535 || r.Y > 65535 {
			return nil, fmt.Errorf("takeon: mining coordinates must be 0..65535")
		}
		return e.OrderMine(r.X, r.Y), nil
	case "bank":
		return e.Bank(), nil
	case "seedCache":
		e.SeedCache()
		return true, nil
	case "seedCargo":
		for _, v := range r.Cargo {
			if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
				return nil, fmt.Errorf("takeon: cargo must be finite and nonnegative")
			}
		}
		e.SeedCargo(r.Cargo)
		return true, nil
	case "deposit":
		return e.Deposit(), nil
	case "state":
		return e.State(), nil
	case "hostState":
		return e.HostState(), nil
	case "world":
		return e.WorldData(), nil
	case "mission":
		st, p := e.Mission()
		return map[string]any{"state": st, "progress": p}, nil
	case "window":
		if r.W < 0 || r.H < 0 || r.W > 65536 || r.H > 65536 || int64(r.W)*int64(r.H) > 65536 {
			return nil, fmt.Errorf("takeon: window exceeds 65536 cells")
		}
		v, err := e.Window(r.X, r.Y, r.W, r.H)
		return json.RawMessage(v), err
	case "snapshot":
		v, err := e.Snapshot()
		return string(v), err
	case "restore":
		replacement, err := takeon.NewGame(0, "moon")
		if err != nil {
			return nil, err
		}
		if err = replacement.Restore([]byte(r.Snapshot)); err != nil {
			return nil, err
		}
		s.engines[r.EngineID] = replacement
		return true, nil
	case "command":
		return e.Command(r.Kind, r.Text)
	case "sim":
		if r.Host != nil {
			e.ApplyHost(*r.Host)
		}
		value, err := e.HostCommand(r.Kind, r.Text, r.Arg, r.DT)
		if err != nil {
			return nil, err
		}
		events, err := e.DrainEvents()
		if err != nil {
			return nil, err
		}
		return simReply{Result: value, State: e.HostState(), Events: json.RawMessage(events)}, nil
	default:
		return nil, fmt.Errorf("takeon: unsupported operation %q", r.Op)
	}
}
