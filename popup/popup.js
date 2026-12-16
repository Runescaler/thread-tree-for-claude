// 設定ポップアップ。設定は保存すると、開いているタブへ自動で反映される。
const STATUS_TEXT = {
  running: "動作中",
  stopped: "停止中（画面の変更を検出しました）",
  disabled: "無効",
};

const enabledCheckbox = document.getElementById("ctt-enabled");
const statusElement = document.getElementById("ctt-status");
const usageElement = document.getElementById("ctt-usage");

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// 拡張が動いていないタブや、更新後に再読み込みしていないタブは応答しないので null を返す。
async function requestActiveTabStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "ctt:get-status" });
  } catch {
    return null;
  }
}

async function showStatus() {
  const response = await requestActiveTabStatus();
  statusElement.textContent = response
    ? STATUS_TEXT[response.status] ?? response.status
    : "応答なし（claude.ai 以外のタブ、または再読み込みが必要です）";
}

async function showUsage() {
  usageElement.textContent = formatBytes(await chrome.storage.local.getBytesInUse(null));
}

const DAY_MS = 24 * 60 * 60 * 1000;

function showLastBackup(lastBackupAt) {
  const element = document.getElementById("ctt-last-backup");
  if (!lastBackupAt) {
    element.textContent = "未実施";
    return;
  }
  const days = Math.floor((Date.now() - lastBackupAt) / DAY_MS);
  element.textContent = days === 0 ? "今日" : `${days}日前`;
}

function backupFileName() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `thread-tree-for-claude-backup-${date}.json`;
}

async function exportBackup() {
  const backup = await CTT.storage.createBackup();
  const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = backupFileName();
  link.click();
  // すぐ無効にすると、ダウンロードが始まる前に失敗することがある。
  setTimeout(() => URL.revokeObjectURL(url), 10000);

  const lastBackupAt = Date.now();
  await CTT.storage.saveSettings({ lastBackupAt });
  showLastBackup(lastBackupAt);
}

const SYNC_ERROR_TEXT = {
  public: "公開リポジトリには接続しません。非公開にしてください。設定は保存していません。",
  "repo-401": "トークンが正しくないか、期限切れです。設定は保存していません。",
  "repo-403": "トークンの権限が足りません。設定は保存していません。",
  "repo-404": "リポジトリが見つかりません。名前と、トークンの対象リポジトリを確認してください。設定は保存していません。",
  "write-403": "書き込みの権限がありません。トークンの Contents を「Read and write」にしてください。設定は保存していません。",
  "write-404": "書き込みの権限がありません。トークンの Contents を「Read and write」にしてください。設定は保存していません。",
};

function formatElapsed(time) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  return `${Math.floor(hours / 24)}日前`;
}

// 一括同期の記録が「実行中」のまま更新されていなければ、途中で止まったと見なす。
const BULK_STALE_MS = 60000;

function describeBulk(bulk) {
  if (!bulk) return "未実施";
  const progress = `${bulk.done} / ${bulk.total}件`;
  const failed = bulk.failed > 0 ? `（失敗 ${bulk.failed}件）` : "";
  if (bulk.running && Date.now() - bulk.updatedAt > BULK_STALE_MS) {
    return `途中で止まりました：${progress}。もう一度押してください`;
  }
  if (bulk.running) return `実行中：${progress}${failed}`;
  const finished = bulk.done === bulk.total ? "完了" : "中断";
  return `${finished}：${progress}${failed}（${formatElapsed(bulk.updatedAt)}）`;
}

function showSyncStatus(status) {
  document.getElementById("ctt-sync-last").textContent = status.lastSuccessAt
    ? formatElapsed(status.lastSuccessAt)
    : "未実施";
  document.getElementById("ctt-sync-bulk").textContent = describeBulk(status.bulk);
  document.getElementById("ctt-sync-all").disabled =
    !!status.bulk?.running && Date.now() - status.bulk.updatedAt <= BULK_STALE_MS;
  const errorElement = document.getElementById("ctt-sync-error");
  errorElement.hidden = !status.lastError;
  if (status.lastError) {
    errorElement.textContent = `同期に失敗しました（${formatElapsed(status.lastError.at)}）：${status.lastError.message}`;
  }
}

async function initSyncSettings() {
  const repoInput = document.getElementById("ctt-sync-repo");
  const tokenInput = document.getElementById("ctt-sync-token");
  const message = document.getElementById("ctt-sync-message");

  const manualButtons = document.getElementById("ctt-sync-manual");

  const showSavedState = (config) => {
    repoInput.value = config?.repo ?? "";
    tokenInput.value = "";
    tokenInput.placeholder = config ? "保存済み（変更するときだけ入力）" : "";
    manualButtons.hidden = !config;
  };

  // 開いているタブが最新の状態を持っているので、同期はタブに任せる。
  document.getElementById("ctt-sync-now").addEventListener("click", async () => {
    message.textContent = "同期しています…";
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let result = null;
    try {
      result = await chrome.tabs.sendMessage(tab.id, { type: "ctt:sync-now" });
    } catch {
      result = null;
    }
    if (!result) {
      message.textContent = "claude.ai の会話を開いたタブで操作してください。";
    } else if (!result.ok) {
      message.textContent = `${result.error}。もう一度試してください。`;
    } else if (result.localChanged) {
      message.textContent = "他のPCの変更を取り込みました。";
    } else {
      message.textContent = result.remoteChanged ? "同期先へ保存しました。" : "すでに同期済みです。";
    }
  });

  // 開いている会話は、タブが最新の状態を持っているのでタブに同期させ、一括同期からは外す。
  document.getElementById("ctt-sync-all").addEventListener("click", async () => {
    message.textContent = "開始しています…";
    const tabs = await chrome.tabs.query({});
    const skipIds = [];
    await Promise.all(
      tabs.map(async (tab) => {
        try {
          const { conversationId } = await chrome.tabs.sendMessage(tab.id, { type: "ctt:get-status" });
          if (!conversationId) return;
          skipIds.push(conversationId);
          await chrome.tabs.sendMessage(tab.id, { type: "ctt:sync-now" });
        } catch {
          // claude.ai 以外のタブは応答しない。
        }
      })
    );
    await chrome.runtime.sendMessage({ type: "ctt:sync-all", skipIds });
    message.textContent = "バックグラウンドで同期しています。ポップアップを閉じても続きます。";
  });

  CTT.storage.onSyncStatusChanged(showSyncStatus);
  showSyncStatus(await CTT.storage.loadSyncStatus());

  const savedConfig = await CTT.storage.loadSyncConfig();
  showSavedState(savedConfig);
  if (savedConfig) message.textContent = "接続の設定は保存済みです。";

  document.getElementById("ctt-sync-save").addEventListener("click", async () => {
    const current = await CTT.storage.loadSyncConfig();
    const config = {
      repo: repoInput.value.trim(),
      token: tokenInput.value.trim() || current?.token || "",
    };
    if (!/^[\w.-]+\/[\w.-]+$/.test(config.repo) || !config.token) {
      message.textContent = "リポジトリ（所有者/名前）とトークンを入力してください。";
      return;
    }
    message.textContent = "確認しています…";
    try {
      const result = await CTT.github.testConnection(config);
      if (!result.ok) {
        message.textContent =
          SYNC_ERROR_TEXT[result.reason] ?? `接続できませんでした（${result.reason}）。設定は保存していません。`;
        return;
      }
      await CTT.storage.saveSyncConfig(config);
      showSavedState(config);
      message.textContent = "接続できました。読み書きを確認して、設定を保存しました。";
    } catch {
      message.textContent = "通信に失敗しました。ネット接続を確認してください。設定は保存していません。";
    }
  });

  document.getElementById("ctt-sync-remove").addEventListener("click", async () => {
    await CTT.storage.removeSyncConfig();
    await chrome.action.setBadgeText({ text: "" });
    showSavedState(null);
    message.textContent = "接続の設定を削除しました。このPCからは通信しません。";
  });
}

// 開いているタブはメモリーに状態を持っているので、消したことを伝えて読み込み直させる。
async function notifyTabsCleared(conversationId) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map(async (tab) => {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "ctt:data-cleared", conversationId });
      } catch {
        // claude.ai 以外のタブは応答しない。
      }
    })
  );
}

// 押してすぐには消さず、確認の欄を出す。ポップアップでは confirm() が使えないことがある。
async function initClearData() {
  const conversationButton = document.getElementById("ctt-clear-conversation");
  const confirmBox = document.getElementById("ctt-clear-confirm");
  const summary = document.getElementById("ctt-clear-summary");
  const syncNote = document.getElementById("ctt-clear-sync-note");
  const message = document.getElementById("ctt-clear-message");
  // { all: true } か { conversationId }。確認の欄を閉じたら null に戻す。
  let target = null;

  const conversationId = (await requestActiveTabStatus())?.conversationId ?? null;
  conversationButton.disabled = !conversationId;
  document.getElementById("ctt-clear-hint").hidden = !!conversationId;

  const openConfirm = async (nextTarget) => {
    target = nextTarget;
    message.textContent = "";
    if (target.all) {
      const count = (await CTT.storage.listConversationIds()).length;
      summary.textContent = `このPCにある ${count} 件の会話の、親子・目次・開閉の状態をすべて消します。設定と同期の接続設定は残ります。`;
    } else {
      summary.textContent = "この会話の親子・目次・開閉の状態を消します。";
    }
    syncNote.hidden = !(await CTT.storage.loadSyncConfig());
    confirmBox.hidden = false;
  };

  const closeConfirm = () => {
    target = null;
    confirmBox.hidden = true;
  };

  conversationButton.addEventListener("click", () => openConfirm({ conversationId }));
  document.getElementById("ctt-clear-all").addEventListener("click", () => openConfirm({ all: true }));
  document.getElementById("ctt-clear-cancel").addEventListener("click", closeConfirm);

  document.getElementById("ctt-clear-run").addEventListener("click", async () => {
    if (!target) return;
    const { all } = target;
    closeConfirm();
    try {
      if (all) {
        await CTT.storage.removeAllData();
      } else {
        await CTT.storage.removeConversationData(conversationId);
      }
      await notifyTabsCleared(all ? null : conversationId);
      message.textContent = all ? "すべての会話のデータを消しました。" : "この会話のデータを消しました。";
    } catch (error) {
      console.warn("[Thread Tree for Claude] データの削除に失敗しました:", error);
      message.textContent = "消せませんでした。もう一度試してください。";
    }
    await showUsage();
  });
}

function initRestorePage() {
  document.body.classList.add("ctt-restore-page");
  document.getElementById("ctt-main").hidden = true;
  document.getElementById("ctt-restore").hidden = false;

  const fileInput = document.getElementById("ctt-file");
  const confirmBox = document.getElementById("ctt-confirm");
  const summary = document.getElementById("ctt-summary");
  const message = document.getElementById("ctt-restore-message");
  let pendingData = null;

  fileInput.addEventListener("change", async () => {
    pendingData = null;
    confirmBox.hidden = true;
    message.textContent = "";
    const file = fileInput.files[0];
    if (!file) return;

    let backup = null;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      backup = null;
    }
    pendingData = CTT.storage.validateBackup(backup);
    if (!pendingData) {
      message.textContent = "このファイルは読み込めません。データは変更していません。";
      return;
    }
    const exportedAt = new Date(backup.exportedAt).toLocaleString();
    const treeCount = Object.keys(pendingData).filter((key) => key.startsWith("ctt:tree:")).length;
    summary.textContent = `保存日時：${exportedAt}／データ ${Object.keys(pendingData).length} 件（親子のある会話 ${treeCount} 件）`;
    confirmBox.hidden = false;
  });

  document.getElementById("ctt-restore-run").addEventListener("click", async () => {
    if (!pendingData) return;
    try {
      await CTT.storage.restoreBackup(pendingData);
      message.textContent = "復元しました。開いている claude.ai のタブを再読み込みしてください。";
    } catch (error) {
      console.warn("[Thread Tree for Claude] 復元に失敗しました:", error);
      message.textContent = "復元に失敗しました。もう一度試してください。";
    }
    pendingData = null;
    confirmBox.hidden = true;
  });
}

async function init() {
  if (new URLSearchParams(location.search).has("restore")) {
    initRestorePage();
    return;
  }
  const settings = await CTT.storage.loadSettings();
  showLastBackup(settings.lastBackupAt);
  document.getElementById("ctt-export").addEventListener("click", exportBackup);
  document.getElementById("ctt-open-guide").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("welcome/welcome.html") });
  });
  // ファイルの選択画面を開くとポップアップが閉じることがあるので、タブで開く。
  document.getElementById("ctt-open-restore").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("popup/popup.html?restore") });
  });
  enabledCheckbox.checked = settings.enabled;
  enabledCheckbox.addEventListener("change", async () => {
    await CTT.storage.saveSettings({ enabled: enabledCheckbox.checked });
    await showStatus();
  });
  for (const checkbox of document.querySelectorAll("[data-setting]")) {
    const key = checkbox.dataset.setting;
    checkbox.checked = settings[key];
    checkbox.addEventListener("change", () => {
      CTT.storage.saveSettings({ [key]: checkbox.checked });
    });
  }
  await Promise.all([showStatus(), showUsage(), initClearData(), initSyncSettings()]);
}

init();
