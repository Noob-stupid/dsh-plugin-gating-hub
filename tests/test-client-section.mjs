/**
 * [INPUT]: 客户端单文件包（window.__ModuleLoader__.load）+ 假 React / 假 ctx.slots。
 * [OUTPUT]: apply() 在 0.3 上注册的设置入口断言（settings.section / plugins.bundle.config）。
 * [POS]: 防止 slot 换代后控制台入口再次静默消失。
 * [PROTOCOL]: Update this header on change.
 */
let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

let definition = null
globalThis.window = {
  __ModuleLoader__: { load: (value) => { definition = value } },
  location: { href: 'http://127.0.0.1:51152/' },
  WebSocket: function WebSocket() {},
}
await import('../lib/client.js')
check('client bundle registers itself with the module loader', definition?.id === '@noob-stupid/dsh-plugin-console', definition?.id)

const react = {
  createElement: () => null,
  Fragment: {},
  useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useRef: (value) => ({ current: value }),
  useCallback: (fn) => fn,
  useContext: () => ({}),
  useSyncExternalStore: (_sub, get) => get(),
}
const fakeRequire = (name) => {
  if (name === 'react') return react
  if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null }
  throw new Error('unexpected module ' + name)
}

const registered = []
const injected = []
const exports = definition.factory(fakeRequire)
const ctx = {
  effect: (fn) => { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose() } },
  locale: { register: () => {}, bind: () => (key) => key },
  slots: {
    inject: (name, callback) => { injected.push(name); const value = callback(); return () => {} },
    register: (options) => { registered.push(options); return options },
    registerFactory: () => {},
  },
  logger: { debug: () => {} },
}
exports.apply(ctx)

const section = registered.find((item) => item.name === 'settings.section')
check('console entry moved to settings.section', section?.id === 'plugin-console', section?.id)
check('settings entry has a label and the plugin locale', typeof section?.label === 'function' && section?.locale === 'settings.pluginConsole')
check('upgrade-safety card still uses plugins.bundle.config', registered.some((item) => item.name === 'plugins.bundle.config' && item.key === '@noob-stupid/dsh-plugin-console'))
check('dead settings.plugins.tab is never injected', !injected.includes('settings.plugins.tab'), injected.join(','))

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
