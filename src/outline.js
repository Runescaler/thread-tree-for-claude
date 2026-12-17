// 目次とジャンプ。画面に現れた質問を記録し、会話ごとに保存する。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const S = CTT.selectors;
  const { t } = CTT.i18n;
  const TEXT = {
    button: t("outlineButton"),
    empty: t("outlineEmpty"),
    noText: t("noText"),
    searching: t("outlineSearching"),
    waitingOlder: t("outlineWaitingOlder"),
    notFound: t("outlineNotFound"),
  };
  const MAX_TEXT_LENGTH = 80;
  // 画面上部のヘッダーに隠れないように空ける余白。
  const JUMP_TOP_MARGIN_PX = 64;
  const SEARCH_STEP_RATIO = 0.8;
  // スクロール後、仮想スクロールが行を描画するまで待つ時間。
  const SEARCH_STEP_WAIT_MS = 60;
  const SEARCH_TIMEOUT_MS = 45000;
  // 一番上に着いたときに、古いメッセージが読み込まれるのを待つ時間。
  const OLDER_MESSAGES_WAIT_MS = 2000;
  const OLDER_MESSAGES_POLL_MS = 100;
  const SEARCH_CANCEL_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"];

  let conversationId = null;
  let isReady = false;
  let loadToken = 0;
  let items = []; // { key, text, approxTop } を会話の順に持つ
  let lastSignature = "";
  // 行には会話IDがないので、URLが変わったときに画面にあった行を覚えておき、
  // それらがすべて消えるまでは新しい会話の行と見なさない。
  let transitionKeys = null;
  let panel = null;
  let panelToggle = null;
  let isPanelOpen = false;
  let statusElement = null;
  let searchId = 0;
  let removeSearchListeners = null;

  function ensurePanel() {
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "ctt-outline-panel";

      statusElement = document.createElement("div");
      statusElement.className = "ctt-outline-status";
      statusElement.hidden = true;

      panelToggle = document.createElement("button");
      panelToggle.type = "button";
      panelToggle.className = "ctt-control-button ctt-outline-toggle";
      panelToggle.textContent = TEXT.button;
      panelToggle.addEventListener("click", () => {
        isPanelOpen = !isPanelOpen;
        syncPanelVisibility();
      });
      CTT.collapse.prependControl(panelToggle);
      // 目次の外をクリックしたら閉じる。パネルと開閉ボタンの操作では閉じない。
      document.addEventListener(
        "click",
        (event) => {
          if (!isPanelOpen) return;
          if (panel.contains(event.target) || panelToggle.contains(event.target)) return;
          isPanelOpen = false;
          syncPanelVisibility();
        },
        true
      );
      renderPanel();
    }
    if (!panel.isConnected) document.body.appendChild(panel);
    syncPanelVisibility();
  }

  function syncPanelVisibility() {
    panel.hidden = !isPanelOpen || !conversationId;
    panelToggle.setAttribute("aria-expanded", String(isPanelOpen));
  }

  function renderPanel() {
    if (!panel) return;
    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ctt-outline-empty";
      empty.textContent = TEXT.empty;
      panel.replaceChildren(statusElement, empty);
      return;
    }
    const list = document.createElement("ol");
    list.className = "ctt-outline-list";
    const knownKeySet = knownKeys();
    for (const item of items) {
      // 親が目次にある子は、親の下に並べるのでここでは飛ばす。
      if (isUnderKnownRoot(item.key, knownKeySet)) continue;
      appendEntryWithChildren(list, item.key, CTT.tree.stripLabel(item.text), 0);
    }
    panel.replaceChildren(statusElement, list);
  }

  function isUnderKnownRoot(questionKey, knownKeySet) {
    let key = CTT.tree.parentOf(questionKey);
    if (!key) return false;
    while (CTT.tree.parentOf(key)) key = CTT.tree.parentOf(key);
    return knownKeySet.has(key);
  }

  function appendEntryWithChildren(list, questionKey, text, depth) {
    const label = text || TEXT.noText;
    const jumpButton = document.createElement("button");
    jumpButton.type = "button";
    jumpButton.className = "ctt-outline-item";
    jumpButton.textContent = depth > 0 ? `└ ${label}` : label;
    jumpButton.title = label;
    jumpButton.addEventListener("click", () => {
      if (CTT.tree.parentOf(questionKey)) {
        CTT.tree.moveToChild(questionKey);
      } else {
        jumpTo(questionKey);
      }
    });

    const entry = document.createElement("li");
    entry.style.setProperty("--ctt-depth", String(depth));
    entry.appendChild(jumpButton);
    list.appendChild(entry);

    for (const child of CTT.tree.childEntries(questionKey)) {
      appendEntryWithChildren(list, child.key, child.text, depth + 1);
    }
  }

  function setStatus(text) {
    if (!statusElement) return;
    statusElement.textContent = text;
    statusElement.hidden = !text;
  }

  function cancelSearch() {
    searchId += 1;
    removeSearchListeners?.();
    removeSearchListeners = null;
  }

  function listenForSearchCancel() {
    const onUserInput = () => {
      cancelSearch();
      setStatus("");
    };
    const options = { capture: true, passive: true };
    for (const type of SEARCH_CANCEL_EVENTS) window.addEventListener(type, onUserInput, options);
    removeSearchListeners = () => {
      for (const type of SEARCH_CANCEL_EVENTS) window.removeEventListener(type, onUserInput, options);
    };
  }

  // getOffset は、質問の行から実際に見せたい位置までの距離を返す（箱の中の子へ移動するとき）。
  function arriveAt(questionKey, scroller, getOffset) {
    setStatus("");
    CTT.collapse.expand(questionKey);
    const offset = getOffset?.() ?? 0;
    CTT.collapse.keepAnchor({
      scroller,
      questionKey,
      role: "question",
      desiredTop: scroller.getBoundingClientRect().top + JUMP_TOP_MARGIN_PX - offset,
    });
  }

  // 今見ている質問と目次の順番を比べて、探す方向を決める（-1 が上、1 が下）。
  function directionTo(questionKey, scroller) {
    const viewTop = scroller.getBoundingClientRect().top;
    const topRow = [...document.querySelectorAll(S.transcriptRow)].find(
      (row) => row.getBoundingClientRect().bottom > viewTop
    );
    const currentKey = topRow && CTT.collapse.readRow(topRow)?.questionKey;
    const currentIndex = items.findIndex((item) => item.key === currentKey);
    const targetIndex = items.findIndex((item) => item.key === questionKey);
    if (currentIndex === -1 || targetIndex === -1) return -1;
    return targetIndex < currentIndex ? -1 : 1;
  }

  function isAtScrollEnd(scroller, direction) {
    return direction < 0
      ? scroller.scrollTop <= 0
      : scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
  }

  // 一番上に見えても、古いメッセージをまだ読み込んでいないだけのことがある。
  // 位置や全体の高さが変わるか、目的の行が現れたら true を返す。
  async function waitForOlderMessages(questionKey, scroller, id) {
    const startHeight = scroller.scrollHeight;
    const deadline = Date.now() + OLDER_MESSAGES_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, OLDER_MESSAGES_POLL_MS));
      if (id !== searchId) return false;
      const hasChanged = scroller.scrollTop > 0 || scroller.scrollHeight !== startHeight;
      if (hasChanged || CTT.collapse.findRow(questionKey, "question")) return true;
    }
    return false;
  }

  async function searchFor(questionKey, scroller, getOffset) {
    const id = searchId;
    const startTop = scroller.scrollTop;
    const deadline = Date.now() + SEARCH_TIMEOUT_MS;
    let direction = directionTo(questionKey, scroller);
    let hasReversed = false;

    listenForSearchCancel();
    setStatus(TEXT.searching);

    while (Date.now() < deadline) {
      // 目次の順番が仮のものでも見つけられるよう、端まで行ったら逆方向も探す。
      if (isAtScrollEnd(scroller, direction)) {
        if (direction < 0) {
          setStatus(TEXT.waitingOlder);
          const hasMore = await waitForOlderMessages(questionKey, scroller, id);
          if (id !== searchId) return;
          setStatus(TEXT.searching);
          if (CTT.collapse.findRow(questionKey, "question")) {
            cancelSearch();
            arriveAt(questionKey, scroller, getOffset);
            return;
          }
          if (hasMore) continue;
        }
        if (hasReversed) break;
        hasReversed = true;
        direction = -direction;
        continue;
      }
      scroller.scrollTop += direction * scroller.clientHeight * SEARCH_STEP_RATIO;
      await new Promise((resolve) => setTimeout(resolve, SEARCH_STEP_WAIT_MS));
      if (id !== searchId) return;

      if (CTT.collapse.findRow(questionKey, "question")) {
        cancelSearch();
        arriveAt(questionKey, scroller, getOffset);
        return;
      }
    }

    cancelSearch();
    scroller.scrollTop = startTop;
    setStatus(TEXT.notFound);
  }

  function jumpTo(questionKey, getOffset) {
    cancelSearch();
    const scroller = CTT.collapse.findScroller();
    if (!scroller) {
      console.warn("[Thread Tree for Claude] スクロール要素が見つからないため移動できません");
      return;
    }
    if (CTT.collapse.findRow(questionKey, "question")) {
      arriveAt(questionKey, scroller, getOffset);
    } else {
      searchFor(questionKey, scroller, getOffset);
    }
  }

  function readFirstLine(userMessage) {
    // 親を示す印の行は読み飛ばし、質問の本文を目次に出す。
    const firstLine = userMessage.innerText
      .split("\n")
      .map(CTT.tree.stripLabel)
      .find(Boolean);
    return (firstLine ?? "").slice(0, MAX_TEXT_LENGTH);
  }

  function renderedKeys() {
    const keys = new Set();
    for (const row of document.querySelectorAll(S.transcriptRow)) {
      const info = CTT.collapse.readRow(row);
      if (info) keys.add(info.questionKey);
    }
    return keys;
  }

  function isInTransition() {
    if (!transitionKeys) return false;
    const stillRendered = [...renderedKeys()].some((key) => transitionKeys.has(key));
    if (stillRendered) return true;
    transitionKeys = null;
    return false;
  }

  // スペーサーで区切られていない行のかたまりごとに、質問を集める。
  function collectGroups() {
    const groups = [];
    let current = null;
    for (const row of document.querySelectorAll(S.transcriptRow)) {
      if (!current || !row.previousElementSibling?.matches(S.transcriptRow)) {
        current = [];
        groups.push(current);
      }
      const info = CTT.collapse.readRow(row);
      if (info?.role === "question") current.push({ row, info });
    }
    return groups.filter((group) => group.length > 0);
  }

  function toItems(group, scroller) {
    const viewTop = scroller?.getBoundingClientRect().top ?? 0;
    return group.map(({ row, info }) => {
      const existing = items.find((item) => item.key === info.questionKey);
      return {
        key: info.questionKey,
        // 以前に印ごと保存した項目は、行が現れたときに本文で直す。
        text: CTT.tree.stripLabel(existing?.text ?? "") || readFirstLine(info.userMessage),
        approxTop: scroller
          ? Math.round(scroller.scrollTop + row.getBoundingClientRect().top - viewTop)
          : null,
      };
    });
  }

  // つながりが分からないときだけ使う仮の位置。高さが変わるとずれるので近似でしかない。
  function indexByApproxTop(list, approxTop) {
    if (approxTop === null) return list.length;
    const index = list.findIndex((item) => item.approxTop !== null && item.approxTop > approxTop);
    return index === -1 ? list.length : index;
  }

  // かたまりの中は実際に隣り合っているので、まとめて1か所に置く。
  // これで新しい質問の挿入と、仮の位置で並べた質問の修正を同じ処理で行える。
  function placeGroup(groupItems, previousKey) {
    const groupKeys = new Set(groupItems.map((item) => item.key));
    const rest = items.filter((item) => !groupKeys.has(item.key));

    const knownIndexes = [];
    items.forEach((item, index) => {
      if (groupKeys.has(item.key)) knownIndexes.push(index);
    });

    let insertAt;
    if (knownIndexes.length > 0) {
      const middle = knownIndexes[Math.floor(knownIndexes.length / 2)];
      insertAt = items.slice(0, middle).filter((item) => !groupKeys.has(item.key)).length;
    } else {
      insertAt = indexByApproxTop(rest, groupItems[0].approxTop);
    }

    // 画面上で前にあるかたまりより後ろに置く。
    if (previousKey) {
      const previousIndex = rest.findIndex((item) => item.key === previousKey);
      insertAt = Math.max(insertAt, previousIndex + 1);
    }

    items = [...rest.slice(0, insertAt), ...groupItems, ...rest.slice(insertAt)];
  }

  function contentSignature() {
    return items.map((item) => `${item.key}:${item.text}`).join("\n");
  }

  function update() {
    if (CTT.runtime?.isStopped) return;
    ensurePanel();
    if (!isReady || !conversationId) return;
    if (isInTransition()) return;

    const groups = collectGroups();
    const signature = groups
      .map((group) => group.map(({ info }) => info.questionKey).join("|"))
      .join("/");
    // 生成中は監視が頻繁に動くので、質問の並びが同じなら何もしない。
    if (signature === lastSignature) return;
    lastSignature = signature;

    const before = contentSignature();
    const scroller = CTT.collapse.findScroller();
    let previousKey = null;
    for (const group of groups) {
      const groupItems = toItems(group, scroller);
      placeGroup(groupItems, previousKey);
      previousKey = groupItems[groupItems.length - 1].key;
    }

    if (contentSignature() !== before) {
      CTT.storage.save(CTT.storage.outlineKey(conversationId), { items });
      renderPanel();
    }
  }

  async function setConversation(nextConversationId) {
    // /new から /chat/<uuid> へ変わるときは同じ会話が続くので、行を覚えない。
    cancelSearch();
    setStatus("");
    // データを消した後に同じ会話を読み込み直すときも、画面の行はこの会話のものなので覚えない。
    if (conversationId && conversationId !== nextConversationId) transitionKeys = renderedKeys();

    conversationId = nextConversationId;
    isReady = false;
    items = [];
    lastSignature = "";
    renderPanel();

    const token = ++loadToken;
    if (!conversationId) return;

    const saved = await CTT.storage.load(CTT.storage.outlineKey(conversationId));
    // 読み込み中に別の会話へ移っていたら、古い結果は捨てる。
    if (token !== loadToken) return;

    items = saved?.items ?? [];
    // 画面に残っていた行がこの会話のものなら、待つ必要はない。
    if (transitionKeys && items.some((item) => transitionKeys.has(item.key))) {
      transitionKeys = null;
    }
    isReady = true;
    renderPanel();
    update();
  }

  function knownKeys() {
    return new Set(items.map((item) => item.key));
  }

  function textOf(questionKey) {
    return items.find((item) => item.key === questionKey)?.text ?? "";
  }

  function getSyncState() {
    return items.length > 0 ? { items: [...items] } : null;
  }

  function applySyncState(state) {
    if (!state || !conversationId) return;
    items = state.items ?? [];
    CTT.storage.save(CTT.storage.outlineKey(conversationId), { items });
    // 同じ行が並んでいても、新しい目次に合わせて置き直す。
    lastSignature = "";
    renderPanel();
    update();
  }

  CTT.outline = {
    setConversation,
    getSyncState,
    applySyncState,
    update,
    knownKeys,
    textOf,
    jumpTo,
    refresh: renderPanel,
  };
})();
