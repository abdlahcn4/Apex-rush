/**
 * Minimal DOM/canvas stub so the game's browser ES modules can be imported in Node.
 * Only what the pure-logic modules touch (canvas 2D for generated textures /
 * name tags, localStorage, matchMedia, navigator).
 */
const noop = () => {};

function ctx() {
  const grad = { addColorStop: noop };
  return new Proxy(
    {
      measureText: () => ({ width: 42 }),
      createRadialGradient: () => grad,
      createLinearGradient: () => grad,
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: noop,
      canvas: { width: 1, height: 1 },
    },
    {
      get: (t, k) => (k in t ? t[k] : noop),
      set: (t, k, v) => {
        t[k] = v;
        return true;
      },
    },
  );
}

const el = (tag) => ({
  tagName: tag,
  width: 0,
  height: 0,
  style: {},
  classList: { add: noop, remove: noop, toggle: noop },
  getContext: ctx,
  appendChild: noop,
  addEventListener: noop,
  querySelector: () => null,
});

globalThis.document = {
  createElement: el,
  getElementById: () => el('div'),
  querySelectorAll: () => [],
  addEventListener: noop,
};
globalThis.window = globalThis;
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'node', hardwareConcurrency: 8, deviceMemory: 8 },
    configurable: true,
  });
} catch {
  /* already defined */
}
try {
  globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
  globalThis.sessionStorage = { getItem: () => null, setItem: noop, removeItem: noop };
} catch {
  /* ignore */
}
if (typeof globalThis.matchMedia !== 'function') globalThis.matchMedia = () => ({ matches: false });
globalThis.addEventListener = noop;
