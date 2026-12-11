package takeon

import (
	"archive/zip"
	"bytes"
	"errors"
	"image"
	"strings"
	"testing"
)

type imagerySnapshot struct {
	images map[string]image.Image
	bytes  int
	loaded bool
}

func snapshotImagery() imagerySnapshot {
	imagery.RLock()
	defer imagery.RUnlock()
	images := make(map[string]image.Image, len(imagery.images))
	for k, v := range imagery.images {
		images[k] = v
	}
	return imagerySnapshot{images: images, bytes: imagery.bytes, loaded: imagery.loaded}
}

func restoreImagery(s imagerySnapshot) {
	imagery.Lock()
	imagery.images, imagery.bytes, imagery.loaded = s.images, s.bytes, s.loaded
	imagery.Unlock()
}

func TestImageryStatusAfterLoad(t *testing.T) {
	s := ImageryStatusOf()
	if !s.Loaded {
		t.Fatal("TestMain did not load the imagery asset")
	}
	if len(s.Images) != len(imageryEntries) {
		t.Fatalf("status lists %d images, manifest has %d", len(s.Images), len(imageryEntries))
	}
	if s.Bytes == 0 {
		t.Fatal("status reports no asset size")
	}
}

// A host that never opens a globe must get an explicit error, not invented
// topography or a nil dereference.
func TestImageryNotLoadedIsExplicit(t *testing.T) {
	saved := snapshotImagery()
	defer restoreImagery(saved)
	restoreImagery(imagerySnapshot{})

	if _, err := SampleObservedSurface("mars", 0, 0); !errors.Is(err, ErrImageryNotLoaded) {
		t.Fatalf("mars without imagery: %v", err)
	}
	if _, err := SampleLunarSurface(0, 0); !errors.Is(err, ErrImageryNotLoaded) {
		t.Fatalf("moon without imagery: %v", err)
	}
	// Procedural globes still work: only the observed maps are optional.
	if _, err := SampleSolarBody("europa", 42, 0, 0); err != nil {
		t.Fatalf("procedural globe depends on imagery: %v", err)
	}
}

func TestLoadImageryRejectsBadAsset(t *testing.T) {
	saved := snapshotImagery()
	defer restoreImagery(saved)

	if _, err := LoadImageryZip([]byte("not a zip")); err == nil || !strings.Contains(err.Error(), "not a zip") {
		t.Fatalf("garbage asset accepted: %v", err)
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("planetary/earth.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte{0xff, 0xd8, 0xff, 0xd9}); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	_, err = LoadImageryZip(buf.Bytes())
	if err == nil || !strings.Contains(err.Error(), "missing") {
		t.Fatalf("partial asset accepted: %v", err)
	}
	// A failed load must leave the previous set usable.
	if !ImageryReady() {
		t.Fatal("a failed load dropped the working imagery")
	}
	if _, err := SampleObservedSurface("mars", 0, 0); err != nil {
		t.Fatalf("sampling after a failed load: %v", err)
	}
}
