// バックグラウンド処理。claude.ai のページからはGitHubへ通信できないので、ここで代わりに行う。
// ほかに、インストール直後に使い方のページを開く。
// 同期の結果を記録し、失敗したら拡張のアイコンに「!」を出す。
importScripts("i18n.js", "storage.js", "github.js", "sync.js");

const { t } = CTT.i18n;

// 他のPCと保存が重なったときの状態。読み直して結合し直すので、失敗として記録しない。
const CONFLICT_STATUSES = [409, 422];
// GitHubは短時間の書き込み回数に上限があるので、一括同期では保存ごとに間をあける。
const BULK_WRITE_INTERVAL_MS = 1000;

// 利用者が読める説明にする。分からないものは元の文のまま出す。
function describeError(error) {
  switch (error.status) {
    case 401:
      return t("syncError401");
    case 403:
      return t("syncError403");
    case 404:
      return t("syncError404");
    default:
      return error instanceof TypeError ? t("syncErrorOffline") : error.message;
  }
}

async function showBadge(hasError) {
  await chrome.action.setBadgeText({ text: hasError ? "!" : "" });
  if (hasError) await chrome.action.setBadgeBackgroundColor({ color: "#d93025" });
}

async function recordSuccess() {
  await CTT.storage.updateSyncStatus({ lastSuccessAt: Date.now(), lastError: null });
  await showBadge(false);
}

async function recordFailure(message) {
  await CTT.storage.updateSyncStatus({ lastError: { message, at: Date.now() } });
  await showBadge(true);
}

const HANDLERS = {
  "ctt:github-read": (config, message) =>
    CTT.github.readConversation(config, message.conversationId),
  "ctt:github-write": (config, message) =>
    CTT.github.writeConversation(config, message.conversationId, message.bundle, message.sha),
  // 閉じた会話はタブが状態を持っていないので、保存データのまま同期する。
  "ctt:sync-stored": (config, message) =>
    CTT.sync.syncConversation(config, message.conversationId),
};

// 設定があり、GitHub との通信も許可されているときだけ設定を返す。
// 許可がないのは利用者が選んだ状態なので、失敗として記録しない（「!」を出さない）。
async function loadUsableConfig() {
  const config = await CTT.storage.loadSyncConfig();
  if (!config) return null;
  return (await CTT.github.hasPermission()) ? config : null;
}

async function handle(handler, message) {
  const config = await loadUsableConfig();
  if (!config) return { ok: false, error: t("syncNotAvailable") };
  try {
    const result = await handler(config, message);
    await recordSuccess();
    return { ok: true, result };
  } catch (error) {
    const description = describeError(error);
    if (!CONFLICT_STATUSES.includes(error.status)) await recordFailure(description);
    return { ok: false, error: description, status: error.status };
  }
}

let isBulkRunning = false;

// このPCにある会話を順番に同期する。開いている会話（skipIds）はタブに任せる。
async function syncAll(skipIds) {
  const config = await loadUsableConfig();
  if (!config || isBulkRunning) return;
  isBulkRunning = true;
  const ids = (await CTT.storage.listConversationIds()).filter((id) => !skipIds.includes(id));
  const bulk = { running: true, total: ids.length, done: 0, failed: 0, updatedAt: Date.now() };
  await CTT.storage.updateSyncStatus({ bulk });

  try {
    for (const id of ids) {
      try {
        const result = await CTT.sync.syncConversation(config, id);
        await recordSuccess();
        if (result.remoteChanged) {
          await new Promise((resolve) => setTimeout(resolve, BULK_WRITE_INTERVAL_MS));
        }
      } catch (error) {
        bulk.failed += 1;
        await recordFailure(describeError(error));
        console.warn(`[Thread Tree for Claude] 一括同期に失敗しました: ${id.slice(0, 8)}`, error.message);
        // トークンや権限の問題は、残りの会話でも同じなので止める。
        if ([401, 403, 404].includes(error.status) || error instanceof TypeError) break;
      }
      bulk.done += 1;
      bulk.updatedAt = Date.now();
      await CTT.storage.updateSyncStatus({ bulk });
    }
  } finally {
    bulk.running = false;
    bulk.updatedAt = Date.now();
    await CTT.storage.updateSyncStatus({ bulk });
    isBulkRunning = false;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "ctt:sync-all") {
    syncAll(message.skipIds ?? []).catch((error) =>
      console.warn("[Thread Tree for Claude] 一括同期を中断しました:", error.message)
    );
    sendResponse({ ok: true });
    return false;
  }
  // content script は許可の有無を調べられないので、ここで代わりに答える。
  if (message?.type === "ctt:sync-available") {
    loadUsableConfig().then((config) => sendResponse({ available: !!config }));
    return true; // 応答が非同期であることを伝える
  }
  const handler = HANDLERS[message?.type];
  if (!handler) return false;
  handle(handler, message).then(sendResponse);
  return true; // 応答が非同期であることを伝える
});

// 初めて入れたときだけ使い方のページを開く。更新のときは開かない。
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason !== "install") return;
  chrome.tabs.create({ url: chrome.runtime.getURL(t("welcomePage")) });
});

// ブラウザを再起動するとバッジが消えるので、記録から出し直す。
CTT.storage.loadSyncStatus().then((status) => showBadge(!!status.lastError));
