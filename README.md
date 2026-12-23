<sub><b>Web</b> &amp; <b>Desktop</b> — both supported.</sub>

> **English**: [README.md](README.md) | **中文**: [README.zh.md](README.zh.md)

---

# DSH Plugin Gating Hub (dsh-plugin-gating-hub)

> **Update after the 0.5.135 split:** This repository is now a monorepo with the console core in `packages/core` and the optional Tool Governance package in `packages/govern`. The original README is kept in full below, with only its moved relative links updated. See **Monorepo packages and the 0.5.135 split** at the end for the current layout, optional-extension install, upgrade guidance, and community catalogue. Some original statements (for example, governance being bundled) predate the split.

*Renamed from `dsh-plugin-hub` — old URLs redirect.*

**Framework-upgrade safety, plugin-version gating, and per-session tool governance/collaboration for DSH.** A failed upgrade rolls back.
A framework changed by **any** update channel is still guarded. A version the host cannot
take is refused, not installed.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)
[![GitHub stars](https://img.shields.io/github/stars/Noob-stupid/dsh-plugin-gating-hub?style=flat-square&logo=github)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/stargazers)
[![License](https://img.shields.io/github/license/Noob-stupid/dsh-plugin-gating-hub?style=flat-square)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/Noob-stupid/dsh-plugin-gating-hub?style=flat-square)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/commits/main)
[![Registry CI](https://img.shields.io/github/actions/workflow/status/Noob-stupid/dsh-plugin-gating-hub/registry.yml?label=registry%20CI&style=flat-square)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/actions/workflows/registry.yml)
[![topic: dsh-plugin](https://img.shields.io/badge/topic-dsh_plugin-4D6BFE?style=flat-square)](https://github.com/topics/dsh-plugin)
[![npm version](https://img.shields.io/npm/v/@noob-stupid/dsh-plugin-console?style=flat-square)](https://www.npmjs.com/package/@noob-stupid/dsh-plugin-console)
[![npm downloads](https://img.shields.io/npm/dw/@noob-stupid/dsh-plugin-console?label=npm%20downloads%20week&style=flat-square)](https://www.npmjs.com/package/@noob-stupid/dsh-plugin-console) [![npm downloads total](https://img.shields.io/npm/dt/@noob-stupid/dsh-plugin-console?label=npm%20downloads%20total&style=flat-square)](https://www.npmjs.com/package/@noob-stupid/dsh-plugin-console)
[![GitHub Release](https://img.shields.io/github/v/release/Noob-stupid/dsh-plugin-gating-hub?style=flat-square)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/releases)[![dsh.so security](https://www.dsh.so/badge/dsh-plugin-hub.svg)](https://www.dsh.so/artifact/dsh-plugin-hub)
[![dsh.so install · dsh 0.3.0-rc.1](https://www.dsh.so/badge/install/dsh-plugin-hub@0.3.0-rc.1.svg)](https://www.dsh.so/artifact/dsh-plugin-hub/)

**Install (npm, one line)**

```sh
dsh plugin --profile web add @noob-stupid/dsh-plugin-console
```

Then restart the dsh service → refresh the page → **Settings → Plugins → Plugin Console**.

![Upgrade safety panel, expanded in place](packages/core/docs/images/upgrade-safety-panel.png)

## Demo

Two short walkthroughs (Chinese / English) of the panel and tool governance:

[中文演示](packages/core/docs/videos/demo.zh.mp4) · [English walkthrough](packages/core/docs/videos/demo.en.mp4)

[![Watch the walkthrough](packages/core/docs/images/tool-governance-ui-20261201.png)](packages/core/docs/videos/demo.en.mp4)


**Three hard guarantees**

- 🛡️ **Contract pre-check → rollback point → auto-rollback.** A data-driven **contract pre-check**
  runs first (message contract / dependency API / config schema / removed API / loader contract);
  then config backup + a full-tree **rollback point**. A failed install or relaunch **auto-rolls
  the tree back**, a 「roll back to previous」 button restores the last version, and plugins the
  new framework cannot load are **auto-disabled** — version check catches fake success, 15-min
  timeout + stall detection.
- 👁️ **Even when another update channel changes the framework.** An **environment fingerprint**
  catches changes made by the official desktop updater or a manual `pnpm`: it auto-runs a
  **read-only pre-flight**, and disables a row **only with hard evidence** (package unresolvable /
  `file://` target gone / named in a boot-failure log). `@deepseek-ai/*` and **protected / core
  rows are never auto-disabled**; each auto-disable writes a one-command recovery record.
- 🔒 **Plugin install & upgrade gating.** Version/declaration gate (`dsh.engines.framework` /
  `engines.dsh` / `@deepseek-ai/*` ranges, built-in zero-dependency semver), a **repo-size gate**
  on source channels, and explicit handling of **non-registry sources** — a bare version is
  written back only once the registry really resolves it, otherwise the package is materialized
  as `link:`. Install scripts are never auto-authorized, and pnpm's supply-chain gate is never
  bypassed.

<img width="1170" height="609" alt="DSH Plugin Gating Hub" src="https://github.com/user-attachments/assets/b802d606-14ba-4151-9956-ff642ed12b0a" />

> **Discovery layer on top**: a **built-in multi-source plugin market & index** (500+ plugins /
> 300+ skills, zero GitHub API calls) — and **every source is swappable**: install source
> (incl. a private intranet registry), search source (URL template + headers), index source
> (self-hosted intranet index), Git source (incl. a local `file://` bare repo), so plugins can be
> installed on an **intranet-only or fully offline** machine.

## Why DSH Plugin Gating Hub

- 🛡️ **Framework upgrade safety, end-to-end** — one-click upgrade: config backup + full-tree
  checkpoint (rollback point) → online install (service stays up, page never disconnects) →
  version verification → auto-restart. A failed install **auto-rolls the whole tree back**,
  version check catches fake success, 15-min hard timeout + stall detection — the framework is
  never left broken. → [details](packages/core/docs/upgrade-safety-adapt-gate.md)
- ↩️ **One-click rollback to the previous version** — after an upgrade the framework card keeps
  a 「roll back to previous」 button: stop service → restore full tree → relaunch → health check,
  state visible throughout.
- 🚫 **Incompatible plugins auto-disabled** — the **adapt gate** force-disables plugins the new
  framework cannot load (enable locked; the server rejects `/toggle` with 409 — unbypassable);
  「Check update → Update & adapt」auto-verifies and unlocks them.
- 🔒 **Plugin upgrade gating** — a version/declaration gate (`dsh.engines.framework` /
  `engines.dsh` + `@deepseek-ai/*` ranges, built-in zero-dependency semver engine) decides
  whether a plugin version may run on this host, so an upgrade can't silently take plugins out.
- 🧩 **Built-in discovery layer** — multi-source plugin market (GitHub / Gitee / custom sources)
  plus the static index of `dsh-plugin` repos (500+ by stars) and a Skills tab (up to 300);
  browse, search, one-click install, **zero GitHub API calls** (served via CDN).
  **Every source is swappable** — private intranet npm registry, custom search source (URL template +
  headers), self-hosted index source, Git source (incl. local `file://` bare repo) — so an
  **intranet-only / offline** machine can still browse and install.
- 🤖 **AI Empower** — give the console a package name or GitHub repo, the local AI
  reads its docs and drafts a safe, confirmable deployment plan (install / config /
  start / health-check); server components get an automatic control card.
  → [details](packages/core/docs/ai-empower.md)

<details>
<summary><b>Install</b></summary>

## Install

```sh
# npm release (recommended: prebuilt, no git / build authorization needed)
dsh plugin --profile web add @noob-stupid/dsh-plugin-console

# or install from GitHub source (needs git; allowBuilds authorization on first add)
dsh plugin --profile web add github:Noob-stupid/dsh-plugin-gating-hub
```

Then restart the dsh service → refresh the page → **Settings → Plugins → Plugin Console**.

<details><summary><b>More install options</b> (deploy script / hand it to an AI)</summary>

### Option 2: deploy script (fallback when network is restricted)

Windows (PowerShell):

```powershell
git clone https://github.com/Noob-stupid/dsh-plugin-gating-hub "$env:TEMP\dsh-plugin-console" 2>$null; & "$env:TEMP\dsh-plugin-console\deploy.ps1"
```

Linux / macOS:

```bash
git clone https://github.com/Noob-stupid/dsh-plugin-gating-hub /tmp/dsh-plugin-console 2>/dev/null; bash /tmp/dsh-plugin-console/deploy.sh
```

The script copies the plugin into `$DSH_HOME/profiles/<profile>/node_modules/` and
idempotently appends an enable entry to `cordis.patch.yml`. Afterwards:

1. Restart the dsh service (host code changes need a process restart; CLI restarts the
   process, the desktop client exits and reopens);
2. Refresh the page → Settings → Plugins → **Plugin Console**.

### Option 3: hand it to an AI in one sentence

> Install the DSH plugin hub (dsh-plugin-hub): run `dsh plugin --profile web add @noob-stupid/dsh-plugin-console` (npm release); if there is no dsh CLI, clone https://github.com/Noob-stupid/dsh-plugin-gating-hub to `~/.dsh/profiles/web/node_modules/` and register it in `cordis.patch.yml` (id: plugin-console, name: @noob-stupid/dsh-plugin-console). Restart dsh web afterwards.

Requires: DSH ≥ 0.1.0-rc.6 (web profile, with `dsh-client-modules` / `dsh-host-plugin-inventory`).

</details>

---

</details>

<details>
<summary><b>Highlights</b></summary>

## Highlights

| | Benefit | Detail |
|---|---|---|
| 🤖 | **AI Empower ** | Give the console a package name or GitHub repo — the local AI reads docs, drafts a **deployment plan** (install / write config / start service / health check) and executes it safely after your confirmation; server-type components get an automatic control card |
| 🧠 | **Tool governance [tool govern]** | Enabled by default in the **Feature pack** menu: task-aware capability admission, automatic related-capability grouping, smart selection, and declarative DAG/artifact collaboration across plugin tools; disable it to restore the host's original tool view |
| 🛡️ | **Framework upgrade safety & adapt gate ** | Force-disables plugins incompatible with the new framework (enable locked; 「Check update → Update & adapt」auto-verifies and unlocks); full-tree checkpoint before upgrade, automatic rollback on relaunch failure, one-click rollback to the previous version |
| 🏠 | **Family-bundle cards & safety ** | Same-root subpath exports group into one family card (collapse/expand, batch check-update, one-click unlock-adapted, known-check preview); never-crash safety (pre-enable import probe + patch auto-heal + exports fallback); adapt-gate source-scan hard criterion & migrate detection; deleting a bundle sub-row disables only that row |
| 🚀 | **Server component cards** | Left-side floating card auto-aligned to the main panel: start / stop / status / **open Web UI** buttons, multi-server dropdown, collapsible |
| 🧩 | **Plugin & skill hub** | Auto-collected index of `dsh-plugin` topic repos (**500+** by stars) plus a **Skills tab** (`agent-skills` ∪ `claude-skills` ∪ `dsh-skill`, up to 300) — browse, search, one-click install, no GitHub API calls |
| 🤖 | **Auto-collection CI** | GitHub Actions reruns `build-index` every 6 hours (manual trigger available); authors just add the `dsh-plugin` / `agent-skills` / `claude-skills` / `dsh-skill` topic — no application needed |
| ⚡ | **Instant, rate-limit-free** | The index is served as a static `marketplace/index.json` via jsDelivr CDN (10-min host cache); terminal users make **zero GitHub API calls** |
| 🔄 | **Version detection & one-click update** | Semver-based; installed entries match npm `dist-tags.latest` / `beta`; subpackage mismatch warnings prevent mixed-version breakage |
| 🔀 | **Multi-source** | GitHub / Gitee (direct-repo mode) / custom search sources (URL template + header auth + private http); `⊞` merges GitHub + all custom sources in parallel |
| 🔒 | **Safe by default** | Loopback-only routes; AI fallback behind an explicit cost-consent modal; infrastructure rows are toggle-protected |
| 🧯 | **Runtime lag guard (observer)** | Trips runaway WebSocket retries and short-interval polling, records the owning package, and lists up to 10 incidents in the gate panel; the run-mode switch is the only enable |
| 🧩 | **Version-change auto-block** | Any framework version change runs the same compat preflight as the upgrade path, disables `fail` rows, writes them to `pending`, and refreshes the gate list |
| 📜 | **Session-preset contract check** | Daily read-only probe of the installed `dsh-agent-preset` version/entry hash plus declaration-row audit; cached for 24h, `force=1` to recheck |

<details>
<summary><b>📑 目录 / Table of Contents</b></summary>

- [Demo](#demo)
- [Highlights](#highlights)
- [AI 赋能与服务器组件控制](#ai-赋能与服务器组件控制)
- [Tool governance [tool govern]](#tool-governance-tool-govern)
- [One-click install](#one-click-install)
- [Usage](#usage)
- [Features](#features)
- [Runtime lag guard](#runtime-lag-guard-observer-mode)
- [Version-change auto-block](#version-change-auto-block)
- [Session-preset contract](#session-preset-contract)
- [How it works](#how-it-works)
- [Compatibility](#compatibility)
- [Project layout](#project-layout)
- [HTTP endpoints](#http-endpoints)
- [安全](#security)
- [Known limitations](#known-limitations)
- [Help & Ecosystem](#help--ecosystem)
- [Contributing](#contributing)
- [Roadmap](#roadmap)
- [Changelog](#changelog)
- [License](#license)
</details>

---

</details>

## Usage

1. Restart DSH → open the Web GUI → **Settings → Plugins → Plugin Console**.
2. **Installed list**: toggle plugins on/off (HMR applies within ~1s), search by name/id,
   expand details (version, repository, README summary).
3. **市场**: empty query on the GitHub source opens the static index (instant);
   type a query to search live. Switch sources via the login pill (GitHub / Gitee / custom);
   `⊞` merges all sources; `★` filters to `dsh plugin add`-installable packages.
4. **Skills tab**: switch 插件/技能 next to the search box to browse and install skills
   (cloned into `~/.dsh/skills/<name>/`).
5. **Install**: click 添加到本地 → the chain runs in the background (safe to leave the page);
   「检测更新」/「更新 → vX」 appear automatically for installed entries.

---

## Screenshots · 界面一览

> 入口挂在**官方插件管理页自己的插槽**（`plugins.bundle.config`，key = 包名）：装完之后它出现在
> 「设置 → 插件 → 已安装」里我们这一条下面，用的是官方容器与官方风格 —— 不是 DOM 注入，官方更新也不怕。

**1 · 已安装列表里的入口**（官方页，点开我们这条即见）

![Entry inside the official plugins page](packages/core/docs/images/official-plugins-page.png)

**2 · 「升级安全」面板**（就地展开：运行模式 / 框架版本 / 回滚点 / 环境指纹 / 补声明 / 契约预检 / 各功能入口）

![Upgrade safety panel expanded in place](packages/core/docs/images/upgrade-safety-panel.png)

**3 · 框架升级 / 回滚**（可选目标版本、常驻的升级进度、一键回滚上一版）

![Framework upgrade and rollback panel](packages/core/docs/images/framework-upgrade-rollback.png)

**4 · 门控明细**（谁被隔离、为什么：升级预扫 or 启动失败隔离，附来源与时间）

![Compatibility gate detail list](packages/core/docs/images/compat-gate-detail.png)

---

<details>
<summary><b>Features</b></summary>

## Features

### Tool governance [tool govern]

- Adds a **`[tool govern]`** switch to the **Feature pack** menu, enabled by default;
- Dynamically limits model-visible tools to the current task to reduce Schema/context bloat;
- Skips the restriction entirely when the catalog has fewer than 10 tools (the extra search/activate round-trip is not worth it at that size);
- Models can search the full catalog with `plugin_console_tool_search` and activate hidden tools on the next step with `plugin_console_tool_activate`;
- **DSH 0.3 tool-API adaptation**: 0.3 removed `ctx.tools.schemas()` and `register(tool,{when})`; governance now uses `getAll()` + `names(agent).known` + a conditional `include()` registry. The settings entry moved from the removed `settings.plugins.tab` to `settings.section` → **Plugin management**.
- Governance tools use the `plugin_console_` namespace and check for name conflicts before registration, never replacing an existing tool;
- The official plugin-details configuration card shows **per-session** state: visible / available tools (e.g. `42 / 71`), governable count, Schema size, failed calls, and policy settings. The panel follows the currently open session through `GET /tool-governance/state?sessionId=...` and shows that session's short id;
- Includes a **retrieval-level golden-task evaluation** (10 tasks, baseline vs governed, synthetic catalog) showing recall, precision, active count and Schema reduction; this is not a model end-to-end A/B;
- Includes a reproducible **real-model tool-selection A/B** (`packages/govern/scripts/eval-model-ab.mjs`, 20 tasks × 3 runs, 3 arms): baseline 91.7% success / 1.083 rounds / 567 prompt tokens; governed 95.0% / 1.05 / 279 tokens (−50.8%). The sample is small and synthetic; it is not a full Agent E2E and is reported as such;
- Disabling releases governance restrictions and restores the host's original tool view without uninstalling packages or modifying third-party tools.
- Telemetry is redacted, persisted as JSONL, and rotated without storing raw arguments or outputs.
- The Schema studio reports issues, previews descriptions, and applies approved description overrides.
- Capability semantics build deterministic capability cards from tool names, descriptions, parameters, and domain terms. Seed taxonomy handles known domains, while shared-feature clustering automatically groups unknown capabilities; one capability can join multiple groups and one task can combine several groups.
- M1 grouping is deterministic and does not call an LLM or embedding model. Low-confidence groups are not auto-expanded; local semantic embeddings and automatic task-to-DAG planning remain later work.
- Smart selection uses task intent, aliases, collaboration-group cohesion, and existing policy priorities. Automatic grouping and smart selection are configurable in the native `[tool govern]` card.
- Task templates can preview a cross-group collaboration DAG, check source/sink compatibility, and apply the generated composite only after explicit confirmation.
- `plugin_console_auto_plan` adds suggest/auto-read/auto-safe modes. By default it **follows the host permission level**: read-only → auto-read, workspace-write / danger-full-access → auto-safe; when the host approval policy is `never` the plugin adds no second prompt. With following turned off, the default is `auto-safe`. Auto-read rejects write-capable plans; repeated tool failures are deprioritized automatically.
- Failed automatic plans are replanned without the failed tools, up to `maxReplans` (default 3). Stable per-Agent rollout and optional failure-rate auto rollback are configurable in the native card.
- Declarative composites support input validation, placeholder mapping, confirmation, parallel groups, nested native execution, and fail-fast behavior.
- Explicit `mode: "dag"` composites add capability bindings, dependency scheduling, parallel-safe execution, structured artifact handoff through `${steps.<id>.<artifact>}`, per-step timeouts, and retries only when `retrySafe: true`; existing sequence composites keep their original behavior.
- **Panel interaction**: `[tool govern]` in the Feature pack only **opens the panel**; the on/off switch lives inside it. The first screen keeps the switch, effect numbers, a task preview and collaboration groups; advanced settings, Schema studio and custom groups are collapsed by default with explicit expand buttons. The same panel opens from *Built-in plugins → plugin-console details → Upgrade safety*.
- **Session mode survives reloads + per-session permission**: each session's full/compat mode is remembered per framework version, so reloading the plugin no longer demotes an open session; a compat session can be upgraded in place from the panel (that session only). Binding follows the official `uiSession.current`; sandbox, approval and preset are resolved per session. The tag shows **session short id · permission**, and a **Host permission** card was added.
- **Semantic learning**: successful/explicit use teaches local task-term ↔ tool aliases (live, no confirmation, 30-day decay, capped), used by both `tool_search` and selection.
- **Local semantic bridge**: off by default; when enabled it exposes a read-only event stream and a placeholder explain endpoint on `127.0.0.1:17890` for a future local model (no processing today).
- **Sticky tool set (recommended for long sessions)**: on by default. After the first task selects the visible tools, wording and recent-result changes no longer recompute them, so the prompt cache is not invalidated every step. Only explicit activation, config changes or **Reselect tools** update the set; the panel warns after 3+ visible-set changes, and sticky mode can be disabled in advanced settings.
- **Selection priority + regression**: explicitly activated tools take slots first; current-task matches reserve up to four slots ahead of recency; recent successes are capped at two. Against the colleague's repro: explicit hardware stays 3/3·6/6·9/9, recent-only coverage goes 3/8 → 7/8. Nine explicit activations + a 12-tool cap leave three slots (a capacity fact), and the reverse memory request reports `deferred` honestly — coverage alone is never presented as productivity. The repro is pinned in `eval/routing-repro/`.
- **Todo-list link**: reads the session's `todo_write` list (the same `todos` projection the chat panel shows); unfinished items inform task matching, and the panel lists them with "use list as task" plus a per-item "pick tools". Plan steps are rendered as Chinese actions (group label / capability / tool prefix, or "step N"); writing a plan into the list is explicit and, once written, the model gets a one-time reminder (never a silent write); after a successful tool run the panel only **suggests** marking that item done — the click does it. Visible tools are grouped into core / governance / MCP / third-party (six per group by default), with copy-list and compare-with-previous.
- **Read-only real-host smoke**: `packages/govern/scripts/real-host-governance-smoke.mjs` sends two GETs to a running DSH (governance state / console state); without credentials it prints `SKIP` instead of pretending it passed.
- **Capability groups**: automatic grouping is gated by package family, so tools from different plugins are never merged into a fake group; the same tool may belong to several groups; user-imported groups may span plugins (JSON).
- **Reflection proposals**: telemetry produces new / merge / remove candidates with evidence (counts, overlap, sample size) and **only applies after adoption**; labels can be edited on adoption, custom groups can be renamed or deleted, and adopted/imported groups keep their `origin` / `evidence` and show it in the panel.
- **Missing plugins jump to market**: an imported group lists missing members with their package and a "Go to market" button that pre-fills the marketplace search.
- **Core-row alignment (beta preview)**: after a framework upgrade, a read-only list compares official core rows from the profile and the cordis patch against the versions shipped by the current framework; this build writes nothing and applying is disabled until on-device verification.
- **Shareable groups**: a group is a JSON object `{ id, label, members }` that can be pasted into another install; include its purpose and a verified task when sharing.
- **Measured (2026-12-02)**: 80-tool baseline vs governed — recall 100%, precision 1.4%→15.5% (11.3×), Schema per task 19,040B→1,690B (−91.1%), policy p95 0.40ms; composite/DAG execution on a real ToolRuntime 22/22 (100%). Details: `packages/core/docs/tool-governance-eval-20261202.zh.md`.
- **Live numbers are smaller by design**: a real session still exposes ~30 protected host tools (read / write / pwsh / schedule / subagent …) that governance never hides, so the live Schema reduction is around 35% (e.g. 19,230 B vs an estimated 29,708 B), not the 90% seen when a task only needs a few plugin tools. Closing that gap needs core-row alignment or moving more native tools behind `run_code`.


#### Sharing a collaboration group

A group is a JSON object you can paste into another install (Feature pack → `[tool govern]` → capability groups → import):

```json
{
  "id": "my-research-flow",
  "label": "Research → archive",
  "members": ["web_search", "web_fetch", "mcp__openviking__write"]
}
```

- Use the real tool names from the catalog; missing members are listed with their package and a "Go to market" action;
- When sharing, include the purpose, a verified task, and any version requirements;
- Good groups are welcome as issues or PRs (see [Contributing](#contributing)).

### Installed plugins (one-click toggle + details)

- **Shows only third-party plugins by default** (extra/non-bundled), tagged
  "Third-party" with a delete entry; click "All" to see the full list (1.5s flash feedback);
- Lists every plugin entry (name, load state, enabled state); search by name/id;
- Disable = append `- id: X` + `disabled: true` to the user patch layer, effective via HMR;
- Enable = remove that entry; bundle-layer rows disabled by default are overridden with
  `disabled: false`;
- Tags "Patch-disabled / Patch-forced" distinguish user patch state;
- **Infrastructure protection**: host transport/hmr/storage/settings chain plugins
  (70+ rows) are marked "Protected" and cannot be toggled — disabling them would break HMR;
- **Details panel**: version, repository/homepage links and a README summary for each plugin;
- **Version check**: 检测更新 reads npm `dist-tags.latest` (curl channel, works even when
  node networking is blocked) and warns about subpackages that need syncing (depsOutdated).

### Framework one-click upgrade (deepseek-harness card)

- The **deepseek-harness** card shows **「框架升级 → vX」** when a newer framework version is
  available (stable `latest` preferred; `next` channel when `latest` equals the installed
  version); clicking runs the full flow: backup config + framework snapshot (rollback point)
  → **online install** (service stays up, page never disconnects) → version verification →
  **auto-restart to apply**;
- **Real-time progress**: a `DSH-Upgrade` console window pops up showing live pnpm download
  progress; the in-panel progress card shows the waiting time;
- **Upgrade protection**: failed installs **auto-rollback** (robocopy, backup verified before
  upgrade), version check catches fake success, 15-min hard timeout, stall detection
  (no debug-log updates → auto switch registry), global trap fallback, and 15-min stale-state
  cleanup — the framework is never left broken;
- **pnpm channel**: npm-cli.js freezes at startup in the schtasks task environment (0-byte
  debug log, no network requests ever sent); upgrades use `corepack pnpm` (starts in ~0.4s,
  installed rc.8 in 11.5s) against the **npmmirror (China) registry**, with
  `dangerouslyAllowAllBuilds` so native modules (node-pty/koffi) compile;
- **Runtime bin resolution**: under the pnpm layout `@deepseek-ai/dsh` is a Junction — the
  relaunch step resolves `bin.js` at runtime (follows the Junction to the current version)
  instead of using a path baked in at script-generation time;
- **Card dismiss semantics**: terminal states (done/failed) are permanently dismissed on ✕
  (persisted); in-progress dismissal is session-only and the card returns after a refresh.

### Marketplace (multi-source)

- **Source switcher**: click the login pill to switch between **GitHub / Gitee / custom
  sources** (persisted); title, loading text, placeholder and note all follow the source;
- **GitHub**: default query `dsh-plugin`, browser-direct with server fallback;
- **Gitee**: official search API is retired, so it uses **direct-repo mode** — enter
  `owner/repo` (Chinese paths and full URLs supported) to find and install a repository;
- **Custom sources**: add in Source Manager (URL template with `{q}`/`{page}` placeholders),
  optional **header auth** (e.g. `Authorization: Bearer ...`), and **local/private http URLs**;
- **Multi-source summary**: the `⊞` toggle searches GitHub + all custom sources in parallel,
  merging results with source labels;
- **★ official filter**: shows only packages installable via `dsh plugin add` — root packages
  with a `dsh.bundle` manifest (official) or aggregate repos whose **subpackage carries
  `dsh.bundle`** (subpackage-installable); markers are enriched by the server (curl dual-channel)
  with a client-side fallback;
- **Type badges**: 官方 / 聚合 / 技能 (repo contains SKILL.md) recognized automatically.

> **Network environment notes (why a multi-source setup can look "all dead")**
> - **Accelerators/proxies that rewrite hosts kill the direct sources**: tools like Steam++ often point
>   `github.com` at `127.0.0.1`, so the GitHub direct source, `raw.githubusercontent.com` and
>   `api.github.com` all become unreachable — the plugin is not broken. The console now reports this
>   honestly as "local proxy / certificate interception (…) — an accelerator or proxy was detected,
>   turn it off and retry" instead of a vague "network unreachable".
> - **Free mirrors are unreliable for the git protocol on large packs, while archive/raw are usually
>   fast**: measured on the same ghproxy.net host, archive (plain HTTP) ran at **4 MB/s** while the git
>   protocol moved **0 B/s**. Since this version the git channel has a stall criterion (switch source
>   after 20 s below 1 B/s) plus its own budget, and falls back to the **archive channel** (download the
>   tarball, extract, create the repo — equivalent to a clone) when all git sources fail. No manual
>   source switching needed.
> - To reorder transports, use **Source Manager**: **git sources**, **archive sources** and **index
>   sources** all support primary→backup plus self-hosted mirrors (internal Gitea/GitLab, local
>   `file://` bare repos).

#### Download-install channels and dependency forms

Which channel gets used depends on **what the package actually is** — not on a setting:

| Channel | Target | When it is used | Written in the manifest as | Needs plugin-src |
|---|---|---|---|---|
| ① pnpm (registry) | npm registry | **if the package is on the registry, this is the main channel** | `<name>: <version>` | no |
| ② curl tarball (registry) | npm registry tarball | **races in parallel** with ① (takes over when pnpm is blocked/stuck) | same as above | no |
| ③ GitHub Release asset | prebuilt tgz of an upstream release | when **both registry sources 404** | `link:<absolute path>` | yes |
| ④ git clone | repository source | no npm package / no release asset | `link:…` | yes |
| ⑤ archive (tar.gz) | codeload / mirrors | when the git protocol cannot move any bytes | `link:…` | yes |

In one sentence: **has an npm package → ①/②, write a version, keep the lock clean; no npm package →
fall back to ③/④/⑤, materialize into `~/.dsh/plugin-src/<pkg>` and write `link:`.**

Environment reminder: an accelerator/proxy that rewrites hosts makes the direct sources unreachable
(see above), and free mirrors are unreliable for the **git protocol** on large packs while
**archive/raw are usually much faster** — the console already switches by itself.

#### Development installs (`link:`)

Ordinary installs go through the package manager (`pnpm add`); that is the baseline, not a feature here.

`link:` is the separate, **explicit** route: mount a **local directory / plugin you are developing**
directly into the profile.

- **Source edits take effect immediately**: `node_modules/<name>` in the profile is a **link** to your
  local directory, not a copy — edit the source, refresh the page. No reinstall, no repackaging.
- **Who it is for**: plugin authors, or anyone who wants to edit a plugin's source. If you just want
  to *use* a plugin, an ordinary install is simpler.
- **What it pins**: the local artifact is written into the profile manifest `dependencies`
  (`link:<absolute path>`) and gets a matching entry in `pnpm-lock.yaml` — so lockfile health checks
  and rebuilds never treat it as an orphan, and it **survives restarts and instance updates**.
- **What the console completes for it** (otherwise the usual outcome is "installed, but it will not load"):
  - **the target directory's own `dependencies`**: one install run inside that directory, filling in
    what the local directory is missing;
  - **the framework peer shim root**: when the local directory lives **outside** the profile tree,
    Node's resolution chain never reaches the profile's `node_modules`. The console links the framework
    peers it **declares and currently cannot resolve** (`@deepseek-ai/*`) at the **plugin root**,
    pointing at `~/.dsh/profiles/node_modules/@deepseek-ai/<pkg>`. It is a **link**, not a copy —
    both sides share the same realpath, so Cordis service classes and LLM error classes keep their
    **module identity shared with the host**.
- **Boundaries** (always reported honestly, never faked):
  - moving or deleting the local directory **breaks** the link (the manifest `link:` then points at a
    path that no longer exists);
  - shims only fill peers it **declares** and that are genuinely missing; a package the framework side
    does not have is never invented;
  - anything **already present** at the target path (including a dangling link) is **never overwritten**
    — it is skipped and reported;
  - **uninstall removes the shims the console created** (only its own; links you placed by hand are
    never touched);
  - if completion fails (target directory not writable, dependency install failed, …) the **install
    still completes**, and the result honestly says "not ready + what is missing" together with an
    action you can run.

### Static index market (plugin & skill tabs)

> **Hybrid architecture**: browsing uses the static index (instant, zero GitHub API calls),
> searching uses live channels (GitHub search API / multi-source parallel) — they complement
> each other: a brand-new repo can be found by live search even before it enters the index.

- Empty query on the GitHub source shows the **static index** (`marketplace/index.json`,
  jsDelivr CDN + 10-min host cache): 500+ plugins by stars, instant, **zero GitHub API calls**;
- **插件 / 技能 tabs** next to the search box: the skills tab lists auto-collected
  `agent-skills` ∪ `claude-skills` ∪ `dsh-skill` repos (up to 300);
- **Auto version check**: installed entries in the market are checked against npm
  `dist-tags.latest` in the background — cards turn into **「更新 → vX」** buttons;
- **Skill install**: skill entries install by git-clone into `~/.dsh/skills/<name>/`
  (frontmatter `name` wins over repo name; SKILL.md found at repo root or first-level
  subdirectory). Installed skills show a grey 「已装」 badge.

### Source Manager

The floating "Sources" button (right of the title row, semi-transparent) opens the manager:

![Source Manager](https://github.com/user-attachments/assets/ef712900-65ae-4f6f-9584-bacdd8d34ea1)

- **Install sources (registry)**: add / inline edit / set primary / restore defaults;
  private and intranet addresses supported; **deletion is protected** (install-critical);
- **Search sources**: built-in GitHub, Gitee + custom search sources (add/remove, `🔒` shows
  header count);
- **Gitee login (optional)**: direct mode needs no login; login only raises rate limits —
  create a third-party app (gitee.com → Data management → Third-party apps, scopes
  user_info, projects), fill client_id / client_secret, save, then authorize.

---

<img width="393" height="525" alt="56ccd0b3-f174-4365-848b-64013b27d604" src="https://github.com/user-attachments/assets/5a2816ce-12d9-4001-b895-1e422c11d423" />

### Run mode (managed / observer)

The mode decides **who leads framework upgrades** — nothing else:

- **Observer (default)**: the console only preflights, gates, and guards the rollback point. It does not take over upgrades.
- **Managed**: framework upgrade and rollback are owned by this console. It switches to managed automatically when you upgrade through this console, and records the reason.
- **Switches back to Observer automatically (0.5.32)**: when the **desktop-host shape** is detected (the existing `detectHostShape()` criteria), a mode that was **not set by hand** (`compat-mode.json` `source` is `auto:*`; a missing field counts as `manual`) is switched back to Observer on startup / first status query, with a one-line notice. **Once you switch it by hand it is never changed automatically again**; when it is already Observer nothing is written.

**Boot-failure quarantine is not affected by the mode.** When the service cannot start, the console locates the culprit from the boot log and disables it (broken presets are renamed to `.broken-*`; with no clear culprit it falls back to safe mode so the service can start). A console that cannot boot cannot gate anything — so this rescue path always runs.

**Auto-disable on confirmed evidence (0.5.32)**: when the fingerprint-triggered auto-preflight, or a
boot-failure record, provides **confirmed evidence** (the row's package resolves on **none** of the
resolution bases, a `file://` target truly does not exist, or the boot log names the row), the console
writes `disabled: true` for those rows **itself** (no click needed). Safety rails: **only rows with
evidence**; `@deepseek-ai/*` (framework-owned) and protected/core rows are **never** auto-disabled;
a **safe-boot snapshot is written first**, so any auto-disable is one command away from a rollback;
when there is nothing to write, **not a single byte is written**; every auto-disable leaves a record in
`dshHome()/plugin-console/auto-disable.log` (time / row id / evidence / restore command).

Prefer "report only, let me click" (enabled by default) — replace `<host:port>` with your instance
(the default `dsh web` profile listens on `127.0.0.1:3080`):

```bash
curl -X POST http://<host:port>/plugin-console/compat-ack \
  -H 'Content-Type: application/json' -d '{"autoDisableOnEvidence":false}'
```

**How to roll an auto-disable back**: the route `POST /plugin-console/safe-boot` with
`{"action":"restore-last-good"}` (the current state is backed up first), or — when the service will not
start — from the plugin directory:

```bash
node packages/core/scripts/safe-boot.mjs --list                 # see which snapshots exist
node packages/core/scripts/safe-boot.mjs --restore-last-good    # restore the newest good snapshot byte-for-byte
node packages/core/scripts/safe-boot.mjs --disable-suspects     # or: append disabled: true to named rows only (nothing deleted)
node packages/core/scripts/safe-boot.mjs --mark-good            # mark a snapshot as good (never removed by retention)
```

Safe-boot snapshots live under `dshHome()/plugin-console/safe-boot/` (**not** in the profile directory),
keeping the newest 3 plus the one you marked as good.

### Runtime lag guard (observer mode)

The **run mode** switch is the only enable. In **Observer** the guard is active; in **Managed** it
records the same events but never blocks a connection.

- **WebSocket retries**: a per-URL counter watches connection failures. A URL that fails **20 times
  in 30s** is tripped for **120s**; during the cooldown the caller receives a non-network placeholder
  socket, so a failed endpoint cannot spin at full speed. The next real attempt is allowed after the
  cooldown.
- **Short-interval polling**: `setInterval` with a delay ≤ 1s is counted per call site. **≤500ms**
  intervals trip at **120 ticks/60s**; **≤1s** intervals trip at **300 ticks/60s**. In Observer the
  interval is cleared and the reason is reported; in Managed it is only recorded.
- **Allowlist**: DSH's own connections are never touched — same-origin WebSockets, the desktop host
  port (`19387`), and the standalone web port (`3080`) always pass through.
- **Attribution**: the calling script is taken from the stack (`/plugins/<pkg>/…` or
  `/node_modules/<pkg>/…`); when the stack is unavailable, installed packages are searched read-only
  for the URL/port. Official and third-party plugins use the same path.
- **Event-loop sampling**: a 1s heartbeat records drift above 50ms. Jumps above 60s are treated
  as system sleep / clock changes (`clockJumps`) and do not pollute the displayed max drift.
  The latest sample is exposed as `runtimeHealth` on `GET /plugin-console/state`.
- **Gate panel**: the gate modal shows **up to 10** runtime-guard records (kind, owning package,
  URL or polling interval/count, event-loop drift) plus a clear action. The records live in
  `dshHome()/plugin-console/runtime-health.json` (bounded to 50).
- **Endpoints**: `GET /plugin-console/runtime-guard` returns the current mode and thresholds;
  `POST /plugin-console/runtime-health` accepts `report` / `config` / `clear`.
- The guard never edits another plugin's code, never kills a process, and never throws into the page.

### Growth sampling

A 30s sampler records DOM node count, JS heap (when the browser exposes
`performance.memory`), and active animation count. Samples are kept for 10 minutes; if the
node count grows by at least 5,000 and 25% within that window, or the heap reaches 1.2GB,
the guard:

1. records a `renderer-growth` incident (the gate lists it with the delta, heap, and animation count);
2. pauses **infinite looping** CSS animations only (Observer); finite entrance/exit animations are
   left alone, so search panels and menus still open normally.

It does **not** delete messages, reload the page, or restart the host. A long session still needs
`/compact`, archiving, or a fresh session; this sampler makes the growth visible instead of
guessing which plugin is responsible.

To clear the growth samples and resume animations, use the gate's clear action or switch to Managed.

### Boot recovery (outside the host)

A plugin cannot gate a host that never started. For that case the package ships
`packages/core/scripts/boot-recover.mjs`, which runs outside DSH:

```bash
node packages/core/scripts/boot-recover.mjs --profile <profile-dir> --dry-run
node packages/core/scripts/boot-recover.mjs --profile <profile-dir> --launch
```

It reads the newest host crash log, names the failed rows (for example `tool-executor-ptc`,
`pwsh-sandbox`, `tool-workflow`), and appends `disabled: true` only to those rows. It never
touches `plugin-console`, framework-owned, protected, or core rows; the previous patch is backed up
as `cordis.patch.yml.bak-safe-boot-*`. `--dry-run` only prints the plan.

If the first recovery still cannot boot, use the existing full safe-boot path:

```bash
node packages/core/scripts/safe-boot.mjs --disable-suspects
```

That path also skips `plugin-console` itself. The intended sequence is **normal start → named-row
recovery → safe boot with the console preserved**, with the reason recorded rather than looping.

### Framework core-row diagnosis

When the desktop updater upgrades the framework outside this console, a profile that still points
`@deepseek-ai/*` at a local `file:`/`link:` package can end up with the official version gate
disabling that core row. The host stays alive, but services such as `sessionController` disappear
and the UI white-screens.

`/state.frameworkDiagnosis` reports that shape read-only:

- core rows whose version differs from the running framework and are disabled/failed/pending;
- `file:`/`link:` `@deepseek-ai/*` dependencies and their pinned peer versions;
- a `plugin-console/diagnosis-<ts>.json` record plus the two recovery commands (pin the package to
  the running framework version, or roll the framework back).

It never re-enables a core row and never edits the profile. `safe-boot.mjs --diagnosis` prints the
latest record offline. A one-click “replace the package” action is intentionally not automatic; the
diagnosis hands you the exact `dsh plugin … add` command so the two-phase install/confirmation path
is preserved.

### When the service won't start because **framework packages were wiped**

The rollback above restores the **config layer** (`cordis.patch.yml`). There is a second failure
class where the **package payloads** are gone — framework packages emptied or deleted. Then the
patch is perfectly fine, restoring it changes nothing, and **the console itself runs inside dsh**:
if dsh cannot boot, the console was never loaded (real outage, 2026-10-14: `cordis`'s store entity
emptied plus `dsh-llm`/`dsh-tools`/`dsh-web` turned into empty directories ⇒
`54 plugins failed to import` ⇒ `exit code=1`).

That class needs the **out-of-process** closure preflight (also needs no running service):

```bash
node packages/core/scripts/fw-preflight.mjs --check     # diagnose only: list unresolvable packages, write nothing
node packages/core/scripts/fw-preflight.mjs --repair    # restore from the **local npm cache** by lock integrity, then re-verify
```

The criterion is "**can the dependency closure be resolved**", not "is the directory empty" —
the latter is completely blind to "the shell is still there, the inside was emptied"
(measured: a naive empty-dir scan reported 237 false positives; the closure criterion passed all
287 packages and named exactly the one that broke). `--repair` is **offline and never guesses a
version** (a package missing from the lock is reported as `no-lock-entry`), and it **never kills or
spawns a process and never grabs a port** (that is exactly what produces
"The application failed to start or stopped unexpectedly") — restart the service yourself afterwards.

</details>

<details>
<summary><b>Framework compatibility</b></summary>

## Framework compatibility

Measured on isolated instances (fresh `DSH_HOME`, real HTTP probes) — **supported: framework ≥ `0.1.5-rc.2`**. Since 0.3.0 the plugin uses the new tool API and settings layout, with no workarounds.

| | 0.3.0-rc.1 (current) | 0.2.2-rc.2 and earlier |
|---|---|---|
| Tool governance (host tools API) | works: `getAll()/names()` + an `include()` per-Agent registry | works: `schemas()` + `register(tool,{when})` |
| Console entry | **its own "Plugin manager" item in Settings** (`settings.section`) | Settings → Built-in plugins tab (`settings.plugins.tab`) |
| Official-style **Upgrade safety** entry | shown (`plugins.bundle.config`) | shown (same slot) |
| Todo-list link | reads `todo_write` / the `todos` projection; shown in the panel and loadable as a task | — |
| Server-side features (upgrade / rollback / gating / marketplace) | all available | all available (every route answered 200 in the matrix) |
| Errors | none | none (the slot registration degrades silently) |

On an older framework the plugin is **the old UI with the full feature set**; on 0.3.0 it moves to the new entry points without losing features. It never white-screens and never throws.

Verification matrix, raw logs and the one framework-side caveat (`0.1.2-rc.1` ships `patchReload: "live"` for a web tree without the HMR service → boot exits 1 after ~10s; unrelated to this plugin) are recorded in `.testdir/fw-old-matrix/report.md`.
### Version-change auto-block

Any framework version change — from the desktop updater, a manual install, or an npx cache change —
runs the same compatibility preflight used before an upgrade. Rows judged `fail` are written with
`disabled: true` and recorded in `compat-pending` as `pending`; framework-owned, protected, core, and
the console's own row are never auto-disabled. The gate list is refreshed automatically so a blocked
row appears as 「待适配」 instead of leaving an empty panel.

The last gated version is stored in `compat-gate.json` (`version` / `gatedAt`). A successful scan is
the only thing that advances it; a failed scan retries on the next status query. `autoDisable` is on
by default and can be turned off with `POST /plugin-console/compat-gate`
(`{"autoDisable":false}`), in which case the version is recorded but no patch is written.

A panel that shows no pending rows after a scan is not necessarily broken: it means the current rows
were `pass` or `unknown`, not `fail`.

### Session-preset contract

`GET /plugin-console/preset-contract` performs a read-only daily check of the installed
`@deepseek-ai/dsh-agent-preset` package: its version and entry-file hash, the number of
`preset-*` declaration rows in the profile patch, and the existing declaration-vs-disk audit
(`stale` / `missing` / `orphan` / `targetMissing`). Results are cached for 24h;
`?force=1` recomputes.

The check never writes `.agent-presets/**` and never edits the profile patch. The safety panel shows
the contract version, declaration count, and drift count, with a 「检查」 button. A contract-hash
change between checks is reported as `contractChanged` — it means the official preset package
changed and the declarations should be reviewed.

</details>

<details>
<summary><b>Documentation</b></summary>

## Documentation

- [AI Empower 与服务器组件控制](packages/core/docs/ai-empower.md)
- [Framework upgrade safety & plugin adapt gate](packages/core/docs/upgrade-safety-adapt-gate.md)
- [**契约规则库 Upgrade contract rules**](packages/core/docs/contracts/README.md) — 框架每次变更会打断什么、怎么发现、怎么修（数据在 `packages/core/lib/contracts/rules.json`，**欢迎 PR 补充**：每个事故都应该变成一条规则）
- [How it works](packages/core/docs/how-it-works.md) · [Compatibility](packages/core/docs/compatibility.md) · [Project layout](packages/core/docs/project-layout.md)
- [HTTP endpoints](packages/core/docs/http-endpoints.md) · [Local AI fallback & consent](packages/core/docs/ai-fallback.md)
- [Framework patch (cordis.patch.yml)](packages/core/docs/framework-patch.md) · [Security & disclaimer](packages/core/docs/security-disclaimer.md)

---

### Update integrity

An update can be requested for a specific version. That version is carried into every download channel; if
a channel ends up with a different version, the job reports a failure with both versions named, and the
existing copy on disk is kept rather than replaced. The manifest and lock record a **version number** for
such packages — a normal install does not produce a `link:`.

Installs and updates are tracked per target: two different plugins can update at the same time, while the
same plugin cannot be started twice.

A finished install leaves two small records under `<DSH_HOME>/plugin-console/`:

- `pending-restart.json` — plugins that are installed but not yet loaded, so the panel can keep showing
  "installed · takes effect after restart" across a host restart. Entries are dropped once the plugin is
  actually loaded.
- `install-jobs.json` — the last fifty settled jobs, with the requested version, the version that landed,
  and the error if any. A failure can therefore still be explained after the process that produced it is gone.

Drift between the manifest and the lock is reconciled in the background with a cooldown, without blocking
`/state`. Source-type dependencies (`link:`, `file:`, git) are excluded from that automation. A mismatch is
reported as a failure only when it would actually lose the plugin; a lock or version drift is shown as a
collapsible note instead.

### Dev links (`link`)

`link:` is a **development** mechanism — ordinary download installs and updates do not produce it. The
`link` entry in the feature-pack toolbar is the working surface for it:

- pick a registered dev root from the dropdown, or type an absolute path;
- **Pin** is a two-step action: it first returns a read-only plan, and executes only after you confirm. No
  code path skips that confirmation;
- each row shows the target directory and its last-modified time, which is how you tell whether it is the
  directory you are editing right now;
- per-row actions appear only when they apply — **fill dependencies**, **build shims** (no pnpm run), and
  **unpin**;
- **Browse…** is rendered only when the desktop preload bridge is present. On a web instance it is not
  rendered, rather than shown as a button that cannot work.

### Disable provenance

A row can be off for different reasons, and the panel distinguishes them:

- **disabled by this console's patch** — removing the patch block enables it normally;
- **disabled by the plugin or the framework default** — the console can only write an explicit
  `disabled: false` override, which is what the **forced on by patch** badge refers to;
- **force-enable had no effect** — the override exists but the row still is not running, and no peer veto
  explains it. That override can be revoked from the row.

### Operational details

- Market enrichment runs behind a single limiter: four concurrent requests, one in flight per URL, a
  ten-minute memory for failures and a five-minute success cache. A batch of unreachable mirrors therefore
  cannot saturate the connection or delay installs.
- `Disk audit` lists what occupies `<DSH_HOME>/plugin-console` and deletes only after an explicit
  confirmation. The framework rollback point counts as protected.
- The gate panel shows the current pending adaptations up front and keeps its history collapsed.

</details>

<details>
<summary><b>Known limitations</b></summary>

## Known limitations

- Startup no longer scans the system `TEMP` directory for `.trash-*` leftovers (issue #29). Only the
  profile `node_modules`, repos, and skills roots are scanned; a hand-made `.trash-*` under `%TEMP%`
  is not auto-cleaned.
- Host code changes require a **service restart**; client changes only need a page refresh.
  - On a **desktop-hosted** instance the console **refuses** to restart and says so: the official path is to
    fully quit and reopen the client. It never kills or spawns a process there — a manual relaunch would
    fight the host for the port and produce "The application could not start or stopped unexpectedly".
  - On a **standalone (web) instance** the restart button is available: it relaunches detached, waits for
    the port to free, and lets the old process exit gracefully. The toolbar entry is rendered only where it
    can work — a desktop-hosted instance does not show it.
- Live GitHub search depends on GitHub reachability (browser-direct + server fallback;
  during network-blackout windows retry later);
- Version detection works for npm-published packages; skill-type repos have no version concept;
- The static index is capped (500 plugins / 300 skills per build); authors bump their star
  count or wait for the 6h CI cycle to enter the index;
- Skills are discovered by `dsh-skill-filesystem` — if the current profile does not enable
  that plugin, installed skills stay dormant until it is enabled and DSH restarted.
- The runtime guard covers **WebSocket retries** and **short `setInterval` polling** only.
  Longer polling (1s+), `requestAnimationFrame` loops, renderer long tasks, and work inside
  workers are outside its scope; the event-loop sampler reports server-side drift but does not
  cancel arbitrary work.
- The version-change gate can only disable rows it can resolve and that are toggleable; protected
  and framework-owned rows stay enabled and rely on rollback. A scan with `0 fail` correctly
  produces an empty pending list.
- The preset-contract check reports the **installed** official package, not the registry's latest
  version, and never rewrites presets automatically.
- DAG composites are declarative, not an autonomous task planner. Parallel execution still requires
  the host to classify a capability as parallel-safe; artifacts live in memory for the duration of
  one composite call, and retries require explicit `retrySafe: true`.
- Artifact values are passed to downstream tool arguments when referenced, so the host's normal tool
  argument logging still applies. Full results are marked `sensitive` and cannot be transferred.
  [Local one-time handoff](packages/core/docs/local-handoff.zh.md) requires explicit opt-in for one field. DAG configuration is not safely
  downgradable to a build that only understands sequence composites.

---

</details>

## Help & Ecosystem

- **Panel missing**: restart dsh → refresh → Settings → Plugins → Plugin Console.
- **Toggle does nothing**: infrastructure rows are "Protected" (by design); normal toggles
  take effect via HMR within 1-3s.
- **Compatibility warning**: a breaking upstream release arrived; see Compatibility.
- **Search empty/fails**: GitHub uses browser-direct (falls back to the server channel);
  Gitee is direct-repo mode (enter `owner/repo`); check custom-source URL/headers; retry
  during network blackout windows.
- **★ filter empty**: ★ shows only `dsh plugin add`-installable packages (official +
  subpackage-bundle aggregates); markers are backfilled in 1-3s — no false "none" report.
- **Install fails**: confirm the repo has package.json and the package is published; npm
  failures fall back to git install; switch the primary source if npmmirror is unstable.
- **Skill not found by DSH**: enable `@deepseek-ai/dsh-skill-filesystem` in the profile
  (`cordis.yml`) and restart; skills live in `~/.dsh/skills/<name>/`.

---

## Ecosystem & discoverability

- Listed on [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) (the community main list) and [DSH Directory](https://dsh.directory);
- This hub's own auto-collection index (500+ plugins / 300 skills, refreshed by CI every 6h) includes **any** repo tagged `dsh-plugin` / `agent-skills` / `claude-skills` / `dsh-skill` — tag your repo and it appears in the market automatically, no application needed;
- If you build DSH plugins, this panel is your distribution channel: one-click install for every user of the hub.

## Support

If this panel saves you time or makes DSH more fun to use:

- ⭐ **Star this repo** — it directly helps more DSH users find it;
- Share it with DSH users or in DSH communities;
- Submit your own plugin (tag it `dsh-plugin`) to grow the ecosystem;
- Found a bug or want a feature? [Open an issue](https://github.com/Noob-stupid/dsh-plugin-gating-hub/issues).

---

## Contributing

Contributions of all kinds are welcome — issues, PRs, docs, translations.

- **Guidelines**: [CONTRIBUTING.md](CONTRIBUTING.md)
- **Code of Conduct**: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Security policy**: [SECURITY.md](SECURITY.md) (report vulnerabilities privately)
- **Issue templates**: bug reports & feature requests via the [new issue](https://github.com/Noob-stupid/dsh-plugin-gating-hub/issues/new/choose) page

### Contributors

[![Contributors](https://contrib.rocks/image?repo=Noob-stupid/dsh-plugin-gating-hub&max=100)](https://github.com/Noob-stupid/dsh-plugin-gating-hub/graphs/contributors)

Thanks to everyone who filed issues, sent PRs, shared task traces or improved docs.

### Roadmap

The public plan lives in [packages/core/docs/ROADMAP.md](packages/core/docs/ROADMAP.md). Priorities:

| Priority | Item | Acceptance |
| --- | --- | --- |
| P0 | Real task suite + full Agent E2E (20–50 tasks) | per-task success / rounds / tokens / cost table |
| P0 | Fixed retrieval suite now covers 20/20 on the first pass | verify actual model choices |
| P0 | Multi-model × 3 runs | no success-rate regression; token cut per model |
| P1 | ≥200 real traces, cluster purity 52.9% → ≥70% | reproducible cluster report |
| P1 | Teacher–student ranking (stats → LTR) | offline gain over the heuristic router |
| P1 | Core-row alignment write path + PTC | live Schema reduction ≥70% |
| P2 | Auto-refresh on session switch; Schema card shows baseline vs actual | panel follows the open session with no manual refresh |


---

## Changelog

See [packages/core/CHANGELOG.md](packages/core/CHANGELOG.md).

---

## License

MIT

---

---

## Preview (experimental · not for production)

The layered-refactor preview lives in its **own repository**: [**`Noob-stupid/dsh-plugin-hub-refactor`**](https://github.com/Noob-stupid/dsh-plugin-hub-refactor)

- **What it is**: the monolithic `packages/core/lib/index.js` (8547 lines) split into layers — `packages/core/lib/index.js` **141 lines** + `packages/core/lib/server/**` **38 modules**; **feature-equivalent to `0.3.57`**, maintainability only;
- **Verified**: 19 test suites green · 8 architecture-guard assertions · **route inventory identical** (`status` + response fields) against the stable build;
- **Not yet exercised**: real framework upgrade / rollback, restart guardian, component start/stop, real AI run, Gitee OAuth (~10–25% long-tail risk, subjective);
- **For everyday use** stick to the **latest npm release** of `@noob-stupid/dsh-plugin-console` (`npm view @noob-stupid/dsh-plugin-console version`), or `main` of this repo.

---

## Monorepo packages and the 0.5.135 split

> This section was added after the split. The original README above is retained in full.

This repository contains the console core and its optional Tool Governance extension. Install governance from **Feature pack → + Add / manage**; it is not loaded by the core package.

| Package | npm / plugin | Purpose |
| --- | --- | --- |
| `packages/core` | `@noob-stupid/dsh-plugin-console` | Console core: upgrade safety, plugin gates, runtime guard, marketplace and extension manager. |
| `packages/govern` | `@noob-stupid/dsh-plugin-tool-govern` | Optional tool governance: task-based tool visibility, capability groups and explicit activations. |

### Install and add the optional extension

```sh
dsh plugin --profile web add @noob-stupid/dsh-plugin-console
```

Open **Settings → Plugins → Plugin Console → Feature pack**, then **+ Add / manage** at the bottom and add Tool governance. DSH’s native plugin manager installs it. The `[tool govern]` entry then joins the feature pack and the Upgrade safety page. Disable, re-enable or remove it from the same manager; the switch inside the governance panel only changes governance behaviour.

#### Upgrade from the all-in-one package (0.5.134 and earlier)

The core npm package name and the `plugin-console` bundle row are unchanged. After updating core, **+ Add / manage** is still there and other installed extensions keep working. Tool Governance is no longer inside the core package: install it once from **Feature pack → + Add / manage** to bring the panel back. Existing configuration, session modes, learned aliases, audit and event data in `DSH_HOME/plugin-console` remain in place and are read again after that install. Local `link:` developers should point the link at `packages/core` (and optionally `packages/govern`) instead of the repository root.

### Community extensions: PR-reviewed only

The + dialog lists only reviewed extensions checked into this repository. It does not accept arbitrary URLs, paths or install commands.

1. Submit a PR adding the entry to [community-extensions.json](packages/core/community-extensions.json) and a matching row to this README’s community table. Include the public source repository, package/version, compatibility, declared access and test notes.
2. Only merged entries appear. The console labels them as community third-party extensions, independently of any self-declared official flag, and asks for confirmation before the first install.
3. Third-party bundles execute inside the local DSH Host with its available privileges; there is no sandbox. Review is catalogue admission, not a line-by-line security audit or guarantee.

See the [community submission guide](packages/core/docs/COMMUNITY_EXTENSIONS.md) for fields and the client contract. The community catalogue is currently empty.

#### Listed community extensions

No community extensions are approved yet. A row goes here together with the matching JSON entry in the same PR.

| Name | Author | Summary | Source repository | Declared access |
| --- | --- | --- | --- | --- |

### Layout and tests

- `packages/core` and `packages/govern` are separate workspace packages; the core does not load governance code or register its routes until the extension is installed.
- `packages/core/extensions.json` is the first-party catalogue; `packages/core/community-extensions.json` is the PR-reviewed community catalogue.
- `scripts/build-index.cjs` and `marketplace/` stay at the repository root because shipped marketplace URLs point there.
- The detailed legacy documentation moved into [core README](packages/core/README.md) / [核心中文 README](packages/core/README.zh.md); some original governance claims there predate the split, so this page and the package-specific docs are authoritative after the migration.

```sh
corepack pnpm install
node packages/core/tests/run-all.mjs
node packages/govern/tests/run-all.mjs
```

Only publish after both package gates, pack checks and release checks pass. Version, tag, GitHub release and npm publish require maintainer confirmation.
