console.log("[Claude Thread Tree] 読み込まれました");

// 動作確認用の表示
const badge = document.createElement("div");
badge.textContent = "拡張 動作中";
badge.className = "ctt-badge";
document.body.appendChild(badge);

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
  let currentPath = null;
  let listWarningTimer = null;

  function watchForMissingList() {
    clearTimeout(listWarningTimer);
    if (!location.pathname.startsWith("/chat/")) return;
    listWarningTimer = setTimeout(() => {
      if (!document.querySelector(S.transcriptList)) {
        console.warn("[Claude Thread Tree] メッセージ一覧が見つかりません");
      }
    }, LIST_WAIT_MS);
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
    CTT.collapse.applyAll();
    CTT.outline.update();
    CTT.tree.update();
  }

  new MutationObserver(sync).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [S.turnKeyAttr, S.streamingAttr],
  });
  sync();
})();
