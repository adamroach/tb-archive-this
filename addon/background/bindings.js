// Registers the shortcuts of settings.bindings as commands named after the binding id.

import { canonical } from "../shared/shortcut.js";

export async function registerShortcuts(bindings, { isMac }) {
  const commands = bindings.map(b => ({ name: b.id, shortcut: canonical(b.shortcut, { isMac }) }));
  await browser.extendedCommands.setAll(commands.filter(c => c.shortcut));
}
