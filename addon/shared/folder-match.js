// Folder search for the picker: substring match over "Account/path", ordered by learned history, then folders of
// the current account, then alphabetically (unified folders first when going to a folder).

/**
 * @param {Array<{id, accountId, label, isUnified?}>} folders - label is the searchable "Account/path" text
 * @param {string} query
 * @param {object} options
 * @param {import("./history.js").FolderHistory} [options.history]
 * @param {string} [options.currentAccountId]
 * @param {boolean} [options.unifiedFirst]
 * @returns {{items: Array<{folder, start, end}>, candidate: object|null}}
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
  const ranked = history ? history.rank(q) : [];
  const rankOf = id => {
    const i = ranked.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  const group = f => (unifiedFirst && f.isUnified ? 0 : f.accountId == currentAccountId ? 1 : 2);
  items.sort(
    (a, b) =>
      rankOf(a.folder.id) - rankOf(b.folder.id) ||
      group(a.folder) - group(b.folder) ||
      a.folder.label.localeCompare(b.folder.label)
  );
  let candidate = items[0]?.folder ?? null;
  if (!q && history) {
    const recent = history.mostRecent();
    candidate = items.find(i => i.folder.id == recent)?.folder ?? candidate;
  }
  return { items, candidate };
}
