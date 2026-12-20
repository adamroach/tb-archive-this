// Cached folder list with picker labels, a tree for the "Browse…" view, and per-account special folders.
// Invalidated by folder and account events (see main.js).

export const SPECIALS = ["inbox", "trash", "sent", "drafts", "templates"];

export class FolderIndex {
  #cache = null;

  invalidate() {
    this.#cache = null;
  }

  async #build() {
    const accounts = await browser.accounts.list(true);
    const fileable = new Set((await browser.folders.query({ canAddMessages: true })).map(f => f.id));
    const flat = [];
    const tree = [];
    const specials = new Map();
    const visit = (account, folder, names) => {
      const label = [account.name, ...names].join("/");
      const entry = {
        id: folder.id,
        accountId: account.id,
        path: folder.path,
        name: folder.name,
        label,
        specialUse: folder.specialUse ?? [],
        canAddMessages: fileable.has(folder.id),
      };
      flat.push(entry);
      for (const use of entry.specialUse) {
        if (!specials.has(`${account.id}:${use}`)) {
          specials.set(`${account.id}:${use}`, folder.id);
        }
      }
      return {
        id: folder.id,
        name: folder.name,
        children: (folder.subFolders ?? []).map(sub => visit(account, sub, [...names, sub.name])),
      };
    };
    for (const account of accounts) {
      const root = account.rootFolder;
      tree.push({
        id: root.id,
        name: account.name,
        account: true,
        children: (root.subFolders ?? []).map(sub => visit(account, sub, [sub.name])),
      });
    }
    let unified = [];
    try {
      unified = (await browser.folders.query({ isUnified: true })).map(f => ({
        id: f.id,
        accountId: null,
        path: f.path,
        name: f.name,
        label: f.name,
        isUnified: true,
        specialUse: f.specialUse ?? [],
      }));
    } catch {
      // Unified folders not available.
    }
    return { accounts: accounts.map(a => ({ id: a.id, name: a.name, type: a.type })), flat, tree, specials, unified };
  }

  async #get() {
    this.#cache ??= this.#build();
    try {
      return await this.#cache;
    } catch (e) {
      this.#cache = null;
      throw e;
    }
  }

  async accounts() {
    return (await this.#get()).accounts;
  }

  /** Folders that can receive messages (moveTo/copy targets). Leaves out search folders, for example. */
  async list() {
    return (await this.#get()).flat.filter(f => f.canAddMessages);
  }

  /** Folders for "Go to": unified folders too. */
  async listForGo() {
    const c = await this.#get();
    return [...c.unified, ...c.flat];
  }

  async tree() {
    return (await this.#get()).tree;
  }

  async byId(id) {
    const c = await this.#get();
    return c.flat.find(f => f.id == id) ?? c.unified.find(f => f.id == id) ?? null;
  }

  /** Folder id of the account's special folder, or null. */
  async special(accountId, use) {
    return (await this.#get()).specials.get(`${accountId}:${use}`) ?? null;
  }

  /** Localized display name of a kind of special folder ("Papierkorb"), taken from a folder of that kind. */
  async specialName(use) {
    const f = (await this.#get()).flat.find(f => f.specialUse.includes(use));
    return f?.name ?? use[0].toUpperCase() + use.slice(1);
  }

  /**
   * Resolves a stored folder reference: by id if it still exists, else by (accountId, path).
   * Returns the folder entry or null.
   */
  async resolve(ref) {
    if (!ref) {
      return null;
    }
    const { flat } = await this.#get();
    return (
      flat.find(f => f.id == ref.id) ??
      flat.find(f => f.accountId == ref.accountId && f.path == ref.path) ??
      null
    );
  }
}
