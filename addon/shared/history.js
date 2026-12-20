// Learned folder ranking for the folder picker (port of Archive This 1.x "stringmap").
//
// For each typed fragment the history keeps up to MAX_PER_FRAGMENT folders, best first. Choosing a folder for a
// fragment: an unseen fragment gets that folder first; the current 2nd place is swapped to 1st; the current 1st
// keeps its place; anything else is promoted (or inserted) to 2nd. Ranking a query lists the folders recorded for
// every fragment that starts with the query (case-insensitive), shorter fragments first, then by place.
// Unlike 1.x, the store is bounded (MAX_FRAGMENTS, least recently used dropped) and uses folder ids.

export const MAX_PER_FRAGMENT = 5;
export const MAX_FRAGMENTS = 1000;

/** Whether a folder id is the given folder's or one of its subfolders'. Ids look like "account1://Parent/Child". */
export function isInFolder(id, parentId) {
  return id == parentId || id.startsWith(`${parentId}/`);
}

export class FolderHistory {
  /** @param {object} data {fragment: [{folder, time}]} as stored */
  constructor(data = {}) {
    this.map = new Map(Object.entries(data));
  }

  toJSON() {
    return Object.fromEntries(this.map);
  }

  /** Folder ids ranked for a query; empty query → []. */
  rank(query) {
    const q = query.toLowerCase();
    if (!q) {
      return [];
    }
    const matches = [...this.map.entries()]
      .filter(([fragment]) => fragment.startsWith(q))
      .sort(([a], [b]) => a.length - b.length);
    const result = [];
    for (const [, entries] of matches) {
      for (const { folder } of entries) {
        if (!result.includes(folder)) {
          result.push(folder);
        }
      }
    }
    return result;
  }

  /** The folder chosen most recently for any fragment, or null. */
  mostRecent() {
    let best = null;
    for (const entries of this.map.values()) {
      for (const e of entries) {
        if (!best || e.time > best.time) {
          best = e;
        }
      }
    }
    return best?.folder ?? null;
  }

  record(fragment, folder, now = Date.now()) {
    const f = fragment.toLowerCase();
    if (!f) {
      return;
    }
    const entries = [...(this.map.get(f) ?? [])];
    const index = entries.findIndex(e => e.folder == folder);
    if (index == 0) {
      entries[0] = { folder, time: now };
    } else if (index == 1 || (index < 0 && entries.length == 0)) {
      entries.splice(index < 0 ? 0 : 1, index < 0 ? 0 : 1);
      entries.unshift({ folder, time: now });
    } else {
      if (index > 1) {
        entries.splice(index, 1);
      }
      entries.splice(1, 0, { folder, time: now });
    }
    entries.length = Math.min(entries.length, MAX_PER_FRAGMENT);
    this.map.delete(f);
    this.map.set(f, entries); // re-insert: Map order doubles as recency for pruning
    while (this.map.size > MAX_FRAGMENTS) {
      this.map.delete(this.map.keys().next().value);
    }
  }

  /** A folder has a new id, and so have its subfolders. */
  replaceFolder(oldId, newId) {
    for (const [fragment, entries] of this.map) {
      this.map.set(
        fragment,
        entries.map(e => (isInFolder(e.folder, oldId) ? { ...e, folder: newId + e.folder.slice(oldId.length) } : e))
      );
    }
  }

  /** Forgets a folder and its subfolders. */
  removeFolder(id) {
    for (const [fragment, entries] of this.map) {
      const kept = entries.filter(e => !isInFolder(e.folder, id));
      if (kept.length) {
        this.map.set(fragment, kept);
      } else {
        this.map.delete(fragment);
      }
    }
  }

  /**
   * From 1.x stringmap rows ({fragment, folder: legacyUri, priority, timestamp}) and a legacy-URI → folder map.
   * Rows whose folder no longer exists are dropped.
   */
  static fromLegacy(rows, folders) {
    const grouped = new Map();
    for (const row of [...rows].sort((a, b) => a.timestamp - b.timestamp)) {
      const folder = folders[row.folder];
      if (!folder || !row.fragment) {
        continue;
      }
      const f = row.fragment.toLowerCase();
      if (!grouped.has(f)) {
        grouped.set(f, []);
      }
      grouped.get(f).push({ folder: folder.id, time: row.timestamp, priority: row.priority });
    }
    const data = {};
    for (const [f, entries] of grouped) {
      const seen = new Set();
      data[f] = entries
        .sort((a, b) => a.priority - b.priority)
        .filter(e => !seen.has(e.folder) && seen.add(e.folder))
        .slice(0, MAX_PER_FRAGMENT)
        .map(({ folder, time }) => ({ folder, time }));
    }
    return new FolderHistory(data);
  }
}
