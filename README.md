# Rubik's Cube solver — make.fun entry (v2)

Competition: `rubiks-cube-solver-01-run-20261129` — build the best Rubik's Cube
solver. One program (`main.ts`, Node 22, built-ins only) answers all 10 cubes
of a set in one run.

## How it works

Kociemba two-phase solver (cubejs 1.3.2, MIT — see NOTICE), improved over the
house baseline (which stops at its first ≤ 22-move solution) in four ways:

1. **Stronger phase-1 pruning** — an extra combined (flip, twist) table,
   built at runtime by deterministic BFS (both orientations are 0 in the
   phase-1 subgroup, so it is a valid lower bound on phase-1 distance).
2. **All 24 whole-cube orientations** — the two-phase search is
   axis-dependent, so every orientation is tried (first solution) and the
   best one is searched deeply.
3. **Inverse cube** — the inverse cube has the same optimal length but a
   different search behaviour; it is solved deeply and its solution is
   inverted back.
4. **(v2) Reversed DFS move order on the best two orientations** — the deep
   search is repeated with the move iteration order reversed. The two-phase
   search is budget-limited and order-dependent, so a second traversal
   reaches different branches before the node budget runs out; the per-cube
   best of both orders is kept. On the practice set this found a 16-move
   solution for i003 (forward order: 18).

Every candidate solution is verified against the original cube before it is
accepted. Search is budgeted by node count only — never by the wall clock —
so two executions write byte-identical outputs.

## Measured results (practice set, kit scorer)

| | Score | Solution lengths |
|---|---|---|
| House baseline (two-phase 1.0.0, first ≤ 22) | 564,967 | 21, 22, 22, 22, 22, 22, 22, 22, 22, 21 |
| Original entry (v1) | 710,690 | 16, 17, 18, 20, 17, 19, 20, 19, 20, 20 |
| **This entry (v2)** | **723,545** | **16, 17, 16, 20, 17, 19, 20, 19, 20, 20** |

- Runtime: ~41 s for the whole set on this VM (limit 60 s), single run
- Determinism: two runs produce byte-identical outputs (verified)
- Entry size: ~32 KB total (limit 1 MiB)
- All 10 instances answered in format (`passed: 1`)

## Things tried that did NOT help

- Scaling all node budgets ~1.6× (runtime ~44 s): identical solutions,
  score unchanged at 710,690. The deep searches already exhaust their
  budgets; more nodes in the same traversal order explore the same fruitless
  region.
- Deep-searching the 2nd/3rd best orientations plus suffix re-solving
  (re-solve the cube left after a prefix, capped one move shorter):
  identical solutions, score unchanged, runtime rose to ~54 s. Reverted.
- Reversed move order for the *whole* entry instead of as an extra stage:
  714,273 — better than v1 on i003 (16) and i010 (19) but worse on i005
  (18 instead of 17). Best-of-both-orders per cube (this v2) beats either
  order alone.

## Tuning knob (measured, not applied)

Raising the reversed-order budget from 6M to 12M nodes per orientation
(`DEEP_ORIENT_REV`) scores **727,780** (i004 also improves 20 → 19) but
takes ~44 s locally, leaving less margin under the 60 s limit on a slower
grader CPU. The 6M setting in this entry was kept as the safer choice.

## Files

- `main.ts` — the solver (single file, no dependencies)
- `LICENSE` — MIT
- `NOTICE` — cubejs upstream attribution
