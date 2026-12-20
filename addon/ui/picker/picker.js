// Folder picker popup (move / copy / go). The background owns the session (token in the URL) and performs the
// action; this page only chooses.

import { localize, t } from "../shared/i18n.js";
import { FolderPicker } from "../shared/folder-picker.js";

const MODES = {
  move: { title: "moveTitle", button: "moveTo" },
  copy: { title: "copyTitle", button: "copyTo" },
  go: { title: "goToTitle", button: "goTo" },
};

const token = new URL(location.href).searchParams.get("token");
let done = false;

async function close(folderId = null, query = "") {
  if (done) {
    return;
  }
  done = true;
  try {
    await browser.runtime.sendMessage(
      folderId ? { type: "picker:choose", token, folderId, query } : { type: "picker:closed", token }
    );
  } finally {
    window.close();
  }
}

async function init() {
  localize();
  const context = await browser.runtime.sendMessage({ type: "picker:context", token });
  if (!context) {
    window.close();
    return;
  }
  const mode = MODES[context.mode];
  document.title = t(mode.title);
  const ok = document.getElementById("ok");
  ok.textContent = t(mode.button);
  if (context.summary) {
    for (const key of ["subject", "from", "to", "account"]) {
      document.getElementById(key).textContent = context.summary[key];
    }
    document.getElementById("summary").hidden = false;
  }
  const picker = new FolderPicker(document.getElementById("picker"), {
    folders: context.folders,
    tree: context.tree,
    history: context.history,
    currentAccountId: context.currentAccountId,
    unifiedFirst: context.mode == "go",
    onChoose: (folderId, query) => close(folderId, query),
    onCancel: () => close(),
    onActiveChange: folder => (ok.disabled = !folder),
  });
  ok.addEventListener("click", () => picker.choose());
  document.getElementById("cancel").addEventListener("click", () => close());
  window.addEventListener("pagehide", () => {
    if (!done) {
      browser.runtime.sendMessage({ type: "picker:closed", token });
    }
  });
  picker.focus();
}

init().catch(e => {
  console.error(e);
  close();
});
