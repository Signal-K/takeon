# Star Sailors local PocketBase framework
Use one versioned source bundle per game's local environment. The services are **not interchangeable**: TakeOn owns the spoke schemas/Go hooks/routes (PocketBase 0.39.5), while tickets-please owns shared auth and hub migrations (forked 0.39.0). Do not import the spoke migration into the hub. This lock pins inspected repository revisions, not a cryptographically attested live Fly release; update pins only after verifying a release with the deploy operator. The TakeOn Fly file uses signal-k.fly.dev as its configured remote hub alias, while the merged hub Fly app is signal-k-pocketbase. Local service discovery deliberately overrides both.

```sh
python /path/to/takeon/tools/pb-sync/pb_sync.py pull .local-pb \
  --hub-checkout /path/to/authenticated/tickets-please \
  --takeon-checkout /path/to/takeon
python /path/to/takeon/tools/pb-sync/pb_sync.py verify .local-pb hub
python /path/to/takeon/tools/pb-sync/pb_sync.py verify .local-pb takeon
python /path/to/takeon/tools/pb-sync/pb_sync.py compose .local-pb
docker compose -f .local-pb/compose.json up --build
```

The optional checkout paths avoid credential prompts; without them ordinary authenticated Git clones are attempted. Only tracked regular source files from explicit immutable revisions are extracted, never working-tree edits, secrets/env files, DB files, or pb_data. The TakeOn source lock contains complete SHA-256 hashes; the private hub is pinned by Git commit and receives complete generated per-file hashes at hydration; do not present a locally generated manifest as deployment attestation. Each binary or compose context uses the real app-specific source including Go migration registrations, JS migrations, routes, hooks, seeds and fork. The historical hub Dockerfile copies pb_migrations, not pb_hooks: the compose launch preserves that actual behavior, rather than silently installing unshipped JS hooks. Build uses Docker's dependency-fetch network, runtime is internal-only with host ports bound to loopback. Use fresh volumes per project (set unique `-p my-game` for every local environment). No production secrets, player data or Fly operations.

Set local game backend URLs to http://localhost:8090 (auth/hub) and http://localhost:8094 (TakeOn); do not set public production URL fallbacks. Create only synthetic users via local auth API/admin. Spoke anonymous fallback stays disabled; authentic local hub JWTs must be exchanged normally. Review and apply game-owned additive migrations separately before running a new version; update lock explicitly and hydrate a fresh directory, never replace a live local DB. Use separate local test data or explicit fixture import.

Native spoke-only rehearsal (no Docker) is also supported: `pull ... --services takeon`, `build .local-pb takeon --go /path/to/go`, `migrate .local-pb takeon`, `serve .local-pb takeon`. The real loader runs with isolated env, verified source and binary digest, and local-only listener. Without a hub, protected routes should reject auth. Hub native runtime is deliberately prohibited because it contains app cron/integration routes; use isolated Compose. Never use this CLI to migrate production.

Verification in the current runner: pinned TakeOn source pull/verify succeeds; tampered migration rejected and restored. Existing local TakeOn binary metadata confirms PocketBase 0.39.5 (historical build, NOT freshly built against this exact checkout), and applying exact pulled JS through its actual loader creates seven spoke collections; startup seeds 24 parts and six bodies, zero player profiles/missions. Fresh exact source build blocked by dependency proxy DNS/network availability; full private hub checkout blocked by Git authentication; Docker unavailable. No end-to-end hub authenticated gameplay or live deployment parity is claimed. These are explicit follow-up gates.
