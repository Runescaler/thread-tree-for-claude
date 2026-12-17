// 画面に出す文。文は _locales/<言語>/messages.json にあり、ブラウザの言語で選ばれる（ja 以外は en）。
// ログ（console）は開発用なので、ここを通さず日本語のまま書く。
globalThis.CTT = globalThis.CTT || {};

(() => {
  // {name} の形の部分を埋める。chrome.i18n の $1 の仕組みは、文の中の $ を書き分ける必要があるので使わない。
  function fill(template, values = {}) {
    return template.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
  }

  // 拡張を更新した後の古いタブでは読めないことがあるので、content script では起動時に読んでおく。
  function t(key, values) {
    let text = "";
    try {
      text = chrome.i18n.getMessage(key);
    } catch {
      text = "";
    }
    if (!text) {
      console.warn(`[Thread Tree for Claude] 文が見つかりません: ${key}`);
      return key;
    }
    return values ? fill(text, values) : text;
  }

  // HTML の data-i18n（文字）と data-i18n-placeholder（入力欄の例）を置き換える。
  function localizePage() {
    document.documentElement.lang = t("langCode");
    for (const element of document.querySelectorAll("[data-i18n]")) {
      element.textContent = t(element.dataset.i18n);
    }
    for (const element of document.querySelectorAll("[data-i18n-placeholder]")) {
      element.placeholder = t(element.dataset.i18nPlaceholder);
    }
  }

  CTT.i18n = { t, fill, localizePage };
})();
