// 同期先のGitHubリポジトリとの通信。トークンはログに出さない。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const API_ROOT = "https://api.github.com";
  const CONNECTION_TEST_PATH = ".ctt-connection-test.json";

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

  CTT.github = { testConnection };
})();
