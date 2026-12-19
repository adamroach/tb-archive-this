// "Archive This" submenu of the message list context menu.

const t = key => browser.i18n.getMessage(key);
const ROOT = "archive-this";

export class Menus {
  /** @param {object[]} bindings @param {(binding) => Promise<string>} describe - label of a moveTo binding */
  async build(bindings, describe) {
    await browser.menus.removeAll();
    const add = props => browser.menus.create({ contexts: ["message_list"], parentId: ROOT, ...props });
    browser.menus.create({ id: ROOT, title: t("menuRoot"), contexts: ["message_list"] });
    add({ id: "runFilters", title: t("runFilters") });
    add({ id: "createFilter", title: t("createFilterFromMessage") });
    const targets = bindings.filter(b => b.action == "moveTo");
    if (targets.length) {
      add({ id: "sep1", type: "separator" });
      for (const b of targets) {
        add({ id: `bind:${b.id}`, title: await describe(b) });
      }
    }
    add({ id: "sep2", type: "separator" });
    add({ id: "picker:move", title: t("moveToFolderMenu") });
    add({ id: "picker:copy", title: t("copyToFolderMenu") });
    add({ id: "picker:go", title: t("goToFolderMenu") });
    add({ id: "sep3", type: "separator" });
    add({ id: "options", title: t("openPreferences") });
  }
}
