console.log("[Thread Tree for Claude] 読み込まれました");

(() => {
  const missingModules = ["selectors", "i18n", "storage", "collapse", "outline", "tree", "sync", "autosync"].filter(
    (name) => !globalThis.CTT?.[name]
  );
  if (missingModules.length > 0) {
    console.warn("[Thread Tree for Claude] 読み込めていないファイルがあります:", missingModules);
    return;
  }

  const S = CTT.selectors;
  const LIST_WAIT_MS = 10000;
  // 画面の切り替え中は一時的に判別できないことがあるので、続いたときだけ止める。
  const UNHEALTHY_WAIT_MS = 3000;
  const THEME_RECHECK_MS = 400;
  const OPAQUE_ALPHA = 128;
  const DARK_LUMINANCE = 0.5;
  let currentPath = null;
  let listWarningTimer = null;
  let unhealthySince = null;
  let stopNotice = null;
  let isEnabled = true;
  let isDarkTheme = false;
  let themeList = null;
  let themeCanvasContext = null;

  // 各機能はこれを見て、停止中は画面に手を加えない。
  CTT.runtime = { isStopped: false, settings: { insertLabel: false } };

  function watchForMissingList() {
    clearTimeout(listWarningTimer);
    if (!location.pathname.startsWith("/chat/")) return;
    listWarningTimer = setTimeout(() => {
      if (!document.querySelector(S.transcriptList)) {
        console.warn("[Thread Tree for Claude] メッセージ一覧が見つかりません");
      }
    }, LIST_WAIT_MS);
  }

  // 拡張が追加した要素と属性をすべて取り除く。隠していた行もこれで元に戻る。
  function removeEverythingAdded() {
    // 外側だけを外す。全部のボタンをばらすと、再開したときに元の形へ戻せなくなる。
    const addedElements = '[class^="ctt-"], [class*=" ctt-"]';
    for (const element of document.querySelectorAll(addedElements)) {
      const isOutermost = !element.parentElement?.closest(addedElements);
      if (isOutermost && element !== stopNotice) element.remove();
    }
    for (const element of document.querySelectorAll("*")) {
      for (const { name } of [...element.attributes]) {
        if (name.startsWith("ctt-")) element.removeAttribute(name);
      }
    }
  }

  // 通知の種類ごとの文。停止は拡張の不具合の可能性があるので、報告先も出す。
  // 更新の通知は文を読めなくなった後に出すので、起動時に読んでおく。
  const { t } = CTT.i18n;
  const NOTICES = {
    stopped: { text: t("noticeStopped"), report: true },
    updated: { text: t("noticeUpdated"), report: false },
  };
  const NOTICE_TEXT = { report: t("noticeReport"), close: t("close") };
  const REPORT_URL = "https://github.com/Runescaler/thread-tree-for-claude/issues";
  // 閉じた通知は、ページを読み込み直すまで出し直さない。
  const dismissedNotices = new Set();
  let shownNoticeKind = null;

  function buildNotice(kind) {
    const notice = document.createElement("div");
    notice.className = "ctt-stop-notice";
    notice.setAttribute("role", "status");

    const text = document.createElement("span");
    text.className = "ctt-stop-notice-text";
    text.textContent = NOTICES[kind].text;
    notice.appendChild(text);

    if (NOTICES[kind].report) {
      const link = document.createElement("a");
      link.className = "ctt-stop-notice-report";
      link.href = REPORT_URL;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = NOTICE_TEXT.report;
      notice.appendChild(link);
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ctt-stop-notice-close";
    close.textContent = "×";
    close.title = NOTICE_TEXT.close;
    close.setAttribute("aria-label", NOTICE_TEXT.close);
    close.addEventListener("click", () => {
      dismissedNotices.add(kind);
      hideNotice();
    });
    notice.appendChild(close);
    return notice;
  }

  function showNotice(kind) {
    if (dismissedNotices.has(kind)) return;
    if (shownNoticeKind !== kind) {
      hideNotice();
      stopNotice = buildNotice(kind);
      shownNoticeKind = kind;
    }
    if (!stopNotice.isConnected) document.body.appendChild(stopNotice);
  }

  function hideNotice() {
    stopNotice?.remove();
    stopNotice = null;
    shownNoticeKind = null;
  }

  function stop() {
    CTT.runtime.isStopped = true;
    console.warn(
      "[Thread Tree for Claude] 質問と回答の行を判別できないため停止しました。保存データは残っています"
    );
    removeEverythingAdded();
    showNotice("stopped");
  }

  function resume() {
    CTT.runtime.isStopped = false;
    unhealthySince = null;
    hideNotice();
    console.log("[Thread Tree for Claude] 行を判別できるようになったので再開しました");
  }

  function checkHealth() {
    const isHealthy = CTT.collapse.areRowsRecognizable();
    if (CTT.runtime.isStopped) {
      if (isHealthy) resume();
      return;
    }
    if (isHealthy) {
      unhealthySince = null;
      return;
    }
    const now = Date.now();
    if (unhealthySince === null) {
      unhealthySince = now;
      setTimeout(sync, UNHEALTHY_WAIT_MS);
    } else if (now - unhealthySince >= UNHEALTHY_WAIT_MS) {
      stop();
    }
  }

  // ページ遷移なしで会話が切り替わるので、変化のたびにURLも確認する。
  function sync() {
    if (location.pathname !== currentPath) {
      currentPath = location.pathname;
      const conversationId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1] ?? null;
      const ready = Promise.all([
        CTT.collapse.setConversation(conversationId),
        CTT.outline.setConversation(conversationId),
        CTT.tree.setConversation(conversationId),
      ]);
      CTT.autosync.setConversation(conversationId, ready);
      watchForMissingList();
    }
    if (!isEnabled) return;
    checkHealth();
    if (CTT.runtime.isStopped) return;
    // 一覧が現れたときや作り直されたときだけ、背景を読み直す。
    const list = document.querySelector(S.transcriptList);
    if (list !== themeList) {
      themeList = list;
      updateTheme();
    }
    applyDisplaySettings();
    if (!CTT.storage.isContextAlive()) {
      showNotice("updated");
    }
    CTT.collapse.applyAll();
    CTT.outline.update();
    CTT.tree.update();
  }

  // 色の表記は画面によって違うので、一度描いて実際の色を読み取る。透明なら null を返す。
  function readLuminance(color) {
    themeCanvasContext ??= Object.assign(document.createElement("canvas"), {
      width: 1,
      height: 1,
    }).getContext("2d");
    themeCanvasContext.clearRect(0, 0, 1, 1);
    themeCanvasContext.fillStyle = color;
    themeCanvasContext.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = themeCanvasContext.getImageData(0, 0, 1, 1).data;
    if (alpha < OPAQUE_ALPHA) return null;
    return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  }

  // Claudeのテーマは端末の設定と違うことがあるので、実際の画面の背景から判定する。
  function updateTheme() {
    let element = document.querySelector(S.transcriptList) ?? document.body;
    let luminance = null;
    while (element && luminance === null) {
      luminance = readLuminance(getComputedStyle(element).backgroundColor);
      element = element.parentElement;
    }
    isDarkTheme =
      luminance === null
        ? matchMedia("(prefers-color-scheme: dark)").matches
        : luminance < DARK_LUMINANCE;
    if (isEnabled && !CTT.runtime.isStopped) applyDisplaySettings();
  }

  // テーマの切り替えでは行が変わらないので、ページ全体の属性と端末の設定も監視する。
  function watchTheme() {
    const recheck = () => {
      updateTheme();
      // 背景色が徐々に変わる場合に備えて、落ち着いた頃にもう一度見る。
      setTimeout(updateTheme, THEME_RECHECK_MS);
    };
    const observer = new MutationObserver(recheck);
    const options = { attributes: true, attributeFilter: ["class", "style", "data-mode", "data-theme"] };
    observer.observe(document.documentElement, options);
    observer.observe(document.body, options);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", recheck);
  }

  // 表示の切り替えはCSSに任せる。ボタンを作り直さないので、状態も崩れない。
  function applyDisplaySettings() {
    const { settings } = CTT.runtime;
    const root = document.documentElement;
    root.toggleAttribute("ctt-dark", isDarkTheme);
    root.toggleAttribute("ctt-hide-outline", !settings.showOutline);
    root.toggleAttribute("ctt-hide-collapse-buttons", !settings.showCollapseButtons);
  }

  // ポップアップの切り替えを、再読み込みなしで反映する。
  function setEnabled(enabled) {
    if (enabled === isEnabled) return;
    isEnabled = enabled;
    unhealthySince = null;
    CTT.runtime.isStopped = !enabled;
    if (enabled) {
      sync();
    } else {
      hideNotice();
      removeEverythingAdded();
    }
  }

  function readStatus() {
    if (!isEnabled) return "disabled";
    return CTT.runtime.isStopped ? "stopped" : "running";
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "ctt:get-status") {
      const conversationId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1] ?? null;
      sendResponse({ status: readStatus(), conversationId });
    }
    if (message?.type === "ctt:sync-now") {
      CTT.autosync
        .syncNow()
        .then((result) => sendResponse(result && { ok: true, ...result }))
        .catch((error) => sendResponse({ ok: false, error: error.message }));
      return true; // 応答が非同期であることを伝える
    }
    // ポップアップで保存データを消したとき。conversationId が null なら、すべての会話を消した。
    // メモリーの状態が残っていると次の操作で書き戻すので、空の保存データから読み込み直す。
    if (message?.type === "ctt:data-cleared") {
      const conversationId = location.pathname.match(/^\/chat\/([^/]+)/)?.[1] ?? null;
      if (message.conversationId && message.conversationId !== conversationId) return false;
      CTT.storage.discardPending(message.conversationId);
      removeEverythingAdded();
      currentPath = null;
      sync();
    }
    return false;
  });
  CTT.storage.onSettingsChanged((settings) => {
    CTT.runtime.settings = settings;
    setEnabled(settings.enabled);
    if (isEnabled && !CTT.runtime.isStopped) applyDisplaySettings();
  });

  async function start() {
    const settings = await CTT.storage.loadSettings();
    CTT.runtime.settings = settings;
    isEnabled = settings.enabled;
    CTT.runtime.isStopped = !isEnabled;
    new MutationObserver(sync).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [S.turnKeyAttr, S.streamingAttr],
    });
    updateTheme();
    watchTheme();
    sync();
  }

  start();
})();
