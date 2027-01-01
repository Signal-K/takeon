package minii_classifications

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"regexp"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"
)

const classifications = "ss_minii_classifications"

var requestID = regexp.MustCompile("^[0-9a-fA-F]{32}$")

func hash(b []byte) string          { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func asJSON(v any) []byte           { b, _ := json.Marshal(v); return b }
func opaque(s string, n int) string { return hash([]byte(s))[:n] }

type Mark struct {
	Ordinal int     `json:"ordinal"`
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	RefX    float64 `json:"refX"`
	RefY    float64 `json:"refY"`
}
type Annotation struct {
	Tool             string      `json:"tool"`
	CoordinateSystem string      `json:"coordinateSystem"`
	Decision         string      `json:"decision,omitempty"`
	Start            float64     `json:"start"`
	End              float64     `json:"end"`
	Window           []float64   `json:"window,omitempty"`
	Samples          [][]float64 `json:"samples,omitempty"`
	Map              int         `json:"map,omitempty"`
	Sector           int         `json:"sector,omitempty"`
	Marks            []Mark      `json:"marks"`
}
type Input struct {
	ChallengeID    string         `json:"challengeId"`
	RequestID      string         `json:"requestId"`
	Adapter        string         `json:"adapter"`
	Version        string         `json:"datasetVersion"`
	SubjectID      string         `json:"subjectId"`
	Decision       string         `json:"decision"`
	Assessment     string         `json:"assessment"`
	Practice       bool           `json:"practice"`
	Provenance     map[string]any `json:"provenance"`
	Annotations    Annotation     `json:"annotations"`
	SourceManifest map[string]any `json:"sourceManifest"`
	Outcome        map[string]any `json:"outcome"`
}
type Artifact struct {
	Raw, Annotated []byte
	Width, Height  int
}

func fileHash(b []byte) string { return hash(b) }
func line(i *image.RGBA, x0, y0, x1, y1 int, c color.Color) {
	dx := int(math.Abs(float64(x1 - x0)))
	dy := -int(math.Abs(float64(y1 - y0)))
	sx, sy := -1, -1
	if x0 < x1 {
		sx = 1
	}
	if y0 < y1 {
		sy = 1
	}
	err := dx + dy
	for {
		i.Set(x0, y0, c)
		if x0 == x1 && y0 == y1 {
			break
		}
		e := 2 * err
		if e >= dy {
			err += dy
			x0 += sx
		}
		if e <= dx {
			err += dx
			y0 += sy
		}
	}
}
func circle(i *image.RGBA, x, y, r int, c color.Color) {
	for dx := -r - 2; dx <= r+2; dx++ {
		for dy := -r - 2; dy <= r+2; dy++ {
			d := dx*dx + dy*dy
			if d >= (r-2)*(r-2) && d <= r*r {
				i.Set(x+dx, y+dy, c)
			}
		}
	}
	line(i, x-3, y, x+3, y, c)
	line(i, x, y-3, x, y+3, c)
}
func clone(i image.Image) *image.RGBA {
	a := image.NewRGBA(i.Bounds())
	draw.Draw(a, a.Bounds(), i, i.Bounds().Min, draw.Src)
	return a
}
func encode(i image.Image) ([]byte, error) {
	var b bytes.Buffer
	err := png.Encode(&b, i)
	return b.Bytes(), err
}
func frameArtifact(src []byte, mark *Mark) (Artifact, error) {
	cfg, err := png.DecodeConfig(bytes.NewReader(src))
	if err != nil || cfg.Width != 790 || cfg.Height != 790 || len(src) > 4_000_000 {
		return Artifact{}, errors.New("invalid verified raster")
	}
	im, err := png.Decode(bytes.NewReader(src))
	if err != nil {
		return Artifact{}, err
	}
	out := clone(im)
	if mark != nil {
		x, y, rx, ry := int(mark.X*790), int(mark.Y*790), int(mark.RefX*790), int(mark.RefY*790)
		line(out, x, y, rx, ry, color.RGBA{90, 190, 240, 255})
		circle(out, x, y, 10, color.RGBA{30, 255, 160, 255})
		circle(out, rx, ry, 10, color.RGBA{255, 200, 70, 255})
	}
	b, err := encode(out)
	return Artifact{src, b, 790, 790}, err
}
func label(i *image.RGBA, x, y int, s string, c color.Color) {
	d := font.Drawer{Dst: i, Src: image.NewUniform(c), Face: basicfont.Face7x13, Dot: fixed.P(x, y)}
	d.DrawString(s)
}
func tessArtifact(a Annotation) (Artifact, error) {
	if len(a.Samples) != 70 || len(a.Window) != 2 || !(a.Window[1] > a.Window[0]) {
		return Artifact{}, errors.New("invalid measured sample shape")
	}
	lo, hi := math.Inf(1), math.Inf(-1)
	for _, p := range a.Samples {
		if len(p) != 3 || !finite(p[0]) || !finite(p[1]) || !finite(p[2]) || p[0] < a.Window[0] || p[0] > a.Window[1] || p[2] < 1 {
			return Artifact{}, errors.New("invalid measured sample")
		}
		lo = math.Min(lo, p[1])
		hi = math.Max(hi, p[1])
	}
	lo -= .00003
	hi += .00003
	bg, ink, grid, curve := color.RGBA{243, 248, 251, 255}, color.RGBA{14, 35, 54, 255}, color.RGBA{180, 198, 207, 255}, color.RGBA{18, 88, 151, 255}
	im := image.NewRGBA(image.Rect(0, 0, 1200, 720))
	draw.Draw(im, im.Bounds(), image.NewUniform(bg), image.Point{}, draw.Src)
	x := func(t float64) int { return 90 + int((t-a.Window[0])/(a.Window[1]-a.Window[0])*1050) }
	y := func(f float64) int { return 620 - int((f-lo)/(hi-lo)*480) }
	label(im, 90, 34, "NASA TESS SPOC | TIC 261136679 | sector 1", ink)
	label(im, 90, 66, "Measured median PDCSAP flux (normalized); QUALITY=0 | BTJD", ink)
	for n := 0; n <= 5; n++ {
		yy := 140 + n*96
		xx := 90 + n*210
		line(im, 90, yy, 1140, yy, grid)
		line(im, xx, 140, xx, 620, grid)
		label(im, 12, yy+6, fmt.Sprintf("%.6f", hi-(hi-lo)*float64(n)/5), ink)
		label(im, xx-20, 646, fmt.Sprintf("%.3f", a.Window[0]+(a.Window[1]-a.Window[0])*float64(n)/5), ink)
	}
	for n, p := range a.Samples {
		xx, yy := x(p[0]), y(p[1])
		if n > 0 {
			q := a.Samples[n-1]
			line(im, x(q[0]), y(q[1]), xx, yy, curve)
		}
		circle(im, xx, yy, 3, curve)
	}
	raw, err := encode(im)
	if err != nil {
		return Artifact{}, err
	}
	out := clone(im)
	if a.Decision == "transit" {
		left, right := x(a.Start), x(a.End)
		if left < 90 || right > 1140 || right <= left {
			return Artifact{}, errors.New("range outside data")
		}
		draw.Draw(out, image.Rect(left, 140, right, 621), image.NewUniform(color.RGBA{20, 120, 80, 70}), image.Point{}, draw.Over)
		line(out, left, 140, left, 620, color.RGBA{0, 110, 72, 255})
		line(out, right, 140, right, 620, color.RGBA{0, 110, 72, 255})
	}
	label(out, 90, 685, "Player decision: "+a.Decision, ink)
	annotated, err := encode(out)
	return Artifact{raw, annotated, 1200, 720}, err
}
func finite(x float64) bool { return !math.IsInf(x, 0) && !math.IsNaN(x) }

var errConflict = errors.New("classification request conflicts with committed evidence")
var errRate = errors.New("classification rate exceeded")

func lookup(app core.App, user, request string) (*core.Record, error) {
	r, e := app.FindFirstRecordByFilter(classifications, "userId={:user} && requestId={:id}", dbx.Params{"user": user, "id": request})
	if errors.Is(e, sql.ErrNoRows) {
		return nil, nil
	}
	return r, e
}

// commit must be executed inside the caller's existing database transaction. No HTTP calls.
func commit(app core.App, owner string, in Input, artifacts []Artifact) (map[string]any, error) {
	if owner == "" || owner == "anon" || !requestID.MatchString(in.RequestID) || len(artifacts) < 1 || len(artifacts) > 4 {
		return nil, errors.New("invalid canonical classification")
	}
	digest := hash(asJSON(struct {
		Challenge, Adapter, Version, Subject, Decision string
		Annotations                                    Annotation
	}{in.ChallengeID, in.Adapter, in.Version, in.SubjectID, in.Decision, in.Annotations}))
	old, err := lookup(app, owner, in.RequestID)
	if err != nil {
		return nil, err
	}
	if old != nil {
		if old.GetString("commandDigest") != digest {
			return nil, errConflict
		}
		var outcome map[string]any
		err = json.Unmarshal([]byte(old.GetString("outcome")), &outcome)
		return outcome, err
	}
	recent, err := app.FindRecordsByFilter(classifications, "userId={:u} && created > {:since}", "", 12, 0, dbx.Params{"u": owner, "since": time.Now().UTC().Add(-time.Minute).Format("2006-01-02 15:04:05.000Z")})
	if err != nil {
		return nil, err
	}
	if len(recent) >= 12 {
		return nil, errRate
	}
	col, err := app.FindCollectionByNameOrId(classifications)
	if err != nil {
		return nil, err
	}
	r := core.NewRecord(col)
	values := map[string]any{"userId": owner, "challengeId": in.ChallengeID, "requestId": in.RequestID, "commandDigest": digest, "adapter": in.Adapter, "datasetVersion": in.Version, "subjectId": in.SubjectID, "decision": in.Decision, "assessment": in.Assessment, "practice": in.Practice, "reviewOnly": true, "scienceValidated": false, "partnerSubmitted": false, "campaignCredit": false, "provenance": in.Provenance, "annotations": in.Annotations, "sourceManifest": in.SourceManifest, "outcome": in.Outcome}
	for k, v := range values {
		r.Set(k, v)
	}
	rawFiles, annotatedFiles := []*filesystem.File{}, []*filesystem.File{}
	manifest := []map[string]any{}
	for i, a := range artifacts {
		if len(a.Raw) > 4_000_000 || len(a.Annotated) > 4_000_000 {
			return nil, errors.New("image exceeds limit")
		}
		raw, e := filesystem.NewFileFromBytes(a.Raw, fmt.Sprintf("source-%d.png", i+1))
		if e != nil {
			return nil, e
		}
		annotated, e := filesystem.NewFileFromBytes(a.Annotated, fmt.Sprintf("annotated-%d.png", i+1))
		if e != nil {
			return nil, e
		}
		rawFiles = append(rawFiles, raw)
		annotatedFiles = append(annotatedFiles, annotated)
		manifest = append(manifest, map[string]any{"ordinal": i + 1, "width": a.Width, "height": a.Height, "sourceSha256": fileHash(a.Raw), "annotatedSha256": fileHash(a.Annotated), "sourceSize": len(a.Raw), "annotatedSize": len(a.Annotated)})
	}
	context := "full prepared source raster"
	if in.Adapter == "tess" {
		context = "measured time-flux plot, not source observation image"
	}
	r.Set("sourceImages", rawFiles)
	r.Set("annotatedImages", annotatedFiles)
	r.Set("renderManifest", map[string]any{"renderer": "minii-canonical-evidence-go-v1", "coordinateContext": context, "frames": manifest})
	if err = app.Save(r); err != nil {
		return nil, err
	}
	return in.Outcome, nil
}
