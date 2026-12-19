// "File Bug Report": a prefilled message to the support address with the configuration and environment, as
// 1.x did. The list of other add-ons needs the optional "management" permission, requested on the click.

import { t } from "../shared/i18n.js";

const SUPPORT = "Archive This Support <tb-archive-this@nostrum.com>";
const RULE = "-".repeat(70);

export function sendBugReport() {
  // permissions.request must run synchronously in the click handler.
  const permission = browser.permissions.request({ permissions: ["management"] }).catch(() => false);
  build(permission).then(body =>
    browser.compose.beginNew({
      to: [SUPPORT],
      subject: '"Archive This" Bug Report',
      isPlainText: true,
      plainTextBody: body,
    })
  );
}

async function build(permission) {
  const [browserInfo, platform, stored, accounts] = await Promise.all([
    browser.runtime.getBrowserInfo(),
    browser.runtime.getPlatformInfo(),
    browser.storage.local.get(["bindings", "migration", "debug"]),
    browser.accounts.list(false),
  ]);
  let extensions = "(not shared)";
  if (await permission) {
    const all = await browser.management.getAll();
    extensions = all
      .filter(e => e.type == "extension")
      .map(e => `${e.name} ${e.version}${e.enabled ? "" : " (disabled)"}`)
      .join(", ");
  }
  let shortcuts = "";
  try {
    const list = await browser.appShortcuts.getAll({ includeExtensions: true });
    shortcuts = list
      .map(s => `  ${s.shortcut}${s.anyShift ? " (any shift)" : ""}: ${s.label ?? s.id ?? ""} [${s.source}/${s.handler}]`)
      .join("\n");
  } catch (e) {
    shortcuts = `  (unavailable: ${e.message})`;
  }
  return [
    t("bugInstructions"),
    "\n\n\n\n",
    RULE,
    t("bugConfiguration"),
    "",
    `bindings:  ${JSON.stringify(stored.bindings ?? [], null, 1)}`,
    `migration: ${JSON.stringify(stored.migration ?? null)}`,
    `debug:     ${!!stored.debug}`,
    `accounts:  ${accounts.map(a => a.type).join(", ")}`,
    RULE,
    t("bugEnvironment"),
    "",
    `appinfo:    ${browserInfo.name} ${browserInfo.version} (build ${browserInfo.buildID})`,
    `platform:   ${platform.os} ${platform.arch}`,
    `language:   ${browser.i18n.getUILanguage()}`,
    `add-on:     Archive This ${browser.runtime.getManifest().version}`,
    `extensions: ${extensions}`,
    "",
    "Keybindings:",
    shortcuts,
  ].join("\n");
}
