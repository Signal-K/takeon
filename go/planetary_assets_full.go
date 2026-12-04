//go:build !engine_minimal && !solar_modular

package takeon

import "embed"

//go:embed data/planetary/*
var planetaryFiles embed.FS
