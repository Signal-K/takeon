#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
(cd "$root/go" && go build -o "$tmp/editor" ./cmd/editor && go build -o "$tmp/shared-world" ./cmd/shared-world)
wasm="$root/packages/engine/dist/go/takeon.wasm"
shim="$root/packages/engine/dist/go/wasm_exec.js"
node "$root/packages/engine/scripts/check-shared-world.mjs" "$tmp/shared-world" "$wasm" "$shim"
mkdir -p "$tmp/node_modules/@takeon"
ln -s "$root/packages/engine" "$tmp/node_modules/@takeon/engine"
for game in landnam hm minii; do
  mkdir "$tmp/$game"
  cp "$root/examples/game-owned/$game.json" "$tmp/$game/scene.json"
  cp "$root/examples/game-owned/$game.registry.json" "$tmp/$game/registry.json"
  cp "$root/examples/game-owned/node/validate.mjs" "$tmp/$game/check.mjs"
  if [ "$game" = landnam ]; then cp "$root/examples/game-owned/landnam.proposal.json" "$tmp/$game/proposal.json"; fi
  (cd "$tmp/$game" && node check.mjs "$wasm" "$shim")
done
cp -R "$root/examples/game-local-editor/landnam" "$tmp/editor-fixture"
cp "$root/examples/game-local-editor/node/check.mjs" "$tmp/editor-fixture/check.mjs"
(cd "$tmp/editor-fixture" && node check.mjs "$tmp/editor" "$wasm" "$shim")
