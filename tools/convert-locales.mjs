#!/usr/bin/env node
// Regenerates addon/_locales/*/messages.json from the legacy add-on's human-translated locales
// (only those that were wired up in its chrome.manifest) plus tools/l10n-additions.json (new strings).
//
// usage: node tools/convert-locales.mjs [path/to/legacy/archive-this@roach.at]

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const legacy = process.argv[2] ?? join(root, "..", "tb-archive-this", "archive-this@roach.at");

// legacy chrome locale dir → WebExtension _locales dir
export const LOCALES = {
  "en-US": "en_US", de: "de", fr: "fr", ja: "ja", nl: "nl", pl: "pl", ru: "ru",
  "es-ES": "es_ES", "sv-SE": "sv_SE", "zh-TW": "zh_TW",
};

const SOURCE_LOCALE = "en_US";
const UNREVIEWED = "this field has been machine translated and not yet checked by a human native speaker.";

// legacy string id → [new message name, description for translators]
const MAP = {
  "context_menu_name": ["menuRoot", "Context menu submenu label (the add-on name)"],
  "context_run_filters.label": ["runFilters", "Action: run the account's manual message filters on the selected messages"],
  "context_create_filter_from_message.label": ["createFilterFromMessage", "Menu item: open the filter editor prefilled from the selected message"],
  "context_move_to_folder.label": ["moveToFolderMenu", "Menu item: open the folder picker to move messages"],
  "context_copy_to_folder.label": ["copyToFolderMenu", "Menu item: open the folder picker to copy messages"],
  "context_go_to_folder.label": ["goToFolderMenu", "Menu item: open the folder picker to display a folder"],
  "context_open_preferences.label": ["openPreferences", "Menu item: open the options page"],
  "move_copy_subject": ["pickerSubject", "Folder picker: label for the selected message's subject"],
  "move_copy_from": ["pickerFrom", "Folder picker: label for the selected message's sender"],
  "move_copy_to": ["pickerTo", "Folder picker: label for the selected message's recipients"],
  "move_copy_account": ["pickerAccount", "Folder picker: label for the selected message's account"],
  "prefs_title": ["optionsTitle", "Options page title"],
  "prefs_filters": ["filtersHeading", "Options page section heading"],
  "prefs_keys": ["keysHeading", "Options page section heading (key bindings)"],
  "prefs_add": ["add", "Button: add a key binding"],
  "prefs_remove": ["remove", "Button: remove a key binding"],
  "prefs_move_message": ["actionMoveMessage", "Binding action: open the folder picker to move messages"],
  "prefs_copy_message": ["actionCopyMessage", "Binding action: open the folder picker to copy messages"],
  "prefs_go_to_folder": ["actionGoToFolder", "Binding action: open the folder picker to display a folder"],
  "filter_move_to_folder": ["actionMoveToFolder", "Binding action: move messages to a fixed folder"],
  "prefs_enable_debug_logging": ["enableDebugLogging", "Checkbox"],
  "prefs_file_bug_report": ["fileBugReport", "Button"],
  "prefs_bug_report_desc": ["fileBugReportDesc", "Tooltip of the bug report button"],
  "prefs_credits": ["credits", "Button: show translator credits"],
  "ok": ["ok", "Button"],
  "cancel": ["cancel", "Button"],
  "prettyNameString": ["prettyFolderName", "$1 = folder path, $2 = account name"],
  "moveToFolderString": ["moveToNamed", "Menu item; $1 = folder name"],
  "moveTitleString": ["moveTitle", "Folder picker window title"],
  "moveToString": ["moveTo", "Folder picker button"],
  "copyTitleString": ["copyTitle", "Folder picker window title"],
  "copyToString": ["copyTo", "Folder picker button"],
  "goToTitleString": ["goToTitle", "Folder picker window title"],
  "goToString": ["goTo", "Folder picker button"],
  "severalString": ["several", "Folder picker: shown instead of a value when several messages are selected"],
  "invalidFolderString": ["invalidFolder", "Shown for a folder that no longer exists"],
  "ruleString0": ["filterNameIs", "Name of an imported filter; $1 = header, $2 = value, $3 = folder"],
  "ruleString1": ["filterNameContains", "Name of an imported filter; $1 = header, $2 = value, $3 = folder"],
  "ruleString2": ["filterNameBeginsWith", "Name of an imported filter; $1 = header, $2 = value, $3 = folder"],
  "conflictString": ["conflict", "Shown next to a shortcut that is already used; $1 = what uses it"],
  "bugInstructionsString": ["bugInstructions", "Bug report e-mail body"],
  "bugConfigurationString": ["bugConfiguration", "Bug report e-mail body"],
  "bugEnvironmentString": ["bugEnvironment", "Bug report e-mail body"],
};

const decodeXml = s => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function parseDtd(text) {
  const out = {};
  for (const m of text.matchAll(/<!ENTITY\s+([\w.-]+)\s+(["'])([\s\S]*?)\2\s*>/g)) out[m[1]] = decodeXml(m[3]);
  return out;
}

export function parseProperties(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([^#!\s][^=:]*?)\s*[=:]\s?(.*)$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2]
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\(.)/g, "$1");
  }
  return out;
}

// %1$S / %S → $1 (WebExtension positional substitution); escape literal '$'.
export function toWebExtMessage(s) {
  let n = 0;
  return s.replace(/%(?:(\d+)\$)?S|\$/g, (m, i) => (m === "$" ? "$$" : "$" + (i ?? ++n)));
}

function convert() {
  const additions = JSON.parse(readFileSync(join(root, "tools", "l10n-additions.json"), "utf8"));
  for (const [chromeLocale, dir] of Object.entries(LOCALES)) {
    const src = join(legacy, "chrome", "locale", chromeLocale);
    if (!existsSync(src)) throw new Error(`missing legacy locale ${src}`);
    const strings = {};
    for (const f of ["common.dtd", "context.dtd", "filter.dtd", "move-copy.dtd", "prefs.dtd"])
      Object.assign(strings, parseDtd(readFileSync(join(src, f), "utf8")));
    Object.assign(strings, parseProperties(readFileSync(join(src, "archive-this.properties"), "utf8")));

    const messages = {};
    for (const [legacyId, [name, description]] of Object.entries(MAP)) {
      if (!(legacyId in strings)) throw new Error(`${chromeLocale}: missing ${legacyId}`);
      messages[name] = { message: toWebExtMessage(strings[legacyId]), description };
    }
    // Keep the first sentence. The second asks users not to change or remove anything; they may do both.
    messages.bugEnvironment.message = messages.bugEnvironment.message.replace(/(?<=[.。]).*/s, "");
    for (const [name, entry] of Object.entries(additions)) {
      const text = entry.messages[dir];
      if (text === undefined) throw new Error(`l10n-additions: ${name} has no ${dir} translation`);
      messages[name] = { message: text, description: entry.description };
      if (dir != SOURCE_LOCALE) {
        // Ignored by Thunderbird (it reads only "message" and "placeholders"); flags it for translators.
        messages[name].comment = UNREVIEWED;
      }
    }
    const outDir = join(root, "addon", "_locales", dir);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "messages.json"), JSON.stringify(messages, null, 2) + "\n");
    console.log(`${dir}: ${Object.keys(messages).length} messages`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) convert();
