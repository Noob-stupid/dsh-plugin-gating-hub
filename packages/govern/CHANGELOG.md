# Changelog

## 0.1.1 — 2026-12-22

- Fix `engines.dsh` to `>=0.1.5-rc.2 <0.4.0-0` to match the documented supported DSH lines (0.1.5-rc.2+, 0.2.x, 0.3.x); no runtime behavior changed.

## 0.1.0 — 2026-12-22

- First standalone release of the optional Tool Governance extension for DSH Plugin Console.
- Keeps the existing governance runtime, routes, session modes, learning data and `DSH_HOME/plugin-console` storage layout.
- Registers as the official extension `plugin-console-tool-govern` through the console extensions directory.
- Split out from `@noob-stupid/dsh-plugin-console`; existing users add it once from **Feature pack → + Add / manage**.
