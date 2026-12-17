// PC間の同期。このPCと同期先のデータを結合し、両方を同じ内容にそろえる。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const BUNDLE_VERSION = 1;
  const MAX_ATTEMPTS = 3;
  // 他のPCが先に書き込んだときに返る状態。読み直して結合し直す。
  const CONFLICT_STATUSES = [409, 422];
  const CHILD_STATUS_RANK = { pending: 0, failed: 1, done: 2 };

  function pickNewerChild(local, remote) {
    if (!local || !remote) return local ?? remote;
    const localRank = CHILD_STATUS_RANK[local.status] ?? 0;
    const remoteRank = CHILD_STATUS_RANK[remote.status] ?? 0;
    if (localRank !== remoteRank) return localRank > remoteRank ? local : remote;
    if ((local.savedAt ?? 0) !== (remote.savedAt ?? 0)) {
      return local.savedAt > remote.savedAt ? local : remote;
    }
    // 画像は子の保存より後に取り込むので、同じ子なら画像の多いほうを使う。
    return imageCount(local) > imageCount(remote) ? local : remote;
  }

  function imageCount(child) {
    return (child.questionImages?.length ?? 0) + (child.answerImages?.length ?? 0);
  }

  // 子は1件ずつ結合する。同じ質問を解除後に再び子にする操作はないので、解除を常に優先する。
  function mergeTree(local, remote) {
    if (!local && !remote) return null;
    const unlinked = { ...local?.unlinked };
    for (const [key, time] of Object.entries(remote?.unlinked ?? {})) {
      unlinked[key] = Math.max(unlinked[key] ?? 0, time);
    }

    const localChildren = local?.children ?? {};
    const remoteChildren = remote?.children ?? {};
    const children = {};
    for (const key of new Set([...Object.keys(localChildren), ...Object.keys(remoteChildren)])) {
      if (key in unlinked) continue;
      children[key] = pickNewerChild(localChildren[key], remoteChildren[key]);
    }
    return { children, unlinked };
  }

  // 同期先の並びを基準にして、ここにしかない質問を手前の質問の直後へ入れる。
  // 基準をそろえることで、どちらのPCで結合しても同じ並びになる。並びは画面の表示時に直る。
  function mergeOutline(local, remote) {
    if (!local || !remote) return local ?? remote ?? null;
    const localItems = local.items ?? [];
    const localText = new Map(localItems.map((item) => [item.key, item.text]));
    const items = (remote.items ?? []).map((item) =>
      item.text ? item : { ...item, text: localText.get(item.key) ?? "" }
    );

    const knownKeys = new Set(items.map((item) => item.key));
    let previousKey = null;
    for (const item of localItems) {
      if (!knownKeys.has(item.key)) {
        const previousIndex = items.findIndex((other) => other.key === previousKey);
        items.splice(previousIndex + 1, 0, item);
        knownKeys.add(item.key);
      }
      previousKey = item.key;
    }
    return { items };
  }

  // 開閉は会話ごとに、後から変更したほうを採用する。
  function mergeCollapse(local, remote) {
    if (!local || !remote) return local ?? remote ?? null;
    return (local.changedAt ?? 0) > (remote.changedAt ?? 0) ? local : remote;
  }

  function mergeBundles(local, remote) {
    return {
      version: BUNDLE_VERSION,
      conversationId: local.conversationId,
      updatedAt: new Date().toISOString(),
      collapse: mergeCollapse(local.collapse, remote?.collapse),
      outline: mergeOutline(local.outline, remote?.outline),
      tree: mergeTree(local.tree, remote?.tree),
    };
  }

  function sortKeysDeep(value) {
    if (Array.isArray(value)) return value.map(sortKeysDeep);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeysDeep(value[key])])
    );
  }

  // approxTop は画面の大きさで変わる仮の位置なので、変更として扱わない。
  function comparableText(bundle) {
    const items = bundle?.outline?.items?.map(({ key, text }) => ({ key, text })) ?? null;
    return JSON.stringify(
      sortKeysDeep({
        collapse: bundle?.collapse ?? null,
        items,
        tree: bundle?.tree ?? null,
      })
    );
  }

  function assertReadableBundle(bundle, conversationId) {
    if (bundle?.version !== BUNDLE_VERSION || bundle.conversationId !== conversationId) {
      throw new Error(CTT.i18n.t("syncFormatMismatch"));
    }
  }

  // このPCと同期先を結合して、変わった側だけ書き込む。戻り値で、どちらが変わったかを返す。
  // getLocal が null を返したら（別の会話へ移ったら）、何もせず終える。
  async function runSync(conversationId, { read, write, getLocal, applyLocal }) {
    let localChanged = false;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const remote = await read();
      if (remote) assertReadableBundle(remote.bundle, conversationId);
      const local = await getLocal();
      if (!local) return { localChanged, remoteChanged: false };
      const merged = mergeBundles(local, remote?.bundle);
      // データのない会話は同期先に作らない。
      if (!merged.collapse && !merged.outline && !merged.tree) {
        return { localChanged, remoteChanged: false };
      }

      if (comparableText(local) !== comparableText(merged)) {
        await applyLocal(merged);
        localChanged = true;
      }
      if (remote && comparableText(remote.bundle) === comparableText(merged)) {
        return { localChanged, remoteChanged: false };
      }
      try {
        await write(merged, remote?.sha);
        return { localChanged, remoteChanged: true };
      } catch (error) {
        if (!CONFLICT_STATUSES.includes(error.status)) throw error;
      }
    }
    throw new Error(CTT.i18n.t("syncConflict"));
  }

  // タブが状態を持っていない会話を、保存データのまま同期する。
  function syncConversation(config, conversationId) {
    return runSync(conversationId, {
      read: () => CTT.github.readConversation(config, conversationId),
      write: (bundle, sha) => CTT.github.writeConversation(config, conversationId, bundle, sha),
      getLocal: () => CTT.storage.readConversationBundle(conversationId),
      applyLocal: (bundle) => CTT.storage.writeConversationBundle(bundle),
    });
  }

  CTT.sync = { mergeBundles, runSync, syncConversation };
})();
