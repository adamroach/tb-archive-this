// Options sheet: migration banner, key bindings (record or pick modifiers + key; action; target folder),
// per-account Message Filters buttons, debug logging, bug report, credits.
// Settings are written to storage.local; the background applies them (storage.onChanged).

import { localize, t } from "../shared/i18n.js";
import { FolderPicker } from "../shared/folder-picker.js";
import { FolderIndex, SPECIALS } from "../../background/folders.js";
import { KEYS, parse, format, canonical, display as displayShortcut, fromKeyboardEvent, metaName } from "../../shared/shortcut.js";
import { sendBugReport } from "./bug-report.js";

const folders = new FolderIndex();
let isMac = false;
let os = "";
const display = (shortcut, options) => displayShortcut(shortcut, { ...options, os });
let bindings = [];

const ACTIONS = [
  { value: "runFilters", label: "runFilters" },
  { value: "moveTo", label: "actionMoveToFolder" },
  { value: "picker:move", label: "actionMoveMessage" },
  { value: "picker:copy", label: "actionCopyMessage" },
  { value: "picker:go", label: "actionGoToFolder" },
];
const actionValue = b => (b.action == "picker" ? `picker:${b.mode}` : b.action);

function modifierList() {
  return isMac
    ? [["MacCtrl", "⌃"], ["Alt", "⌥"], ["Shift", "⇧"], ["Ctrl", "⌘"]]
    : [["Ctrl", "Ctrl"], ["Alt", "Alt"], ["Shift", "Shift"], ["Meta", metaName(os)]];
}

async function save() {
  await browser.storage.local.set({ bindings });
}

// --- Target folder ---------------------------------------------------------------------------------------------

async function targetLabel(target) {
  if (target?.special) {
    return { text: t("specialFolderTarget", [await folders.specialName(target.special)]) };
  }
  const folder = await folders.resolve(target?.folder);
  if (!folder) {
    return { text: target ? t("invalidFolder") : "…", invalid: !!target };
  }
  return { text: folder.label };
}

/** Opens the folder chooser dialog; resolves with a binding target or null. */
async function chooseTarget(current) {
  const dialog = document.getElementById("folder-dialog");
  const host = document.getElementById("folder-dialog-picker");
  const list = await folders.list();
  const specials = [];
  for (const use of SPECIALS) {
    specials.push({
      id: `special:${use}`,
      accountId: null,
      label: t("specialFolderTarget", [await folders.specialName(use)]),
    });
  }
  const history = (await browser.storage.local.get("history")).history ?? {};
  const tree = await folders.tree();
  return new Promise(resolve => {
    let result = null;
    host.replaceChildren();
    const picker = new FolderPicker(host, {
      folders: [...specials, ...list],
      tree,
      history,
      currentAccountId: current?.folder?.accountId,
      onChoose: id => {
        result = id;
        dialog.close();
      },
      onCancel: () => dialog.close(),
    });
    const ok = document.getElementById("folder-dialog-ok");
    const cancel = document.getElementById("folder-dialog-cancel");
    ok.onclick = () => picker.choose();
    cancel.onclick = () => dialog.close();
    dialog.addEventListener(
      "close",
      async () => {
        if (!result) {
          resolve(null);
        } else if (result.startsWith("special:")) {
          resolve({ special: result.slice(8) });
        } else {
          const f = list.find(f => f.id == result);
          resolve({ folder: { id: f.id, accountId: f.accountId, path: f.path } });
        }
      },
      { once: true }
    );
    dialog.showModal();
    picker.focus();
  });
}

// --- Conflicts -------------------------------------------------------------------------------------------------

async function problemFor(binding) {
  if (!binding.shortcut) {
    return "";
  }
  const mine = canonical(binding.shortcut, { isMac });
  const users = [];
  for (const other of bindings) {
    if (other != binding && other.shortcut && canonical(other.shortcut, { isMac }) == mine) {
      users.push(t(ACTIONS.find(a => a.value == actionValue(other)).label));
    }
  }
  try {
    const found = await browser.extendedCommands.lookup(binding.shortcut);
    users.push(...found.map(label => label || "Thunderbird"));
  } catch {
    // Lookup unavailable: only own duplicates are reported.
  }
  return users.length ? t("conflict", [[...new Set(users)].join(", ")]) : "";
}

// --- Binding rows ----------------------------------------------------------------------------------------------

let recording = null; // {binding, button}

function stopRecording() {
  if (recording) {
    recording.button.classList.remove("recording");
    recording = null;
    window.removeEventListener("keydown", onRecordKey, true);
  }
}

function onRecordKey(e) {
  if (!recording) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  const { binding } = recording;
  if (e.key == "Escape" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    stopRecording();
    render();
    return;
  }
  const shortcut = fromKeyboardEvent(e, { isMac });
  if (!shortcut) {
    return; // modifier only, or a key we can't bind: keep waiting
  }
  stopRecording();
  binding.shortcut = shortcut;
  update();
}

async function renderRow(binding) {
  const row = document.getElementById("binding-row").content.firstElementChild.cloneNode(true);
  localize(row);
  row.dataset.id = binding.id;
  const parsed = parse(binding.shortcut, { isMac });

  const record = row.querySelector(".record");
  record.textContent = binding.shortcut ? display(binding.shortcut, { isMac }) : t("recordShortcut");
  record.addEventListener("click", () => {
    stopRecording();
    recording = { binding, button: record };
    record.classList.add("recording");
    record.textContent = t("recordingShortcut");
    window.addEventListener("keydown", onRecordKey, true);
  });

  const modifiers = row.querySelector(".modifiers");
  const keySelect = row.querySelector(".key");
  const fromControls = () => {
    const set = new Set(
      [...modifiers.querySelectorAll("input:checked")].map(i => i.value)
    );
    binding.shortcut = keySelect.value ? format({ modifiers: set, key: keySelect.value }) : "";
    update();
  };
  for (const [name, label] of modifierList()) {
    const box = Object.assign(document.createElement("input"), {
      type: "checkbox",
      value: name,
      checked: !!parsed?.modifiers.has(name),
    });
    box.addEventListener("change", fromControls);
    const l = document.createElement("label");
    l.append(box, label);
    modifiers.append(l);
  }
  keySelect.append(new Option("—", ""));
  for (const key of KEYS) {
    keySelect.append(new Option(display(key, { isMac }), key, false, parsed?.key == key));
  }
  keySelect.addEventListener("change", fromControls);

  const actionSelect = row.querySelector(".action");
  for (const a of ACTIONS) {
    actionSelect.append(new Option(t(a.label), a.value, false, a.value == actionValue(binding)));
  }
  actionSelect.addEventListener("change", async () => {
    const [action, mode] = actionSelect.value.split(":");
    binding.action = action;
    delete binding.mode;
    if (mode) {
      binding.mode = mode;
    }
    if (action == "moveTo" && !binding.target) {
      binding.target = (await chooseTarget(null)) ?? undefined;
    }
    if (action != "moveTo") {
      delete binding.target;
    }
    update();
  });

  const target = row.querySelector(".target");
  if (binding.action == "moveTo") {
    const label = await targetLabel(binding.target);
    target.textContent = label.text;
    target.classList.toggle("invalid", !!label.invalid);
    target.addEventListener("click", async () => {
      const chosen = await chooseTarget(binding.target);
      if (chosen) {
        binding.target = chosen;
        update();
      }
    });
  } else {
    target.hidden = true;
  }

  row.querySelector(".remove").addEventListener("click", () => {
    bindings = bindings.filter(b => b != binding);
    update();
  });

  const problem = await problemFor(binding);
  const p = row.querySelector(".problem");
  p.textContent = problem;
  p.hidden = !problem;
  return row;
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const rows = [];
  for (const b of bindings) {
    rows.push(await renderRow(b));
  }
  if (seq == renderSeq) {
    const list = document.getElementById("bindings");
    const focused = focusedControl(list);
    list.replaceChildren(...rows);
    if (focused) {
      (controls(rows.find(r => r.dataset.id == focused.id))[focused.index] ?? document.getElementById("add-binding")).focus();
    }
  }
}

const controls = row => [...(row?.querySelectorAll("button, input, select") ?? [])];

/** Binding id of the row that has focus, and which of its controls, to restore focus after rendering. */
function focusedControl(list) {
  const row = document.activeElement.closest(".binding");
  return list.contains(row) ? { id: row.dataset.id, index: controls(row).indexOf(document.activeElement) } : null;
}

async function update() {
  await save();
  await render();
}

// --- Other sections --------------------------------------------------------------------------------------------

async function renderMigration() {
  const { migration } = await browser.storage.local.get("migration");
  const report = migration?.report;
  if (!report || migration.reportSeen) {
    return;
  }
  document.getElementById("migration-summary").textContent = t("migrationSummary", [
    "1.x",
    String(report.filters + report.duplicates),
    String(report.bindings),
  ]);
  if (report.skipped.length) {
    document.getElementById("migration-skipped-list").replaceChildren(
      ...report.skipped.map(s =>
        Object.assign(document.createElement("li"), {
          textContent: s.reason == "invalidFolder" ? `${s.text} (${t("invalidFolder")})` : s.text,
        })
      )
    );
    document.getElementById("migration-skipped").hidden = false;
  }
  const banner = document.getElementById("migration");
  banner.hidden = false;
  document.getElementById("migration-ok").addEventListener("click", async () => {
    banner.hidden = true;
    await browser.storage.local.set({ migration: { ...migration, reportSeen: true } });
  });
}

async function renderFilterButtons() {
  const buttons = (await folders.accounts()).map(account => {
    const b = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: t("openMessageFilters", [account.name]),
    });
    b.addEventListener("click", () => browser.messageFilters.openFilterList(account.id));
    return b;
  });
  document.getElementById("filter-buttons").replaceChildren(...buttons);
}

async function init() {
  localize();
  os = (await browser.runtime.getPlatformInfo()).os;
  isMac = os == "mac";
  const stored = await browser.storage.local.get(["bindings", "debug"]);
  bindings = stored.bindings ?? [];

  const debug = document.getElementById("debug");
  debug.checked = !!stored.debug;
  debug.addEventListener("change", () => browser.storage.local.set({ debug: debug.checked }));
  document.getElementById("bug-report").addEventListener("click", () => sendBugReport());
  document.getElementById("add-binding").addEventListener("click", () => {
    bindings.push({ id: crypto.randomUUID(), shortcut: "", action: "runFilters" });
    update();
  });

  browser.storage.onChanged.addListener(async (changes, area) => {
    if (area == "local" && changes.bindings && !recording) {
      // Changed elsewhere (e.g. a folder rename followed by the background).
      if (JSON.stringify(changes.bindings.newValue) != JSON.stringify(bindings)) {
        bindings = changes.bindings.newValue ?? [];
        render();
      }
    }
  });
  const { onCreated, onRenamed, onMoved, onDeleted } = browser.folders;
  for (const event of [onCreated, onRenamed, onMoved, onDeleted]) {
    event.addListener(() => {
      folders.invalidate();
      render();
    });
  }
  for (const event of [browser.accounts.onCreated, browser.accounts.onUpdated, browser.accounts.onDeleted]) {
    event.addListener(() => {
      folders.invalidate();
      render();
      renderFilterButtons();
    });
  }

  await Promise.all([renderMigration(), render(), renderFilterButtons()]);
}

init();
