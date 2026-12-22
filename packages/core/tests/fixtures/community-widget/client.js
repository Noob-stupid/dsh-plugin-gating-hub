window.__ModuleLoader__.load({
	id: "@community-preview/dsh-plugin-word-counter",
	factory(require) {
		const react = require("react");
		const el = react.createElement;
		function Counter({ styles, onClose }) {
			const [value, setValue] = react.useState("");
			const words = value.trim() === "" ? 0 : value.trim().split(/\s+/u).length;
			return el("div", { "data-community-counter": "true", style: { display: "flex", flexDirection: "column", gap: 8, padding: 12 } },
				el("strong", null, "Word counter"),
				el("textarea", { value, rows: 3, "aria-label": "Words to count", placeholder: "Type words to count", onChange: (event) => setValue(event.target.value), style: { color: "var(--dsw-alias-label-primary)", background: "var(--dsw-alias-bg-layer-2)", padding: 8 } }),
				el("span", { "data-word-count": words }, String(words) + " word" + (words === 1 ? "" : "s")),
				el("button", { type: "button", className: styles.toggle, onClick: onClose }, "Close"));
		}
		function Inline({ styles, open, toggle }) {
			return el(react.Fragment, null,
				el("button", { type: "button", className: styles.toggle, "data-community-widget-inline": "true", "aria-expanded": open, onClick: toggle }, "Word counter"),
				open ? el("div", { role: "dialog", "aria-label": "Word counter", style: { border: "1px solid var(--dsw-alias-border-l2)", borderRadius: 8 } }, el(Counter, { styles, onClose: toggle })) : null);
		}
		function Toolbar({ styles }) {
			const [open, setOpen] = react.useState(false);
			return el(react.Fragment, null,
				el("button", { type: "button", className: styles.toolItem, "data-community-widget-toolbar": "true", "aria-expanded": open, onClick: () => setOpen(!open) }, "Word counter"),
				open ? el("div", { role: "dialog", "aria-label": "Word counter", style: { border: "1px solid var(--dsw-alias-border-l2)", borderRadius: 8 } }, el(Counter, { styles, onClose: () => setOpen(false) })) : null);
		}
		function apply(ctx) {
			ctx.effect(() => {
				const key = Symbol.for("dsh.console.extensions.v1");
				const panels = window[key] ??= new Map();
				const descriptor = { id: "word-count", Toolbar, Inline };
				const notify = () => window.dispatchEvent(new CustomEvent("pc-console-extensions-change"));
				panels.set(descriptor.id, descriptor);
				notify();
				return () => {
					if (panels.get(descriptor.id) !== descriptor) return;
					panels.delete(descriptor.id);
					notify();
				};
			}, "community-widget: console extension");
		}
		return { apply };
	}
});
