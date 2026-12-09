# TASKS.md — Gemlik Live

Single source of truth for task **status** only. Scope and acceptance live in `ROADMAP.md`: the acceptance criterion of a task is the ROADMAP row with the same ID. Issue IDs (S, G, F, T) are in `PROJECT_STATUS.md` §4; open decisions (O1–O11) are in `docs/PROJECT_DECISIONS.md` §3, the source of their OPEN status.

**Priority** is derived only from ROADMAP: the phase (P0 highest … P7 lowest, per "Phase order") plus `early` for tasks named in ROADMAP "Suggested order" as early (P1.1, P1.2, P1.6, P1.7, P1.10, and P2.1 as research in parallel with P1). No other ranking is implied.

**Depends on** lists only dependencies ROADMAP states: task IDs in Gate/refs or acceptance, and phase-level prose (P1 intro → P0.3; P3 intro → P0.1, P0.3; P4 intro → P0.3 baseline). `(soft)` marks a dependency ROADMAP treats as a check or "if any", not a hard prerequisite. "Depends on" is ordering only: a `TODO` row may have unfinished dependencies. References to issues are not dependencies. Decision gates are expressed as BLOCKED.

## Statuses

| Status | Meaning |
| --- | --- |
| `TODO` | Not started; unfinished hard dependencies are checked at task start (see BLOCKED rule). |
| `IN_PROGRESS` | An agent is implementing it. |
| `IN_REVIEW` | Implementation handed to Reviewer (or owner) and awaiting verdict. |
| `DONE` | Finished and verified; evidence is recorded in the row. |
| `BLOCKED` | Cannot proceed; the row names the blocker. |

Transitions: `TODO → IN_PROGRESS → IN_REVIEW → DONE`; `IN_REVIEW → IN_PROGRESS` on review findings; `IN_PROGRESS → DONE` only when no review was required; any → `BLOCKED` with a reason; `BLOCKED → TODO / IN_PROGRESS` once the blocker is resolved.

**DONE rule:** only with verification evidence in the row: the validation commands from AGENTS.md "Commands" that apply, run and passing; the Reviewer verdict if a review was required; and the ROADMAP acceptance criterion met. Never DONE on a claim alone.

**BLOCKED rule:** the row must name the blocker: an OPEN decision ID from `docs/PROJECT_DECISIONS.md` §3, an unfinished dependency, or pending owner approval. At task start the Orchestrator checks dependencies: if any non-soft dependency is not DONE, set BLOCKED naming it (or ask the owner to proceed) instead of IN_PROGRESS; soft dependencies never block. Initial BLOCKED rows are decision gates only: ROADMAP gates the task, in its row or its phase intro (e.g. ROADMAP:53, :78), on a decision that is OPEN.

## How to update

The Orchestrator decides status changes and delegates the edit to Worker, which changes only the Status and Evidence columns: at task start (`IN_PROGRESS`, or `BLOCKED` with reason), at hand-off to Reviewer (`IN_REVIEW`), and at completion (`DONE` with evidence). Evidence format, one line: `build ✓ 2026-12-09; verify-only n/a; review APPROVE; acceptance met: <how>`. Append evidence; do not overwrite existing blocker/notes. When a blocker clears, change the status and keep a short note.

## Tasks

| ID | Status | Priority | Depends on | Evidence / notes |
| --- | --- | --- | --- | --- |
| P0.1 | TODO | P0 | – | |
| P0.2 | TODO | P0 | – | |
| P0.3 | TODO | P0 | – | |
| P0.4 | TODO | P0 | – | Owner chooses licence |
| P0.5 | TODO | P0 | – | |
| P0.6 | TODO | P0 | – | |
| P0.7 | TODO | P0 | – | |
| P0.8 | TODO | P0 | – | Ask owner before deleting anything |
| P1.1 | DONE | P1 early | P0.3 (soft) | Owner chose option B (cars stop casting shadows) 2026-12-09; build ✓ 2026-12-09; browser check pending; Owner chose option B (cars stop casting shadows) 2026-12-09; 71d8e95 removes car castShadow; build ✓; Reviewer APPROVE-WITH-GAPS (.harness/artifacts/P1.1-BROWSER-20261209T113000Z/round-1 and P1.1-VERIFY-20261209T112000Z/round-1): desktop+mobile browser check passed on preview, pre-fix control ghost ratio 0.471/0.228 vs fixed 0.038/0.049 (pixel check is heuristic), smoke + same-origin ✓, 0 console errors. Not verified: iOS Safari, real GPU, other hours, 1280×720. |
| P1.2 | TODO | P1 early | P0.3 (soft) | |
| P1.3 | TODO | P1 | P0.3 (soft) | |
| P1.4 | TODO | P1 | P0.3 (soft) | |
| P1.5 | TODO | P1 | P0.3 (soft) | |
| P1.6 | TODO | P1 early | P0.3 (soft) | |
| P1.7 | TODO | P1 early | P0.3 (soft) | |
| P1.8 | TODO | P1 | P0.3 (soft) | |
| P1.9 | TODO | P1 | P0.3 (soft) | |
| P1.10 | TODO | P1 early | P0.3 (soft) | Default-language behaviour needs owner input (O7 OPEN, `PROJECT_DECISIONS.md:40`); do not decide unilaterally; not a gate column in ROADMAP |
| P2.1 | TODO | P2 early | – | Research; no source adopted before O6 |
| P2.2 | BLOCKED | P2 | P2.1 | Blocked by O6 (OPEN, `PROJECT_DECISIONS.md:39`); ROADMAP:44 |
| P2.3 | TODO | P2 | – | Licence rules apply (O5 OPEN, `PROJECT_DECISIONS.md:38`) |
| P2.4 | TODO | P2 | – | |
| P2.5 | TODO | P2 | – | |
| P2.6 | TODO | P2 | – | |
| P2.7 | TODO | P2 | P0.6 | ROADMAP:49 |
| P3.1 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:57 |
| P3.2 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O10 (OPEN, `PROJECT_DECISIONS.md:43`); ROADMAP:58 |
| P3.3 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53 |
| P3.4 | BLOCKED | P3 | P0.1, P0.2 (soft), P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53; P0.2 per ROADMAP:60 "if any" |
| P3.5 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53 |
| P3.6 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53 |
| P4.1 | TODO | P4 | P0.3 | Targets from owner (O3 OPEN); only measure and compare |
| P4.2 | TODO | P4 | P0.2, P0.3 | ROADMAP:71 |
| P4.3 | TODO | P4 | P0.3 | |
| P4.4 | TODO | P4 | P0.3 | |
| P4.5 | TODO | P4 | P0.3 | |
| P5.1 | BLOCKED | P5 | – | Blocked by O2 (OPEN, `PROJECT_DECISIONS.md:35`); ROADMAP:78 |
| P5.2 | BLOCKED | P5 | – | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78 |
| P5.3 | BLOCKED | P5 | P0.3 | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78, :84 |
| P5.4 | BLOCKED | P5 | – | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78 |
| P5.5 | BLOCKED | P5 | P2.6 | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78, :86 |
| P6.1 | BLOCKED | P6 | – | Blocked by O9 (OPEN, `PROJECT_DECISIONS.md:42`); ROADMAP:92 |
| P6.2 | TODO | P6 | – | |
| P6.3 | TODO | P6 | – | |
| P6.4 | TODO | P6 | – | |
| P6.5 | TODO | P6 | – | Research and design only; outcome feeds O8 |
| P6.6 | BLOCKED | P6 | P6.5 | Blocked by O8 (OPEN, `PROJECT_DECISIONS.md:41`); ROADMAP:97 |
| P7.1 | TODO | P7 | – | Switcher per O7 (OPEN, `PROJECT_DECISIONS.md:40`); not a gate column in ROADMAP |
| P7.2 | TODO | P7 | – | |
| P7.3 | TODO | P7 | – | |
| P7.4 | TODO | P7 | – | |
| P7.5 | TODO | P7 | – | |
