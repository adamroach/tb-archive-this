// Keeps extendedCommands registrations in step with settings.bindings. Each binding with a shortcut becomes
// command "b-<id>", active in mail and message tabs. Registrations are diffed and applied one at a time so a
// rejected shortcut only affects its own binding; rejections are kept in storage.session for the options page.

import { log } from "./log.js";

const PREFIX = "b-";
const CONTEXTS = ["mail", "messageDisplay"];

export class BindingManager {
  static commandName(binding) {
    return PREFIX + binding.id;
  }

  static find(bindings, commandName) {
    return commandName.startsWith(PREFIX) ? bindings.find(b => b.id == commandName.slice(PREFIX.length)) : null;
  }

  /** @param {object[]} bindings @param {(binding) => string} describe */
  async sync(bindings, describe) {
    const wanted = new Map(bindings.filter(b => b.shortcut).map(b => [BindingManager.commandName(b), b]));
    const current = new Map((await browser.extendedCommands.getAll()).map(c => [c.name, c]));
    const errors = {};
    const stale = [...current.keys()].filter(name => !wanted.has(name));
    if (stale.length) {
      await browser.extendedCommands.unregister(stale);
    }
    for (const [name, binding] of wanted) {
      const description = describe(binding);
      const existing = current.get(name);
      try {
        if (!existing) {
          await browser.extendedCommands.register([{ name, description, shortcut: binding.shortcut, contexts: CONTEXTS }]);
        } else if (existing.shortcut != binding.shortcut || existing.description != description) {
          await browser.extendedCommands.update({ name, description, shortcut: binding.shortcut });
        }
      } catch (e) {
        log.warn("binding rejected", binding, e.message);
        errors[binding.id] = e.message;
        if (existing) {
          await browser.extendedCommands.unregister([name]).catch(() => {});
        }
      }
    }
    await browser.storage.session.set({ bindingErrors: errors });
    log.debug("bindings synced", [...wanted.keys()], errors);
  }
}
