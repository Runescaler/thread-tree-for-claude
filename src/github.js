// 同期先のGitHubリポジトリとの通信。トークンはログに出さない。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const API_ROOT = "https://api.github.com";
  const CONNECTION_TEST_PATH = ".ctt-connection-test.json";

  function failure(messageKey, status) {
    const error = new Error(CTT.i18n.t(messageKey, { status }));
    error.status = status;
    return error;
  }

  async function request(config, path, options = {}) {
    const response = await fetch(`${API_ROOT}/repos/${config.repo}${path}`, {
      ...options,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${config.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...options.headers,
      },
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  }

  function encodeBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  // 会話の内容を置くので、公開リポジトリには書き込まない。
  async function testConnection(config) {
    const repo = await request(config, "");
    if (!repo.ok) return { ok: false, reason: `repo-${repo.status}` };
    if (repo.data?.private !== true) return { ok: false, reason: "public" };

    const contentPath = `/contents/${CONNECTION_TEST_PATH}`;
    const existing = await request(config, contentPath);
    const written = await request(config, contentPath, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: CTT.i18n.t("commitConnectionTest"),
        content: encodeBase64(JSON.stringify({ testedAt: new Date().toISOString() })),
        ...(existing.ok ? { sha: existing.data.sha } : {}),
      }),
    });
    if (!written.ok) return { ok: false, reason: `write-${written.status}` };
    return { ok: true };
  }

  function decodeBase64(base64) {
    const binary = atob(base64.replace(/\s/g, ""));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function conversationPath(conversationId) {
    if (!/^[\w-]+$/.test(conversationId)) throw new Error(CTT.i18n.t("invalidConversationId"));
    return `/contents/conversations/${conversationId}.json`;
  }

  // 同期先に保存がなければ null を返す。1MBを超えると本文が届かないので、別の形式で取り直す。
  async function readConversation(config, conversationId) {
    const path = conversationPath(conversationId);
    const file = await request(config, path);
    if (file.status === 404) return null;
    if (!file.ok) throw failure("githubReadFailed", file.status);
    if (file.data.encoding === "base64" && file.data.content) {
      return { sha: file.data.sha, bundle: JSON.parse(decodeBase64(file.data.content)) };
    }
    const raw = await fetch(`${API_ROOT}/repos/${config.repo}${path}`, {
      headers: {
        Accept: "application/vnd.github.raw+json",
        Authorization: `Bearer ${config.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
    });
    if (!raw.ok) throw failure("githubReadFailed", raw.status);
    return { sha: file.data.sha, bundle: await raw.json() };
  }

  // sha が同期先と違うときは失敗する（他のPCの変更を上書きしないため）。
  async function writeConversation(config, conversationId, bundle, sha) {
    const result = await request(config, conversationPath(conversationId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: CTT.i18n.t("commitSync", { id: conversationId.slice(0, 8) }),
        content: encodeBase64(JSON.stringify(bundle)),
        ...(sha ? { sha } : {}),
      }),
    });
    if (!result.ok) throw failure("githubWriteFailed", result.status);
    return result.data.content.sha;
  }

  // GitHub との通信は任意の権限。同期を設定するときに許可を求める（manifest の optional_host_permissions）。
  // content script からは chrome.permissions を使えないので、ポップアップとバックグラウンド処理だけで使う。
  const PERMISSION = { origins: [`${API_ROOT}/*`] };

  // ボタンを押した直後でないと許可の画面を出せないので、クリックの処理の最初に呼ぶ。
  function requestPermission() {
    return chrome.permissions.request(PERMISSION);
  }

  function hasPermission() {
    return chrome.permissions.contains(PERMISSION);
  }

  function removePermission() {
    return chrome.permissions.remove(PERMISSION);
  }

  CTT.github = {
    testConnection,
    readConversation,
    writeConversation,
    requestPermission,
    hasPermission,
    removePermission,
  };
})();
