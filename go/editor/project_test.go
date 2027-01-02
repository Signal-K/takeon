package editor

import (
	"encoding/json"
	"github.com/Signal-K/takeon-go/authoring"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

var pin = Pin{"takeon-authoring/v1-review", strings.Repeat("a", 64)}

func fixture(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	src := "../../examples/game-local-editor/landnam"
	if err := filepath.WalkDir(src, func(p string, d fs.DirEntry, e error) error {
		if e != nil {
			return e
		}
		rel, _ := filepath.Rel(src, p)
		dest := filepath.Join(root, rel)
		if d.IsDir() {
			return os.MkdirAll(dest, 0755)
		}
		b, e := os.ReadFile(p)
		if e != nil {
			return e
		}
		return os.WriteFile(dest, b, 0644)
	}); err != nil {
		t.Fatal(err)
	}
	return root
}
func openFixture(t *testing.T) (string, *Editor) {
	t.Helper()
	r := fixture(t)
	e, err := Open(r, pin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { e.Close() })
	return r, e
}
func levelDraft(t *testing.T, e *Editor) (DraftRequest, FileEntry) {
	t.Helper()
	s, err := e.Scan()
	if err != nil {
		t.Fatal(err)
	}
	file, b, err := e.Read("content/levels/first-haul.json")
	if err != nil {
		t.Fatal(err)
	}
	l, err := authoring.Decode[authoring.Level](b)
	if err != nil {
		t.Fatal(err)
	}
	l.Actions[0].Parameters["quota"] = json.RawMessage("3")
	after, _ := json.Marshal(l)
	return DraftRequest{s.Revision, file.Path, file.SHA256, after}, file
}
func TestScanPreviewAndApply(t *testing.T) {
	root, e := openFixture(t)
	s, err := e.Scan()
	if err != nil || len(s.Files) != 7 || len(s.Missions) != 1 || len(s.Components) != 1 {
		t.Fatal("scan", err)
	}
	p, err := e.Preview(s.Revision, "moon-field", 3, 3, 1)
	if err != nil || len(p.World.Patch.Patch) != 9 || p.Scene.Style != "landnam-painted" || p.World.Site.SiteID != "moon:imbrium-demo" {
		t.Fatal("wrong preview", err)
	}
	p2, err := e.Preview(s.Revision, "moon-field", 3, 3, 1)
	if err != nil || !reflect.DeepEqual(p, p2) {
		t.Fatal("preview not deterministic")
	}
	q, f := levelDraft(t, e)
	before, _ := os.ReadFile(filepath.Join(root, q.Path))
	anchor := CommentAnchor{q.Path, f.ID, q.FileSHA256, q.BaseRevision, "/actions/0/parameters/quota"}
	if AnchorStatus(s, anchor) != "current" {
		t.Fatal("wrong anchor")
	}
	d, err := e.Draft(q)
	if err != nil {
		t.Fatal(err)
	}
	after, _ := os.ReadFile(filepath.Join(root, q.Path))
	if string(before) != string(after) {
		t.Fatal("draft wrote file")
	}
	if _, err = e.Apply(q, "wrong"); err == nil {
		t.Fatal("approval bypassed")
	}
	after, _ = os.ReadFile(filepath.Join(root, q.Path))
	if string(before) != string(after) {
		t.Fatal("unauthorized write")
	}
	next, err := e.Apply(q, d.DraftDigest)
	if err != nil || next.Revision != d.PreviewRevision || AnchorStatus(next, anchor) != "stale" {
		t.Fatal("apply", err)
	}
	after, _ = os.ReadFile(filepath.Join(root, q.Path))
	if string(after) != string(q.Content) {
		t.Fatal("did not apply exact bytes")
	}
	if _, err = e.Apply(q, d.DraftDigest); err == nil {
		t.Fatal("stale replay accepted")
	}
	if _, err = e.Preview(s.Revision, "moon-field", 3, 3, 1); err == nil {
		t.Fatal("stale preview")
	}
}
func TestGuards(t *testing.T) {
	root, e := openFixture(t)
	for _, p := range []string{"../secret.json", "/tmp/secret.json", "content/levels/../../project.takeon.json", "content\\levels\\first-haul.json", ".git/config", "content/levels/new.json"} {
		if _, _, err := e.Read(p); err == nil {
			t.Fatal("unsafe path read", p)
		}
	}
	q, _ := levelDraft(t, e)
	q.Path = "takeon/registry.json"
	if _, err := e.Draft(q); err == nil {
		t.Fatal("registry mutation accepted")
	}
	q, _ = levelDraft(t, e)
	q.Content = json.RawMessage(strings.Replace(string(q.Content), "collect-ore", "shell", 1))
	if _, err := e.Draft(q); err == nil {
		t.Fatal("arbitrary action accepted")
	}
	q, _ = levelDraft(t, e)
	q.Content = json.RawMessage(strings.Replace(string(q.Content), "first-haul", "renamed", 1))
	if _, err := e.Draft(q); err == nil {
		t.Fatal("changed ID accepted")
	}
	q, _ = levelDraft(t, e)
	d, err := e.Draft(q)
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(root, "content/components/iron.json")
	b, _ := os.ReadFile(p)
	os.WriteFile(p, append(b, '\n'), 0644)
	if _, err = e.Apply(q, d.DraftDigest); err == nil {
		t.Fatal("other file change did not invalidate approval")
	}
	if _, err = Open(root, Pin{pin.Revision, strings.Repeat("b", 64)}); err == nil {
		t.Fatal("wrong module integrity accepted")
	}
}
func TestSymlinkAndMissionCycle(t *testing.T) {
	root, e := openFixture(t)
	outside := filepath.Join(t.TempDir(), "outside.json")
	os.WriteFile(outside, []byte(`{"sensitive":true}`), 0644)
	if err := os.Symlink(outside, filepath.Join(root, "content/levels/link.json")); err != nil {
		t.Skip("symlinks unavailable")
	}
	if _, err := e.Scan(); err == nil {
		t.Fatal("symlink accepted")
	}
	os.Remove(filepath.Join(root, "content/levels/link.json"))
	s, err := e.Scan()
	if err != nil {
		t.Fatal(err)
	}
	f, b, err := e.Read("content/missions/first-haul.json")
	if err != nil {
		t.Fatal(err)
	}
	m, _ := authoring.Decode[Mission](b)
	m.Requires = []string{m.ID}
	changed, _ := json.Marshal(m)
	if _, err = e.Draft(DraftRequest{s.Revision, f.Path, f.SHA256, changed}); err == nil {
		t.Fatal("cyclic mission requirement accepted")
	}
	if err = os.Symlink(filepath.Dir(outside), filepath.Join(root, "content/scenes/dirlink")); err != nil {
		t.Fatal(err)
	}
	if _, err = e.Scan(); err == nil {
		t.Fatal("directory symlink accepted")
	}
	b, _ = os.ReadFile(outside)
	if string(b) != `{"sensitive":true}` {
		t.Fatal("outside file changed")
	}
}
