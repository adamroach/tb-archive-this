/* Experiment: archiveThisLegacy (Archive This specific; not proposed upstream).
 * Reads the settings Archive This 1.x left behind (prefs "archive-this.*" and <profile>/archive_this.sqlite) and
 * writes migrated rules as Thunderbird message filters. Legacy data is never modified or deleted. */

"use strict";

// Experiment parent scripts share one global: keep everything but the API class in this closure.
var archiveThisLegacy = (() => {

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
var { getFolder } = ChromeUtils.importESModule("resource:///modules/ExtensionAccounts.sys.mjs");
var { ExtensionError } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs").ExtensionUtils;

const PREF_NAMES = ["filters", "presets", "keys", "debug"];
const Attrib = Ci.nsMsgSearchAttrib;
const FIELD_ATTRIBS = {
  from: Attrib.Sender,
  to: Attrib.To,
  cc: Attrib.CC,
  toorcc: Attrib.ToOrCC,
  alladdresses: Attrib.AllAddresses,
  subject: Attrib.Subject,
};
const OPERATORS = { contains: Ci.nsMsgSearchOp.Contains, is: Ci.nsMsgSearchOp.Is, beginsWith: Ci.nsMsgSearchOp.BeginsWith };

function readPref(name) {
  const full = "archive-this." + name;
  if (!Services.prefs.prefHasUserValue(full)) {
    return null;
  }
  switch (Services.prefs.getPrefType(full)) {
    case Services.prefs.PREF_BOOL:
      return Services.prefs.getBoolPref(full);
    case Services.prefs.PREF_INT:
      return Services.prefs.getIntPref(full);
    default:
      return Services.prefs.getStringPref(full);
  }
}

async function readStringmap() {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append("archive_this.sqlite");
  if (!file.exists()) {
    return [];
  }
  const { Sqlite } = ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
  const db = await Sqlite.openConnection({ path: file.path, readOnly: true });
  try {
    const rows = await db.execute("SELECT fragment, fraglen, folder, priority, timestamp FROM stringmap");
    return rows.map(r => ({
      fragment: String(r.getResultByName("fragment") ?? ""),
      fraglen: Number(r.getResultByName("fraglen") ?? 0),
      folder: String(r.getResultByName("folder") ?? ""),
      priority: Number(r.getResultByName("priority") ?? 0),
      timestamp: Number(r.getResultByName("timestamp") ?? 0),
    }));
  } finally {
    await db.close();
  }
}

function customHeaderAttrib(header) {
  const headers = Services.prefs
    .getCharPref("mailnews.customHeaders", "")
    .split(":")
    .map(h => h.trim())
    .filter(Boolean);
  let index = headers.findIndex(h => h.toLowerCase() == header.toLowerCase());
  if (index < 0) {
    headers.push(header);
    Services.prefs.setCharPref("mailnews.customHeaders", headers.join(": "));
    index = headers.length - 1;
  }
  return Attrib.OtherHeader + 1 + index;
}

/** Stable comparison key for "same filter": terms + destination. */
function signature(filter) {
  const terms = filter.searchTerms.map(t => t.termAsString.toLowerCase()).join(";");
  const targets = filter.sortedActionList
    .filter(a => a.type == Ci.nsMsgFilterAction.MoveToFolder)
    .map(a => a.targetFolderUri)
    .join(",");
  return `${terms}|${targets}`;
}

return class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const { extension } = context;
    const describeFolder = uri => {
      if (!uri || uri.startsWith("special:")) {
        return undefined;
      }
      const folder = MailServices.folderLookup.getFolderForURL(uri);
      if (!folder || !folder.parent) {
        return null; // gone (deleted, renamed, account removed)
      }
      const { id, accountId, path, name } = extension.folderManager.convert(folder);
      return { id, accountId, path, name };
    };

    return {
      archiveThisLegacy: {
        async read() {
          try {
            const prefs = Object.fromEntries(PREF_NAMES.map(n => [n, readPref(n)]));
            const stringmap = await readStringmap();
            const uris = new Set(stringmap.map(r => r.folder));
            for (const rule of (prefs.filters ?? "").split("||")) {
              uris.add(rule.split("|")[3]);
            }
            for (const preset of (prefs.presets ?? "").split("|")) {
              uris.add(preset);
            }
            const folders = {};
            for (const uri of uris) {
              const info = describeFolder(uri);
              if (info !== undefined) {
                folders[uri] = info;
              }
            }
            return { prefs, stringmap, folders };
          } catch (e) {
            console.error(e);
            throw new ExtensionError(`archiveThisLegacy.read: ${e.message ?? e}`);
          }
        },

        async createFilters(definitions) {
          const results = [];
          const touched = new Set();
          for (const def of definitions) {
            try {
              const target = getFolder(def.folderId).folder;
              const list = target.server.getFilterList(null);
              const filter = list.createFilter(def.name);
              filter.enabled = true;
              filter.filterType = Ci.nsMsgFilterType.Manual;
              for (const c of def.conditions) {
                const term = filter.createTerm();
                const field = c.field.toLowerCase().replace(/[\s_-]/g, "");
                if (field in FIELD_ATTRIBS) {
                  term.attrib = FIELD_ATTRIBS[field];
                } else {
                  term.attrib = customHeaderAttrib(c.field);
                  term.arbitraryHeader = c.field;
                }
                term.op = OPERATORS[c.operator];
                const value = term.value;
                value.attrib = term.attrib;
                value.str = c.value;
                term.value = value;
                term.booleanAnd = def.matchAll;
                filter.appendTerm(term);
              }
              const action = filter.createAction();
              action.type = Ci.nsMsgFilterAction.MoveToFolder;
              action.targetFolderUri = target.URI;
              filter.appendAction(action);

              const sig = signature(filter);
              let duplicate = false;
              for (let i = 0; i < list.filterCount && !duplicate; i++) {
                duplicate = signature(list.getFilterAt(i)) == sig;
              }
              if (duplicate) {
                results.push({ status: "duplicate" });
                continue;
              }
              list.insertFilterAt(list.filterCount, filter);
              touched.add(list);
              results.push({ status: "created" });
            } catch (e) {
              console.error(e);
              results.push({ status: "error", error: String(e.message ?? e) });
            }
          }
          for (const list of touched) {
            list.saveToDefaultFile();
          }
          return results;
        },
      },
    };
  }
};
})();
