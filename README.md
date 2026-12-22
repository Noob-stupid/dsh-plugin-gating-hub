# DSH Plugin Console monorepo

This repository contains the console core and its optional Tool Governance extension. Install governance from **Feature pack → + Add / manage**; it is not loaded by the core package.

| Package | npm / plugin | Purpose |
| --- | --- | --- |
| `packages/core` | `@noob-stupid/dsh-plugin-console` | Console core: upgrade safety, plugin gates, runtime guard, marketplace and extension manager. |
| `packages/govern` | `@noob-stupid/dsh-plugin-tool-govern` | Optional tool governance: task-based tool visibility, capability groups and explicit activations. |

## Install and add the optional extension

```sh
dsh plugin --profile web add @noob-stupid/dsh-plugin-console
```

Open **Settings → Plugins → Plugin Console → Feature pack**, then **+ Add / manage** at the bottom and add Tool governance. DSH’s native plugin manager installs it. The `[tool govern]` entry then joins the feature pack and the Upgrade safety page. Disable, re-enable or remove it from the same manager; the switch inside the governance panel only changes governance behaviour.

### Upgrade from the all-in-one package (0.5.134 and earlier)

The core npm package name and the `plugin-console` bundle row are unchanged. After updating core, **+ Add / manage** is still there and other installed extensions keep working. Tool Governance is no longer inside the core package: install it once from **Feature pack → + Add / manage** to bring the panel back. Existing configuration, session modes, learned aliases, audit and event data in `DSH_HOME/plugin-console` remain in place and are read again after that install. Local `link:` developers should point the link at `packages/core` (and optionally `packages/govern`) instead of the repository root.

## Community extensions: PR-reviewed only

The + dialog lists only reviewed extensions checked into this repository. It does not accept arbitrary URLs, paths or install commands.

1. Submit a PR adding the entry to [community-extensions.json](packages/core/community-extensions.json) and a matching row to this README’s community table. Include the public source repository, package/version, compatibility, declared access and test notes.
2. Only merged entries appear. The console labels them as community third-party extensions, independently of any self-declared official flag, and asks for confirmation before the first install.
3. Third-party bundles execute inside the local DSH Host with its available privileges; there is no sandbox. Review is catalogue admission, not a line-by-line security audit or guarantee.

See the [community submission guide](packages/core/docs/COMMUNITY_EXTENSIONS.md) for fields and the client contract. The community catalogue is currently empty.

### Listed community extensions

No community extensions are approved yet. A row goes here together with the matching JSON entry in the same PR.

| Name | Author | Summary | Source repository | Declared access |
| --- | --- | --- | --- | --- |

## Layout and tests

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
