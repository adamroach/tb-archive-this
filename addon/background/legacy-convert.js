// Pure conversion of Archive This 1.x settings (see experiments/archiveThisLegacy) into 2.x data:
// rules → Thunderbird filter definitions, presets + keys → key bindings, stringmap → folder history.

import { fromLegacy } from "../shared/shortcut.js";
import { FolderHistory } from "../shared/history.js";

const OPERATORS = { 0: "is", 1: "contains", 2: "beginsWith" };

const ADDRESS_HEADERS = ["From", "To", "Cc", "To or Cc", "To/Cc/From/Bcc", "To/From"];

/**
 * 1.x compared "is" and "begins with" to the whole header ("Name <user@host>"). Thunderbird compares the name and the
 * address separately, so such a value must be reduced to the address. Returns null if the value names several people,
 * which no Thunderbird filter can match.
 */
function addressValue(value) {
  const [name, address, ...more] = value.split("<");
  if (more.length) {
    return null;
  }
  return address?.replace(/>.*/, "").trim() || name.trim();
}

/** Legacy rule header → filter conditions (one or two) and whether they are OR-ed. */
function conditionsFor(header, operator, value) {
  switch (header) {
    case "From":
      return { matchAll: true, conditions: [{ field: "from", operator, value }] };
    case "To":
      return { matchAll: true, conditions: [{ field: "to", operator, value }] };
    case "Cc":
      return { matchAll: true, conditions: [{ field: "cc", operator, value }] };
    case "Subject":
      return { matchAll: true, conditions: [{ field: "subject", operator, value }] };
    case "To or Cc":
      return { matchAll: true, conditions: [{ field: "toOrCc", operator, value }] };
    case "To/Cc/From/Bcc":
      return { matchAll: true, conditions: [{ field: "allAddresses", operator, value }] };
    case "To/From":
      return {
        matchAll: false,
        conditions: [
          { field: "to", operator, value },
          { field: "from", operator, value },
        ],
      };
    default:
      // Message-ID and any raw header: a custom-header condition.
      return { matchAll: true, conditions: [{ field: header, operator, value }] };
  }
}

/**
 * @param {string|null} filtersPref - "header|comparator|value|folderUri" joined by "||"
 * @param {object} folders - legacy URI → {id, accountId, path, name} | null
 * @param {(operator, header, value, folderName) => string} nameFor - localized filter name
 * @returns {{definitions: object[], skipped: Array<{text, reason}>}}
 */
export function convertRules(filtersPref, folders, nameFor) {
  const definitions = [];
  const skipped = [];
  for (const text of (filtersPref ?? "").split("||")) {
    if (!text) {
      continue;
    }
    const [header, comparator, rawValue, uri] = text.split("|");
    const operator = OPERATORS[comparator];
    const value = operator != "contains" && ADDRESS_HEADERS.includes(header) ? addressValue(rawValue ?? "") : rawValue;
    const folder = folders[uri];
    if (!header || !value || !operator) {
      skipped.push({ text, reason: "invalid" });
      continue;
    }
    if (!folder) {
      skipped.push({ text: `${header}: ${rawValue} → ${uri}`, reason: "invalidFolder" });
      continue;
    }
    definitions.push({
      name: nameFor(operator, header, value, folder.name),
      folderId: folder.id,
      ...conditionsFor(header, operator, value),
    });
  }
  return { definitions, skipped };
}

const SPECIAL = { Inbox: "inbox", Trash: "trash", Sent: "sent", Drafts: "drafts", Templates: "templates" };
const PICKER_MODES = { 10: "move", 11: "copy", 12: "go" };

/**
 * @param {string|null} presetsPref - 9 folder URIs / "special:Name" joined by "|"
 * @param {string|null} keysPref - 13 "modifiers|key" pairs joined by "|"
 * @returns {{bindings: object[], skipped: Array<{text, reason}>}}
 */
export function convertBindings(presetsPref, keysPref, folders, { isMac = false, newId } = {}) {
  const presets = (presetsPref ?? "").split("|");
  const keys = (keysPref ?? "").split("|");
  const shortcutFor = i => fromLegacy(keys[i * 2], keys[i * 2 + 1], { isMac });
  const bindings = [];
  const skipped = [];
  let n = 0;
  const id = () => (newId ? newId() : `legacy-${n++}`);

  const runFilters = shortcutFor(0);
  if (runFilters) {
    bindings.push({ id: id(), shortcut: runFilters, action: "runFilters" });
  }
  for (let i = 1; i <= 9; i++) {
    const preset = presets[i - 1];
    if (!preset) {
      continue;
    }
    const shortcut = shortcutFor(i);
    if (preset.startsWith("special:")) {
      const special = SPECIAL[preset.slice(8)];
      if (special) {
        bindings.push({ id: id(), shortcut, action: "moveTo", target: { special } });
      } else {
        skipped.push({ text: preset, reason: "invalid" });
      }
      continue;
    }
    const folder = folders[preset];
    if (!folder) {
      skipped.push({ text: preset, reason: "invalidFolder" });
      continue;
    }
    bindings.push({
      id: id(),
      shortcut,
      action: "moveTo",
      target: { folder: { id: folder.id, accountId: folder.accountId, path: folder.path } },
    });
  }
  for (const [i, mode] of Object.entries(PICKER_MODES)) {
    const shortcut = shortcutFor(Number(i));
    if (shortcut) {
      bindings.push({ id: id(), shortcut, action: "picker", mode });
    }
  }
  return { bindings, skipped };
}

export function convertHistory(stringmap, folders) {
  return FolderHistory.fromLegacy(stringmap ?? [], folders);
}
