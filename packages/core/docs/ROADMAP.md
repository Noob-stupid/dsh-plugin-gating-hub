# Roadmap

See the [implementation and validation notes for the six remaining items](backlog-validation.zh.md) (Chinese). The release snapshot below is preserved.

> **Updated 2026-12-27 — core 0.5.137 / govern 0.1.2 released** (npm `latest` and GitHub Releases `v0.5.137` / `govern-v0.1.2`).
> This is the repository's existing public plan, updated in place to current evidence. Earlier baseline was v0.5.124 (2026-12-09); historical release notes are kept in §1.1. Progress is self-assessed and paired with evidence; anything without evidence is marked unverified.

## 1. Where the project is

| Workstream | Progress (self-assessed) | Evidence & current gaps (2026-12-27) |
| --- | --- | --- |
| Governance core (deny-only, compat, rollback, PTC attribution) | 92% | Governance suites + real host; sub-agent compat inheritance and `session-modes.json` write pollution fixed, full per-sub-agent governance still open |
| Auto execution & rollout | 88% | Host-permission follow, bounded replans, per-session state, rollout/auto-rollback shipped |
| Capability collaboration groups | 93% | Taxonomy/custom/observed groups; 0.1.2 adds package-declaring share JSON export, sourced missing hints, confirmed install and `group-recheck` fill, truthful member counts |
| Shared pool | 78% | Three states, four sources, project clusters; `projectKey` salt persisted across restarts; real third-party cross-project usage is still sparse |
| Reflection proposals | 80% | new/merge/remove + adopt (with rename); model naming suggestions integrated (default off, fill draft only); no 20-group human review yet |
| Evaluation | 85% | Retrieval 20/20, paraphrase 12/13, DAG 22/22; new P0-3 two-model and P0-1 two-model E2E reports (see §2). P0 external-hardware / extra rerun items cancelled by maintainer |
| Core-row alignment | 45% | Read-only preview + 0.5.137 offline precheck & command generation; online hot-write intentionally kept off |
| Learning loop (traces → routing) | 25% | Real telemetry of 4,135 tool executions and automatic alias learning exist; real LTR / embedding routing not enabled |

### 1.1 Historical release notes (kept for reference)

- **0.5.124**: per-session governance state, host-permission resolution, visible/available counts, follow-permission `auto_plan` defaults, group provenance (`origin`/`evidence`).
- **0.5.128 (2026-12-13)**: DSH 0.3 tool API adaptation (`getAll()`, `names(agent).known`, conditional `include()`), settings under `settings.section`, per-framework session mode persistence and permission resolution, tree TODO linkage, selection priority fix (explicit activation first, recent cap 2), local alias learning and semantic bridge placeholder.
- **0.5.135 – 0.5.137 / govern 0.1.0 – 0.1.2 (2026-12-22 ~ 2026-12-27)**:
  - **0.5.135 / govern 0.1.0**: monorepo split — Tool Governance became the optional official extension installed from **Feature pack → + Add / manage**; `consoleExtension` API v1 and PR-reviewed community catalogue mechanism.
  - **0.5.136 / govern 0.1.1**: `engines.dsh` set to `>=0.1.5-rc.2 <0.4.0-0` and stale 0.3 compatibility warning fixed (`0.3.x` accepted).
  - **0.5.137 / govern 0.1.2**: plugin-declaring collaboration group share/export/recheck with truthful counts, opt-in model naming suggestions (fill draft then adopt/rename), paraphrase coverage 7/13→12/13, sub-agent compat inheritance and `session-modes.json` write fix, local non-destructive artifact snapshot list, persisted `projectKey` salt and `inactiveCalls` fix, minimal panel convergence and form-save fixes, `scripts` shipped in govern npm package; core adds offline core-align precheck/command generation and fixes publish workflow `dry_run` to verify `NPM_TOKEN`.

## 2. P0 status (maintainer-confirmed closure for 2026-12-27)

### P0-1 Real task suite + full Agent E2E — **closed on existing evidence; remaining reruns cancelled**

- Measured on offline deterministic-scored plugin-domain tool environments (golden reference 20/20 and negative controls 20/20 checked before model runs):
  - `deepseek-flash`: 20 tasks × 3 runs × 2 arms = **120/120 episodes completed**, baseline **100%** vs governed **100%**, mean prompt tokens **−52.89%** (pure first-pass recall, `--no-search`; [report](eval-p01-e2e-20261227.zh.md)).
  - `deepseek-v4-pro` (production-mounted `tool_search`): run stopped when the external API key balance was exhausted (`HTTP 402`); 41 billing-aborted episodes are reported separately and excluded; **39 strictly paired clean episodes** gave **100% vs 100%** and **−50.62%** mean prompt tokens ([report](eval-p01-e2e-v4pro-20261227.zh.md)).
  - Search-recovery stress run (first-pass recall reduced to 45%, `tool_search` mounted): **31/31 episodes that invoked search succeeded**, prompt tokens still **−36.07%** ([report](eval-p01-stress-20261227.zh.md)).
- Reproducible runner: `packages/govern/scripts/eval-e2e-paired.mjs` (`--selfcheck` offline check is wired into govern CI gates).
- **Cancelled (no longer a backlog item)**: re-running the remaining `deepseek-v4-pro` pairs and external real-hardware/service E2E (maintainer decision on 2026-12-27). External wording must stay "stable success and roughly halved prompt tokens in the tested simulated plugin-domain tasks", not proven intelligence gain.

### P0-2 Rephrase / first-pass coverage — **done**

- Fixed retrieval suite stays 20/20; repro paraphrase coverage **7/13 → 12/13** (target ≥10/13 met) while original prompts stay **13/13**, recent-only **7/8**, and all negative/hard-cap assertions pass.
- The remaining item (`mem-resource`) is pinned by `test-learning.mjs` as a cold-start learning task, intentionally handled by the alias-learning layer.

### P0-3 Multi-model verification — **done (tool-selection layer)**

- Models: `deepseek-flash` and `deepseek-v4-pro` from the live `/models` list; 20 tasks × 3 runs per arm (n=60 per arm per model).
- Results: flash 100% / 100% (prompt tokens −51.31%), v4-pro 98.33% / **100%** (−44.67%); **no model regresses in success rate**; ranges and token reductions reported per model.
- The earlier `max_tokens=400` reasoning truncation false regression was fixed in `eval-plugin-ab.mjs` (`--max-tokens` default 2000 plus explicit `truncated` counts); see the [P0-3 report](eval-p03-multimodel-20261227.zh.md).

## 3. P1 status

1. **Real traces ≥200 and shared-pool purity**: raw trace volume is satisfied (4,135 real tool executions, [trace mining report](p0-trace-mining-20261227.zh.md)) and `projectKey` salt is persisted, but only **5 distinct non-host third-party tools** were executed in the window with sparse cross-project co-occurrence — real third-party co-occurrence clusters still lack samples.
2. **Teacher–student / LTR ranking**: not enabled (semantic bridge remains an off-by-default placeholder).
3. **Core-row / host-tool alignment and Schema reduction**: offline precheck & command generation shipped (0.5.137); online hot-write kept off. Prefer routing more host native tools behind `tool_search` / `run_code` over replacing live package directories.
4. **Sub-agent governance**: scope attach exists and 0.1.2 fixed compat inheritance and `session-modes.json` writes; remaining gaps are item 3 of the remaining plan.

## 4. P2 engineering status

- ~~Reload governance state automatically on session switch~~ (done since 0.5.128 via `uiSession.current`).
- ~~Show estimated full-catalog size and reduction on Schema card~~ (done).
- ~~Clean-profile install smoke and green CI~~ (done: `clean-profile` ubuntu/windows jobs, core 165 suites and govern 28 suites passing, CI coverage 192/192 tests wired).
- ~~Four Dec-16 audit data-safety P1/P2 items~~ (done in 0.5.134: corrupt config refuses overwrite, deep merge of `capabilitySemantics`/`semanticBridge`, `compat-pending` guards, central `null` body normalization).
- ~~`NPM_TOKEN` for CI publish~~ (updated by maintainer on 2026-12-27 and verified in the real CI `npm publish` of `0.1.2` and `0.5.137`).
- **Community extension catalogue**: admission mechanism is shipped, but the catalogue still has `[]` entries (remaining item 6).
- **Long-session UI load**: growth sampling / animation pause guard exists; large-conversation active-turn UI load still depends on upstream renderer improvements.

## 5. Remaining backlog plan (6 items · maintainer-confirmed 2026-12-27)

> This section is the **authoritative remaining backlog**. Only the plan document is updated in this commit — none of these 6 items is implemented in this commit.

1. **Overall `tool govern` panel UI / information-architecture redesign** (issue #31 usability request): organize into clear zones (switch & effect, visible tools, groups & proposals, auto planning, advanced settings) and give reflection proposals their own section instead of nesting them under custom groups; preserve core interactions and `data-*` contracts (explicit review + regression updates if source-pinned assertions must change).
2. **20-group human quality review of model naming suggestions**: run `reviewNames` on ≥20 groups requiring ≥80% human approval; keep suggestions as draft-only until it passes (panel integration is shipped in 0.1.2 and off by default; model calls require usable API quota).
3. **Full sub-agent governance closure**: per-sub-agent visible-tools inspection in the panel, explicit parent-child permission inheritance contract and tests, and real `subagent` tool E2E (including `scopeOwned` / preset-owned tools affecting `capEnforced`).
4. **Real semantic routing (embedding / LTR) and cross-person artifact handoff**:
   - 4a. Plug a reproducible local vector or lightweight reranker behind the off-by-default semantic bridge, without regressing 20/20 retrieval and 12/13 paraphrase offline baselines.
   - 4b. Build on the 0.1.2 local snapshot store to add a portable metadata bundle (digest, purpose, sensitivity note) and an **explicit-consent** mechanism to inject into a target session — never automatic context injection.
5. **Safe host-core-tool / core-row Schema reduction**: keep online package hot-write **off by default**; prefer moving host native tools behind `tool_search` / `run_code` where host contracts allow and measure real session Schema reduction in isolated profiles. Any package-directory write path must first pass power-loss/interruption drills on stopped copies.
6. **Admit the first PR-reviewed community extension**: provide a copy-ready PR template and validation script (field/pin/compatibility/install & uninstall residual checks) and run one low-risk extension end-to-end through PR → isolated verification → merge → README community table.

## 6. Non-goals

- We do not claim the plugin is an LLM router or raises model intelligence; current evidence supports lower cost and stable success in the tested scope, not a proven capability gain.
- Without a validated non-hot-write alignment path, we do not hot-write running dependency directories or hide host core tools automatically.
- Reflection and model-naming suggestions are never auto-applied; adoption is always a user action.

## 7. How to help

- Run the panel on a real project and report tasks, chosen tools and failures; contribute item 6 community PRs or share verified collaboration group JSONs (with purpose and verified task).
- Report plugin tool descriptions that mislead selection or encourage sibling-tool substitution (e.g. `write` substituting for `append`).

---

*The Chinese version is [roadmap.zh.md](roadmap.zh.md).*
