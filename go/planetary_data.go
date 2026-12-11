package takeon

import (
	"fmt"
	"math"
)

// NASA/JPL planetary image textures and the NASA PDS MOLA MEGDR topography.
// The maps are not embedded: see imagery.go. See docs/solar-biomes.md for
// provenance and limitations.
type ObservedSurfaceSample struct {
	Red             float64  `json:"red"`
	Green           float64  `json:"green"`
	Blue            float64  `json:"blue"`
	ElevationMeters *float64 `json:"elevationMeters,omitempty"`
}

var observedIDs = map[string]bool{"earth": true, "mercury": true, "mars": true, "venus": true, "jupiter": true, "saturn": true, "neptune": true}

// SampleObservedSurface returns observed imagery, and elevation where available.
// Other bodies do not have an observed map in this dataset. The gas-giant
// images depict cloud tops, not terrain. Latitude/longitude are degrees east.
// It returns ErrImageryNotLoaded until LoadImageryZip has run.
func SampleObservedSurface(id string, lat, lon float64) (ObservedSurfaceSample, error) {
	if !observedIDs[id] {
		return ObservedSurfaceSample{}, fmt.Errorf("takeon: no observed surface map for %q", id)
	}
	if math.IsNaN(lat) || math.IsInf(lat, 0) || lat < -90 || lat > 90 || math.IsNaN(lon) || math.IsInf(lon, 0) || lon < -180 || lon > 180 {
		return ObservedSurfaceSample{}, fmt.Errorf("takeon: invalid latitude or longitude")
	}
	im, err := imageryImage("planetary/" + id + ".jpg")
	if err != nil {
		return ObservedSurfaceSample{}, err
	}
	r, g, b := lunarPixel(im, lat, lon)
	s := ObservedSurfaceSample{Red: r, Green: g, Blue: b}
	if id == "mars" {
		height, err := imageryImage("planetary/mars_mola.png")
		if err != nil {
			return ObservedSurfaceSample{}, err
		}
		v, _, _ := lunarPixel(height, lat, lon)
		meters := v*65535 - 32768
		s.ElevationMeters = &meters
	}
	return s, nil
}
