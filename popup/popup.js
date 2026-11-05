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
  await Promise.all([showStatus(), showUsage()]);
}

init();
