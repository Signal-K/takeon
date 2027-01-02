package editor

import (
	"context"
	"encoding/json"
	"fmt"
	takeon "github.com/Signal-K/takeon-go"
	"github.com/Signal-K/takeon-go/authoring"
)

// Preview includes actual Go-computed world data and scene metadata. Art and
// runtime object factories remain the importing game's responsibility.
type Preview struct {
	Revision string                     `json:"revision"`
	Scene    authoring.Scene            `json:"scene"`
	World    takeon.SharedWorldManifest `json:"world"`
}

func (e *Editor) Preview(revision, sceneID string, width, height int, step float64) (Preview, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	s, err := e.scan(nil)
	if err != nil {
		return Preview{}, err
	}
	if s.Revision != revision {
		return Preview{}, fmt.Errorf("editor: preview revision changed")
	}
	for _, scene := range s.Manifest.Scenes {
		if scene.ID != sceneID {
			continue
		}
		for _, site := range s.Manifest.Sites {
			if site.Site.SiteID != scene.SiteID {
				continue
			}
			t := s.Registry.Templates[scene.Template]
			world, err := takeon.GenerateSharedWorld(takeon.SharedWorldRequest{Site: site.Site, View: t.View, Width: width, Height: height, StepDegrees: step})
			if err != nil {
				return Preview{}, err
			}
			return Preview{s.Revision, scene, world}, nil
		}
	}
	return Preview{}, fmt.Errorf("editor: scene not found")
}

// CommentAnchor is stable across revisions by content ID and path while a hash
// marks exact authored bytes. UI must show stale, not silently retarget comments.
type CommentAnchor struct {
	Path        string `json:"path"`
	ContentID   string `json:"contentId"`
	FileSHA256  string `json:"fileSHA256"`
	Revision    string `json:"revision"`
	JSONPointer string `json:"jsonPointer"`
}
type Comment struct {
	ID      string        `json:"id"`
	Anchor  CommentAnchor `json:"anchor"`
	Text    string        `json:"text"`
	ReplyTo string        `json:"replyTo"`
}

func AnchorStatus(s Snapshot, a CommentAnchor) string {
	if !validPath(a.Path) || !digestPattern.MatchString(a.FileSHA256) || !digestPattern.MatchString(a.Revision) || !id.MatchString(a.ContentID) || len(a.JSONPointer) > 1024 || a.JSONPointer != "" && a.JSONPointer[0] != '/' {
		return "invalid"
	}
	for _, f := range s.Files {
		if f.Path == a.Path && f.ID == a.ContentID {
			if f.SHA256 == a.FileSHA256 {
				return "current"
			}
			return "stale"
		}
	}
	return "missing"
}

// AgentProvider is deliberately not given shell/filesystem/write access. The
// host supplies an already-read, scoped context and the schema. The returned
// draft is inert, must pass Draft, and requires explicit exact-digest approval.
type AgentRequest struct {
	Brief           string          `json:"brief"`
	BaseRevision    string          `json:"baseRevision"`
	SelectedFile    FileEntry       `json:"selectedFile"`
	SelectedContent json.RawMessage `json:"selectedContent"`
	ProposalSchema  map[string]any  `json:"proposalSchema"`
	Comments        []Comment       `json:"comments"`
}
type AgentProvider interface {
	Propose(context.Context, AgentRequest) (DraftRequest, error)
}
