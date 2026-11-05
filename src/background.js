// バックグラウンド処理。claude.ai のページからはGitHubへ通信できないので、ここで代わりに行う。
importScripts("storage.js", "github.js", "sync.js");

const HANDLERS = {
  "ctt:github-read": (config, message) =>
    CTT.github.readConversation(config, message.conversationId),
  "ctt:github-write": (config, message) =>
    CTT.github.writeConversation(config, message.conversationId, message.bundle, message.sha),
  // 閉じた会話はタブが状態を持っていないので、保存データのまま同期する。
  "ctt:sync-stored": (config, message) =>
    CTT.sync.syncConversation(config, message.conversationId),
};

async function handle(handler, message) {
  const config = await CTT.storage.loadSyncConfig();
  if (!config) return { ok: false, error: "同期の接続が設定されていません" };
  try {
    return { ok: true, result: await handler(config, message) };
  } catch (error) {
    return { ok: false, error: error.message, status: error.status };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = HANDLERS[message?.type];
  if (!handler) return false;
  handle(handler, message).then(sendResponse);
  return true; // 応答が非同期であることを伝える
});
