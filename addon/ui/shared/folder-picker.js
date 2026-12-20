// Folder chooser used by the picker popup and the options page: a search field over a quick list (substring
// match, learned ranking) and a "Browse…" tree of all folders. Typing switches back to the quick list.

import { matchFolders } from "../../shared/folder-match.js";
import { FolderHistory } from "../../shared/history.js";
import { t } from "./i18n.js";

const MAX_ITEMS = 300;
const PAGE = 10;
let uid = 0;

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in e && !k.includes("-")) {
      e[k] = v;
    } else {
      e.setAttribute(k, v);
    }
  }
  e.append(...children.filter(c => c != null));
  return e;
}

export class FolderPicker {
  /**
   * @param {HTMLElement} container
   * @param {object} options
   * @param {object[]} options.folders - [{id, accountId, label, isUnified?}]
   * @param {object[]} options.tree - [{id, name, account?, children}]
   * @param {object} [options.history] - FolderHistory JSON
   * @param {string} [options.currentAccountId]
   * @param {boolean} [options.unifiedFirst]
   * @param {(folderId, query) => void} options.onChoose
   * @param {() => void} [options.onCancel]
   * @param {(folder|null) => void} [options.onActiveChange]
   */
  constructor(container, options) {
    this.options = options;
    this.history = new FolderHistory(options.history ?? {});
    this.byId = new Map(options.folders.map(f => [f.id, f]));
    this.prefix = `fp${uid++}`;
    this.view = "list";
    this.active = null; // folder id

    this.input = el("input", {
      type: "search",
      className: "fp-search",
      role: "combobox",
      autocomplete: "off",
      spellcheck: false,
      "aria-expanded": "true",
      "aria-autocomplete": "list",
    });
    this.browse = el("button", { type: "button", className: "fp-browse", textContent: t("browseFolders") });
    this.list = el("ul", { className: "fp-list", role: "listbox", id: `${this.prefix}-list`, tabIndex: -1 });
    this.treeEl = el("ul", { className: "fp-tree", role: "tree", id: `${this.prefix}-tree`, tabIndex: -1 });
    this.treeEl.hidden = true;
    this.input.setAttribute("aria-controls", this.list.id);
    container.classList.add("folder-picker");
    container.append(el("div", { className: "fp-bar" }, this.input, this.browse), this.list, this.treeEl);

    this.input.addEventListener("input", () => this.showList());
    this.input.addEventListener("keydown", e => this.onKey(e));
    this.treeEl.addEventListener("keydown", e => this.onKey(e));
    this.list.addEventListener("keydown", e => this.onKey(e));
    this.browse.addEventListener("click", () => (this.view == "tree" ? this.showList() : this.showTree()));
    for (const box of [this.list, this.treeEl]) {
      box.addEventListener("click", e => this.onClick(e, false));
      box.addEventListener("dblclick", e => this.onClick(e, true));
    }
    this.showList();
  }

  focus() {
    this.input.focus();
  }

  get query() {
    return this.input.value.trim();
  }

  get activeFolder() {
    return this.byId.get(this.active) ?? null;
  }

  choose() {
    if (this.active && this.byId.has(this.active)) {
      this.options.onChoose(this.active, this.query);
    }
  }

  setActive(id, { scroll = true } = {}) {
    this.active = id;
    const box = this.view == "list" ? this.list : this.treeEl;
    let activeEl = null;
    for (const item of box.querySelectorAll("[data-id]")) {
      const on = item.dataset.id == id;
      item.classList.toggle("active", on);
      item.setAttribute("aria-selected", on ? "true" : "false");
      if (on) {
        activeEl = item;
      }
    }
    const owner = this.view == "list" ? this.input : this.treeEl;
    if (activeEl) {
      owner.setAttribute("aria-activedescendant", activeEl.id);
      if (scroll) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    } else {
      owner.removeAttribute("aria-activedescendant");
    }
    this.options.onActiveChange?.(this.activeFolder);
  }

  // --- Quick list ----------------------------------------------------------------------------------------------

  showList() {
    this.view = "list";
    this.list.hidden = false;
    this.treeEl.hidden = true;
    this.browse.setAttribute("aria-pressed", "false");
    const items = matchFolders(this.options.folders, this.query, {
      history: this.history,
      currentAccountId: this.options.currentAccountId,
      unifiedFirst: this.options.unifiedFirst,
    });
    this.list.replaceChildren(
      ...items.slice(0, MAX_ITEMS).map(({ folder, start, end }, i) => {
        const label = folder.label;
        return el(
          "li",
          { role: "option", id: `${this.prefix}-o${i}`, "data-id": folder.id },
          label.slice(0, start),
          end > start ? el("mark", { textContent: label.slice(start, end) }) : null,
          label.slice(end)
        );
      })
    );
    this.setActive(items[0]?.folder.id ?? null);
  }

  // --- Tree ----------------------------------------------------------------------------------------------------

  showTree() {
    this.view = "tree";
    this.list.hidden = true;
    this.treeEl.hidden = false;
    this.browse.setAttribute("aria-pressed", "true");
    if (!this.treeEl.childElementCount) {
      let n = 0;
      const render = (node, level) => {
        const choosable = !node.account && this.byId.has(node.id);
        const li = el("li", {
          role: "treeitem",
          id: `${this.prefix}-t${n++}`,
          "aria-level": String(level),
        });
        if (choosable) {
          li.dataset.id = node.id;
        } else {
          li.dataset.node = node.id;
        }
        const row = el("span", { className: "fp-row", textContent: node.name });
        li.append(row);
        if (node.children?.length) {
          li.setAttribute("aria-expanded", node.account ? "true" : "false");
          li.append(el("ul", { role: "group" }, ...node.children.map(c => render(c, level + 1))));
        }
        return li;
      };
      this.treeEl.append(...this.options.tree.map(a => render(a, 1)));
    }
    // Reveal the current choice.
    const item = this.active && this.treeEl.querySelector(`[data-id="${CSS.escape(this.active)}"]`);
    for (let p = item?.parentElement?.closest("[role=treeitem]"); p; p = p.parentElement.closest("[role=treeitem]")) {
      p.setAttribute("aria-expanded", "true");
    }
    const initial = item ?? this.visibleItems().find(i => i.dataset.id);
    this.setActive(initial?.dataset.id ?? null);
    this.treeEl.focus();
  }

  visibleItems() {
    return [...this.treeEl.querySelectorAll("[role=treeitem]")].filter(
      i => !i.parentElement.closest("[role=treeitem][aria-expanded=false]")
    );
  }

  // --- Events --------------------------------------------------------------------------------------------------

  onClick(e, choose) {
    const li = e.target.closest("li");
    if (!li) {
      return;
    }
    if (li.hasAttribute("aria-expanded") && (!li.dataset.id || e.offsetX < 16)) {
      li.setAttribute("aria-expanded", li.getAttribute("aria-expanded") == "true" ? "false" : "true");
    }
    if (li.dataset.id) {
      this.setActive(li.dataset.id, { scroll: false });
      if (choose) {
        this.choose();
      }
    }
  }

  onKey(e) {
    if (e.key == "Escape") {
      e.preventDefault();
      this.options.onCancel?.();
      return;
    }
    if (e.key == "Enter") {
      e.preventDefault();
      this.choose();
      return;
    }
    if (this.view == "tree" && e.target == this.input && e.key.length == 1) {
      return; // typing → "input" → back to the list
    }
    const items = this.view == "list" ? [...this.list.children] : this.visibleItems();
    const index = items.findIndex(i => i.dataset.id == this.active);
    const current = items[index];
    let target = null;
    switch (e.key) {
      case "ArrowDown":
        target = items.slice(index + 1).find(i => i.dataset.id);
        break;
      case "ArrowUp":
        target = items.slice(0, Math.max(index, 0)).reverse().find(i => i.dataset.id);
        break;
      case "PageDown":
        target = items.slice(Math.min(index + PAGE, items.length - 1)).find(i => i.dataset.id) ?? items.at(-1);
        break;
      case "PageUp":
        target = items.slice(Math.max(index - PAGE, 0)).find(i => i.dataset.id);
        break;
      case "ArrowRight":
        if (this.view == "tree" && current?.getAttribute("aria-expanded") == "false") {
          current.setAttribute("aria-expanded", "true");
          e.preventDefault();
        }
        return;
      case "ArrowLeft":
        if (this.view == "tree" && current) {
          if (current.getAttribute("aria-expanded") == "true") {
            current.setAttribute("aria-expanded", "false");
          } else {
            target = current.parentElement.closest("[role=treeitem][data-id]");
          }
          e.preventDefault();
        }
        if (!target) {
          return;
        }
        break;
      default:
        return;
    }
    e.preventDefault();
    if (target?.dataset.id) {
      this.setActive(target.dataset.id);
    }
  }
}
