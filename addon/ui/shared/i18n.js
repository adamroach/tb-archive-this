// Localizes extension pages from _locales/*/messages.json:
//   data-i18n="key" → textContent, data-i18n-title / -placeholder / -aria-label → attributes.

export const t = (key, substitutions) => browser.i18n.getMessage(key, substitutions);

const ATTRIBUTES = { i18nTitle: "title", i18nPlaceholder: "placeholder", i18nAriaLabel: "aria-label" };

export function localize(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const [data, attribute] of Object.entries(ATTRIBUTES)) {
    const selector = `[data-${data.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}]`;
    for (const el of root.querySelectorAll(selector)) {
      el.setAttribute(attribute, t(el.dataset[data]));
    }
  }
  if (root == document) {
    document.documentElement.lang = browser.i18n.getUILanguage();
    document.documentElement.dir = t("@@bidi_dir");
  }
}
