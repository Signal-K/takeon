# Shared content authoring foundation (review only)

This proposal follows the [2 January Star Sailors roadmap](https://linear.app/kestloome/document/star-sailors-landnam-and-minii-product-and-release-roadmap-94ef75ffd3e2).
It does not change the existing six Landnám missions, Minii's observation loop,
their save formats, live play, or any existing game/editor screen.

## Existing SSJSON, not a second language

Use `@takeon/ssjson/content` with the same SSJSON 0.1 parser, qualified IDs,
`extends`, deterministic merge and cycle validation. New type discriminators
use the existing `parameters` field and existing document kinds. The optional
contract validates the whole supplied catalog and inherited defaults. Other
existing standard documents still resolve normally. Nothing here is executable.

| Existing kind | Type | Required `parameters` |
| --- | --- | --- |
| component | craft-item | contract, games, unit = count |
| entity | craft-station | contract, games, inventoryOwner = game |
| workflow | craft-recipe | contract, games, station, inputs, output |
| mission | community-event | contract, revision, games, missionIds, targets |
| mission | community-mission | contract, revision, games, campaignId, evidence |

The crafting contract is `takeon/crafting/1`. Recipes use two to four distinct
inputs, each `{item: "namespace/id", quantity: 1}` and one observable distinct
output. Each count is a positive whole number ≤ 1,000,000. Item/station/recipe
game eligibility must agree. V1 deliberately supports count units only; no
implicit mass conversion, machine routing, unlock or economy policy is
defined. An inventory snapshot explicitly belongs to one game. `planCraft`
returns a proposed additive delta only, checks quantities and game ownership,
and never writes that snapshot. The game must own persistent inventory, check
station/unlock rules, and transact the spend/output atomically. No shared
wallet, forced trading or shared progression gate.

## Community campaign and receipt identity

The community contract is `takeon/community/1`. A campaign is identified by
its qualified document ID (e.g. `shared/research-fixture-week`) and positive
integer revision. Content is immutable for a released revision; maintain its
catalog for history. A mission is independently identified by qualified ID
and revision, references that campaign ID and is linked back in the event's
`missionIds`. UTC `availability` explicitly defines a half-open event window
`[startsAt, endsAt)`; optional mission windows cannot extend beyond it.
Changing dates does not overwrite historical receipts. Targets are separate
whole counts; zero is allowed for an unused evidence type, but any positive
target must have its own matching mission. No targets imply reward eligibility.
An actual weekly pilot, participation rule, 2+2 full-reward gate and rollover
require a separate tested product/backend decision.

A game mission uses `evidence: {kind:"game", activityId:"..."}`; a science
mission uses `{kind:"science", evidenceKind:"..."}`. These are intent, not
provider dataset contents, observations, answers, or rewards. Game progress is
never counted as a real observation. The same science mission can appear in
both games while their game-specific activities differ.

`projectCommunityReceipts` is a pure projection over **already authenticated
candidate records**, not a backend. It reuses the public version 1
`ScienceReceipt` shape in `go/shared_contract.go` (receiptId, challengeId,
requestId, status, training). It does not infer acceptance from a status
string, mint a receipt or call a provider. The caller must supply synchronous
trusted receipt verification functions returning true only after backend
checks of issuance, account ownership, occurrence time, mission/operation,
license/provenance and observed/private evidence validation. In particular,
training/pending/synthetic or unverified evidence cannot count. Without a
trusted verifier, nothing counts. Game receipts require a trusted game
verifier too. The proof fixture supplies synthetic mock verifiers solely to
test these invariants, **not** scientific validation.

Receipt keys in the returned projection:

- `game:<gameId>:<receiptId>`: game-specific fictional activity receipt.
- `science:<receiptId>`: globally deduplicated server-issued evidence receipt.
  Receiving the same receipt from both games or in a different campaign
  cannot count it twice. The same owner/request ID cannot be reissued as
  a second evidence receipt, and mismatched challenge/request identities
  for a reused receipt ID are flagged as conflicting replay. The projection rejects conflicting binds as well as
  duplicate retries and never awards currency, items or research credit.

The input must include all relevant verified records; persistence, uniqueness
indexes across transactions, anti-replay, server clock, ownership, historical
catalog retention and atomic award settlement are deliberately **not**
implemented. A real backend must implement the existing authenticated
`ScienceDelivery`/receipt transport, use trusted provenance, and test
duplicate recovery and account isolation against PocketBase. No partner
submissions and no production data changes.

## Reproduce the contract

Run:

```sh
node ssjson/cli.mjs content-catalog ssjson/examples/shared-content/catalog.json
npm --prefix ssjson test
```

The ten example SSJSON files are only contract fixtures: the illustrative
housing + sensor + circuit → scanner recipe, one shared station, a past
synthetic test-week, and separate game/survey, game/route and shared
asteroid-track mission intents. They are not inserted into the game registry
and are not a new event schedule, real dataset, approved crafting balance,
or executable gameplay. The test covers the valid/invalid paths including
inherited defaults, unknown references, insufficient inventory, type/units,
window boundaries, stale revisions, unverified and training evidence, same
receipt across both games, and conflicting cross-campaign replay.
