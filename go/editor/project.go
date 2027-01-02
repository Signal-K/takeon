// Package editor is a local game-repository authoring service, not a deployment
// service. It reads only explicitly supported game content and never executes it.
package editor

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	takeon "github.com/Signal-K/takeon-go"
	"github.com/Signal-K/takeon-go/authoring"
)

const ProjectVersion = 1
const maxFile = 2 << 20
const maxFiles = 512

var id = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$`)
var digestPattern = regexp.MustCompile(`^[a-f0-9]{64}$`)
var segmentPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)
var categories = []string{"scenes", "levels", "missions", "components"}

type Pin struct {
	Revision  string `json:"revision"`
	Integrity string `json:"integrity"`
}
type Project struct {
	SchemaVersion   int    `json:"schemaVersion"`
	GameID          string `json:"gameId"`
	Module          Pin    `json:"module"`
	RegistryVersion string `json:"registryVersion"`
}
type World struct {
	System takeon.SystemRequest `json:"system"`
	Sites  []authoring.Site     `json:"sites"`
}
type Component struct {
	ID         string           `json:"id"`
	Template   string           `json:"template"`
	Parameters authoring.Params `json:"parameters"`
}
type Mission struct {
	ID         string   `json:"id"`
	LevelIDs   []string `json:"levelIds"`
	Requires   []string `json:"requires"`
	Components []string `json:"components"`
}
type FileEntry struct {
	Path     string `json:"path"`
	Kind     string `json:"kind"`
	ID       string `json:"id"`
	SHA256   string `json:"sha256"`
	Editable bool   `json:"editable"`
}
type Snapshot struct {
	Revision   string             `json:"revision"`
	Project    Project            `json:"project"`
	Files      []FileEntry        `json:"files"`
	Manifest   authoring.Manifest `json:"manifest"`
	Missions   []Mission          `json:"missions"`
	Components []Component        `json:"components"`
	Registry   authoring.Registry `json:"registry"`
}
type Editor struct {
	root     *os.Root
	expected Pin
	mu       sync.Mutex
}

func Open(repo string, expected Pin) (*Editor, error) {
	if expected.Revision == "" || !digestPattern.MatchString(expected.Integrity) {
		return nil, fmt.Errorf("editor: trusted module pin required")
	}
	st, err := os.Lstat(repo)
	if err != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("editor: game repo must be a real directory")
	}
	root, err := os.OpenRoot(repo)
	if err != nil {
		return nil, err
	}
	e := &Editor{root: root, expected: expected}
	if _, err = e.scan(nil); err != nil {
		root.Close()
		return nil, err
	}
	return e, nil
}
func (e *Editor) Close() error { return e.root.Close() }
func hash(b []byte) string     { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func validPath(p string) bool {
	if p == "." || !fs.ValidPath(p) || path.Clean(p) != p || len(p) > 1024 {
		return false
	}
	for _, part := range strings.Split(p, "/") {
		if !segmentPattern.MatchString(part) {
			return false
		}
	}
	return true
}
func kindOf(p string) string {
	switch p {
	case "project.takeon.json":
		return "project"
	case "takeon/registry.json":
		return "registry"
	case "world/system.json":
		return "world"
	}
	if !validPath(p) || !strings.HasSuffix(p, ".json") {
		return ""
	}
	for _, k := range categories {
		if strings.HasPrefix(p, "content/"+k+"/") {
			return k
		}
	}
	return ""
}

// Reject symlink components explicitly; os.Root also prevents a concurrent
// symlink swap from escaping the repository root on supported native hosts.
func (e *Editor) checkPath(p string, dir bool) error {
	if !validPath(p) {
		return fmt.Errorf("editor: invalid relative path")
	}
	parts := strings.Split(p, "/")
	for i := range parts {
		q := filepath.FromSlash(strings.Join(parts[:i+1], "/"))
		s, err := e.root.Lstat(q)
		if err != nil {
			return err
		}
		if s.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("editor: symlink refused: %s", p)
		}
		if i < len(parts)-1 || dir {
			if !s.IsDir() {
				return fmt.Errorf("editor: expected directory")
			}
		} else if !s.Mode().IsRegular() {
			return fmt.Errorf("editor: expected regular file")
		}
	}
	return nil
}
func (e *Editor) read(p string) ([]byte, error) {
	if kindOf(p) == "" {
		return nil, fmt.Errorf("editor: unregistered file path")
	}
	if err := e.checkPath(p, false); err != nil {
		return nil, err
	}
	f, err := e.root.Open(filepath.FromSlash(p))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxFile+1))
	if err != nil {
		return nil, err
	}
	if len(b) > maxFile {
		return nil, fmt.Errorf("editor: file too large")
	}
	return b, nil
}
func (e *Editor) paths() ([]string, error) {
	files := []string{"project.takeon.json", "takeon/registry.json", "world/system.json"}
	for _, k := range categories {
		p := "content/" + k
		if _, err := e.root.Lstat(filepath.FromSlash(p)); os.IsNotExist(err) {
			continue
		}
		if err := e.checkPath(p, true); err != nil {
			return nil, err
		}
		err := fs.WalkDir(e.root.FS(), p, func(name string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			name = filepath.ToSlash(name)
			if d.Type()&fs.ModeSymlink != 0 {
				return fmt.Errorf("editor: symlink refused: %s", name)
			}
			if d.IsDir() {
				if !validPath(name) {
					return fs.SkipDir
				}
				return nil
			}
			if kindOf(name) == k {
				if len(files) >= maxFiles {
					return fmt.Errorf("editor: too many content files")
				}
				files = append(files, name)
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	sort.Strings(files)
	return files, nil
}
func (e *Editor) scan(overrides map[string][]byte) (Snapshot, error) {
	paths, err := e.paths()
	if err != nil {
		return Snapshot{}, err
	}
	var s Snapshot
	var w World
	var r authoring.Registry
	var rawTotal int
	h := sha256.New()
	seen := map[string]bool{}
	for _, p := range paths {
		if seen[strings.ToLower(p)] {
			return Snapshot{}, fmt.Errorf("editor: case-colliding paths")
		}
		seen[strings.ToLower(p)] = true
		b, err := e.read(p)
		if err != nil {
			return Snapshot{}, err
		}
		if changed, ok := overrides[p]; ok {
			b = changed
		}
		rawTotal += len(b)
		if rawTotal > 32<<20 {
			return Snapshot{}, fmt.Errorf("editor: project content too large")
		}
		sum := hash(b)
		fmt.Fprintf(h, "%s\x00%s\n", p, sum)
		k := kindOf(p)
		f := FileEntry{Path: p, Kind: k, SHA256: sum}
		switch k {
		case "project":
			s.Project, err = authoring.Decode[Project](b)
		case "registry":
			r, err = authoring.Decode[authoring.Registry](b)
		case "world":
			w, err = authoring.Decode[World](b)
		case "scenes":
			var x authoring.Scene
			x, err = authoring.Decode[authoring.Scene](b)
			s.Manifest.Scenes = append(s.Manifest.Scenes, x)
			f.ID = x.ID
			f.Editable = true
		case "levels":
			var x authoring.Level
			x, err = authoring.Decode[authoring.Level](b)
			s.Manifest.Levels = append(s.Manifest.Levels, x)
			f.ID = x.ID
			f.Editable = true
		case "missions":
			var x Mission
			x, err = authoring.Decode[Mission](b)
			s.Missions = append(s.Missions, x)
			f.ID = x.ID
			f.Editable = true
		case "components":
			var x Component
			x, err = authoring.Decode[Component](b)
			s.Components = append(s.Components, x)
			f.ID = x.ID
			f.Editable = true
		}
		if err != nil {
			return Snapshot{}, fmt.Errorf("%s: %w", p, err)
		}
		s.Files = append(s.Files, f)
	}
	if s.Project.SchemaVersion != ProjectVersion || s.Project.Module != e.expected || s.Project.GameID != r.GameID || s.Project.RegistryVersion != r.Version || s.Project.Module.Revision != r.ModuleRevision {
		return Snapshot{}, fmt.Errorf("editor: project/registry/module pin mismatch")
	}
	s.Registry = r
	s.Manifest.SchemaVersion = authoring.Version
	s.Manifest.GameID = s.Project.GameID
	s.Manifest.RegistryVersion = s.Project.RegistryVersion
	s.Manifest.ModuleRevision = s.Project.Module.Revision
	s.Manifest.System = w.System
	s.Manifest.Sites = w.Sites
	if err = authoring.Validate(s.Manifest, r); err != nil {
		return Snapshot{}, err
	}
	if err = validateExtras(s); err != nil {
		return Snapshot{}, err
	}
	s.Revision = hex.EncodeToString(h.Sum(nil))
	return s, nil
}
func validateExtras(s Snapshot) error {
	comps := map[string]Component{}
	for _, c := range s.Components {
		if !id.MatchString(c.ID) || comps[c.ID].ID != "" {
			return fmt.Errorf("editor: invalid component identity")
		}
		if err := authoring.ValidateComponentTemplate(s.Registry, c.Template, c.Parameters); err != nil {
			return err
		}
		comps[c.ID] = c
	}
	levels := map[string]bool{}
	for _, l := range s.Manifest.Levels {
		levels[l.ID] = true
	}
	missions := map[string]Mission{}
	for _, m := range s.Missions {
		if !id.MatchString(m.ID) || missions[m.ID].ID != "" || len(m.LevelIDs) == 0 || len(m.LevelIDs) > 256 || !unique(m.LevelIDs) || !unique(m.Requires) || !unique(m.Components) {
			return fmt.Errorf("editor: invalid mission")
		}
		for _, l := range m.LevelIDs {
			if !levels[l] {
				return fmt.Errorf("editor: missing level %s", l)
			}
		}
		for _, c := range m.Components {
			if comps[c].ID == "" {
				return fmt.Errorf("editor: missing component %s", c)
			}
		}
		missions[m.ID] = m
	}
	marks := map[string]int{}
	var visit func(string) error
	visit = func(key string) error {
		if marks[key] == 1 {
			return fmt.Errorf("editor: cyclic mission requirements")
		}
		if marks[key] == 2 {
			return nil
		}
		m, ok := missions[key]
		if !ok {
			return fmt.Errorf("editor: missing mission %s", key)
		}
		marks[key] = 1
		for _, p := range m.Requires {
			if err := visit(p); err != nil {
				return err
			}
		}
		marks[key] = 2
		return nil
	}
	for k := range missions {
		if err := visit(k); err != nil {
			return err
		}
	}
	return nil
}
func unique(s []string) bool {
	seen := map[string]bool{}
	for _, v := range s {
		if seen[v] {
			return false
		}
		seen[v] = true
	}
	return true
}
func (e *Editor) Scan() (Snapshot, error) { e.mu.Lock(); defer e.mu.Unlock(); return e.scan(nil) }
func (e *Editor) Read(p string) (FileEntry, []byte, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	s, err := e.scan(nil)
	if err != nil {
		return FileEntry{}, nil, err
	}
	for _, f := range s.Files {
		if f.Path == p {
			b, err := e.read(p)
			if err != nil {
				return FileEntry{}, nil, err
			}
			if hash(b) != f.SHA256 {
				return FileEntry{}, nil, fmt.Errorf("editor: stale read")
			}
			return f, b, nil
		}
	}
	return FileEntry{}, nil, fmt.Errorf("editor: file not in registry")
}

type DraftRequest struct {
	BaseRevision string          `json:"baseRevision"`
	Path         string          `json:"path"`
	FileSHA256   string          `json:"fileSHA256"`
	Content      json.RawMessage `json:"content"`
}
type Draft struct {
	Request         DraftRequest    `json:"request"`
	DraftDigest     string          `json:"draftDigest"`
	PreviewRevision string          `json:"previewRevision"`
	Before          json.RawMessage `json:"before"`
	After           json.RawMessage `json:"after"`
}

func (e *Editor) draft(q DraftRequest) (Draft, error) {
	old, err := e.scan(nil)
	if err != nil {
		return Draft{}, err
	}
	if q.BaseRevision != old.Revision || len(q.Content) > maxFile {
		return Draft{}, fmt.Errorf("editor: stale or invalid draft")
	}
	var f FileEntry
	for _, entry := range old.Files {
		if entry.Path == q.Path {
			f = entry
			break
		}
	}
	if !f.Editable || f.SHA256 != q.FileSHA256 {
		return Draft{}, fmt.Errorf("editor: file not editable or changed")
	}
	before, err := e.read(q.Path)
	if err != nil || hash(before) != f.SHA256 {
		return Draft{}, fmt.Errorf("editor: stale file")
	}
	if hash(q.Content) == f.SHA256 {
		return Draft{}, fmt.Errorf("editor: no change")
	}
	next, err := e.scan(map[string][]byte{q.Path: q.Content})
	if err != nil {
		return Draft{}, err
	}
	var nf FileEntry
	for _, entry := range next.Files {
		if entry.Path == q.Path {
			nf = entry
			break
		}
	}
	if nf.ID != f.ID {
		return Draft{}, fmt.Errorf("editor: existing content ID must be preserved")
	}
	// An old level's scene, an old scene's template/site and a component's
	// template are compatibility boundaries, not editable through this operation.
	switch f.Kind {
	case "levels":
		a, _ := authoring.Decode[authoring.Level](before)
		b, _ := authoring.Decode[authoring.Level](q.Content)
		if a.SceneID != b.SceneID {
			return Draft{}, fmt.Errorf("editor: existing level scene binding immutable")
		}
	case "scenes":
		a, _ := authoring.Decode[authoring.Scene](before)
		b, _ := authoring.Decode[authoring.Scene](q.Content)
		if a.SiteID != b.SiteID || a.Template != b.Template {
			return Draft{}, fmt.Errorf("editor: existing scene binding immutable")
		}
	case "components":
		a, _ := authoring.Decode[Component](before)
		b, _ := authoring.Decode[Component](q.Content)
		if a.Template != b.Template {
			return Draft{}, fmt.Errorf("editor: existing component template immutable")
		}
	}
	signed := hash([]byte(q.BaseRevision + "\x00" + q.Path + "\x00" + q.FileSHA256 + "\x00" + hash(q.Content) + "\x00" + next.Revision))
	return Draft{q, signed, next.Revision, before, q.Content}, nil
}
func (e *Editor) Draft(q DraftRequest) (Draft, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.draft(q)
}

// Apply revalidates precisely the reviewed bytes and revision. Only the trusted
// game-local host can supply approval; model output alone grants nothing.
func (e *Editor) Apply(q DraftRequest, approvedDigest string) (Snapshot, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	lock, err := e.root.OpenFile(".takeon-edit.lock", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return Snapshot{}, fmt.Errorf("editor: another writer or recovery lock present")
	}
	lock.Close()
	defer e.root.Remove(".takeon-edit.lock")
	d, err := e.draft(q)
	if err != nil {
		return Snapshot{}, err
	}
	if d.DraftDigest != approvedDigest {
		return Snapshot{}, fmt.Errorf("editor: exact draft approval required")
	}
	if err = e.checkPath(q.Path, false); err != nil {
		return Snapshot{}, err
	}
	var token [16]byte
	if _, err = rand.Read(token[:]); err != nil {
		return Snapshot{}, err
	}
	tmp := filepath.FromSlash(path.Join(path.Dir(q.Path), ".takeon-"+hex.EncodeToString(token[:])+".tmp"))
	f, err := e.root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
	if err != nil {
		return Snapshot{}, err
	}
	defer e.root.Remove(tmp)
	if _, err = f.Write(q.Content); err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return Snapshot{}, err
	}
	if closeErr != nil {
		return Snapshot{}, closeErr
	}
	now, err := e.scan(nil)
	if err != nil || now.Revision != q.BaseRevision {
		return Snapshot{}, fmt.Errorf("editor: project changed before apply")
	}
	if err = e.checkPath(q.Path, false); err != nil {
		return Snapshot{}, err
	}
	if err = e.root.Rename(tmp, filepath.FromSlash(q.Path)); err != nil {
		return Snapshot{}, err
	}
	return e.scan(nil)
}
