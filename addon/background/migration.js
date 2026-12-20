// One-time import of Archive This 1.x settings (prefs + archive_this.sqlite), or first-run defaults.
// Runs while settings.migration is unset; re-running is harmless (filters are de-duplicated by createFilters).
// Legacy prefs are never deleted.

import { convertRules, convertBindings, convertHistory } from "./legacy-convert.js";
import { log } from "./log.js";

const t = (key, subs) => browser.i18n.getMessage(key, subs);
const NAME_KEYS = { is: "filterNameIs", contains: "filterNameContains", beginsWith: "filterNameBeginsWith" };

const PICKER_NAMES = { move: "actionMoveMessage", copy: "actionCopyMessage", go: "actionGoToFolder" };

/** First-run bindings: for each action, the first candidate shortcut Thunderbird doesn't use. */
export const DEFAULT_CANDIDATES = [
  { action: "runFilters", candidates: ["Ctrl+Alt+F", "Ctrl+Alt+Shift+F", "Alt+Shift+F"] },
  { action: "picker", mode: "move", candidates: ["Ctrl+Alt+V", "Ctrl+Alt+Shift+V", "Alt+Shift+V"] },
  { action: "picker", mode: "copy", candidates: ["Ctrl+Alt+C", "Ctrl+Alt+Shift+C", "Alt+Shift+C"] },
  { action: "picker", mode: "go", candidates: ["Ctrl+Alt+G", "Ctrl+Alt+Shift+G", "Alt+Shift+G"] },
];

async function defaultBindings() {
  const bindings = [];
  for (const { action, mode, candidates } of DEFAULT_CANDIDATES) {
    let shortcut = "";
    for (const c of candidates) {
      const users = await browser.extendedCommands.lookup(c).catch(() => []);
      if (!users.length) {
        shortcut = c;
        break;
      }
    }
    bindings.push({ id: crypto.randomUUID(), shortcut, action, ...(mode ? { mode } : {}) });
  }
  return bindings;
}

/**
 * @param {import("./settings.js").Settings} settings
 * @param {(history) => Promise<void>} saveHistory
 * @returns {Promise<boolean>} whether anything ran
 */
export async function migrate(settings, saveHistory, { isMac }) {
  if (settings.data.migration) {
    return false;
  }
  const legacy = await browser.archiveThisLegacy.read();
  const { prefs, stringmap, folders } = legacy;
  const hasLegacy = Object.values(prefs).some(v => v != null) || stringmap.length > 0;
  if (!hasLegacy) {
    await settings.set({ bindings: await defaultBindings(), migration: { from: null, at: Date.now() } });
    log.debug("first run: default bindings");
    return true;
  }

  const rules = convertRules(prefs.filters, folders, (operator, header, value, folderName) =>
    t(NAME_KEYS[operator], [header, value, folderName])
  );
  const results = rules.definitions.length ? await browser.archiveThisLegacy.createFilters(rules.definitions) : [];
  const bindings = convertBindings(prefs.presets, prefs.keys, folders, {
    isMac,
    newId: () => crypto.randomUUID(),
    labelFor: (action, mode) => t(action == "picker" ? PICKER_NAMES[mode] : action),
  });
  const history = convertHistory(stringmap, folders);
  await saveHistory(history);

  const report = {
    filters: results.filter(r => r.status == "created").length,
    duplicates: results.filter(r => r.status == "duplicate").length,
    bindings: bindings.bindings.length,
    skipped: [
      ...rules.skipped,
      ...results
        .map((r, i) => ({ ...r, text: rules.definitions[i].name }))
        .filter(r => r.status == "error")
        .map(({ text, error }) => ({ text, reason: error })),
      ...bindings.skipped,
    ],
  };
  log.debug("migration report", report);
  await settings.set({
    bindings: bindings.bindings,
    debug: !!prefs.debug,
    migration: { from: "1.x", at: Date.now(), report, reportSeen: false },
  });
  return true;
}
