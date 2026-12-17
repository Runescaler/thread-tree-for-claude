// 自動の同期。会話を開いたときに読み込み、変更が落ち着いたら保存する。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const SAVE_DELAY_MS = 30000;
  // タブに戻ったときに、他のPCの変更を取り込む間隔の下限。
  const VISIBLE_RESYNC_MS = 60000;

  let conversationId = null;
  let saveTimer = null;
  let lastSyncAt = 0;
  let queue = Promise.resolve();

  async function callBackground(type, payload) {
    const response = await chrome.runtime.sendMessage({ type, ...payload });
    if (response?.ok) return response.result;
    const error = new Error(response?.error ?? CTT.i18n.t("syncNoResponse"));
    error.status = response?.status;
    throw error;
  }

  // 読み込み済みの状態が最新なので、保存データではなくタブの状態と結合する。
  function readLocal(id) {
    if (id !== conversationId) return null;
    return {
      conversationId: id,
      collapse: CTT.collapse.getSyncState(),
      outline: CTT.outline.getSyncState(),
      tree: CTT.tree.getSyncState(),
    };
  }

  function applyLocal(bundle) {
    CTT.collapse.applySyncState(bundle.collapse);
    CTT.outline.applySyncState(bundle.outline);
    CTT.tree.applySyncState(bundle.tree);
  }

  // 設定がないときと、GitHub との通信が許可されていないときは、同期しない。
  async function isSyncAvailable() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "ctt:sync-available" });
      return !!response?.available;
    } catch {
      return false;
    }
  }

  async function runOnce(id) {
    lastSyncAt = Date.now();
    if (!(await isSyncAvailable())) return null;
    return CTT.sync.runSync(id, {
      read: () => callBackground("ctt:github-read", { conversationId: id }),
      write: (bundle, sha) =>
        callBackground("ctt:github-write", { conversationId: id, bundle, sha }),
      getLocal: () => readLocal(id),
      applyLocal,
    });
  }

  // 同時に走らせると結合が重なるので、順番に実行する。
  function enqueue(id) {
    const run = queue.then(() => runOnce(id));
    queue = run.catch(() => {});
    return run;
  }

  function runAutomatically() {
    if (!conversationId || CTT.runtime?.isStopped || !CTT.storage.isContextAlive()) return;
    enqueue(conversationId).catch((error) => {
      console.warn("[Thread Tree for Claude] 同期に失敗しました:", error.message);
    });
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      runAutomatically();
    }, SAVE_DELAY_MS);
  }

  // 保存を待っている変更があれば、バックグラウンドに任せる。タブを閉じても続けられる。
  function hurryPendingSave() {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!conversationId || !CTT.storage.isContextAlive()) return;
    CTT.storage.flush();
    chrome.runtime
      .sendMessage({ type: "ctt:sync-stored", conversationId })
      .catch((error) => console.warn("[Thread Tree for Claude] 同期に失敗しました:", error.message));
  }

  // ready は各機能の読み込みの完了。完了前の状態と結合すると、空のデータとして扱ってしまう。
  async function setConversation(nextConversationId, ready) {
    hurryPendingSave();
    conversationId = null;
    await ready;
    conversationId = nextConversationId;
    runAutomatically();
  }

  function isOwnKey(key) {
    return (
      key === CTT.storage.collapseKey(conversationId) ||
      key === CTT.storage.outlineKey(conversationId) ||
      key === CTT.storage.treeKey(conversationId)
    );
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && conversationId && Object.keys(changes).some(isOwnKey)) {
      scheduleSave();
    }
  });

  window.addEventListener("pagehide", hurryPendingSave);

  // 開いたままのタブにも、他のPCの変更を取り込む。
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastSyncAt >= VISIBLE_RESYNC_MS) runAutomatically();
  });

  // ポップアップのボタン用。会話を開いていないときは null を返す。
  async function syncNow() {
    if (!conversationId) return null;
    clearTimeout(saveTimer);
    saveTimer = null;
    return (await enqueue(conversationId)) ?? { localChanged: false, remoteChanged: false };
  }

  CTT.autosync = { setConversation, syncNow };
})();
