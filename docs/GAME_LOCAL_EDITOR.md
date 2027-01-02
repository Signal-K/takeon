# TakeOn game-local editor — native service foundation

This additive slice follows [game-owned authoring](GAME_OWNED_AUTHORING.md). **Each game imports TakeOn and owns its files.** The local editor service does not export scenes to a separate repository, rewrite game code, change the engine dependency, or deploy a game. The existing editor package remains compatible. User-facing web/iPad/iPhone editor chrome is a separate frontend integration; no new visual frontend is claimed in this service PR.

## Standard editor layout across Star Sailors

- Two-tone authoring surface: left brighter workspace and right darker actual game viewport. Keep game art/camera independent; a mining field, rover course and telescope should not share game styling. The editor itself has consistent structural buttons, typography and safe areas.
- Large web/iPad landscape: left registry/tree and selected JSON/property inspector (scene, level, mission or component), right visualizer and contextual AI chat/comments. Tablet portrait: stack preview + inspector, with tree/agent accessible as tabs. iPhone: one primary surface at a time (Tree / File / Preview / Chat), shared current file/scene and status, no packed desktop columns. Keep approval/diff actions consistently positioned and distinct from gameplay controls; labels readable at safe-area margins.
- Preview renders the approved game's actual renderer/app, not a fake screenshot. This service returns exact validated scene identity, camera/style keys and deterministic Go world data. The runtime module receives that manifest and uses game-owned factories/assets. Use a real game preview process and input tests in each repo before claiming playability; current sample tests only prove manifest+terrain parity.

## Game-local source registry

`project.takeon.json` pins `schemaVersion`, `gameId`, `module.revision`, `module.integrity` (SHA256), and `registryVersion`. The trusted host supplies the expected dependency identity (e.g. npm lock + verified module artifact, native package lock); the project cannot silently substitute a different pin. The proof fixture uses a placeholder deterministic hash until the Node harness replaces it in an independent test copy with the SHA256 of the actual loaded WASM. This is not a published TakeOn version/resolver or a signature trust chain.

The scanner only reads:

```
project.takeon.json
 takeon/registry.json          # trusted per-game operations, parameter constraints, object/style keys
 world/system.json            # shared system request and canonical site references
 content/scenes/**/*.json     # one scene with independent objects and params
 content/levels/**/*.json     # one level ID, scene ID, allowed operations/params
 content/missions/**/*.json   # stable mission ID, level IDs, requires, component IDs
 content/components/**/*.json # reusable typed object-template definitions
```

It assembles the same v1 `authoring.Manifest` from PR #9, validates it through the existing authoritative game registry, and checks components, mission references and acyclic prerequisites. Existing IDs, saved data and runtime contract are untouched. Component definitions are data templates, not executable prefabs; game-owned factory implementations will resolve them. Standalone reusable component defaults must validate without unresolved object references. `editor.Snapshot` contains sorted `FileEntry{path,kind,id,sha256,editable}`, aggregate manifest and registry, mission/component lists and a revision derived from every file path + bytes. This supports file tree and selected-file UI without enumerating the rest of the repo. Separate asset/script browser and actual native scene preview are later explicit capabilities, not automatic filesystem access.

## Safe local service and approval boundary

`go/editor` native library, with `go/cmd/editor` local CLI proof entrypoint. A game-local host opens an explicit directory with trusted `Pin`. `os.OpenRoot` confines native access; `Lstat` rejects symlink components (including directory links) and only supported regular files; POSIX-style relative path with portable segment names, no traversal, absolute/backslash/colon/hidden paths; bounded files/count/total bytes and case-collision check. Unknown/unregistered reads and writes rejected. No arbitrary `fs`/shell API, HTTP server, auth/secret reading, Git actions or deployments. Game editor must use native local trusted process for file access; mobile/web communicate through a **future authenticated, explicitly scoped local or cloud developer host**, never through browser WASM filesystem assumptions.

- `Scan`, `Read` perform no writes. Explicitly supported existing editable scene/level/mission/component JSON only. `project`, `world` and `registry` are read-only in this edit path. Invalid project fails closed; recovery from malformed project needs developer review.
- `Draft(baseRevision,path,fileSHA256,content)` validates a replacement against the entire assembled project. It preserves existing file/content IDs, scene→site/template binding, level→scene binding and component→template binding. It returns before/after content, candidate project revision and exact digest; does not mutate local files. Current narrow edit can modify one existing supported file; creating/deleting/renaming multiple files or registering new operations requires a deliberate later slice. PR #9's pure add-scene/add-level proposal contract stays compatible, but not yet wired to file creation.
- `Apply` receives original exact request and approved draft digest from **trusted human-approval host** (the digest itself is a content integrity token, not human authentication). It revalidates latest state and rejects any altered revision/file, recomputes the digest, acquires exclusive local cooperating-writer lock, writes a same-directory temp file, syncs and renames. Recheck whole project before rename; if a separate noncooperating IDE changes files concurrently, host must serialize writes (no claim of transactional cross-editor CAS against arbitrary local processes). A crash can leave recovery lock; explicit developer recovery required. Atomic local one-file write only; no remote/production data.
- `Preview(revision,scene,width,height,step)` returns actual Go site/world patch and exact scene metadata, rejecting stale revisions. Node calls imported `@takeon/engine/go` for the corresponding WASM terrain output and manifest validation. Optional Godot build adapter consumes the same source, not an independent visual fabrication.

## Agent chat and comments (interface only)

Agent receives selected file metadata/content, current base revision, the strict allowed proposal schema and relevant comment context; `AgentProvider.Propose(ctx, request)` returns inert `DraftRequest`. No model execution or fake replies in the proof. Host supplies only a scoped already-read context and approved registry; do not expose file service credentials, unrestricted tools, private research gold data or production access. Provider cannot call Apply. Trusted UI displays diff, preview, error/warning results and exact digest; user explicitly approves that specific draft, host rechecks latest revision, then applies. Discard/undo is safe via local edits/Git. Comments use `CommentAnchor{path,contentId,fileSHA256,revision,jsonPointer}`; current/stale/missing/invalid status, no silent relocation. Thread IDs/replyTo support real multi-agent discussions when a separate comment/chat storage provider is implemented; current native library does not persist comments or send external messages. Do not substitute development status text for gameplay review.

## Addressing combinatorial sandbox risk

Don't enumerate all permutations of every world placement, inventory and mission sequence. Define small deterministic typed transition rules with independent properties and limited effects. This proof `go/authoring/sandbox` demonstrates:

- reusable component type references registered item ID; bounded grid, item totals and max placement count;
- `place` preconditions: allowed action, known component/item, unique instance ID, free in-bounds cell, inventory ≥1, placement cap. Effect: consume exactly one item and place exactly one independent instance;
- `remove`: existing instance, no unrelated fields. Effect: remove and restore one item;
- `complete`: registered mission, prerequisites complete, required component present, no repeated completion. Effect: add historical completed milestone; later removal doesn't erase historical completion. Games needing continuous readiness enforce that separately (e.g. launch requires currently installed fuel). No economy/refunds/real gameplay imposed by shared toolkit.
- Validate initial and resulting states: inventory conservation, non-negative values, unique occupied cells/instance IDs, known types, bounded counts, acyclic mission prerequisites, prerequisite history. Rejected transitions do not mutate state; deterministic serialization supports exact replay. No arbitrary code/scoring or generic game rules supplied by model.

Recommended per-game authoring strategy: finite registered actions and parameter ranges; show UI choices only for valid transitions; preserve completed historical mission receipts. Test pairwise/extreme inputs (empty/full inventory, boundary/occupied cells, missing/duplicate objects, reordered/duplicate actions), property invariants over many seeded sequences, and saved real-world regression traces. Preview deterministic seeds and compare replay hashes; separately test actual playable scenes with keyboard/touch (portrait/landscape), old saves and expected win/fail/retry loop. A valid schema does not prove solvability or fun. Host-specific tests must verify game rules such as accessible ore quota, valid rover trajectory/flag placement, and Minii authenticated real observation validation. Only release once these pass. For more complex systems add bounded graph/state machine rules with explicit interfaces and migration, not new arbitrary knobs.

## Actual proof

- Full `go test -p 1 ./...` passed, including existing engine/bridge/mobile tests, native file registry, approval exact bytes, changed-file and changed-other-file stale checks, wrong module pin, unknown op, ID rename, arbitrary/inaccessible/out-of-root paths, symlink file+directory, mission cycle, deterministic preview and comment staleness.
- State property test runs **64 seeds × 200 actions × 2 deterministic replays** (25,600 transition attempts); asserts input immutability on both accepted/rejected steps, validates invariants at every step and equal end states for identical seeds. Targeted test also covers overlap rejection and mission order, inventory restoration/unknown op.
- Actual independent game fixture copied into a separate directory, installed module path import `@takeon/engine/go`, actual Go WASM from PR #9, actual native editor binary. Verifies real artifact digest pin, scan/read, Go native vs WASM world preview parity (nine cells), draft no change, wrong approval no change, exact approved apply, stale replay/traversal rejection, all other file hashes unchanged. Proof scripts under `examples/game-local-editor`.
- No actual game repo changes, no web/iPad/iPhone visual integration, no AI provider/storage, no production service or migration. Existing editor runtime and authoring module not removed or rewritten.
