package takeon

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"io/fs"
	"path"
	"sync"
)

// Planetary and lunar imagery is optional. The core does not embed it: the
// maps are one separate asset (takeon-imagery.zip) that a host fetches only
// when it shows a globe. Without the asset the voxel game is unchanged, and
// the globe samplers return ErrImageryNotLoaded instead of silently inventing
// topography.
//
// Maps come from NASA: MGS MOLA (Mars), LRO LOLA/LROC (Moon), and NASA/JPL
// global mosaics. See docs/solar-biomes.md for provenance and limits.
var ErrImageryNotLoaded = errors.New(
	"takeon: planetary imagery is not loaded. Fetch takeon-imagery.zip and call loadImagery (JS: await preloadImagery()).",
)

// imageryEntries is the complete asset manifest, in stable order. A zip must
// hold exactly these entries: a stale or partial asset fails at load time
// rather than at the first sample.
var imageryEntries = []string{
	"lunar/ldem_4_uint.png",
	"lunar/lroc_color_2k.jpg",
	"planetary/earth.jpg",
	"planetary/jupiter.jpg",
	"planetary/mars.jpg",
	"planetary/mars_mola.png",
	"planetary/mercury.jpg",
	"planetary/neptune.jpg",
	"planetary/saturn.jpg",
	"planetary/venus.jpg",
}

// A zip is about 6 MB today; the limit only guards against a wrong file.
const maxImageryBytes = 64 << 20

// ImageryStatus describes the loaded set. Bytes is the size of the zip.
type ImageryStatus struct {
	Loaded bool     `json:"loaded"`
	Images []string `json:"images,omitempty"`
	Bytes  int      `json:"bytes"`
}

var imagery = struct {
	sync.RWMutex
	images map[string]image.Image
	bytes  int
	loaded bool
}{}

// LoadImageryZip decodes a complete imagery asset and swaps it in. A failed
// load leaves any previously loaded set in place, so a retry is safe.
func LoadImageryZip(data []byte) (ImageryStatus, error) {
	if len(data) > maxImageryBytes {
		return ImageryStatus{}, fmt.Errorf("takeon: imagery asset is %d bytes, over the %d-byte limit", len(data), maxImageryBytes)
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return ImageryStatus{}, fmt.Errorf("takeon: imagery asset is not a zip: %w", err)
	}
	files := make(map[string][]byte, len(zr.File))
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return ImageryStatus{}, err
		}
		b, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			return ImageryStatus{}, err
		}
		files[f.Name] = b
	}
	return loadImagery(files, len(data))
}

// LoadImageryFS loads the same manifest from a directory tree, for the Go
// tools and tests: entries are relative paths such as "planetary/mars.jpg".
func LoadImageryFS(fsys fs.FS) (ImageryStatus, error) {
	files := make(map[string][]byte, len(imageryEntries))
	var size int
	for _, name := range imageryEntries {
		b, err := fs.ReadFile(fsys, path.Clean(name))
		if err != nil {
			return ImageryStatus{}, err
		}
		files[name] = b
		size += len(b)
	}
	return loadImagery(files, size)
}

func loadImagery(files map[string][]byte, size int) (ImageryStatus, error) {
	images := make(map[string]image.Image, len(imageryEntries))
	for _, name := range imageryEntries {
		b, ok := files[name]
		if !ok {
			return ImageryStatus{}, fmt.Errorf("takeon: imagery asset is missing %s", name)
		}
		im, _, err := image.Decode(bytes.NewReader(b))
		if err != nil {
			return ImageryStatus{}, fmt.Errorf("takeon: imagery asset %s: %w", name, err)
		}
		images[name] = im
	}
	for name := range files {
		if !isImageryEntry(name) {
			return ImageryStatus{}, fmt.Errorf("takeon: imagery asset has an unknown entry %s", name)
		}
	}
	imagery.Lock()
	imagery.images = images
	imagery.bytes = size
	imagery.loaded = true
	imagery.Unlock()
	return ImageryStatusOf(), nil
}

func isImageryEntry(name string) bool {
	for _, known := range imageryEntries {
		if known == name {
			return true
		}
	}
	return false
}

// ImageryStatusOf reports the current set without decoding anything.
func ImageryStatusOf() ImageryStatus {
	imagery.RLock()
	defer imagery.RUnlock()
	if !imagery.loaded {
		return ImageryStatus{Loaded: false}
	}
	return ImageryStatus{Loaded: true, Images: append([]string(nil), imageryEntries...), Bytes: imagery.bytes}
}

// ImageryReady reports whether a load has succeeded.
func ImageryReady() bool {
	imagery.RLock()
	defer imagery.RUnlock()
	return imagery.loaded
}

func imageryImage(name string) (image.Image, error) {
	imagery.RLock()
	im, loaded := imagery.images[name], imagery.loaded
	imagery.RUnlock()
	if im != nil {
		return im, nil
	}
	if !loaded {
		return nil, ErrImageryNotLoaded
	}
	return nil, fmt.Errorf("takeon: imagery set has no %s", name)
}
