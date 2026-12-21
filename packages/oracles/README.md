# Game and companion oracles

The standard campaigns run in `bun run test` and the Game tests CI job. TanStack Oracles 0.0.7 needs fast-check 4, so this workspace pins that peer without changing the game's fast-check 5 tests.

Run from the repository root after `bun install`:

```sh
# Oracle suites only
bun run --cwd packages/oracles test

# Extended campaign
ORACLE_SEED=1776 ORACLE_RUNS_MULTIPLIER=10 bun run --cwd packages/oracles test

# Optional mutation audit, all targets or one group: library, queue, game, party, connection, auth
bun run --cwd packages/oracles gaps --seed 142 --ordinary --no-store
bun run --cwd packages/oracles gaps party --seed 142 --ordinary --no-store
```

Replay a generated failure by setting the printed `ORACLE_SEED`, `ORACLE_PATH`, `ORACLE_PROPERTY` and `ORACLE_UNIT` values on `bun run --cwd packages/oracles test`. No special Vitest mode is needed.

## Queue contract

- **Ballots:** Each guest may vote once per song and have five outstanding votes. A withdrawal removes that guest. Approval or adding the song on TV consumes the ballot, credits the remaining voters in order and queues one song.
- **Capacity:** Direct guest songs and pending ballots share 50 slots. Another vote on an existing ballot takes no new global slot. Host additions are exempt. Removing a guest song or rejecting a ballot frees a slot.
- **Playback:** A playing song or medley excerpt isn't a waiting full song. If a phone requests it, successful playback leaves the encore waiting. A failed start or cancelling a medley restores the original occurrence, position and singers, merging the later requester's credit without duplicating the song. That row uses one global guest slot and one personal slot per distinct direct requester. Unrelated additions stay in order.

### What the queue laws establish

Review notes for the pinned TanStack checklist at `node_modules/@tanstack/oracles/docs/oracle-checklist.md`:

- **ORC-001 to 005, 008 and 009:** The rules above and the game's queue regression tests are the authority. Each driver creates a fresh `createQueueSession`. Titles stand for distinct local song IDs. The ballot model uses an ordered list and voter sets, not production rows. A withdrawal distinguishes equal counts with different voters. After each of 1–32 commands, the driver flushes Solid and checks the result, counts, order, credits and ballots. Seven songs permit a sixth vote, three guests permit shared votes and stale commands are legal no-ops.
- **Playback grammar:** One to five unique originals include at most one unavailable song to test skipped positions. Singles need one playable song, medleys need two. Up to four open requests can repeat, overlap or add a new song. The model derives order from the original list and outcome, not saved indices. The driver checks occurrence identity within the run, the selected singer, credit, next song and round state after recovery. Further distinct requests from each guest distinguish lost quota from lost display credit.
- **ORC-006, 007, 010, 015 and 016:** Both generated laws run seed 142 and a random campaign. Constructed histories must reach all eight ballot states and four overlap outcomes on every base. Fixed regressions use the same checks, not separate examples. Calibrations corrupt observations to lose an approval, accept song 51, duplicate a song, drop credit, replace a singer or release a personal slot. Oracles preserves the failing law and checkpoint when shrinking. These synchronous sessions own no external resources.
- **ORC-013:** The fifth vote succeeds, the sixth fails and fulfillment lets the sixth through. The enumerated capacity law checks 0, 25 and 50 direct songs with the rest pending. It admits the 50th and rejects the 51st, distinguishing `>= 50` from `> 50`. Before the fix, starting A, requesting A and retrying left two copies. Cancelling or retrying a medley with an overlap reproduced the same defect. Success must instead preserve the new occurrence.
- **ORC-011 and 014:** No shared semantic fault requiring a second model has been identified. Availability and player identities are controlled inputs. We make no claim about real media failures, catalog rescans, signaling or phone delivery. Playlist replacement, general singer edits and pending votes during playback are outside these laws.

## Singer assignments

- **Lineups:** Two wired and two phone spots get up to eight edits each for the remembered lineup and the one-song picks. The model reads the last choice per spot and per named singer from the edit log. Anonymous wired guests can repeat. A local and online namesake remain distinct. The driver uses the real queue and checks who sings, which part they get, and what is remembered after playing. Constructed histories require a named move, two guests and a departed third singer. With two active singers on a duet the automatic parts are 0 and 1, not 0 and 0 as the old implementation and calibration assign. The chart may become a solo or the phone slots disappear after picking.
- **Volunteers:** Twelve cases vary a reorder, a remembered wired singer and a volunteer joining, leaving or changing part. The dispatcher receives competing commands without an intervening Solid flush. Compare every acceptance and both rows after the flush. The calibration accepts an obsolete signup. The roster, library and mic connections are controlled, not the network. Separate game tests check stale TV confirmation, consecutive medley edits and the temporary voice while an online chart loads.

## Phrase scoring

`ScoringSession` owes each phrase its own rating and bonus. The native parser accepts a trailing syllable of length zero. Before the fix a perfect beat followed by that syllable lost its bonus, and a silent next phrase inherited the perfect beat. The driver records per-phrase score, combo and rating events and final stats. The model instead counts marked beats with integer thresholds, carrying only the combo across phrase boundaries.

Fixed and random campaigns generate 1–4 phrases of 1–6 notes across all five types, with 0–20 beats per note. Constructed histories require a zero-length ending, a combo break (2/3 then 1/2) and the 90% boundary. At 17, 18 and 19 hits out of 20, only 19 earns a bonus. The calibration incorrectly awards it at 18. We control pitch and silence, not microphone capture, octave correction, overlaps or seeks.

## Companion recovery

An ICE restart belongs to the outage that triggered it, not to the lifetime of the peer. The controller must leave a recovered peer alone even if it disconnects again. The fixture holds one operation until the peer stays down, recovers, recovers and disconnects again, or stops. We enumerate those four outcomes at four stages: signaling resubscription, offer creation, offer delivery and ICE server lookup. The first three fail late, the last supplies fresh servers.

The driver checks both sides of the 4 s grace and 2 s first retry boundaries, channel readiness, peer identity, restart offers, closes and invalidations. Before the fix, all three delayed failures discarded a recovered peer, also during a new outage. The calibration simulates an unwanted replacement. Each run stops the controller and restores timers and logging. The fixture drives the real controller with fake peers and signaling, not a browser or TURN service. Legacy games and background retries remain ordinary controller tests.

## Authentication recovery

The client tests use real oRPC calls and the retry plugin with a controlled HTTP transport. They compare outcomes, expiry notifications and the request log rather than checking internal promises. Three enumerated laws exercise 46 schedules:

- **Shared refresh:** 1, 2 or 4 expired reads meet a successful refresh, a rejected login, an offline request or a temporary server failure. The first caller may cancel. A network failure must not look like the original 401 to the session query.
- **Staggered delivery:** The second read completes recovery before the first responds. A late 401 reuses the renewal, a 403 does not retry and a stale success cannot undo session expiry.
- **Account changes:** Sign-in and sign-out race with a pending read or refresh. Old reads are cancelled, cookie writers finish in order and a new login can fetch its profile. The transport deliberately completes old requests even after cancellation.

Calibrations simulate spurious logout, a duplicate rotation and delivery of a stale profile. Companion tests also use the real TanStack Query cache. The browser journey delays a refresh during sign-out and checks the actual cookies and page after reload. These are single-client claims, not coordination between tabs or OAuth redirects.

## Round lifecycle and live pitch

- **Start:** The recorder lease contract distinguishes a successful start, a superseded lease and a device error. For each, the screen stays active, leaves first or leaves in the same turn as settlement. An active round requires its own live recording. A disposed round returns `false`, never an error that could abort the next screen. Repeated disposal must release the recorder, stream and phone assignment once each.
- **Finish:** A 250 ms note ends 125 ms after the last heard frame. With 0 or 180 ms mic delay, a last sample arrives 199 ms late, the singer stays silent or the round is disposed. Check the state one millisecond before the finish deadline, then the result at the deadline or immediately after cancellation. Repeated finishes share a promise. A later tick cannot change the score.
- **Timing:** The real `RoundSession`, `createLivePitch`, `SongClock`, room gate, timeline and scorer receive controlled phone frames on the host clock. For 1–6 isolated one-beat phrases, the model counts each timely hit as 10 points plus one bonus. A fixed regression and generated histories cover 0–200 ms mic delay and 20–500 ms pauses. Constructed histories require delivery during a pause, after resume, timeout and silence. The driver checks the 999/1000 ms boundary, injects menu and out-of-order frames, and verifies coverage and scores after each phrase. A seek must invalidate older playback spans, covered separately in `song-clock.test.ts`.

Before the fixes, an in-flight pre-pause note lost all 11 points on a quick resume, a superseded recording could start and an obsolete microphone error escaped after disposal. The calibrations remove a hit, lose the final bonus or report a stale error. These tests control the recorder, clock and input streams. They do not measure device latency, network delivery, changing phone delay or real media playback.

## Library rescans

A scan covers requests issued by its start. The next request must get a follow-up even if that scan fails. The model numbers requests and compares the active count, visible results and errors after each of 1–24 actions. A hold delays both starting a new scan and publishing a finished one. Constructed histories require a follow-up after failure and a result waiting behind nested holds. The calibration makes the result visible too soon.

The clock law tests 0, 2 and 7 pending results, reaching the 60 s retry cap. It checks focus at 9,999 and 10,000 ms, a fresh 2 s retry after settling and cancellation on stop. Both laws control the scan promises. The Rust test `a_missing_drive_breaks_the_streak_of_matching_scans` separately moves a real temporary directory away and back to verify that an interrupted copy needs two matching scans after remount.

## Party modes

- **Tic-Tac-Toe:** Generate up to 30 duels on 3×3 through 5×5 boards with winning lengths from three to the grid size. Each pick indexes the remaining free cells. The model groups marks into strings by row, column and diagonal, independent of production's winning windows. Compare every board, the highlighted line, turn and singer rotation. Constructed histories require a draw, a short diagonal on a larger board and a cancellation, tie and failed song before a claim. A microphone abort must release the contested cell without changing its song. A real playback failure retires the song instead. Random starting side is controlled, and shuffled orders and songs are checked by their properties, not exact identities.
- **Versus:** Compare tournament schedules for 2–10 players with all unordered pairs, including byes. A separate three-player scorecard ranks each player by counting opponents strictly ahead. Check form, wins, scores, ranks, remaining pairs, song history and joker balances after every attempt. A positive draw credits both players but shows a draw in their form. A 0–0 round, cancellation or failed song keeps the pair and spent jokers. Constructed histories require a retry chain and shared first place. Song choices cover every played subset and current song for one to three available songs. An exhausted pool must avoid an immediate repeat when another song exists.

Calibrations simulate a stuck cell, a missing matchup, a joker refund and a repeated song. The tests exercise the game rules, not the random distribution, manual singer picker, keyboard shortcuts, phone input or reel animation. The game tests separately check the round-store handoff for aborted versus failed starts.

## Mutation evidence (ORC-012)

Read the baseline and the findings in the report printed by `gaps`, not just its exit code. `--ordinary` runs the corresponding ordinary tests against survivors only.

Session audit (seed 142, run `6afeecb0095c`): 54 of 73 mutations detected, 13 survived and 6 crashed outside comparison. Staggered responses distinguish a redundant refresh and delivery after expiration. Remaining gaps include the refresh timeout and overlapping account changes.

Party audit (seed 142, run `f74ee77ef993`): 190 of 385 mutations detected, 85 survived, 23 were unreached and 87 crashed outside the comparison. The laws reject retaining a cancelled contest, redrawing the last song when alternatives exist and labeling a positive draw as a win. The last fault survived until the scorecard checked form as well as rank. Gaps include exhausted-board refills and random reshuffling.

Singer audit (seed 142, run `043931b1c9ba`): the lineup and phone dispatcher laws caught 77 of 179 owned mutations. Another 72 were unreached, 9 survived and 21 crashed outside the comparison. The other 161 changes were in unrelated phone state, search and rendering helpers outside the dispatcher. This audit does not mutate the TV hook or queue store.

Scheduler-only audit (seed 142, run `8b7462964f03`): 50 of 73 mutations detected, 17 survived and 6 crashed outside comparison. The surviving changes include request promise returns and repeated release of the same hold, which the generated histories don't check.

Earlier seven-module audit (seed 142, run `42894d2ce60f`): all 16 baseline files passed. Of 1,418 mutations, the laws caught 663. Another 322 were unreached, 302 survived and 108 crashed mutated code outside the intended comparison. The remaining 23 belong to the development simulator, outside the live pitch laws. Crashes are not counted as successful detections.

The laws reject dropping merged guest IDs, treating a zero-length syllable as the last beat, ignoring either outage check, starting on a superseded lease, losing pre-pause samples and skipping the final scoring pass. Gaps remain in playlist operations, pitch rendering, exact pause endpoints and other connection states. This audit does not establish full module coverage.

Oxlint runs six rules from `@tanstack/eslint-plugin-oracles`. The remaining rule, `no-oracle-disable`, needs ESLint's `getInlineConfigNodes` API, which Oxlint doesn't expose. Review inline suppressions manually. Keep ordinary examples in the game tests and mutation runs opt-in.
