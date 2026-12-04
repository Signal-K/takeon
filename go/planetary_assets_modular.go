//go:build solar_modular && !engine_minimal

package takeon

import (
	"fmt"
	"sync"
)

// The host installs only the body images needed by the active scene.
var planetaryBytes = map[string][]byte{}
var planetaryBytesMu sync.RWMutex

type modularPlanetaryFiles struct{}

func (modularPlanetaryFiles) ReadFile(name string) ([]byte, error) {
	planetaryBytesMu.RLock()
	b, ok := planetaryBytes[name]
	planetaryBytesMu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("takeon: planetary asset %s has not been loaded", name)
	}
	return b, nil
}

var planetaryFiles modularPlanetaryFiles

func InstallPlanetaryAsset(name string, data []byte) {
	planetaryBytesMu.Lock()
	defer planetaryBytesMu.Unlock()
	planetaryBytes["data/planetary/"+name] = data
}
