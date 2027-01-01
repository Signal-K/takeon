# Shared game-data classification store

**Review branch only.** The actual TakeOn source at af1e94689d6c8344535c4e277ad159d0d76d6dc2 deploys `signal-k-takeon` (port 8094), with separate auth hub `SHARED_PB_URL=https://signal-k.fly.dev`. TakeOn is the game-data spoke. Identity is the verified original hub user ID; no duplicate local auth accounts. The pre-existing shared `classifications` imports and consensus hooks are not altered. Tickets-please PR46 remained a hub review, not a deployment of this new code; do not apply both alternative Minii schemas into one DB.

## Code

- Additive migration `1760000001_minii_classifications.js` follows TakeOn's exact Go/JS loader convention. Adds fully locked `ss_minii_classifications` and `ss_minii_observation_sessions`; owner is the same delegated hub `userId`, no local-user relation. Rollback refuses occupied collections.
- Native Go route under `/api/minii/science/v1/{challenge,evidence,receipts}` (existing TESS practice) and `/api/minii/science/v1/asteroid[/candidate]/{status,challenge,frame,evidence}` preserves the current approved instrument protocol, maps and known-reference/candidate rules. Source data is server-owned. Every structurally valid scientific decision is stored, including mismatch, no signal, No, and known practice. Invalid/foreign/unviewed evidence is rejected. TESS practice and known-reference flags remain separate from an ungraded real candidate private local draft; no science publication, partner submission or production campaign credit.
- Each accepted write saves the canonical classification and session receipt in the **same PocketBase DB transaction**, with the request ID and typed data digest for idempotence. Genuine retry of same command returns same result; reused request ID with changed evidence conflicts. No HTTP superuser requests in application runtime. Shared hub auth is verified on every Minii API call, including picture retrieval; dev anonymous mode on other game routes never enables Minii write/read.
- `GET /api/minii/classifications/v1` lists up to 100 recent own records; `GET /api/minii/classifications/v1/{id}` retrieves own record, and `.../{id}/file/{source|annotated}/{1..4}` returns full protected PNG only to verified owner. PocketBase raw collection/file endpoints remain locked even for a genuine shared-hub JWT. Source/annotated hashes/dimensions/order, canonical annotations, provenance, decisions, assessment and results persist. Server renders source image overlays from normalized paired target and comparison-star coordinates; no client-supplied image. TESS archive stores the measured 70 samples in BTJD and normalized PDCSAP flux, original FITS digest/source plus full canonical measured plot and annotated plot, explicitly not an original telescope image.

## Provisioning and gating

Use a new isolated staging game database and synthetic shared hub users, never a production snapshot. Acquire only the verified existing Panoptes subjects, through the read-only importer and exact ordered PNG pin. No partner API writes. Attribution: The Daily Minor Planet / Zooniverse project 19413, workflow 22354, known subject 123233252 and ungraded subject 128047149.
```
python3 -m pip install Pillow==13.0.0   # provisioning environment only, not runtime
python3 minii_classifications/prepare-panoptes.py --read-only-review --output /isolated/data/minii-panoptes
export MINII_PANOPTES_ARCHIVE_DIR=/isolated/data/minii-panoptes
export SHARED_PB_URL=http://127.0.0.1:8090
go run . migrate up --dir /isolated/data/spoke
go run . serve --http 127.0.0.1:8094 --dir /isolated/data/spoke
```
The source pins/metadata live only server-side; actual source rasters come from authorized provisioning and are NOT bundled in git or Godot client. Missing or invalid archive disables asteroid routes; TESS and existing game catalog/routes remain available. Verify current Panoptes project/workflow/subject set and permissions before public release. Future acquisition of different subjects needs deliberate source-versioning and validation; this is not a scalable automatic live assignment pipeline.

Actual TakeOn Dockerfile uses Go 1.25; use matching toolchain (local validated 1.25.6). Current `Automigrate:false` means **migrate up before serving**; do not blindly deploy, because ordinary server startup won't provision new collections. Production activation requires verify actual live Fly app/build digest, backup/spoke migration rehearsal, real shared Clerk/PocketBase auth and client API configuration to the TakeOn spoke, actual source provisioning and retention/security review. No default branch merge, active review or production deployment performed.

The integration harness `pocketbase/tests/minii_rehearsal.py` runs the compiled real TakeOn app against an independent synthetic PocketBase hub. Set `MINII_HUB_PB_BINARY`, `MINII_GAME_REVIEW` (exact approved Godot web export + Panoptes private provisioning), `TAKEON_BACKEND_BIN`, `MINII_REHEARSAL_DIR` (fresh output only), and `PLAYWRIGHT_BROWSERS_PATH` as needed. Source media and test databases must never be committed.
