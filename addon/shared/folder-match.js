// Folder search for the picker: substring match over "Account/path", ordered by learned history, then folders of
// the current account, then alphabetically (unified folders first when going to a folder).

/**
 * @param {Array<{id, accountId, label, isUnified?}>} folders - label is the searchable "Account/path" text
 * @param {string} query
 * @param {object} options
 * @param {import("./history.js").FolderHistory} [options.history]
 * @param {string} [options.currentAccountId]
 * @param {boolean} [options.unifiedFirst]
 * @returns {Array<{folder, start, end}>} best match first; start and end delimit the matching part of the label
 */
export function matchFolders(folders, query, { history, currentAccountId, unifiedFirst = false } = {}) {
  const q = query.trim().toLowerCase();
  const items = [];
  for (const folder of folders) {
    const start = q ? folder.label.toLowerCase().indexOf(q) : 0;
    if (start >= 0) {
      items.push({ folder, start, end: start + q.length });
    }
  }
  // Without a query, the folder chosen last comes first.
  const ranked = (q ? history?.rank(q) : [history?.mostRecent()]) ?? [];
  const rankOf = id => {
    const i = ranked.indexOf(id);
    return i < 0 ? ranked.length : i;
  };
  const group = f => (unifiedFirst && f.isUnified ? 0 : f.accountId == currentAccountId ? 1 : 2);
  return items.sort(
    (a, b) =>
      rankOf(a.folder.id) - rankOf(b.folder.id) ||
      group(a.folder) - group(b.folder) ||
      a.folder.label.localeCompare(b.folder.label)
  );
}
