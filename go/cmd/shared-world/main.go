// shared-world generates a renderer-independent JSON manifest for editor export
// and offline game asset import. It delegates all generation to the Go core.
package main

import (
	"encoding/json"
	"fmt"
	takeon "github.com/Signal-K/takeon-go"
	"io"
	"os"
)

func main() {
	dec := json.NewDecoder(io.LimitReader(os.Stdin, 1<<20))
	dec.DisallowUnknownFields()
	var req takeon.SharedWorldRequest
	if err := dec.Decode(&req); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		fmt.Fprintln(os.Stderr, "expected exactly one world request")
		os.Exit(1)
	}
	result, err := takeon.GenerateSharedWorld(req)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	enc := json.NewEncoder(os.Stdout)
	if err := enc.Encode(result); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
