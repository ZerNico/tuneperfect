# Queue oracle pilot

Run from the repository root after `bun install`. This workspace uses TanStack Oracles 0.0.7 with its supported fast-check 4 peer. The game's own property tests still use fast-check 5. The oracle campaigns are opt-in, not part of `bun run test`.

```sh
bun run --cwd packages/oracles check
ORACLE_SEED=1776 ORACLE_RUNS_MULTIPLIER=10 bun run --cwd packages/oracles check
bun run --cwd packages/oracles gaps --seed 142 --ordinary --no-store
```

- **Ballot:** compare every step of a generated sequence of votes, withdrawals, approvals, TV additions, moves and removals against a list and a set of voters per song. Check both row order and visible requester names.
- **Capacity:** fill the guest quota with direct songs, pending songs, or both. A new song must be refused at 50, while voting on a pending song or adding as the host is still possible.
- **Playback:** derive the expected running order from the original list, the songs reserved for playback, the outcome and new requests. Check original occurrence identities without comparing random UUIDs across runs.

Each law has a calibration that feeds it a deliberately wrong observation. `gaps` goes further by injecting temporary changes into the real queue module. It prints a report path. Inspect the baseline and the findings, not just the exit code: a completed run can still have gaps. `--ordinary` runs the existing queue tests against surviving mutations, not every mutation. These laws don't cover the whole module, particularly singer assignment and playlist replacement.

## Open question: a request during rollback

```sh
ORACLE_SEED=142 bun run --cwd packages/oracles probe
```

This separate experiment **currently fails**. It tests a proposed rule: restoring a performance should leave only one waiting copy of each full song, in its original position. The normal playback campaign tests rollback with unrelated additions and allows repeats after successful playback.

To reproduce, start A, request A again on a phone, then fail playback. Both the restored A and the new A are waiting. Staging A and B as a medley, requesting A, then cancelling or failing the medley produces A, B, A. Keeping only one occurrence needs a decision about the new requester's credit and any singer picks. The pilot doesn't change gameplay.

For a generated failure, use the `ORACLE_SEED`, `ORACLE_PATH`, `ORACLE_PROPERTY` and `ORACLE_UNIT` values printed by Oracles with the same `check` or `probe` command. The probe needs its `collisions` Vitest mode, which the generic replay command doesn't set.
