# Star Sailors JSON — SSJSON 0.1

A proposed versioned authoring standard shared by TakeOn, Landnám, Haphazard
Martians and Minii. Published intent is not automatically implemented gameplay.
This is a source module (`@takeon/ssjson` 0.1.0), not a public npm or VS Code
Marketplace release.

## Syntax and types

- UTF-8 JSON objects, arrays, double-quoted JSON strings and keys, finite
  safe-range JSON numbers, booleans and null. A `#` outside a quoted string
  begins a line comment. Keep source text/comments intact in the editor.
  No trailing commas, duplicate keys, interpolated strings, arithmetic,
  arbitrary identifiers, functions or executable code.
- The only unquoted tokens beyond JSON are scoped references
  `$context.origin`, `$spawns.deposits`, `$result.minedOre`.
  They parse to the normalized AST `{"$ref":"context.origin"}`, never execute.
  Literal `"$context.origin"` is simply a string. The AST sentinel `$ref`
  is reserved in source object keys. Unknown scope is an error. A future
  game-owned adapter must explicitly bind allowed refs; the parser does not.
- Each document requires `"$format":"ssjson/0.1"`, a lower-case kebab `id`,
  and `kind` (mission, level, workflow, scene, entity or component).
  Namespace comes from the catalog/repository, not an inferred title;
  qualified identifiers are `landnam/mining-base`, `hm/frame`, etc.
  Unknown top-level fields and unsupported versions fail; schema covers
  normalized AST, parser also enforces safe number, bounds and reference rules.
- `playable` declares authoring intent, not proof of a working implementation;
  `repeatable` separately controls intended replay. `availability` optional
  startsAt/endsAt UTC timestamps describe access window; `timer.durationSeconds`
  is the distinct intended in-mission time limit. Neither is executed by this
  format. No synthetic campaign schedule.

## Inheritance and tree

One optional `extends` names same-namespace parent ID or qualified ID. Parent
must exist and share kind; duplicate IDs, missing parent, cycles and depth >64
are errors. Parent default object fields merge recursively, child scalar,
reference, array and null replace (null only where schema allows).
No array concatenation, implicit sibling merging, or code execution.
Resolved documents retain child's identity and do not contain extends.
The category/path hierarchy in registry.json is a browsing tree, independent of
inheritance. Exact owner mining-starter extends mining-base as authored; its
category placement does not invent an intermediate parent.

The registry records published standard (owner approved, runtime unbound),
planned taxonomy/object definitions, or implemented (actual adapter proven).
The first-haul published intent is deliberately distinct from the current
lunar-first-haul file: deposit choices, hazards and route are not silently
changed by adopting SSJSON.

## Scene membership (Unity/Godot-like object tree)

A scene owns `nodes`: up to 1024 authored instances with stable local IDs,
`definition` qualified entity/component reference, explicit `parent` ID
(or null for root), optional `assetId`, transform and data parameters.
Parents must exist, no cycles and max depth64. Definitions are reusable
`kind:entity` or `kind:component` documents; scene membership never confers
definition inheritance. Transforms use local x/y/z position (engine units),
rotation (degrees) and positive scale triples. Omitted transform leaves
adapter defaults. Definition/instance parameters are inert data; adapter
must validate its own allowed types, units, assets and operations.
Asset IDs refer to a registry mapping, not arbitrary remote URLs. Procedural
objects can have no separate asset. Existing game-specific references and
actual runtime-derived tree are displayed as read-only until real authoring
binding exists.

The provided Earth launchpad reference uses actual existing Earth packet and
Explorer upper sprite paths (illustrative transform only). The HM reference
uses the exact six default starter rover grid parts from game/parts.go.
These are proposed object-standard examples, not new renderer code, and no
gameplay behavior is introduced. A sandbox with potentially unlimited placed
rocks/parts does **not** create a source file per object: author scene/definition
templates here; engine records generated/placed instances with stable IDs in
the existing save/runtime store, separately from authoring templates.

## Actual adapter migration

```ssjson
{
  # Metadata wrapper; the legacy compiler owns the payload below.
  "$format": "ssjson/0.1",
  "id": "lunar-first-haul",
  "kind": "level",
  "runtime": { "id": "lunar-first-haul", "sceneId": "moon-mining", "actions": [] }
}
```

This deliberately incomplete example illustrates syntax only. Real files carry
exact existing complete payloads and remain validated by their actual game
compiler. `readAuthoringJSON(text,{namespace,expectedKind})` accepts legacy
JSON unchanged or an explicit runtime wrapper, rejects symbolic references
inside runtime, matching wrapper ID/legacy ID, and rejects templates without
runtime rather than treating them as gameplay. Runtime wrappers do not inherit.
Use the exact pinned shared parser source (or package equivalent) in each game;
never duplicate divergent parsers. Existing generated runtime JSON/Go/Godot
payloads are unchanged until a real adapter implements additional semantics.

## Tooling

```sh
node --test ssjson/tests/*.test.mjs
node ssjson/cli.mjs validate path/to/file.ssjson
node ssjson/cli.mjs runtime path/to/file.ssjson landnam level
```

Editor assets under editor/ are a static TextMate grammar, language configuration
and contrast-aware dark/light token themes; an editor can consume them without
executing code. No remote marketplace publication. Namespace registry and source
docs are versioned alongside the shared parser.

## Optional shared content contracts

The [shared content contract](../docs/SHARED_CONTENT_CONTRACT.md) validates
craft items, stations, recipes, community events and missions using this same
syntax and existing kinds. It is an optional versioned module, not a runtime
binding, scientific acceptance service or inventory backend.
