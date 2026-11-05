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

async function init() {
  const settings = await CTT.storage.loadSettings();
  enabledCheckbox.checked = settings.enabled;
  enabledCheckbox.addEventListener("change", async () => {
    await CTT.storage.saveSettings({ enabled: enabledCheckbox.checked });
    await showStatus();
  });
  await Promise.all([showStatus(), showUsage()]);
}

init();
