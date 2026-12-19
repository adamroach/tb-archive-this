// Debug-gated console logging ("Enable Debug Logging" in the options).
export const log = {
  enabled: false,
  debug(...args) {
    if (this.enabled) {
      console.debug("[Archive This]", ...args);
    }
  },
  warn(...args) {
    console.warn("[Archive This]", ...args);
  },
  error(...args) {
    console.error("[Archive This]", ...args);
  },
};
