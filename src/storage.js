// 保存と読み込み。chrome.storage.local へ、会話IDごとに種類別のキーで保存する。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const COLLAPSE_PREFIX = "ctt:conversation:";
  const OUTLINE_PREFIX = "ctt:outline4:";
  const TREE_PREFIX = "ctt:tree:";
  const SETTINGS_KEY = "ctt:settings";
  const SYNC_CONFIG_KEY = "cttsync-config";
  const SYNC_STATUS_KEY = "cttsync-status";
  const BUNDLE_VERSION = 1;
  const DEFAULT_SETTINGS = {
    enabled: true,
    insertLabel: false,
    showOutline: true,
    showCollapseButtons: true,
    lastBackupAt: null,
  };
  const DATA_PREFIX = "ctt:";
  const BACKUP_APP = "claude-thread-tree";
  const BACKUP_VERSION = 1;

  function isBackupKey(key) {
    return key.startsWith(DATA_PREFIX) && key !== SETTINGS_KEY;
  }

  // 設定はこのPCの好みなので含めず、会話ごとのデータだけを書き出す。
  async function createBackup() {
    flush();
    const all = await chrome.storage.local.get(null);
    const data = Object.fromEntries(Object.entries(all).filter(([key]) => isBackupKey(key)));
    return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data };
  }

  // 形式が正しいときだけ data を返す。正しくなければ null を返し、何も変更させない。
  function validateBackup(backup) {
    if (backup?.app !== BACKUP_APP || backup.version !== BACKUP_VERSION) return null;
    const { data } = backup;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const isValid = Object.entries(data).every(
      ([key, value]) => isBackupKey(key) && value && typeof value === "object"
    );
    return isValid ? data : null;
  }

  // ファイルにある会話は置き換え、ファイルにない会話は残す。
  async function restoreBackup(data) {
    await chrome.storage.local.set(data);
  }
  const SAVE_DELAY_MS = 300;

  let pending = {};
  let saveTimer = null;

  function warnFailure(action, error) {
    console.warn(`[Thread Tree for Claude] ${action}に失敗しました:`, error);
  }

  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (Object.keys(pending).length === 0) return;
    const values = pending;
    pending = {};
    // 拡張を更新した後の古いタブでは、同期的に例外が出ることがある。
    try {
      chrome.storage.local.set(values).catch((error) => warnFailure("保存", error));
    } catch (error) {
      warnFailure("保存", error);
    }
  }

  // 連続操作をまとめて書き込む。
  function save(key, value) {
    pending[key] = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, SAVE_DELAY_MS);
  }

  function conversationKeys(conversationId) {
    return [COLLAPSE_PREFIX, OUTLINE_PREFIX, TREE_PREFIX].map((prefix) => prefix + conversationId);
  }

  // まだ書き込んでいない保存を捨てる。消したデータを書き戻さないため。null ならすべての会話が対象。
  function discardPending(conversationId) {
    const keys = conversationId ? conversationKeys(conversationId) : null;
    for (const key of Object.keys(pending)) {
      if (keys ? keys.includes(key) : isBackupKey(key)) delete pending[key];
    }
    if (Object.keys(pending).length === 0) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  // 1つの会話のデータ（開閉・目次・親子）を消す。設定と同期の接続設定は残す。
  async function removeConversationData(conversationId) {
    await chrome.storage.local.remove(conversationKeys(conversationId));
  }

  // バックアップに入るデータをすべて消す。古い版のキーも ctt: で始まるので一緒に消える。
  async function removeAllData() {
    const keys = Object.keys(await chrome.storage.local.get(null)).filter(isBackupKey);
    await chrome.storage.local.remove(keys);
  }

  async function load(key) {
    flush();
    try {
      const result = await chrome.storage.local.get(key);
      return result[key] ?? null;
    } catch (error) {
      warnFailure("読み込み", error);
      return null;
    }
  }

  // バックグラウンド処理には window がないので globalThis を使う。
  globalThis.addEventListener("pagehide", flush);

  // 拡張を更新すると、再読み込み前の古いページからは保存できなくなる。
  function isContextAlive() {
    return !!globalThis.chrome?.runtime?.id;
  }

  async function loadSettings() {
    const settings = await load(SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...settings };
  }

  async function saveSettings(changes) {
    const settings = await loadSettings();
    await chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, ...changes } });
  }

  function onSettingsChanged(listener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !changes[SETTINGS_KEY]) return;
      listener({ ...DEFAULT_SETTINGS, ...changes[SETTINGS_KEY].newValue });
    });
  }

  // 1つの会話の同期に使うデータをまとめる。
  async function readConversationBundle(conversationId) {
    flush();
    const keys = {
      collapse: COLLAPSE_PREFIX + conversationId,
      outline: OUTLINE_PREFIX + conversationId,
      tree: TREE_PREFIX + conversationId,
    };
    const stored = await chrome.storage.local.get(Object.values(keys));
    return {
      version: BUNDLE_VERSION,
      conversationId,
      updatedAt: new Date().toISOString(),
      collapse: stored[keys.collapse] ?? null,
      outline: stored[keys.outline] ?? null,
      tree: stored[keys.tree] ?? null,
    };
  }

  async function writeConversationBundle(bundle) {
    const { conversationId, collapse, outline, tree } = bundle;
    const values = {};
    if (collapse) values[COLLAPSE_PREFIX + conversationId] = collapse;
    if (outline) values[OUTLINE_PREFIX + conversationId] = outline;
    if (tree) values[TREE_PREFIX + conversationId] = tree;
    await chrome.storage.local.set(values);
  }

  // トークンを含むので、バックアップに入らないキー（ctt: で始まらない）に保存する。
  async function loadSyncConfig() {
    const result = await chrome.storage.local.get(SYNC_CONFIG_KEY);
    return result[SYNC_CONFIG_KEY] ?? null;
  }

  async function saveSyncConfig(config) {
    await chrome.storage.local.set({ [SYNC_CONFIG_KEY]: config });
  }

  async function removeSyncConfig() {
    await chrome.storage.local.remove([SYNC_CONFIG_KEY, SYNC_STATUS_KEY]);
  }

  // 同期の結果（最終同期時刻、直近のエラー、一括同期の進み具合）。このPCの状態なのでバックアップに入れない。
  async function loadSyncStatus() {
    const result = await chrome.storage.local.get(SYNC_STATUS_KEY);
    return result[SYNC_STATUS_KEY] ?? {};
  }

  async function updateSyncStatus(changes) {
    const status = await loadSyncStatus();
    await chrome.storage.local.set({ [SYNC_STATUS_KEY]: { ...status, ...changes } });
  }

  function onSyncStatusChanged(listener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !(SYNC_STATUS_KEY in changes)) return;
      listener(changes[SYNC_STATUS_KEY].newValue ?? {});
    });
  }

  // このPCに保存データがある会話のID。
  async function listConversationIds() {
    const keys = Object.keys(await chrome.storage.local.get(null));
    const ids = new Set();
    for (const prefix of [COLLAPSE_PREFIX, OUTLINE_PREFIX, TREE_PREFIX]) {
      for (const key of keys) {
        if (key.startsWith(prefix)) ids.add(key.slice(prefix.length));
      }
    }
    return [...ids].filter((id) => /^[\w-]+$/.test(id));
  }

  CTT.storage = {
    isContextAlive,
    readConversationBundle,
    writeConversationBundle,
    loadSyncConfig,
    saveSyncConfig,
    removeSyncConfig,
    loadSyncStatus,
    updateSyncStatus,
    onSyncStatusChanged,
    listConversationIds,
    loadSettings,
    saveSettings,
    onSettingsChanged,
    createBackup,
    validateBackup,
    restoreBackup,
    removeConversationData,
    removeAllData,
    discardPending,
    save,
    flush,
    load,
    collapseKey: (conversationId) => COLLAPSE_PREFIX + conversationId,
    outlineKey: (conversationId) => OUTLINE_PREFIX + conversationId,
    treeKey: (conversationId) => TREE_PREFIX + conversationId,
  };
})();
