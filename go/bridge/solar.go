package bridge

import (
	"encoding/json"
	"fmt"

	takeon "github.com/Signal-K/takeon-go"
)

// SolarSession is the lightweight procedural preview boundary. It only calls
// versioned solar sampling functions, so its WASM target does not link rover,
// terrain, observed-image, or planetary-asset code.
type SolarSession struct{}

type solarResponse struct {
	OK    bool   `json:"ok"`
	Value any    `json:"value,omitempty"`
	Error string `json:"error,omitempty"`
}

func (SolarSession) dispatch(op string, q *SolarRequest) (any, error) {
	if op == "solarProfiles" {
		return takeon.SolarProfiles(), nil
	}
	if op != "solarSample" && op != "solarPatch" && op != "styledSolarSample" && op != "styledSolarPatch" && op != "solarLanding" && op != "solarOrbit" {
		return nil, fmt.Errorf("takeon: solar runtime does not support %q", op)
	}
	if q == nil {
		return nil, fmt.Errorf("takeon: solar request required")
	}
	switch op {
	case "solarOrbit":
		version := takeon.SolarStyleVersion
		if q.StyleVersion != nil {
			version = *q.StyleVersion
		}
		return takeon.PrepareVersionedSolarOrbit(version, q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
	case "solarLanding":
		if q.StyleVersion != nil {
			return takeon.PrepareVersionedSolarLanding(*q.StyleVersion, q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
		}
		return takeon.PrepareSolarLanding(q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
	case "styledSolarSample":
		if q.StyleVersion != nil {
			return takeon.SampleVersionedStyledSolarBody(*q.StyleVersion, q.ID, q.Seed, q.Latitude, q.Longitude)
		}
		return takeon.SampleStyledSolarBody(q.ID, q.Seed, q.Latitude, q.Longitude)
	case "styledSolarPatch":
		return takeon.SampleStyledSolarPatch(q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
	case "solarSample":
		return takeon.SampleSolarBody(q.ID, q.Seed, q.Latitude, q.Longitude)
	default:
		return takeon.SampleSolarPatch(q.ID, q.Seed, q.Latitude, q.Longitude, q.Step, q.Width, q.Height)
	}
}

// Call uses the shared JSON envelope but accepts only procedural solar ops.
func (s SolarSession) Call(input string) string {
	var req struct {
		Op    string        `json:"op"`
		Solar *SolarRequest `json:"solar"`
	}
	var out solarResponse
	if err := json.Unmarshal([]byte(input), &req); err != nil {
		out.Error = "invalid request: " + err.Error()
	} else {
		value, err := s.dispatch(req.Op, req.Solar)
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
