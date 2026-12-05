package bridge

import (
	"encoding/json"
	"fmt"

	takeon "github.com/Signal-K/takeon-go"
)

// FlightSession is the flight-only JSON boundary used by the slim browser
// runtime. It deliberately does not reference rover or terrain operations, so
// the Go linker can omit those paths from flight.wasm.
type FlightSession struct {
	flights map[int]*takeon.Flight
	next    int
}

type flightRequest struct {
	Op       string                  `json:"op"`
	Kind     string                  `json:"kind"`
	EngineID int                     `json:"engineId"`
	Flight   *takeon.FlightConfig    `json:"flight"`
	State    *takeon.FlightState     `json:"state"`
	Snapshot string                  `json:"snapshot"`
	DT       float64                 `json:"dt"`
	FX       float64                 `json:"fx"`
	FY       float64                 `json:"fy"`
	Progress *float64                `json:"progress"`
	Craft    *takeon.FlightCraftLook `json:"craft"`
	Sites    int                     `json:"sites"`
	FW       float64                 `json:"fw"`
	FH       float64                 `json:"fh"`
}

type flightResponse struct {
	OK    bool   `json:"ok"`
	Value any    `json:"value,omitempty"`
	Error string `json:"error,omitempty"`
}

func (s *FlightSession) flight(r flightRequest) (any, error) {
	if r.Kind == "hudOf" {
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
			return nil, fmt.Errorf("takeon: flight craft look required")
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

// Call implements the same versioned request/response envelope as Session,
// but accepts only capabilities and flight operations.
func (s *FlightSession) Call(input string) string {
	var req flightRequest
	var out flightResponse
	if err := json.Unmarshal([]byte(input), &req); err != nil {
		out.Error = "invalid request: " + err.Error()
	} else {
		var value any
		var err error
		if req.Op == "capabilities" {
			value = takeon.RuntimeCapabilities{
				ProtocolVersion: takeon.ProtocolVersion,
				SourceHash:      takeon.CoreSourceHash,
				Commands:        []string{},
				Orders:          []string{},
				Unsupported:     []string{"rover", "terrain", "world"},
				SnapshotFormat:  "takeon-flight/v1",
			}
		} else if req.Op == "flight" {
			value, err = s.flight(req)
		} else {
			err = fmt.Errorf("takeon: flight runtime does not support %q", req.Op)
		}
		if err != nil {
			out.Error = err.Error()
		} else {
			out.OK = true
			out.Value = value
		}
	}
	b, err := json.Marshal(out)
	if err != nil {
		return `{"ok":false,"error":"could not encode response"}`
	}
	return string(b)
}
