// Provide a minimal localStorage polyfill for jsdom environments where
// vitest's --localstorage-file flag is not wired up.
if (typeof globalThis.localStorage === 'undefined' ||
    typeof (globalThis.localStorage as any).removeItem !== 'function') {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size },
    },
  })
}
