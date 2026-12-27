# Roadmap

> Baseline: **v0.5.124** (2026-12-09). This document is the public plan behind the
> "Contributing → Roadmap" section of the README. Progress numbers are self-assessed and
> always paired with evidence; anything without evidence is written as "not verified".

## 1. Where the project is

| Workstream | Progress | Evidence |
| --- | --- | --- |
| Governance core (deny-only, compat, rollback, PTC attribution) | 92% | 15 governance suites + real host; sub-agent governance missing |
| Auto execution & rollout | 85% | host-permission follow, bounded replans, per-session state; no full Agent E2E yet |
| Capability collaboration groups | 88% | taxonomy/custom/observed groups, import/rename/delete, origin & evidence |
| Shared pool | 75% | three states, four sources, project clusters; clustering purity 52.9% |
| Reflection proposals | 80% | new/merge/remove + adopt; adoption-effect stats missing |
| Evaluation | 70% | retrieval eval, DAG 22/22, teacher gold, 20-task model A/B; synthetic tasks |
| Core-row alignment | 40% | read-only preview only; write path not implemented |
| Learning loop (traces → routing) | 15% | collection scripts only; real traces still scarce |

Recently landed in 0.5.124:

- per-session governance state (`GET /tool-governance/state?sessionId=`) and a panel that
  follows the currently open session;
- real host-permission reading (`session.snapshotEvents()`, `sandboxPolicy.resolve`,
  `approval.overrideOf`, `permissionPresets.resolve`);
- panel shows visible / available tools (e.g. `42 / 71`) plus the governable count;
- follow-permission mode: read-only → auto-read, workspace/full → auto-safe, approval
  `never` → no extra prompt; when following is off the default is `auto-safe`;
- group provenance (`origin`/`evidence`) persisted and shown as
  "adopted from proposal / imported by hand / evidence".

## 2. P0 — required before claiming an intelligence gain

### P0-1 Real task suite + full Agent E2E

- 20–50 tasks from real plugins (memory, hardware, connection, files, install flows), each
  with a deterministic success check;
- run baseline vs governed with a real model to completion; report success rate, rounds,
  prompt tokens, cost and manual interventions;
- **Acceptance**: a reproducible table with per-task results and confidence intervals,
  checked into `docs/`, produced by a script in `scripts/`.

The [first experiment](eval-first-round-20261212.md) ran three of the [20 task cards](task-cards-20261212.zh.md).
See the [branch checklist](roadmap-progress-20261213.zh.md) for validation scope and remaining work.

### P0-2 First-pass coverage 100%

- The fixed retrieval suite covers 20/20. Model selection for `mem-search` still needs verification.
- fix aliases / vocabulary, or add a low-confidence expansion path;
- **Acceptance**: 20/20 tasks hit on the first try with the fixed task set.

### P0-3 Multi-model verification

- at least two models × three runs, report mean and range;
- **Acceptance**: no model regresses on success rate; token reduction is reported per model.

## 3. P1 — required to keep improving

1. **Real traces ≥200** and project-cluster fingerprints; raise shared-pool purity from
   52.9% to ≥70%.
2. **Teacher–student ranking**: start from statistical weighting, then LTR on real traces.
3. **Core-row alignment write path + PTC**: the only route to a large Schema reduction.
   Today the live session saves ~35% (30 protected host tools dominate); target ≥70% with
   core-row alignment, then move more native tools behind `run_code`.
4. **Sub-agent governance**: today only the main Agent is governed.

## 4. P2 — product and engineering

- reload governance state automatically when the user switches sessions (the panel already
  receives the session id; the missing piece is re-fetch on change);
- show "estimated full-catalog size / actual reduction" on the Schema card instead of a
  single byte count;
- clean-profile install smoke test and a fully green CI;
- long-session stability (telemetry growth, event replay, reconnects).

## 5. Non-goals

- We do not claim the plugin is an LLM router or that it raises model intelligence today;
  the current evidence supports lower cost and stable success, not a proven capability gain.
- We do not hide host core tools without the core-row alignment path.
- We do not auto-apply reflection proposals; adoption stays a user action.

## 6. How to help

- Run the panel on a real project and send us the task, the tools it chose and what failed;
- contribute a task with a deterministic check (P0-1 is the highest-value work);
- share a collaboration group with its purpose and a verified task;
- report a plugin whose descriptions mislead the selector.

---

*The Chinese version is [roadmap.zh.md](roadmap.zh.md).*

---

## Status supplement — 2026-12-27

Baseline: core **0.5.136** / govern **0.1.1**. Full Chinese status and boundaries:
[backlog-status-20261227.zh.md](backlog-status-20261227.zh.md). Items completed after 0.5.124 that the older tables above did not update:

- **Session-switch reload**: since 0.5.128 the panel binds to the official `uiSession.current` and subscribes to session switches to re-fetch state (`packages/govern/lib/client.js`).
- **Full-size estimate display**: the Schema card now shows the estimated full-catalog size and reduction (e.g. `usage.fullBytes` in `packages/govern/lib/client.js`), not just one byte count.
- **Optional Tool Governance split (0.5.135)**: governance moved out of core into the optional official extension `@noob-stupid/dsh-plugin-tool-govern`, installed from **Feature pack → + Add / manage**.
- **2026-12-16 audit data-safety/protection fixes**: corrupt `tool-governance.json` refuses overwrite, `capabilitySemantics`/`semanticBridge` deep-merge, `compat-pending` malformed-shape guards, central `null` JSON body normalization (plus `applyExposure` hot-path isolation).
- **DSH 0.3 API adaptation (0.5.128)**: uses `getAll()`, `names(agent).known`, and conditional `include()` registration, with settings under `settings.section`.
- **Compatibility range and 0.3 warning fix (0.5.136 / govern 0.1.1)**: `engines.dsh` is now `>=0.1.5-rc.2 <0.4.0-0`, and the supported-web pattern accepts 0.3.x so 0.3.0-rc.1 no longer gets a stale warning.
- **Scope note**: apart from the completed supplements above, all other **P0/P1** items (real-task full Agent E2E, multi-model verification, ≥200 real traces / LTR, online core-row write, full sub-agent governance) still follow the unfinished items in the body above and the linked status document.

---

## Remaining backlog plan — 2026-12-27 (maintainer-confirmed)

Published baseline: **core 0.5.137 / govern 0.1.2** (`v0.5.137` / `govern-v0.1.2` on npm and GitHub Releases).
Full item-by-item scope and acceptance notes are in [backlog-status-20261227.zh.md](backlog-status-20261227.zh.md#5-剩余待办计划书2026-12-27-维护者确认版--共-6-项). The original body above is kept for history; where it disagrees with this section, this section governs.

- **Cancelled by maintainer decision (no longer a backlog item)**: re-running the remaining `deepseek-v4-pro` E2E pairs and external real-hardware/service E2E (originally P0-1 follow-up). The existing P0/P0-2/P0-3 evidence reports stay as published.
- **Remaining 6 items (plan only; not implemented in this update)**:
  1. Overall `tool govern` panel UI / information-architecture redesign (keeping tested interactions and `data-*` contracts).
  2. 20-group human quality review of model naming suggestions (`reviewNames` ≥80% approval; panel integration already shipped, default off).
  3. Full sub-agent governance closure: per-sub-agent visible-tools view, parent-child permission inheritance contract, and real `subagent` E2E (compat inheritance and non-persistence of child session modes already fixed in 0.1.2).
  4. Real semantic routing (embedding / LTR behind the still-off semantic bridge) and cross-machine/cross-person artifact handoff with explicit user consent before context injection (local non-destructive snapshot list already shipped in 0.1.2).
  5. Safe host-core-tool / core-row alignment path with online hot-write kept OFF by default (prefer moving host tools behind `tool_search` / `run_code` over replacing live package directories; offline drill before any disk write path).
  6. First PR-reviewed community extension admitted into `community-extensions.json` and the README table (with a ready-to-use PR template / validation script).
