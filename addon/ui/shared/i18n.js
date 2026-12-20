// Localizes extension pages from _locales/*/messages.json:
//   data-i18n="key" → textContent, data-i18n-title="key" → title attribute.

export const t = (key, substitutions) => browser.i18n.getMessage(key, substitutions);

export function localize(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll("[data-i18n-title]")) {
    el.title = t(el.dataset.i18nTitle);
  }
  if (root == document) {
    document.documentElement.lang = browser.i18n.getUILanguage();
    document.documentElement.dir = t("@@bidi_dir");
  }
}
