// Package solar is the lightweight gomobile facade for deterministic solar
// previews. It has no rover Engine or renderer dependency.
package solar

import "github.com/Signal-K/takeon-go/bridge"

// Call accepts the JSON request envelope used by @takeon/solar-preview and
// returns the corresponding JSON response. Supported operations are solar
// profiles, samples, patches, landing previews, and orbit previews.
func Call(request string) string {
	return (bridge.SolarSession{}).Call(request)
}
