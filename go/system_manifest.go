package takeon

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
)

// SystemManifestVersion is pinned independently of terrain style. This is a
// diagram/fiction catalogue, never an ephemeris, measured planetary parameters
// or a citizen-science discovery.
const SystemManifestVersion = 1

type SystemRequest struct {
	Version      int    `json:"version"`
	UniverseID   string `json:"universeId"`
	SystemID     string `json:"systemId"`
	LoreRevision string `json:"loreRevision"`
	Seed         uint32 `json:"seed"`
	Kind         string `json:"kind"`        // known-solar or fictional
	PlanetCount  int    `json:"planetCount"` // fictional only, 1..8; known-solar uses 0
}

func (q *SystemRequest) UnmarshalJSON(data []byte) error {
	type alias SystemRequest
	var value alias
	var fields struct {
		*alias
		Seed        *uint32 `json:"seed"`
		PlanetCount *int    `json:"planetCount"`
	}
	fields.alias = &value
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if fields.Seed == nil || fields.PlanetCount == nil {
		return fmt.Errorf("takeon: system seed and planetCount required")
	}
	value.Seed = *fields.Seed
	value.PlanetCount = *fields.PlanetCount
	*q = SystemRequest(value)
	return nil
}

type SystemBody struct {
	ID         string `json:"id"`
	ParentID   string `json:"parentId"`
	Name       string `json:"name"`
	Kind       string `json:"kind"`
	TemplateID string `json:"templateId"`
	Seed       uint32 `json:"seed"`
	Landable   bool   `json:"landable"`
}
type SystemManifest struct {
	Version  int           `json:"version"`
	Request  SystemRequest `json:"request"`
	DataKind string        `json:"dataKind"`
	Bodies   []SystemBody  `json:"bodies"`
}

func systemSeed(q SystemRequest, id string) uint32 {
	h := sha256.Sum256([]byte(fmt.Sprintf("takeon/system/v1\x00%s\x00%s\x00%d\x00%s", q.UniverseID, q.SystemID, q.Seed, id)))
	return binary.BigEndian.Uint32(h[:4])
}
func GenerateSystemManifest(q SystemRequest) (SystemManifest, error) {
	if q.Version != SystemManifestVersion || !sharedID.MatchString(q.UniverseID) || !sharedID.MatchString(q.SystemID) || !sharedID.MatchString(q.LoreRevision) {
		return SystemManifest{}, fmt.Errorf("takeon: invalid system identity or version")
	}
	// Keep known physical object IDs unchanged; fictional IDs are namespaced to
	// their authored system. Neither kind simulates or claims true orbit geometry.
	m := SystemManifest{Version: SystemManifestVersion, Request: q}
	switch q.Kind {
	case "known-solar":
		if q.PlanetCount != 0 || q.SystemID != "sol" {
			return SystemManifest{}, fmt.Errorf("takeon: solar catalogue requires system sol and planetCount 0")
		}
		m.DataKind = "known-identities-stylized"
		m.Bodies = append(m.Bodies, SystemBody{"sun", "", "Sun", "star", "", systemSeed(q, "sun"), false})
		for _, p := range SolarProfiles() {
			m.Bodies = append(m.Bodies, SystemBody{p.ID, p.Parent, p.Name, p.Type, p.ID, systemSeed(q, p.ID), p.Landable})
		}
	case "fictional":
		if q.PlanetCount < 1 || q.PlanetCount > 8 || q.SystemID == "sol" {
			return SystemManifest{}, fmt.Errorf("takeon: fictional system requires 1..8 planets and distinct system ID")
		}
		m.DataKind = "fictional-seeded"
		star := q.SystemID + ":star"
		m.Bodies = append(m.Bodies, SystemBody{star, "", q.SystemID + " star", "star", "", systemSeed(q, star), false})
		templates := []string{"mercury", "venus", "earth", "jupiter", "saturn", "uranus", "neptune"}
		moonTemplates := []string{"enceladus", "europa", "titan", "io"}
		for i := 1; i <= q.PlanetCount; i++ {
			id := fmt.Sprintf("%s:planet-%02d", q.SystemID, i)
			seed := systemSeed(q, id)
			p, _ := SolarProfileByID(templates[seed%uint32(len(templates))])
			m.Bodies = append(m.Bodies, SystemBody{id, star, fmt.Sprintf("Planet %02d", i), "planet", p.ID, seed, p.Landable})
			for j := uint32(1); j <= seed%5; j++ {
				mid := fmt.Sprintf("%s:moon-%02d", id, j)
				ms := systemSeed(q, mid)
				mp, _ := SolarProfileByID(moonTemplates[ms%uint32(len(moonTemplates))])
				m.Bodies = append(m.Bodies, SystemBody{mid, id, fmt.Sprintf("Moon %02d", j), "moon", mp.ID, ms, mp.Landable})
			}
		}
	default:
		return SystemManifest{}, fmt.Errorf("takeon: unknown system kind %q", q.Kind)
	}
	for _, b := range m.Bodies {
		if !sharedID.MatchString(b.ID) {
			return SystemManifest{}, fmt.Errorf("takeon: generated body ID too long")
		}
	}
	return m, nil
}
