// Chrome-context script: recreates the settings Archive This 1.x left in a profile, for migration tests.
// arguments[0] = { prefs: {filters: "...", presets: "...", keys: "...", debug: true},
//                  stringmap: [{fragment, fraglen, folder, priority, timestamp}] }
// Legacy formats:
//   filters  "header|comparator(0 is,1 contains,2 begins with)|value|folderURI" joined by "||"
//   presets  9 folder URIs (or "special:Inbox|Trash|Sent|Drafts|Templates") joined by "|"
//   keys     13 "modifiers|key" pairs joined by "|" (0 run filters, 1-9 presets, 10 move, 11 copy, 12 go);
//            modifiers are XUL ("control alt"), key is a character or a VK_ keycode
const spec = arguments[0] || {};
for (const [name, value] of Object.entries(spec.prefs ?? {})) {
  const full = "archive-this." + name;
  if (typeof value == "boolean") Services.prefs.setBoolPref(full, value);
  else Services.prefs.setStringPref(full, value);
}
if (spec.stringmap) {
  const { Sqlite } = ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append("archive_this.sqlite");
  const db = await Sqlite.openConnection({ path: file.path });
  await db.execute("CREATE TABLE IF NOT EXISTS stringmap (fragment TEXT, fraglen INTEGER, folder TEXT, priority INTEGER, timestamp INTEGER)");
  await db.execute("DELETE FROM stringmap");
  for (const r of spec.stringmap) {
    await db.execute("INSERT INTO stringmap VALUES (:fragment, :fraglen, :folder, :priority, :timestamp)", r);
  }
  await db.close();
}
return { prefs: Services.prefs.getChildList("archive-this.") };
