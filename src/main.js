console.log("[Claude Thread Tree] 読み込まれました");

(() => {
  const missingModules = ["selectors", "storage", "collapse", "outline", "tree"].filter(
    (name) => !globalThis.CTT?.[name]
  );
  if (missingModules.length > 0) {
    console.warn("[Claude Thread Tree] 読み込めていないファイルがあります:", missingModules);
    return;
  }

  const S = CTT.selectors;
  const LIST_WAIT_MS = 10000;
  // 画面の切り替え中は一時的に判別できないことがあるので、続いたときだけ止める。
  const UNHEALTHY_WAIT_MS = 3000;
  let currentPath = null;
  let listWarningTimer = null;
  let unhealthySince = null;
  let stopNotice = null;
  let isEnabled = true;

  // 各機能はこれを見て、停止中は画面に手を加えない。
  CTT.runtime = { isStopped: false, settings: { insertLabel: true } };

  function watchForMissingList() {
    clearTimeout(listWarningTimer);
    if (!location.pathname.startsWith("/chat/")) return;
    listWarningTimer = setTimeout(() => {
      if (!document.querySelector(S.transcriptList)) {
        console.warn("[Claude Thread Tree] メッセージ一覧が見つかりません");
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

  function showNotice(text) {
    if (!stopNotice) {
      stopNotice = document.createElement("div");
      stopNotice.className = "ctt-stop-notice";
    }
    if (stopNotice.textContent !== text) stopNotice.textContent = text;
    if (!stopNotice.isConnected) document.body.appendChild(stopNotice);
  }

  function stop() {
    CTT.runtime.isStopped = true;
    console.warn(
      "[Claude Thread Tree] 質問と回答の行を判別できないため停止しました。保存データは残っています"
    );
    removeEverythingAdded();
    showNotice("Claude Thread Tree：画面の変更を検出したので停止しました");
  }

  function resume() {
    CTT.runtime.isStopped = false;
    unhealthySince = null;
    stopNotice?.remove();
    console.log("[Claude Thread Tree] 行を判別できるようになったので再開しました");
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
      CTT.collapse.setConversation(conversationId);
      CTT.outline.setConversation(conversationId);
      CTT.tree.setConversation(conversationId);
      watchForMissingList();
    }
    if (!isEnabled) return;
    checkHealth();
    if (CTT.runtime.isStopped) return;
    applyDisplaySettings();
    if (!CTT.storage.isContextAlive()) {
      showNotice("Claude Thread Tree：拡張が更新されました。保存できないので、このページを再読み込みしてください");
    }
    CTT.collapse.applyAll();
    CTT.outline.update();
    CTT.tree.update();
  }

  // 表示の切り替えはCSSに任せる。ボタンを作り直さないので、状態も崩れない。
  function applyDisplaySettings() {
    const { settings } = CTT.runtime;
    const root = document.documentElement;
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
      stopNotice?.remove();
      removeEverythingAdded();
    }
  }

  function readStatus() {
    if (!isEnabled) return "disabled";
    return CTT.runtime.isStopped ? "stopped" : "running";
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "ctt:get-status") sendResponse({ status: readStatus() });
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
    sync();
  }

  start();
})();
