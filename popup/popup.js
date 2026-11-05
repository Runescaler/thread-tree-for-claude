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

async function showStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "ctt:get-status" });
    statusElement.textContent = STATUS_TEXT[response.status] ?? response.status;
  } catch {
    // 拡張が動いていないタブや、更新後に再読み込みしていないタブは応答しない。
    statusElement.textContent = "応答なし（claude.ai 以外のタブ、または再読み込みが必要です）";
  }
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
  return `claude-thread-tree-backup-${date}.json`;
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

  // 開いているタブの会話を調べて、同期先との手動の保存や読み込みを行う。
  const withActiveConversation = async (action) => {
    const config = await CTT.storage.loadSyncConfig();
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let conversationId = null;
    try {
      ({ conversationId } = await chrome.tabs.sendMessage(tab.id, { type: "ctt:get-status" }));
    } catch {
      conversationId = null;
    }
    if (!config || !conversationId) {
      message.textContent = "claude.ai の会話を開いたタブで操作してください。";
      return;
    }
    message.textContent = "同期しています…";
    try {
      await action(config, conversationId, tab);
    } catch (error) {
      message.textContent = `${error.message}。もう一度試してください。`;
    }
  };

  document.getElementById("ctt-sync-upload").addEventListener("click", () =>
    withActiveConversation(async (config, conversationId) => {
      const remote = await CTT.github.readConversation(config, conversationId);
      const bundle = await CTT.storage.readConversationBundle(conversationId);
      await CTT.github.writeConversation(config, conversationId, bundle, remote?.sha);
      message.textContent = "同期先へ保存しました。";
    })
  );

  document.getElementById("ctt-sync-download").addEventListener("click", () =>
    withActiveConversation(async (config, conversationId, tab) => {
      const remote = await CTT.github.readConversation(config, conversationId);
      if (!remote) {
        message.textContent = "この会話は、まだ同期先に保存されていません。";
        return;
      }
      await CTT.storage.writeConversationBundle(remote.bundle);
      await chrome.tabs.reload(tab.id);
      message.textContent = "読み込みました。タブを再読み込みします。";
    })
  );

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
    showSavedState(null);
    message.textContent = "接続の設定を削除しました。このPCからは通信しません。";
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
      console.warn("[Claude Thread Tree] 復元に失敗しました:", error);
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
  await Promise.all([showStatus(), showUsage(), initSyncSettings()]);
}

init();
