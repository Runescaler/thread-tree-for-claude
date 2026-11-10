// 同期先のGitHubリポジトリとの通信。トークンはログに出さない。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const API_ROOT = "https://api.github.com";
  const CONNECTION_TEST_PATH = ".ctt-connection-test.json";

  function failure(action, status) {
    const error = new Error(`${action}に失敗しました（${status}）`);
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
        message: "接続テスト",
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
    if (!/^[\w-]+$/.test(conversationId)) throw new Error("会話IDの形式が正しくありません");
    return `/contents/conversations/${conversationId}.json`;
  }

  // 同期先に保存がなければ null を返す。1MBを超えると本文が届かないので、別の形式で取り直す。
  async function readConversation(config, conversationId) {
    const path = conversationPath(conversationId);
    const file = await request(config, path);
    if (file.status === 404) return null;
    if (!file.ok) throw failure("読み込み", file.status);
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
    if (!raw.ok) throw failure("読み込み", raw.status);
    return { sha: file.data.sha, bundle: await raw.json() };
  }

  // sha が同期先と違うときは失敗する（他のPCの変更を上書きしないため）。
  async function writeConversation(config, conversationId, bundle, sha) {
    const result = await request(config, conversationPath(conversationId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `同期: ${conversationId.slice(0, 8)}`,
        content: encodeBase64(JSON.stringify(bundle)),
        ...(sha ? { sha } : {}),
      }),
    });
    if (!result.ok) throw failure("保存", result.status);
    return result.data.content.sha;
  }

  CTT.github = { testConnection, readConversation, writeConversation };
})();
