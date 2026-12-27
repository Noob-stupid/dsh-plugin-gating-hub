# @noob-stupid/dsh-plugin-tool-govern

Optional Tool Governance extension for `@noob-stupid/dsh-plugin-console` (DSH Web & Desktop).

Install the core console first, then open the console extensions directory and add **工具治理 / Tool Governance**. The package is also installable directly as a DSH bundle.

- Package: `@noob-stupid/dsh-plugin-tool-govern`
- Source: this directory (`packages/govern`) in the DSH plugin gating hub monorepo
- Compatible with DSH `>=0.1.5-rc.2 <0.4.0-0` / console `0.5.x` extension API 1

See the repository-level README and `docs/COMMUNITY_EXTENSIONS.md` in `packages/core` for the module protocol.

## Collaboration groups and local tooling (0.1.2)

- Export a collaboration group as shareable JSON including declared plugin packages, or copy it directly from the panel. When importing into another profile, missing packages show their resolution source; install them from the marketplace (or confirm a direct install for known packages) and click **recheck / complete** to fill members back in.
- Optional **model naming suggestions** (off by default in advanced settings) only fill the label draft — the existing adopt or rename button still performs the write. Tool descriptions are only sent when both the config switch and the request explicitly allow it.
- Non-sensitive composite artifacts are snapshotted locally for read-only cross-session inspection in the same `DSH_HOME`. Bundled scripts under `scripts/` are shipped in the npm tarball.

## DSH 0.4 compatibility (0.1.3)

[Note added 2026-12-27] Since **0.1.3** the declared range is `engines.dsh: ">=0.1.5-rc.2"` — the earlier `<0.4.0-0` upper bound (still shown on the 0.1.1 line above, kept for history) was removed after DSH Desktop **0.4.0-rc.1** was checked. No code changes were required for 0.4.0-rc.1: the extension does not use the changed/removed 0.4 APIs.
