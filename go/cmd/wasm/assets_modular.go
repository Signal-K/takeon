//go:build js && wasm && solar_modular && !engine_minimal

package main

import (
	takeon "github.com/Signal-K/takeon-go"
	"syscall/js"
)

func installAssets() {
	install := js.FuncOf(func(_ js.Value, args []js.Value) any {
		if len(args) != 2 || args[0].Type() != js.TypeString || args[1].Type() != js.TypeObject {
			return false
		}
		data := make([]byte, args[1].Get("byteLength").Int())
		js.CopyBytesToGo(data, args[1])
		takeon.InstallPlanetaryAsset(args[0].String(), data)
		return true
	})
	js.Global().Set("takeonInstallPlanetaryAsset", install)
}
