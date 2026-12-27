# @noob-stupid/dsh-plugin-tool-govern

Optional Tool Governance extension for `@noob-stupid/dsh-plugin-console` (DSH Web & Desktop).

Install the core console first, then open the console extensions directory and add **工具治理 / Tool Governance**. The package is also installable directly as a DSH bundle.

- Package: `@noob-stupid/dsh-plugin-tool-govern`
- Source: this directory (`packages/govern`) in the DSH plugin gating hub monorepo
- Compatible with DSH `>=0.1.5-rc.2 <0.4.0-0` / console `0.5.x` extension API 1

See the repository-level README and `docs/COMMUNITY_EXTENSIONS.md` in `packages/core` for the module protocol.

## Inspecting a session

**Overview** shows the switch, permissions and cost indicators. **Visible tools** lets you refresh the list and inspect a live descendant by ID. Copy and compare use that agent's own list. Selecting a child never retargets the main session or changes its settings. Host scope tools can exceed the configured cap. **Groups & reflection** shows proposals first, separate from editing and importing groups. **Planning** previews the current task. **Advanced** holds the configuration.

Children inherit the parent's governance mode on attachment. The automatic planner also checks the live permission chain. A read-only ancestor limits automatic execution to reads. If the chain is missing or cyclic, or permissions cannot be determined, the planner only suggests a plan. Skipping the planner's approval prompt requires every session in the chain to have the host's never-ask policy. These checks do not change host permissions.

## Collaboration groups and local tooling (0.1.2)

- Export a collaboration group as shareable JSON including declared plugin packages, or copy it directly from the panel. When importing into another profile, missing packages show their resolution source; install them from the marketplace (or confirm a direct install for known packages) and click **recheck / complete** to fill members back in.
- Optional **model naming suggestions** (off by default in advanced settings) only fill the label draft — the existing adopt or rename button still performs the write. Tool descriptions are only sent when both the config switch and the request explicitly allow it.
- Non-sensitive composite artifacts are snapshotted locally for read-only cross-session inspection in the same `DSH_HOME`. Bundled scripts under `scripts/` are shipped in the npm tarball.
