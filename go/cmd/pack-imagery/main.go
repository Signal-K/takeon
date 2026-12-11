// pack-imagery builds takeon-imagery.zip from the canonical map files. It is
// run by go/scripts/build.sh, so the WASM core and the asset always match.
//
// The zip is stored without compression: every entry is already compressed
// (JPEG, PNG), and deflating them again costs build time for no gain.
package main

import (
	"archive/zip"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

var entries = []string{
	"planetary/earth.jpg",
	"planetary/jupiter.jpg",
	"planetary/mars.jpg",
	"planetary/mars_mola.png",
	"planetary/mercury.jpg",
	"planetary/neptune.jpg",
	"planetary/saturn.jpg",
	"planetary/venus.jpg",
	"lunar/ldem_4_uint.png",
	"lunar/lroc_color_2k.jpg",
}

func main() {
	out := flag.String("out", "dist/takeon-imagery.zip", "output zip")
	flag.Parse()
	if err := os.MkdirAll(filepath.Dir(*out), 0o755); err != nil {
		fail(err)
	}
	f, err := os.Create(*out)
	if err != nil {
		fail(err)
	}
	zw := zip.NewWriter(f)
	// Fixed timestamps keep the asset byte-identical between builds.
	stamp := time.Unix(0, 0).UTC()
	var total int64
	for _, name := range entries {
		b, err := os.ReadFile(filepath.Join("data", name))
		if err != nil {
			fail(err)
		}
		w, err := zw.CreateHeader(&zip.FileHeader{
			Name:     name,
			Method:   zip.Store,
			Modified: stamp,
		})
		if err != nil {
			fail(err)
		}
		if _, err := w.Write(b); err != nil {
			fail(err)
		}
		total += int64(len(b))
	}
	if err := zw.Close(); err != nil {
		fail(err)
	}
	if err := f.Close(); err != nil {
		fail(err)
	}
	info, err := os.Stat(*out)
	if err != nil {
		fail(err)
	}
	fmt.Printf("wrote %s: %d images, %.1f MB\n", *out, len(entries), float64(info.Size())/1048576)
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}
