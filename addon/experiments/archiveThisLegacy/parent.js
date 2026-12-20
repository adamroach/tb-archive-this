/* Experiment: archiveThisLegacy. Reads the settings Archive This 1.x left behind: the prefs "archive-this.*" and
 * <profile>/archive_this.sqlite. Never changes or deletes them. */

"use strict";

// All Experiments of an add-on share one global, so everything but the API class stays inside this function.
var archiveThisLegacy = (() => {
  const { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const { ExtensionError } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs").ExtensionUtils;

  const PREF_NAMES = ["filters", "presets", "keys", "debug"];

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
      const rows = await db.execute("SELECT fragment, folder, priority, timestamp FROM stringmap");
      return rows.map(r => ({
        fragment: String(r.getResultByName("fragment") ?? ""),
        folder: String(r.getResultByName("folder") ?? ""),
        priority: Number(r.getResultByName("priority") ?? 0),
        timestamp: Number(r.getResultByName("timestamp") ?? 0),
      }));
    } finally {
      await db.close();
    }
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
        },
      };
    }
  };
})();
