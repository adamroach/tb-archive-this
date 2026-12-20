// "File Bug Report": opens a draft to the support address with the configuration and environment, as 1.x did. The user
// can edit it, and nothing is sent unless they send it.

import { t } from "../shared/i18n.js";

const SUPPORT = "Archive This Support <tb-archive-this@nostrum.com>";
const RULE = "-".repeat(70);

export async function openBugReport() {
  await browser.compose.beginNew({
    to: [SUPPORT],
    subject: '"Archive This" Bug Report',
    isPlainText: true,
    plainTextBody: await reportText(),
  });
}

async function reportText() {
  const [browserInfo, platform, stored, accounts] = await Promise.all([
    browser.runtime.getBrowserInfo(),
    browser.runtime.getPlatformInfo(),
    browser.storage.local.get(["bindings", "migration", "debug"]),
    browser.accounts.list(false),
  ]);
  return [
    t("bugInstructions"),
    "\n\n\n\n",
    RULE,
    t("bugConfiguration"),
    "",
    `bindings:  ${JSON.stringify(stored.bindings ?? [], null, 1)}`,
    `migration: ${migrationSummary(stored.migration)}`,
    `debug:     ${!!stored.debug}`,
    `accounts:  ${accounts.map(a => a.type).join(", ")}`,
    RULE,
    t("bugEnvironment"),
    "",
    `appinfo:    ${browserInfo.name} ${browserInfo.version} (build ${browserInfo.buildID})`,
    `platform:   ${platform.os} ${platform.arch}`,
    `language:   ${browser.i18n.getUILanguage()}`,
    `add-on:     Archive This ${browser.runtime.getManifest().version}`,
  ].join("\n");
}

/** Counts only: the rules that weren't imported can contain e-mail addresses and server names. */
function migrationSummary(migration) {
  const report = migration?.report;
  if (!report) {
    return "none";
  }
  const reasons = report.skipped.map(s => s.reason).join(", ") || "none";
  return `${report.filters} filters, ${report.duplicates} duplicates, ${report.bindings} bindings, skipped: ${reasons}`;
}
