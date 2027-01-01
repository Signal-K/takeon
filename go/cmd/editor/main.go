// Local editor CLI for a trusted host. It is intentionally not an HTTP server,
// unauthenticated remote file browser, or a model-executable shell interface.
package main

import (
	"encoding/json"
	"fmt"
	"github.com/Signal-K/takeon-go/authoring"
	"github.com/Signal-K/takeon-go/editor"
	"io"
	"os"
	"strconv"
)

func die(e error) { fmt.Fprintln(os.Stderr, e); os.Exit(1) }
func emit(x any) {
	if e := json.NewEncoder(os.Stdout).Encode(x); e != nil {
		die(e)
	}
}
func main() {
	if len(os.Args) < 5 {
		die(fmt.Errorf("usage: editor <root> <module-revision> <integrity> scan|read|draft|apply|preview [value]"))
	}
	ed, e := editor.Open(os.Args[1], editor.Pin{Revision: os.Args[2], Integrity: os.Args[3]})
	if e != nil {
		die(e)
	}
	defer ed.Close()
	switch os.Args[4] {
	case "scan":
		x, e := ed.Scan()
		if e != nil {
			die(e)
		}
		emit(x)
	case "read":
		if len(os.Args) != 6 {
			die(fmt.Errorf("path required"))
		}
		f, b, e := ed.Read(os.Args[5])
		if e != nil {
			die(e)
		}
		emit(map[string]any{"file": f, "content": json.RawMessage(b)})
	case "draft", "apply":
		b, e := io.ReadAll(io.LimitReader(os.Stdin, 3<<20))
		if e != nil {
			die(e)
		}
		q, e := authoring.Decode[editor.DraftRequest](b)
		if e != nil {
			die(e)
		}
		if os.Args[4] == "draft" {
			d, e := ed.Draft(q)
			if e != nil {
				die(e)
			}
			emit(d)
		} else {
			if len(os.Args) != 6 {
				die(fmt.Errorf("approved digest required"))
			}
			s, e := ed.Apply(q, os.Args[5])
			if e != nil {
				die(e)
			}
			emit(s)
		}
	case "preview":
		if len(os.Args) != 10 {
			die(fmt.Errorf("preview revision scene width height step required"))
		}
		w, e := strconv.Atoi(os.Args[7])
		if e != nil {
			die(e)
		}
		h, e := strconv.Atoi(os.Args[8])
		if e != nil {
			die(e)
		}
		step, e := strconv.ParseFloat(os.Args[9], 64)
		if e != nil {
			die(e)
		}
		p, e := ed.Preview(os.Args[5], os.Args[6], w, h, step)
		if e != nil {
			die(e)
		}
		emit(p)
	default:
		die(fmt.Errorf("unknown editor command"))
	}
}
