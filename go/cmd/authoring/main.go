// This command is the offline proof host, not a scene export service. Actual
// game tooling imports authoring and supplies its own trusted registry.
package main

import (
	"encoding/json"
	"fmt"
	takeon "github.com/Signal-K/takeon-go"
	a "github.com/Signal-K/takeon-go/authoring"
	"github.com/Signal-K/takeon-go/authoring/example"
	"io"
	"os"
)

func fail(e error) { fmt.Fprintln(os.Stderr, e); os.Exit(1) }
func read(p string) []byte {
	b, e := os.ReadFile(p)
	if e != nil {
		fail(e)
	}
	return b
}
func emit(v any) {
	e := json.NewEncoder(os.Stdout)
	e.SetIndent("", "  ")
	if err := e.Encode(v); err != nil {
		fail(err)
	}
}
func main() {
	if len(os.Args) < 2 {
		fail(fmt.Errorf("usage: authoring system < request.json | validate game file | proposal game file diff.json"))
	}
	if os.Args[1] == "system" {
		b, e := io.ReadAll(io.LimitReader(os.Stdin, 1<<20))
		if e != nil {
			fail(e)
		}
		q, e := a.Decode[takeon.SystemRequest](b)
		if e != nil {
			fail(e)
		}
		m, e := takeon.GenerateSystemManifest(q)
		if e != nil {
			fail(e)
		}
		emit(m)
		return
	}
	if len(os.Args) < 4 {
		fail(fmt.Errorf("game and manifest required"))
	}
	r, e := example.Registry(os.Args[2])
	if e != nil {
		fail(e)
	}
	m, e := a.Decode[a.Manifest](read(os.Args[3]))
	if e != nil {
		fail(e)
	}
	if e = a.Validate(m, r); e != nil {
		fail(e)
	}
	switch os.Args[1] {
	case "registry":
		emit(r)
	case "schema":
		emit(a.ProposalSchema(m, r))
	case "validate":
		h, e := a.Digest(m)
		if e != nil {
			fail(e)
		}
		emit(map[string]any{"valid": true, "digest": h})
	case "proposal":
		if len(os.Args) != 5 {
			fail(fmt.Errorf("proposal file required"))
		}
		p, e := a.Decode[a.Proposal](read(os.Args[4]))
		if e != nil {
			fail(e)
		}
		n, e := a.Candidate(m, p, r)
		if e != nil {
			fail(e)
		}
		emit(n)
	default:
		fail(fmt.Errorf("unknown command"))
	}
}
