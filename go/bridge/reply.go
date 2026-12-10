package bridge

import (
	"encoding/json"

	takeon "github.com/Signal-K/takeon-go"
)

// simReply is the typed per-call envelope for the host simulation boundary.
// It replaces a map[string]any so the encoder does not reflect over a generic
// map on every tick.
type simReply struct {
	Result any                 `json:"result"`
	State  takeon.HostStateView `json:"state"`
	Events json.RawMessage     `json:"events"`
}
