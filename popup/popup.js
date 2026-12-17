// 設定ポップアップ。設定は保存すると、開いているタブへ自動で反映される。
const { t } = CTT.i18n;
const STATUS_KEYS = {
  running: "statusRunning",
  stopped: "statusStopped",
  disabled: "statusDisabled",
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
  if (!response) {
    statusElement.textContent = t("statusNoResponse");
    return;
  }
  const key = STATUS_KEYS[response.status];
  statusElement.textContent = key ? t(key) : response.status;
}

async function showUsage() {
  usageElement.textContent = formatBytes(await chrome.storage.local.getBytesInUse(null));
}

const DAY_MS = 24 * 60 * 60 * 1000;

function showLastBackup(lastBackupAt) {
  const element = document.getElementById("ctt-last-backup");
  if (!lastBackupAt) {
    element.textContent = t("never");
    return;
  }
  const days = Math.floor((Date.now() - lastBackupAt) / DAY_MS);
  element.textContent = days === 0 ? t("today") : t("elapsedDays", { n: days });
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

const SYNC_ERROR_KEYS = {
  public: "syncConnectPublic",
  "repo-401": "syncConnect401",
  "repo-403": "syncConnect403",
  "repo-404": "syncConnect404",
  "write-403": "syncConnectWrite",
  "write-404": "syncConnectWrite",
};

function formatElapsed(time) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return t("elapsedJustNow");
  if (minutes < 60) return t("elapsedMinutes", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("elapsedHours", { n: hours });
  return t("elapsedDays", { n: Math.floor(hours / 24) });
}

// 一括同期の記録が「実行中」のまま更新されていなければ、途中で止まったと見なす。
const BULK_STALE_MS = 60000;

function describeBulk(bulk) {
  if (!bulk) return t("never");
  const progress = t("bulkProgress", { done: bulk.done, total: bulk.total });
  const failed = bulk.failed > 0 ? t("bulkFailed", { n: bulk.failed }) : "";
  if (bulk.running && Date.now() - bulk.updatedAt > BULK_STALE_MS) {
    return t("bulkStalled", { progress });
  }
  if (bulk.running) return t("bulkRunning", { progress, failed });
  const finishedKey = bulk.done === bulk.total ? "bulkDone" : "bulkStopped";
  return t(finishedKey, { progress, failed, elapsed: formatElapsed(bulk.updatedAt) });
}

function showSyncStatus(status) {
  document.getElementById("ctt-sync-last").textContent = status.lastSuccessAt
    ? formatElapsed(status.lastSuccessAt)
    : t("never");
  document.getElementById("ctt-sync-bulk").textContent = describeBulk(status.bulk);
  document.getElementById("ctt-sync-all").disabled =
    !!status.bulk?.running && Date.now() - status.bulk.updatedAt <= BULK_STALE_MS;
  const errorElement = document.getElementById("ctt-sync-error");
  errorElement.hidden = !status.lastError;
  if (status.lastError) {
    errorElement.textContent = t("syncFailedAt", {
      elapsed: formatElapsed(status.lastError.at),
      message: status.lastError.message,
    });
  }
}

async function initSyncSettings() {
  const repoInput = document.getElementById("ctt-sync-repo");
  const tokenInput = document.getElementById("ctt-sync-token");
  const message = document.getElementById("ctt-sync-message");

  const manualButtons = document.getElementById("ctt-sync-manual");
  const permissionNote = document.getElementById("ctt-sync-permission");
  // 保存ボタンでは許可の画面を最初に出す必要があり、その前に読み込みを待てないので、ここに持っておく。
  let savedConfig = null;

  // 設定があっても、GitHub との通信が許可されていなければ同期できない。
  const showSavedState = (config, isPermitted) => {
    savedConfig = config;
    repoInput.value = config?.repo ?? "";
    tokenInput.value = "";
    tokenInput.placeholder = config ? t("syncTokenSaved") : "";
    manualButtons.hidden = !config || !isPermitted;
    permissionNote.hidden = !config || isPermitted;
  };

  // 開いているタブが最新の状態を持っているので、同期はタブに任せる。
  document.getElementById("ctt-sync-now").addEventListener("click", async () => {
    message.textContent = t("syncing");
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let result = null;
    try {
      result = await chrome.tabs.sendMessage(tab.id, { type: "ctt:sync-now" });
    } catch {
      result = null;
    }
    if (!result) {
      message.textContent = t("syncNeedChatTab");
    } else if (!result.ok) {
      message.textContent = t("syncRetry", { error: result.error });
    } else if (result.localChanged) {
      message.textContent = t("syncPulled");
    } else {
      message.textContent = t(result.remoteChanged ? "syncPushed" : "syncUpToDate");
    }
  });

  // 開いている会話は、タブが最新の状態を持っているのでタブに同期させ、一括同期からは外す。
  document.getElementById("ctt-sync-all").addEventListener("click", async () => {
    message.textContent = t("syncStarting");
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
    message.textContent = t("syncBulkStarted");
  });

  CTT.storage.onSyncStatusChanged(showSyncStatus);
  const status = await CTT.storage.loadSyncStatus();
  showSyncStatus(status);
  // 同期の欄は初めは閉じておく。失敗してアイコンに「!」が出ているときだけ、理由が見えるように開く。
  document.getElementById("ctt-sync-section").open = !!status.lastError;

  const [config, isPermitted] = await Promise.all([
    CTT.storage.loadSyncConfig(),
    CTT.github.hasPermission(),
  ]);
  showSavedState(config, isPermitted);
  if (config && isPermitted) message.textContent = t("syncConfigSaved");

  document.getElementById("ctt-sync-save").addEventListener("click", async () => {
    const config = {
      repo: repoInput.value.trim(),
      token: tokenInput.value.trim() || savedConfig?.token || "",
    };
    if (!/^[\w.-]+\/[\w.-]+$/.test(config.repo) || !config.token) {
      message.textContent = t("syncInputRequired");
      return;
    }
    // ここより前で await すると、許可の画面を出せなくなる。
    let isGranted = false;
    try {
      isGranted = await CTT.github.requestPermission();
    } catch (error) {
      console.warn("[Thread Tree for Claude] 通信の許可を求められませんでした:", error);
    }
    if (!isGranted) {
      message.textContent = t("syncPermissionDenied");
      return;
    }
    message.textContent = t("syncChecking");
    try {
      const result = await CTT.github.testConnection(config);
      if (!result.ok) {
        const key = SYNC_ERROR_KEYS[result.reason];
        message.textContent = key ? t(key) : t("syncConnectOther", { reason: result.reason });
        return;
      }
      await CTT.storage.saveSyncConfig(config);
      showSavedState(config, true);
      message.textContent = t("syncConnected");
    } catch {
      message.textContent = t("syncNetworkFailed");
    }
  });

  document.getElementById("ctt-sync-remove").addEventListener("click", async () => {
    await CTT.storage.removeSyncConfig();
    await chrome.action.setBadgeText({ text: "" });
    // 使わない権限は残さない。
    try {
      await CTT.github.removePermission();
    } catch (error) {
      console.warn("[Thread Tree for Claude] 通信の許可を外せませんでした:", error);
    }
    showSavedState(null, false);
    message.textContent = t("syncRemoved");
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
      summary.textContent = t("clearSummaryAll", { count });
    } else {
      summary.textContent = t("clearSummaryConversation");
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
      message.textContent = t(all ? "clearDoneAll" : "clearDoneConversation");
    } catch (error) {
      console.warn("[Thread Tree for Claude] データの削除に失敗しました:", error);
      message.textContent = t("clearFailed");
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
      message.textContent = t("restoreInvalid");
      return;
    }
    const exportedAt = new Date(backup.exportedAt).toLocaleString();
    const treeCount = Object.keys(pendingData).filter((key) => key.startsWith("ctt:tree:")).length;
    summary.textContent = t("restoreSummary", {
      date: exportedAt,
      count: Object.keys(pendingData).length,
      trees: treeCount,
    });
    confirmBox.hidden = false;
  });

  document.getElementById("ctt-restore-run").addEventListener("click", async () => {
    if (!pendingData) return;
    try {
      await CTT.storage.restoreBackup(pendingData);
      message.textContent = t("restoreDone");
    } catch (error) {
      console.warn("[Thread Tree for Claude] 復元に失敗しました:", error);
      message.textContent = t("restoreFailed");
    }
    pendingData = null;
    confirmBox.hidden = true;
  });
}

async function init() {
  CTT.i18n.localizePage();
  if (new URLSearchParams(location.search).has("restore")) {
    initRestorePage();
    return;
  }
  const settings = await CTT.storage.loadSettings();
  showLastBackup(settings.lastBackupAt);
  document.getElementById("ctt-export").addEventListener("click", exportBackup);
  document.getElementById("ctt-open-guide").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL(t("welcomePage")) });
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
