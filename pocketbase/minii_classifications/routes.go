package minii_classifications

import (
	"bytes"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"io"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

//go:embed asteroid-reference.json
var knownJSON []byte

//go:embed panoptes-candidate-source.json
var candidateJSON []byte

//go:embed tess-reference.json
var tessJSON []byte

type Frame struct {
	Ordinal   int    `json:"ordinal"`
	File      string `json:"file"`
	SHA       string `json:"sha256"`
	Size      int    `json:"size"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`
	SourceURL string `json:"sourceUrl"`
}
type Ref struct {
	Frames    []Frame     `json:"frames"`
	Version   string      `json:"version"`
	Reference [][]float64 `json:"reference"`
	Lesson    string      `json:"lesson"`
}
type Candidate struct {
	Frames []Frame `json:"frames"`
}
type Acquisition struct {
	Provider        string `json:"provider"`
	ProjectID       int    `json:"projectId"`
	ProjectSlug     string `json:"projectSlug"`
	ProjectName     string `json:"projectName"`
	WorkflowID      int    `json:"workflowId"`
	WorkflowVersion string `json:"workflowVersion"`
	RetrievedAt     string `json:"retrievedAt"`
	Source          string `json:"source"`
	Records         []struct {
		Kind         string  `json:"kind"`
		SubjectID    int     `json:"subjectId"`
		SetID        int     `json:"setId"`
		ObservedDate string  `json:"observedDate"`
		GoldVerified bool    `json:"goldVerified"`
		Active       bool    `json:"activeWorkflowSet"`
		Frames       []Frame `json:"frames"`
	} `json:"records"`
}
type lesson struct {
	ID, Version string
	Subject     int
	Practice    bool
	Frames      []Frame
	Bytes       [][]byte
	Provenance  map[string]any
}
type TessData struct {
	Samples  [][]float64 `json:"samples"`
	Window   []float64   `json:"window"`
	Decision string      `json:"decision"`
	Center   *float64    `json:"event_center"`
}
type Catalog struct {
	Manifest map[string]any      `json:"manifest"`
	Records  map[string]TessData `json:"records"`
}
type tracked struct {
	Opened  bool           `json:"opened"`
	Viewed  []int          `json:"viewed"`
	Receipt map[string]any `json:"receipt"`
}
type tessRow struct {
	Key     string         `json:"key"`
	ID      string         `json:"id"`
	Receipt map[string]any `json:"receipt"`
}
type State struct {
	Known     tracked            `json:"known"`
	Candidate tracked            `json:"candidate"`
	Tess      map[string]tessRow `json:"tess"`
}

const sessionName = "ss_minii_observation_sessions"

func loadState(app core.App, user string) (*core.Record, State, error) {
	r, err := app.FindFirstRecordByFilter(sessionName, "userId={:u}", dbx.Params{"u": user})
	var s State
	if errors.Is(err, sql.ErrNoRows) {
		col, e := app.FindCollectionByNameOrId(sessionName)
		if e != nil {
			return nil, s, e
		}
		r = core.NewRecord(col)
		r.Set("userId", user)
	} else if err != nil {
		return nil, s, err
	} else if err = json.Unmarshal([]byte(r.GetString("state")), &s); err != nil {
		return nil, s, err
	}
	if s.Tess == nil {
		s.Tess = map[string]tessRow{}
	}
	return r, s, nil
}
func saveState(app core.App, r *core.Record, s State) error { r.Set("state", s); return app.Save(r) }
func auth(e *core.RequestEvent, verify func(string) (string, error)) (string, error) {
	token := strings.TrimSpace(strings.TrimPrefix(e.Request.Header.Get("Authorization"), "Bearer "))
	if token == "" || len(token) > 4096 {
		return "", errors.New("shared login required")
	}
	id, err := verify(token)
	if err != nil || id == "" || id == "anon" || len(id) > 80 {
		return "", errors.New("shared account rejected")
	}
	return id, nil
}
func public(e *core.RequestEvent, status int, v any) error {
	e.Response.Header().Set("Cache-Control", "no-store")
	e.Response.Header().Set("X-Content-Type-Options", "nosniff")
	return e.JSON(status, v)
}
func failure(e *core.RequestEvent, status int, msg string) error {
	return public(e, status, map[string]any{"message": msg})
}

type outcome struct {
	Status int
	Body   any
	Image  []byte
}

func answer(status int, b any) outcome    { return outcome{Status: status, Body: b} }
func fail(status int, msg string) outcome { return answer(status, map[string]any{"message": msg}) }
func readStrict(e *core.RequestEvent, target any) error {
	raw, err := io.ReadAll(io.LimitReader(e.Request.Body, 8193))
	if err != nil || len(raw) > 8192 {
		return errors.New("evidence too large")
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(target); err != nil {
		return err
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		return errors.New("ambiguous evidence")
	}
	return nil
}
func initLessons(dir string) (*lesson, *lesson, error) {
	if dir == "" {
		return nil, nil, nil
	}
	var k Ref
	var c Candidate
	var a Acquisition
	if json.Unmarshal(knownJSON, &k) != nil || json.Unmarshal(candidateJSON, &c) != nil {
		return nil, nil, errors.New("invalid pin")
	}
	bytes, err := os.ReadFile(filepath.Join(dir, "panoptes-acquisition.json"))
	if err != nil {
		return nil, nil, err
	}
	if len(bytes) > 32_000 || json.Unmarshal(bytes, &a) != nil || a.Provider != "Zooniverse Panoptes" || a.ProjectID != 19413 || a.ProjectSlug != "fulsdavid/the-daily-minor-planet" || a.WorkflowID != 22354 || len(a.Records) != 2 || a.WorkflowVersion == "" {
		return nil, nil, errors.New("invalid archive provenance")
	}
	if _, err = time.Parse(time.RFC3339Nano, a.RetrievedAt); err != nil {
		return nil, nil, errors.New("invalid retrieval timestamp")
	}
	var known, cand *lesson
	for _, r := range a.Records {
		var pins []Frame
		var l lesson
		if r.Kind == "known" && r.SubjectID == 123233252 && r.GoldVerified {
			pins = k.Frames
			l = lesson{ID: k.Lesson, Version: k.Version, Subject: r.SubjectID, Practice: true}
		} else if r.Kind == "candidate" && r.SubjectID == 128047149 && r.SetID == 149187 && !r.GoldVerified && r.Active {
			pins = c.Frames
			l = lesson{ID: "asteroid-candidate-review-01", Version: "dmp-panoptes-review-v1", Subject: r.SubjectID}
		} else {
			return nil, nil, errors.New("unexpected archive record")
		}
		if len(pins) != 4 || len(r.Frames) != 4 {
			return nil, nil, errors.New("missing archive frames")
		}
		l.Provenance = map[string]any{"provider": a.Provider, "project": a.ProjectName, "projectId": a.ProjectID, "workflow": a.WorkflowID, "workflowVersion": a.WorkflowVersion, "task": "T0", "subject": r.SubjectID, "subjectSet": r.SetID, "observedDate": r.ObservedDate, "source": a.Source, "retrievedAt": a.RetrievedAt, "orderedFrames": true, "preciseCadence": false, "coordinateSystem": "prepared image pixels", "activeWorkflowSet": r.Active, "goldVerified": r.GoldVerified, "ungraded": !r.GoldVerified}
		for i, f := range r.Frames {
			pin := pins[i]
			name := fmt.Sprintf("candidate-%d.png", i+1)
			if l.Practice {
				name = pin.File
			}
			if f.File != name || f.SHA != pin.SHA || f.Size != pin.Size || f.Width != 790 || f.Height != 790 || f.Ordinal != i+1 || !strings.HasPrefix(f.SourceURL, "https://panoptes-uploads.zooniverse.org/subject_location/") || (!l.Practice && f.SourceURL != pin.SourceURL) {
				return nil, nil, errors.New("source pin mismatch")
			}
			b, e := os.ReadFile(filepath.Join(dir, name))
			if e != nil || len(b) != pin.Size || hash(b) != pin.SHA {
				return nil, nil, errors.New("verified source unavailable")
			}
			l.Frames = append(l.Frames, f)
			l.Bytes = append(l.Bytes, b)
		}
		if l.Practice {
			known = &l
		} else {
			cand = &l
		}
	}
	if known == nil || cand == nil {
		return nil, nil, errors.New("incomplete archive")
	}
	return known, cand, nil
}
func keyFor(user string) string { return opaque("minii-review-owner:"+user, 32) }
func (l *lesson) challenge(user string) string {
	token := keyFor(user)
	if l.Practice {
		return opaque(token+":"+l.Version+":"+l.ID, 24)
	}
	shas := []string{}
	for _, f := range l.Frames {
		shas = append(shas, f.SHA)
	}
	return opaque(token+":"+l.Version+":"+strconv.Itoa(l.Subject)+":"+strings.Join(shas, ":"), 24)
}
func (l *lesson) frames(user string) []map[string]any {
	frames := []map[string]any{}
	for i, f := range l.Frames {
		id := opaque(l.challenge(user)+":"+strconv.Itoa(i), 24)
		if l.Practice {
			id = opaque(keyFor(user)+":"+l.Version+":"+strconv.Itoa(i), 24)
		}
		frames = append(frames, map[string]any{"id": id, "ordinal": i + 1, "width": f.Width, "height": f.Height})
	}
	return frames
}
func (l *lesson) receipt(user, decision, assessment string, marks int) map[string]any {
	seed := keyFor(user) + ":receipt:" + l.ID
	if !l.Practice {
		seed += ":" + strconv.Itoa(l.Subject)
	}
	r := map[string]any{"id": opaque(seed, 24), "lesson": l.ID, "version": l.Version, "assessment": assessment, "practice": l.Practice, "light": 0, "campaignCredit": false, "partnerSubmitted": false, "frameCount": 4, "provenance": l.Provenance}
	if l.Practice {
		r["reference"] = "Known object (141784) 2002 NV13"
	} else {
		r["decision"] = decision
		r["reviewOnly"] = true
		r["scienceValidated"] = false
		r["markedFrames"] = marks
	}
	return r
}

type rawMark struct {
	FrameID string   `json:"frameId"`
	X       *float64 `json:"x"`
	Y       *float64 `json:"y"`
	RefX    *float64 `json:"refX"`
	RefY    *float64 `json:"refY"`
}
type asteroidInput struct {
	Challenge string    `json:"challengeId"`
	Request   string    `json:"requestId"`
	Decision  string    `json:"decision"`
	Marks     []rawMark `json:"marks"`
}

func markOK(p *float64) bool { return p != nil && finite(*p) && *p >= 0 && *p <= 1 }
func asteroidSubmit(app core.App, user string, l *lesson, row *tracked, input asteroidInput) (outcome, error) {
	if input.Challenge != l.challenge(user) || !requestID.MatchString(input.Request) || len(input.Marks) > 4 || input.Marks == nil {
		return fail(400, "Invalid evidence."), nil
	}
	if l.Practice {
		if (input.Decision != "motion" && input.Decision != "no_motion") || len(input.Marks) != 4 {
			return fail(400, "View and mark all four images."), nil
		}
	} else if (input.Decision != "yes" && input.Decision != "no") || (input.Decision == "yes" && len(input.Marks) != 4) {
		return fail(400, "Mark both sources in all four images before choosing Yes."), nil
	}
	if len(row.Viewed) != 4 {
		return fail(400, "View all four images."), nil
	}
	frames := l.frames(user)
	marks := []Mark{}
	used := map[int]bool{}
	for _, m := range input.Marks {
		n := 0
		for i, f := range frames {
			if f["id"] == m.FrameID {
				n = i + 1
			}
		}
		if n == 0 || used[n] || !markOK(m.X) || !markOK(m.Y) || !markOK(m.RefX) || !markOK(m.RefY) || math.Hypot(*m.X-*m.RefX, *m.Y-*m.RefY)*790 < 20 {
			return fail(400, "Invalid or duplicate exposure / mark coordinates."), nil
		}
		used[n] = true
		marks = append(marks, Mark{n, *m.X, *m.Y, *m.RefX, *m.RefY})
	}
	sort.Slice(marks, func(i, j int) bool { return marks[i].Ordinal < marks[j].Ordinal })
	assessment := "local_candidate_review_recorded"
	result := map[string]any{"status": "recorded"}
	accepted := true
	if l.Practice {
		var k Ref
		json.Unmarshal(knownJSON, &k)
		bad := []map[string]any{}
		for i, m := range marks {
			r := k.Reference[i]
			target := math.Hypot(m.X*790-r[0], m.Y*790-r[1]) <= 5.5
			star := math.Hypot(m.RefX*790-r[2], m.RefY*790-r[3]) <= 6
			if !target || !star {
				field := "both"
				if target {
					field = "star"
				} else if star {
					field = "target"
				}
				bad = append(bad, map[string]any{"ordinal": i + 1, "field": field})
			}
		}
		a, b := marks[0], marks[3]
		dx, dy := (b.X-b.RefX-a.X+a.RefX)*790, (b.Y-b.RefY-a.Y+a.RefY)*790
		r, s := k.Reference[0], k.Reference[3]
		ex, ey := s[0]-s[2]-r[0]+r[2], s[1]-s[3]-r[1]+r[3]
		mag := math.Hypot(dx, dy)
		proj := (dx*ex + dy*ey) / math.Hypot(ex, ey)
		direction := proj >= 4.5 && mag >= 4.5 && mag <= 25 && proj/mag >= .74
		accepted = input.Decision == "motion" && len(bad) == 0 && direction
		assessment = "known_motion_reference_matched"
		result["status"] = "accepted"
		if !accepted {
			assessment = "reference_mismatch"
			result = map[string]any{"status": "review", "message": "Review the marked frame pairs and compare their relative shift; try again.", "reviewFrames": bad, "reviewMotion": !direction}
		}
	}
	if accepted {
		result["receipt"] = l.receipt(user, input.Decision, assessment, len(marks))
	}
	in := Input{ChallengeID: input.Challenge, RequestID: strings.ToLower(input.Request), Adapter: "asteroid", Version: l.Version, SubjectID: strconv.Itoa(l.Subject), Decision: input.Decision, Assessment: assessment, Practice: l.Practice, Provenance: l.Provenance, Annotations: Annotation{Tool: "paired_points", CoordinateSystem: "normalized full source raster, origin top-left, x/y in [0,1]", Marks: marks}, SourceManifest: map[string]any{"sourceType": "original_ordered_panoptes_png", "frames": l.Frames}, Outcome: result}
	if row.Receipt != nil {
		old, err := lookup(app, user, in.RequestID)
		if err != nil {
			return outcome{}, err
		}
		if old == nil {
			return fail(409, "Already assessed."), nil
		}
	}
	artifacts := []Artifact{}
	for i, b := range l.Bytes {
		var mark *Mark
		for j := range marks {
			if marks[j].Ordinal == i+1 {
				mark = &marks[j]
			}
		}
		a, e := frameArtifact(b, mark)
		if e != nil {
			return outcome{}, e
		}
		artifacts = append(artifacts, a)
	}
	stored, err := commit(app, user, in, artifacts)
	if errors.Is(err, errRate) {
		return fail(429, "Pause briefly before another classification."), nil
	}
	if errors.Is(err, errConflict) {
		return fail(409, "Request conflicts with previous evidence."), nil
	}
	if err != nil {
		return outcome{}, err
	}
	if r, ok := stored["receipt"].(map[string]any); ok {
		row.Receipt = r
	}
	return answer(200, stored), nil
}

type tessInput struct {
	Challenge string `json:"challengeId"`
	Request   string `json:"requestId"`
	Decision  string `json:"decision"`
	Start     string `json:"start"`
	End       string `json:"end"`
}

func tessSubmit(app core.App, user string, c Catalog, s *State, input tessInput) (outcome, error) {
	var key string
	var row tessRow
	for k, r := range s.Tess {
		if r.ID == input.Challenge {
			key = k
			row = r
		}
	}
	if key == "" {
		return fail(404, "Review window unavailable."), nil
	}
	if !requestID.MatchString(input.Request) || !(input.Decision == "transit" || input.Decision == "no_signal" || input.Decision == "uncertain") {
		return fail(400, "Invalid evidence."), nil
	}
	a, err1 := strconv.ParseFloat(input.Start, 64)
	b, err2 := strconv.ParseFloat(input.End, 64)
	data := c.Records[row.Key]
	if err1 != nil || err2 != nil || !finite(a) || !finite(b) || !(input.Decision == "transit" && a >= data.Window[0] && b <= data.Window[1] && b-a >= .018 && b-a <= .27 || input.Decision != "transit" && a == 0 && b == 0) {
		return fail(400, "Invalid evidence bounds."), nil
	}
	mapN, sector := 1, 0
	parts := strings.Split(key, ":")
	if len(parts) == 2 {
		mapN, _ = strconv.Atoi(parts[0])
		sector, _ = strconv.Atoi(parts[1])
	} else {
		sector, _ = strconv.Atoi(key)
	}
	transit := input.Decision == "transit" && data.Decision == "transit" && data.Center != nil && a <= *data.Center-.006 && b >= *data.Center+.006 && math.Abs((a+b)/2-*data.Center) < .085
	negative := input.Decision == "no_signal" && data.Decision == "no_signal"
	accepted := transit || negative
	assessment := "reference_mismatch"
	result := map[string]any{"status": "review", "message": "Mark does not match the reference. Review and try again."}
	if accepted {
		light := 0
		assessment = "catalog_consistent_event"
		if negative {
			assessment = "no_detection_in_window"
			light = 1
		}
		r := map[string]any{"id": row.ID, "sector": sector, "version": c.Manifest["dataset_version"], "assessment": assessment, "light": light, "partnerSubmitted": false}
		if mapN == 2 {
			r["map"] = mapN
		}
		result = map[string]any{"status": "accepted", "receipt": r}
	}
	provenance := map[string]any{}
	for k, v := range c.Manifest {
		if k != "ephemeris_midpoint_btjd" && k != "ephemeris_period_days" && k != "catalog" {
			provenance[k] = v
		}
	}
	version, _ := c.Manifest["dataset_version"].(string)
	in := Input{ChallengeID: row.ID, RequestID: strings.ToLower(input.Request), Adapter: "tess", Version: version, SubjectID: "TIC-261136679-S1", Decision: input.Decision, Assessment: assessment, Practice: true, Provenance: provenance, Annotations: Annotation{Tool: "time_range", CoordinateSystem: "BTJD (days)", Decision: input.Decision, Start: a, End: b, Window: data.Window, Samples: data.Samples, Map: mapN, Sector: sector}, SourceManifest: map[string]any{"sourceType": "measured_flux_series", "sourceUrl": c.Manifest["url"], "originalFitsSha256": c.Manifest["sha256"], "sampleCount": len(data.Samples), "renderedNotOriginalImage": true}, Outcome: result}
	if row.Receipt != nil {
		old, e := lookup(app, user, in.RequestID)
		if e != nil {
			return outcome{}, e
		}
		if old == nil {
			return fail(409, "Already charted."), nil
		}
	}
	art, err := tessArtifact(in.Annotations)
	if err != nil {
		return outcome{}, err
	}
	stored, err := commit(app, user, in, []Artifact{art})
	if errors.Is(err, errRate) {
		return fail(429, "Pause briefly before another classification."), nil
	}
	if errors.Is(err, errConflict) {
		return fail(409, "Request conflicts with previous evidence."), nil
	}
	if err != nil {
		return outcome{}, err
	}
	if r, ok := stored["receipt"].(map[string]any); ok {
		row.Receipt = r
		s.Tess[key] = row
	}
	return answer(200, stored), nil
}

// Register uses the existing shared backend token verifier, NEVER local anonymous or admin identity.
func Register(app core.App, se *core.ServeEvent, verify func(string) (string, error)) error {
	var c Catalog
	if err := json.Unmarshal(tessJSON, &c); err != nil {
		return err
	}
	known, candidate, err := initLessons(os.Getenv("MINII_PANOPTES_ARCHIVE_DIR"))
	if err != nil {
		app.Logger().Warn("Minii Panoptes archive unavailable; TESS and other game routes unaffected", "error", err)
		known = nil
		candidate = nil
	}
	handle := func(e *core.RequestEvent, fn func(core.App, string, *State) (outcome, error)) error {
		user, err := auth(e, verify)
		if err != nil {
			return failure(e, 401, "Sign in with your shared account.")
		}
		var o outcome
		err = app.RunInTransaction(func(tx core.App) error {
			row, s, e := loadState(tx, user)
			if e != nil {
				return e
			}
			before := string(asJSON(s))
			o, e = fn(tx, user, &s)
			if e != nil {
				return e
			}
			if o.Status == 200 && before != string(asJSON(s)) {
				return saveState(tx, row, s)
			}
			return nil
		})
		if err != nil {
			app.Logger().Error("Minii classification transaction failed", "error", err)
			return failure(e, 503, "Evidence storage unavailable. Retry.")
		}
		if o.Image != nil {
			e.Response.Header().Set("Cache-Control", "no-store")
			e.Response.Header().Set("X-Content-Type-Options", "nosniff")
			return e.Blob(200, "image/png", o.Image)
		}
		return public(e, o.Status, o.Body)
	}
	g := se.Router.Group("/api/minii/science/v1")
	g.GET("/receipts", func(e *core.RequestEvent) error {
		return handle(e, func(_ core.App, _ string, s *State) (outcome, error) {
			rows := []any{}
			for _, r := range s.Tess {
				if r.Receipt != nil {
					rows = append(rows, r.Receipt)
				}
			}
			return answer(200, map[string]any{"receipts": rows}), nil
		})
	})
	g.POST("/challenge", func(e *core.RequestEvent) error {
		var b struct {
			Sector  int    `json:"sector"`
			Map     int    `json:"map"`
			Adapter string `json:"adapter"`
		}
		if readStrict(e, &b) != nil {
			return failure(e, 400, "Invalid challenge.")
		}
		if b.Map == 0 {
			b.Map = 1
		}
		return handle(e, func(_ core.App, user string, s *State) (outcome, error) {
			if b.Sector < 1 || b.Sector > 10 || (b.Map != 1 && b.Map != 2) || b.Adapter != "archive" {
				return fail(400, "Invalid sector."), nil
			}
			if b.Map == 2 {
				for i := 1; i <= 10; i++ {
					if s.Tess[strconv.Itoa(i)].Receipt == nil {
						return fail(409, "Complete previous map first."), nil
					}
				}
			}
			key := strconv.Itoa(b.Sector)
			if b.Map == 2 {
				key = "2:" + key
			}
			r, ok := s.Tess[key]
			if !ok {
				count := 0
				for k := range s.Tess {
					if (b.Map == 1 && !strings.Contains(k, ":")) || (b.Map == 2 && strings.HasPrefix(k, "2:")) {
						count++
					}
				}
				kind := "event"
				if count%2 == 1 {
					kind = "control"
				}
				r = tessRow{Key: kind, ID: opaque(keyFor(user)+key, 15)}
				s.Tess[key] = r
			}
			d := c.Records[r.Key]
			return answer(200, map[string]any{"challengeId": r.ID, "sector": b.Sector, "version": c.Manifest["dataset_version"], "samples": d.Samples, "window": d.Window, "provenance": map[string]any{"tic": 261136679, "sector": 1}, "receipt": r.Receipt}), nil
		})
	})
	g.POST("/evidence", func(e *core.RequestEvent) error {
		var b tessInput
		if readStrict(e, &b) != nil {
			return failure(e, 400, "Invalid evidence.")
		}
		return handle(e, func(tx core.App, user string, s *State) (outcome, error) { return tessSubmit(tx, user, c, s, b) })
	})
	for _, mode := range []string{"known", "candidate"} {
		mode := mode
		prefix := "/asteroid"
		l := known
		if mode == "candidate" {
			prefix += "/candidate"
			l = candidate
		}
		pick := func(s *State) *tracked {
			if mode == "candidate" {
				return &s.Candidate
			}
			return &s.Known
		}
		guarded := func(e *core.RequestEvent, action func(core.App, string, *tracked) (outcome, error)) error {
			if l == nil {
				return failure(e, 404, "Verified Panoptes archive unavailable.")
			}
			return handle(e, func(tx core.App, u string, s *State) (outcome, error) {
				if mode == "candidate" && s.Known.Receipt == nil {
					return fail(409, "Complete known reference first."), nil
				}
				return action(tx, u, pick(s))
			})
		}
		g.GET(prefix+"/status", func(e *core.RequestEvent) error {
			return guarded(e, func(_ core.App, _ string, row *tracked) (outcome, error) {
				r := map[string]any{"available": true, "completed": row.Receipt != nil, "receipt": row.Receipt}
				if mode == "known" {
					r["candidateAvailable"] = candidate != nil
				}
				return answer(200, r), nil
			})
		})
		g.POST(prefix+"/challenge", func(e *core.RequestEvent) error {
			var b struct {
				Lesson string `json:"lesson"`
			}
			if readStrict(e, &b) != nil {
				return failure(e, 400, "Invalid lesson.")
			}
			return guarded(e, func(_ core.App, u string, row *tracked) (outcome, error) {
				if b.Lesson != l.ID {
					return fail(400, "Unknown lesson."), nil
				}
				row.Opened = true
				return answer(200, map[string]any{"challengeId": l.challenge(u), "lesson": l.ID, "version": l.Version, "provenance": l.Provenance, "frames": l.frames(u), "practice": l.Practice, "reviewOnly": !l.Practice, "partnerSubmitted": false, "receipt": row.Receipt}), nil
			})
		})
		g.GET(prefix+"/frame/{challenge}/{frame}", func(e *core.RequestEvent) error {
			return guarded(e, func(_ core.App, u string, row *tracked) (outcome, error) {
				if !row.Opened || l.challenge(u) != e.Request.PathValue("challenge") {
					return fail(404, "Frame unavailable."), nil
				}
				for i, f := range l.frames(u) {
					if f["id"] == e.Request.PathValue("frame") {
						found := false
						for _, n := range row.Viewed {
							if n == i {
								found = true
							}
						}
						if !found {
							row.Viewed = append(row.Viewed, i)
						}
						return outcome{Status: 200, Image: l.Bytes[i]}, nil
					}
				}
				return fail(404, "Frame unavailable."), nil
			})
		})
		g.POST(prefix+"/evidence", func(e *core.RequestEvent) error {
			var b asteroidInput
			if readStrict(e, &b) != nil {
				return failure(e, 400, "Invalid evidence.")
			}
			return guarded(e, func(tx core.App, u string, row *tracked) (outcome, error) {
				if !row.Opened {
					return fail(404, "Open the archive first."), nil
				}
				return asteroidSubmit(tx, u, l, row, b)
			})
		})
	}
	// Owner-only record and protected file routes authenticate by the same shared hub.
	records := se.Router.Group("/api/minii/classifications/v1")
	records.GET("", func(e *core.RequestEvent) error {
		u, err := auth(e, verify)
		if err != nil {
			return failure(e, 401, "Sign in with your shared account.")
		}
		rows, err := app.FindRecordsByFilter(classifications, "userId={:u}", "-created", 100, 0, dbx.Params{"u": u})
		if err != nil {
			return failure(e, 503, "Evidence unavailable.")
		}
		return public(e, 200, map[string]any{"items": rows})
	})
	get := func(e *core.RequestEvent) (*core.Record, error) {
		u, err := auth(e, verify)
		if err != nil {
			return nil, err
		}
		return app.FindFirstRecordByFilter(classifications, "userId={:u} && id={:id}", dbx.Params{"u": u, "id": e.Request.PathValue("id")})
	}
	records.GET("/{id}", func(e *core.RequestEvent) error {
		r, err := get(e)
		if err != nil {
			return failure(e, 404, "Evidence unavailable.")
		}
		return public(e, 200, r)
	})
	records.GET("/{id}/file/{kind}/{ordinal}", func(e *core.RequestEvent) error {
		r, err := get(e)
		if err != nil {
			return failure(e, 404, "Evidence unavailable.")
		}
		field := "sourceImages"
		if e.Request.PathValue("kind") == "annotated" {
			field = "annotatedImages"
		} else if e.Request.PathValue("kind") != "source" {
			return failure(e, 404, "Image unavailable.")
		}
		n, err := strconv.Atoi(e.Request.PathValue("ordinal"))
		files := r.GetStringSlice(field)
		if err != nil || n < 1 || n > len(files) {
			return failure(e, 404, "Image unavailable.")
		}
		fs, err := app.NewFilesystem()
		if err != nil {
			return failure(e, 503, "Image unavailable.")
		}
		defer fs.Close()
		rd, err := fs.GetFile(r.BaseFilesPath() + "/" + files[n-1])
		if err != nil {
			return failure(e, 404, "Image unavailable.")
		}
		defer rd.Close()
		b, err := io.ReadAll(io.LimitReader(rd, 4_000_001))
		if err != nil || len(b) > 4_000_000 {
			return failure(e, 503, "Image unavailable.")
		}
		e.Response.Header().Set("Cache-Control", "no-store")
		e.Response.Header().Set("X-Content-Type-Options", "nosniff")
		return e.Blob(200, "image/png", b)
	})
	return nil
}
