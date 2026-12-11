// shrink-imagery resamples the NASA source maps down to the size the solar
// renderer can show, so the shipped imagery stays small.
//
// The full-resolution originals are not in the repository. Download them (see
// docs/solar-biomes.md) and point -in at that directory:
//
//   go run ./cmd/shrink-imagery -in /path/to/full-maps
//
// Colour maps become 2048x1024 JPEG (quality 82); the Mars MOLA height map
// becomes 1440x720 16-bit PNG (4 pixels/degree). Both limits are set by the
// densest mesh the solar renderer draws (1024x512), not by the source data.
package main

import (
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
)

const (
	colourWidth = 2048
	quality     = 82
	marsWidth   = 1440
)

// colour maps keep a 2:1 equirectangular shape.
var colourMaps = []string{"earth.jpg", "jupiter.jpg", "mars.jpg", "mercury.jpg", "neptune.jpg", "saturn.jpg", "venus.jpg"}

func main() {
	in := flag.String("in", "", "directory with the full-resolution source maps")
	flag.Parse()
	if *in == "" {
		fmt.Fprintln(os.Stderr, "usage: go run ./cmd/shrink-imagery -in <source-maps>")
		os.Exit(2)
	}
	const out = "data"
	for _, name := range colourMaps {
		src, err := read(*in, "planetary", name)
		if err != nil {
			fail(err)
		}
		w, h := fit(src.Bounds().Dx(), src.Bounds().Dy(), colourWidth)
		dst := box(src, w, h)
		writeJPEG(out, "planetary", name, dst, w, h)
	}
	src, err := read(*in, "planetary", "mars_mola.png")
	if err != nil {
		fail(err)
	}
	w, h := fit(src.Bounds().Dx(), src.Bounds().Dy(), marsWidth)
	writeGray16(out, "planetary", "mars_mola.png", boxGray(src, w, h), w, h)
	// The lunar maps already match the renderer limit (1440x720 elevation,
	// 2048x1024 colour) and are copied through unchanged.
	for _, name := range []string{"ldem_4_uint.png", "lroc_color_2k.jpg"} {
		b, err := os.ReadFile(filepath.Join(*in, "lunar", name))
		if err != nil {
			fail(err)
		}
		dst := filepath.Join(out, "lunar", name)
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			fail(err)
		}
		if err := os.WriteFile(dst, b, 0o644); err != nil {
			fail(err)
		}
		fmt.Printf("lunar/%s: unchanged (%d kB)\n", name, len(b)/1024)
	}
}

func read(in, dir, name string) (image.Image, error) {
	f, err := os.Open(filepath.Join(in, dir, name))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	im, _, err := image.Decode(f)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	return im, nil
}

// fit keeps the 2:1 map shape and never enlarges a source.
func fit(w, h, limit int) (int, int) {
	if w <= limit {
		return w, h
	}
	return limit, h * limit / w
}

// box averages every source pixel that falls in an output cell. Averaging is
// the honest downsample for elevation: no pixel invents a ridge that is not
// there, and the mean matches the source over the cell.
func box(src image.Image, w, h int) *image.NRGBA64 {
	b := src.Bounds()
	dst := image.NewNRGBA64(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		y0 := b.Min.Y + y*b.Dy()/h
		y1 := b.Min.Y + (y+1)*b.Dy()/h
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < w; x++ {
			x0 := b.Min.X + x*b.Dx()/w
			x1 := b.Min.X + (x+1)*b.Dx()/w
			if x1 <= x0 {
				x1 = x0 + 1
			}
			var r, g, bl, a uint64
			var n uint64
			for sy := y0; sy < y1; sy++ {
				for sx := x0; sx < x1; sx++ {
					cr, cg, cb, ca := src.At(sx, sy).RGBA()
					r, g, bl, a = r+uint64(cr), g+uint64(cg), bl+uint64(cb), a+uint64(ca)
					n++
				}
			}
			dst.SetNRGBA64(x, y, color.NRGBA64{uint16(r / n), uint16(g / n), uint16(bl / n), uint16(a / n)})
		}
	}
	return dst
}

func boxGray(src image.Image, w, h int) *image.Gray16 {
	b := src.Bounds()
	dst := image.NewGray16(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		y0 := b.Min.Y + y*b.Dy()/h
		y1 := b.Min.Y + (y+1)*b.Dy()/h
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < w; x++ {
			x0 := b.Min.X + x*b.Dx()/w
			x1 := b.Min.X + (x+1)*b.Dx()/w
			if x1 <= x0 {
				x1 = x0 + 1
			}
			var sum uint64
			var n uint64
			for sy := y0; sy < y1; sy++ {
				for sx := x0; sx < x1; sx++ {
					r, _, _, _ := src.At(sx, sy).RGBA()
					sum += uint64(r)
					n++
				}
			}
			dst.SetGray16(x, y, color.Gray16{Y: uint16(sum / n)})
		}
	}
	return dst
}

func writeJPEG(out, dir, name string, im image.Image, w, h int) {
	dst := filepath.Join(out, dir, name)
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		fail(err)
	}
	f, err := os.Create(dst)
	if err != nil {
		fail(err)
	}
	if err := jpeg.Encode(f, im, &jpeg.Options{Quality: quality}); err != nil {
		fail(err)
	}
	if err := f.Close(); err != nil {
		fail(err)
	}
	report(dir+"/"+name, dst, w, h)
}

func writeGray16(out, dir, name string, im image.Image, w, h int) {
	dst := filepath.Join(out, dir, name)
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		fail(err)
	}
	f, err := os.Create(dst)
	if err != nil {
		fail(err)
	}
	enc := png.Encoder{CompressionLevel: png.BestCompression}
	if err := enc.Encode(f, im); err != nil {
		fail(err)
	}
	if err := f.Close(); err != nil {
		fail(err)
	}
	report(dir+"/"+name, dst, w, h)
}

func report(label, path string, w, h int) {
	info, err := os.Stat(path)
	if err != nil {
		fail(err)
	}
	fmt.Printf("%s: %dx%d, %d kB\n", label, w, h, info.Size()/1024)
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}
