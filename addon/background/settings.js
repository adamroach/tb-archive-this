// Versioned storage.local settings.
//   schemaVersion 1
//   bindings  [{id, shortcut, action: "runFilters"|"moveTo"|"picker",
//               target?: {folder: {id, accountId, path}} | {special: "inbox"|"trash"|"sent"|"drafts"|"templates"},
//               mode?: "move"|"copy"|"go"}]   shortcut "" = menu only
//   debug     boolean
//   migration {from: "1.x"|null, at, report?, reportSeen?}   unset until migration/first-run setup has run
//   history   FolderHistory JSON (kept under its own key: written on every pick)

export const SCHEMA_VERSION = 1;
const DEFAULTS = { schemaVersion: SCHEMA_VERSION, bindings: [], debug: false, migration: null };

export class Settings {
  #data = null;

  async load() {
    const stored = await browser.storage.local.get(Object.keys(DEFAULTS));
    this.#data = { ...DEFAULTS, ...stored };
    return this.#data;
  }

  get data() {
    return this.#data;
  }

  async set(patch) {
    Object.assign(this.#data, patch);
    await browser.storage.local.set(patch);
  }

  /** Applies a storage.onChanged change set (local area); returns the changed keys we know about. */
  applyChanges(changes) {
    const keys = Object.keys(changes).filter(k => k in DEFAULTS);
    if (this.#data) {
      for (const k of keys) {
        this.#data[k] = changes[k].newValue ?? DEFAULTS[k];
      }
    }
    return keys;
  }
}
