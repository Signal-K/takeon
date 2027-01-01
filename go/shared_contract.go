package takeon

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
)

// SharedContractVersion pins the public Star Sailors world and science contracts.
// It is independent of the existing engine bridge and save versions.
const SharedContractVersion = 1

var sharedID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$`)

// SharedSite identifies an authored place across games. The same site ID must
// refer to the same body, seed, coordinates and lore revision in every host.
// A canonical catalogue (owned by the host/backend) decides which IDs exist.
type SharedSite struct {
	Version      int     `json:"version"`
	UniverseID   string  `json:"universeId"`
	SiteID       string  `json:"siteId"`
	BodyID       string  `json:"bodyId"`
	LoreRevision string  `json:"loreRevision"`
	StyleVersion int     `json:"styleVersion"`
	Seed         uint32  `json:"seed"`
	Latitude     float64 `json:"latitude"`
	Longitude    float64 `json:"longitude"`
}

// SharedWorldRequest is deliberately renderer-neutral. The resulting patch
// is art-directed radius/biome data, not measured elevation or gameplay rules.
type SharedWorldRequest struct {
	Site        SharedSite `json:"site"`
	StepDegrees float64    `json:"stepDegrees"`
	Width       int        `json:"width"`
	Height      int        `json:"height"`
	View        string     `json:"view"` // surface or orbit
}
type SharedWorldManifest struct {
	Version  int          `json:"version"`
	Site     SharedSite   `json:"site"`
	Profile  SolarProfile `json:"profile"`
	View     string       `json:"view"`
	DataKind string       `json:"dataKind"`
	Patch    SolarLanding `json:"patch"`
}

// UnmarshalJSON rejects a missing/null seed or coordinate rather than silently
// selecting zero. Unknown fields are left available for additive extensions.
func (s *SharedSite) UnmarshalJSON(data []byte) error {
	type alias SharedSite
	var fields struct {
		*alias
		Seed      *uint32  `json:"seed"`
		Latitude  *float64 `json:"latitude"`
		Longitude *float64 `json:"longitude"`
	}
	var value alias
	fields.alias = &value
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if fields.Seed == nil || fields.Latitude == nil || fields.Longitude == nil {
		return fmt.Errorf("takeon: site seed and coordinates required")
	}
	value.Seed = *fields.Seed
	value.Latitude = *fields.Latitude
	value.Longitude = *fields.Longitude
	*s = SharedSite(value)
	return nil
}

func (s SharedSite) Validate() error {
	if s.Version != SharedContractVersion {
		return fmt.Errorf("takeon: unsupported shared site version %d", s.Version)
	}
	if !sharedID.MatchString(s.UniverseID) || !sharedID.MatchString(s.SiteID) || !sharedID.MatchString(s.LoreRevision) {
		return fmt.Errorf("takeon: invalid universe, site or lore revision ID")
	}
	if s.StyleVersion != SolarStyleVersion {
		return fmt.Errorf("takeon: unsupported shared style version %d", s.StyleVersion)
	}
	if math.IsNaN(s.Latitude) || math.IsInf(s.Latitude, 0) || s.Latitude < -90 || s.Latitude > 90 || math.IsNaN(s.Longitude) || math.IsInf(s.Longitude, 0) || s.Longitude < -180 || s.Longitude >= 180 {
		return fmt.Errorf("takeon: invalid canonical coordinates (longitude [-180,180))")
	}
	_, err := SolarProfileByID(s.BodyID)
	return err
}

func GenerateSharedWorld(q SharedWorldRequest) (SharedWorldManifest, error) {
	if err := q.Site.Validate(); err != nil {
		return SharedWorldManifest{}, err
	}
	s := q.Site
	p, _ := SolarProfileByID(s.BodyID)
	var patch SolarLanding
	var err error
	switch q.View {
	case "surface":
		patch, err = PrepareVersionedSolarLanding(s.StyleVersion, s.BodyID, s.Seed, s.Latitude, s.Longitude, q.StepDegrees, q.Width, q.Height)
	case "orbit":
		patch, err = PrepareVersionedSolarOrbit(s.StyleVersion, s.BodyID, s.Seed, s.Latitude, s.Longitude, q.StepDegrees, q.Width, q.Height)
	default:
		return SharedWorldManifest{}, fmt.Errorf("takeon: unknown shared world view %q", q.View)
	}
	if err != nil {
		return SharedWorldManifest{}, err
	}
	return SharedWorldManifest{SharedContractVersion, s, p, q.View, "stylized-game-field", patch}, nil
}

// Science delivery defines a public, answer-free transport. The shared backend
// (tickets-please) owns authentication, challenge issuance, private answer keys,
// validation, persistent receipts and replay protection. No provider writes here.
type ScienceProvenance struct {
	Provider    string `json:"provider"`
	DatasetID   string `json:"datasetId"`
	SubjectID   string `json:"subjectId"`
	Revision    string `json:"revision"`
	Attribution string `json:"attribution"`
	License     string `json:"license"`
	DataKind    string `json:"dataKind"` // observed or synthetic-training
}
type ScienceAsset struct {
	ID        string `json:"id"`
	MediaType string `json:"mediaType"`
	SHA256    string `json:"sha256"`
}
type ScienceChallenge struct {
	Version      int               `json:"version"`
	ChallengeID  string            `json:"challengeId"`
	GameID       string            `json:"gameId"`
	SiteID       string            `json:"siteId"`
	EvidenceKind string            `json:"evidenceKind"`
	Training     bool              `json:"training"`
	Provenance   ScienceProvenance `json:"provenance"`
	Assets       []ScienceAsset    `json:"assets"`
}

// Evidence is deliberately typed and asset-scoped, with normalized positions.
// The backend defines allowed evidence kinds and validates content and ownership.
type ScienceMark struct {
	AssetID string  `json:"assetId"`
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
}
type ScienceSubmission struct {
	Version     int           `json:"version"`
	ChallengeID string        `json:"challengeId"`
	RequestID   string        `json:"requestId"` // retry unchanged, server idempotency key
	Decision    string        `json:"decision"`
	Marks       []ScienceMark `json:"marks"`
}
type ScienceReceipt struct {
	Version     int    `json:"version"`
	ReceiptID   string `json:"receiptId"`
	ChallengeID string `json:"challengeId"`
	RequestID   string `json:"requestId"`
	Status      string `json:"status"` // backend-authored status; never a local score
	Training    bool   `json:"training"`
}
type ScienceRequest struct {
	GameID       string `json:"gameId"`
	SiteID       string `json:"siteId"`
	EvidenceKind string `json:"evidenceKind"`
}

// ScienceDelivery must be implemented by an authenticated backend transport.
// A local game must never mint an accepted receipt or infer a real discovery.
type ScienceDelivery interface {
	Challenge(context.Context, ScienceRequest) (ScienceChallenge, error)
	Submit(context.Context, ScienceSubmission) (ScienceReceipt, error)
	Receipt(context.Context, string) (ScienceReceipt, error) // recover by request ID after response loss
}

var digest64 = regexp.MustCompile(`^[0-9a-f]{64}$`)

func (c ScienceChallenge) Validate() error {
	if c.Version != SharedContractVersion || !sharedID.MatchString(c.ChallengeID) || !sharedID.MatchString(c.GameID) || !sharedID.MatchString(c.SiteID) || !sharedID.MatchString(c.EvidenceKind) {
		return fmt.Errorf("takeon: invalid challenge identity")
	}
	p := c.Provenance
	if p.Provider == "" || p.DatasetID == "" || p.SubjectID == "" || p.Revision == "" || p.Attribution == "" || p.License == "" {
		return fmt.Errorf("takeon: incomplete science provenance")
	}
	if p.DataKind != "observed" && p.DataKind != "synthetic-training" || p.DataKind == "synthetic-training" && !c.Training {
		return fmt.Errorf("takeon: invalid science data kind/training flag")
	}
	if len(c.Assets) == 0 || len(c.Assets) > 64 {
		return fmt.Errorf("takeon: science challenge asset count must be 1..64")
	}
	ids := map[string]bool{}
	for _, a := range c.Assets {
		if !sharedID.MatchString(a.ID) || ids[a.ID] || a.MediaType == "" || !digest64.MatchString(a.SHA256) {
			return fmt.Errorf("takeon: invalid or duplicate science asset")
		}
		ids[a.ID] = true
	}
	return nil
}

// ValidateSubmission checks shape only. It does not validate science truth,
// ownership, eligibility, freshness or acceptance; those are server-only.
func ValidateSubmission(c ScienceChallenge, s ScienceSubmission) error {
	if err := c.Validate(); err != nil {
		return err
	}
	if s.Version != SharedContractVersion || s.ChallengeID != c.ChallengeID || !sharedID.MatchString(s.RequestID) || !sharedID.MatchString(s.Decision) || len(s.Marks) > 256 {
		return fmt.Errorf("takeon: invalid science submission")
	}
	ids := map[string]bool{}
	for _, a := range c.Assets {
		ids[a.ID] = true
	}
	for _, m := range s.Marks {
		if !ids[m.AssetID] || math.IsNaN(m.X) || math.IsNaN(m.Y) || math.IsInf(m.X, 0) || math.IsInf(m.Y, 0) || m.X < 0 || m.X > 1 || m.Y < 0 || m.Y > 1 {
			return fmt.Errorf("takeon: invalid science mark")
		}
	}
	return nil
}
