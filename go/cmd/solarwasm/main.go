//go:build js && wasm

// The map preview runtime exports only the deterministic solar protocol.
package main

import (
	"github.com/Signal-K/takeon-go/bridge"
	"syscall/js"
)

func main() {
	var session bridge.SolarSession
	call := js.FuncOf(func(_ js.Value, args []js.Value) any {
		if len(args) != 1 || args[0].Type() != js.TypeString {
			return `{"ok":false,"error":"expected one JSON request"}`
		}
		return session.Call(args[0].String())
	})
	js.Global().Set("takeonSolarCore", call)
	select {}
}
