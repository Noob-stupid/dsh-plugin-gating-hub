## Compatibility

- Supports **every series from DSH 0.1.5-rc.2 on**; 0.3.0-rc.1 is tested (new tool API + `settings.section` entry).
- The panel reads the running `@deepseek-ai/dsh-web-app` version: after a breaking upgrade
  (0.2 / 1.0) a compatibility warning appears instead of silent failure.
- **Plugin adapt gate (v0.3.25)**: third-party plugins incompatible with the current
  framework are force-disabled after an upgrade (enable locked); run 「Check update」to
  upgrade the plugin first — it unlocks automatically after the auto-verification passes.
  See 「Framework upgrade safety & plugin adapt gate」.
- Likely breaking seams: patch semantics, `webServer.register`, loader entry shape,
  `dsh.client` bundle format, the `settings.section` slot (the pre-0.2.2-rc.3 `settings.plugins.tab` is gone),
  and the `ctx.tools` `getAll()/names()/include()` API (0.3.0 replaced `schemas()`/`register(tool,{when})`).
- Deploy scripts do not check versions; the in-panel warning is authoritative.