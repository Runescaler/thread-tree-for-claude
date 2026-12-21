// 折りたたみ。行は画面に現れたり消えたりするので、状態は質問キーで持ち、毎回行に適用し直す。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const S = CTT.selectors;
  const { t } = CTT.i18n;
  const TEXT = {
    expand: t("toggleExpand"),
    collapse: t("toggleCollapse"),
    collapseAll: t("collapseAll"),
    expandAll: t("expandAll"),
  };
  const ROLE_ATTR = "ctt-role";
  const COLLAPSED_ATTR = "ctt-collapsed";
  const QUESTION_BODY_ATTR = "ctt-question-body";
  const TOGGLE_CLASS = "ctt-toggle";
  const ANCHOR_FRAMES = 20;

  let conversationId = null;
  let isStateReady = true;
  let loadToken = 0;
  let defaultCollapsed = false;
  let overrides = {};
  let collapsedHeadings = {}; // 見出しのID → true。「全部畳む/開く」の影響を受けない
  let changedAt = null; // PC間の同期で、後から変更したほうを選ぶために使う
  let warnedNoRecognizedRows = false;
  let controls = null;
  let anchorRunId = 0;

  function isCollapsed(questionKey) {
    return overrides[questionKey] ?? defaultCollapsed;
  }

  function setCollapsed(questionKey, collapsed) {
    // 既定値と同じなら例外として持たず、保存データを小さく保つ。
    if (collapsed === defaultCollapsed) {
      delete overrides[questionKey];
    } else {
      overrides[questionKey] = collapsed;
    }
    persist();
  }

  function persist() {
    if (conversationId) {
      changedAt = Date.now();
      CTT.storage.save(CTT.storage.collapseKey(conversationId), getSyncState());
    }
  }

  // 一度も操作していない会話は、同期するデータがないので null を返す。
  function getSyncState() {
    const hasData =
      changedAt !== null ||
      defaultCollapsed ||
      Object.keys(overrides).length > 0 ||
      Object.keys(collapsedHeadings).length > 0;
    if (!hasData) return null;
    return {
      defaultCollapsed,
      overrides: { ...overrides },
      collapsedHeadings: { ...collapsedHeadings },
      changedAt,
    };
  }

  // 同期の結果を反映する。変更時刻は結果のものを保つ（新しくすると他のPCの変更に勝ってしまう）。
  function applySyncState(state) {
    if (!state || !conversationId) return;
    defaultCollapsed = state.defaultCollapsed ?? false;
    overrides = state.overrides ?? {};
    collapsedHeadings = state.collapsedHeadings ?? {};
    changedAt = state.changedAt ?? null;
    CTT.storage.save(CTT.storage.collapseKey(conversationId), state);
    applyAll();
    CTT.tree.update();
  }

  function isHeadingCollapsed(headingId) {
    return !!collapsedHeadings[headingId];
  }

  function expandHeading(headingId) {
    if (!isStateReady || !collapsedHeadings[headingId]) return;
    delete collapsedHeadings[headingId];
    persist();
  }

  function toggleHeading(headingId) {
    if (!isStateReady) return;
    if (collapsedHeadings[headingId]) {
      delete collapsedHeadings[headingId];
    } else {
      collapsedHeadings[headingId] = true;
    }
    persist();
  }

  function readRow(row) {
    const keyElement = row.matches(S.turnKey) ? row : row.querySelector(S.turnKey);
    const key = keyElement?.getAttribute(S.turnKeyAttr);
    if (!key) return null;

    const assistantMessage = row.querySelector(S.assistantMessage);
    if (assistantMessage) {
      if (!key.endsWith(S.replyKeySuffix)) return null;
      return {
        role: "answer",
        questionKey: key.slice(0, -S.replyKeySuffix.length),
        isStreaming: assistantMessage.getAttribute(S.streamingAttr) === "true",
        assistantMessage,
      };
    }

    const userMessage = row.querySelector(S.userMessage);
    if (userMessage) return { role: "question", questionKey: key, userMessage };
    return null;
  }

  function findToggle(row) {
    return row.querySelector(`:scope > .${TOGGLE_CLASS}`);
  }

  function createToggle() {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = TOGGLE_CLASS;
    // 行は再利用されることがあるので、キーは押した時点の行から読む。
    toggle.addEventListener("click", () => {
      if (!isStateReady) return;
      const info = readRow(toggle.parentElement);
      if (info?.role !== "question") return;
      setCollapsed(info.questionKey, !isCollapsed(info.questionKey));
      applyAll();
    });
    return toggle;
  }

  function updateToggle(row, collapsed, isStreaming) {
    let toggle = findToggle(row);
    if (!toggle) {
      toggle = createToggle();
      row.appendChild(toggle);
    }
    // 同じ文字を書き直すと監視が反応し続けるので、変わるときだけ書く。
    // macOS では ▶（U+25B6）が絵文字として表示されるので、VS15（U+FE0E）を付けて文字として描かせる。
    const label = collapsed ? "▶\uFE0E" : "▼";
    if (toggle.textContent !== label) toggle.textContent = label;
    toggle.title = collapsed ? TEXT.expand : TEXT.collapse;
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.disabled = isStreaming;
  }

  function clearRow(row) {
    row.removeAttribute(ROLE_ATTR);
    row.removeAttribute(COLLAPSED_ATTR);
    findToggle(row)?.remove();
    row.querySelector(`[${QUESTION_BODY_ATTR}]`)?.removeAttribute(QUESTION_BODY_ATTR);
  }

  function findScroller() {
    let element = document.querySelector(S.transcriptList);
    while (element) {
      const { overflowY } = getComputedStyle(element);
      if (/(auto|scroll)/.test(overflowY) && element.scrollHeight > element.clientHeight) {
        return element;
      }
      element = element.parentElement;
    }
    return null;
  }

  function findRow(questionKey, role) {
    return [...document.querySelectorAll(S.transcriptRow)].find((row) => {
      const info = readRow(row);
      return info?.questionKey === questionKey && info.role === role;
    });
  }

  // 画面上端にあるペアを基準に選ぶ。質問が描画されていなければ、見えている行を使う。
  function captureAnchor() {
    const scroller = findScroller();
    if (!scroller) {
      console.warn("[Thread Tree for Claude] スクロール要素が見つからないため、位置補正をしません");
      return null;
    }
    const viewTop = scroller.getBoundingClientRect().top;
    const topRow = [...document.querySelectorAll(S.transcriptRow)].find(
      (row) => row.getBoundingClientRect().bottom > viewTop
    );
    const info = topRow && readRow(topRow);
    if (!info) return null;

    const questionRow = findRow(info.questionKey, "question");
    const anchorRow = questionRow ?? topRow;
    return {
      scroller,
      questionKey: info.questionKey,
      role: questionRow ? "question" : info.role,
      // 長い回答の途中を読んでいたときは、その質問を画面上端へ持ってくる。
      desiredTop: Math.max(anchorRow.getBoundingClientRect().top, viewTop),
    };
  }

  // 仮想スクロールの再計算は遅れて起きるので、数フレームの間、実測した差を直し続ける。
  function keepAnchor(anchor) {
    const runId = ++anchorRunId;
    let framesLeft = ANCHOR_FRAMES;

    const correct = () => {
      if (runId !== anchorRunId) return;
      const row = findRow(anchor.questionKey, anchor.role);
      if (row) {
        const delta = row.getBoundingClientRect().top - anchor.desiredTop;
        if (Math.abs(delta) >= 1) anchor.scroller.scrollTop += delta;
      }
      framesLeft -= 1;
      if (framesLeft > 0) requestAnimationFrame(correct);
    };
    correct();
  }

  function toggleCollapsed(questionKey) {
    if (!isStateReady) return;
    setCollapsed(questionKey, !isCollapsed(questionKey));
    applyAll();
  }

  function expand(questionKey) {
    if (!isStateReady || !isCollapsed(questionKey)) return;
    setCollapsed(questionKey, false);
    applyAll();
  }

  function setAllCollapsed(collapsed) {
    if (!isStateReady) return;
    const anchor = captureAnchor();
    defaultCollapsed = collapsed;
    overrides = {};
    persist();
    applyAll();
    if (anchor) keepAnchor(anchor);
  }

  function createControlButton(label, collapsed) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ctt-control-button ctt-collapse-button";
    button.textContent = label;
    button.addEventListener("click", () => setAllCollapsed(collapsed));
    return button;
  }

  function ensureControls() {
    if (!controls) {
      controls = document.createElement("div");
      controls.className = "ctt-controls";
      controls.append(
        createControlButton(TEXT.collapseAll, true),
        createControlButton(TEXT.expandAll, false)
      );
    }
    return controls;
  }

  function prependControl(element) {
    ensureControls().prepend(element);
  }

  function syncControls(hasRows) {
    ensureControls();
    if (!controls.isConnected) document.body.appendChild(controls);
    controls.hidden = !hasRows;
  }

  // 行があるのに質問か回答を判別できないなら、Claudeの画面が変わったと判断する。
  // 質問と回答は交互に並ぶので、2行以上あるのに片方しかないのもおかしい。
  function areRowsRecognizable() {
    const rows = [...document.querySelectorAll(S.transcriptRow)];
    if (rows.length === 0) return true;
    const roles = new Set(rows.map((row) => readRow(row)?.role).filter(Boolean));
    if (roles.size === 0) return false;
    return rows.length < 2 || roles.size === 2;
  }

  function applyAll() {
    if (CTT.runtime?.isStopped) return;
    const rows = [...document.querySelectorAll(S.transcriptRow)].map((row) => ({
      row,
      info: readRow(row),
    }));
    syncControls(rows.length > 0);

    if (rows.length > 0 && !warnedNoRecognizedRows && rows.every(({ info }) => !info)) {
      warnedNoRecognizedRows = true;
      console.warn("[Thread Tree for Claude] 質問・回答の行を判別できません。折りたたみは動きません");
    }

    const streamingKeys = new Set(
      rows.filter(({ info }) => info?.isStreaming).map(({ info }) => info.questionKey)
    );

    // 「全部畳む」の後に生成された回答は、完了後も開いたままにする。
    if (isStateReady && defaultCollapsed) {
      for (const questionKey of streamingKeys) {
        if (!(questionKey in overrides)) setCollapsed(questionKey, false);
      }
    }

    for (const { row, info } of rows) {
      if (!info) {
        clearRow(row);
        continue;
      }
      const isStreaming = streamingKeys.has(info.questionKey);
      const collapsed = isCollapsed(info.questionKey) && !isStreaming;

      row.setAttribute(ROLE_ATTR, info.role);
      row.toggleAttribute(COLLAPSED_ATTR, collapsed);

      if (info.role === "question") {
        info.userMessage.setAttribute(QUESTION_BODY_ATTR, "");
        updateToggle(row, collapsed, isStreaming);
      } else {
        findToggle(row)?.remove();
      }
    }
  }

  async function setConversation(nextConversationId) {
    conversationId = nextConversationId;
    defaultCollapsed = false;
    overrides = {};
    collapsedHeadings = {};
    changedAt = null;
    warnedNoRecognizedRows = false;

    const token = ++loadToken;
    isStateReady = !conversationId;
    if (!conversationId) return;

    const saved = await CTT.storage.load(CTT.storage.collapseKey(conversationId));
    // 読み込み中に別の会話へ移っていたら、古い結果は捨てる。
    if (token !== loadToken) return;

    defaultCollapsed = saved?.defaultCollapsed ?? false;
    overrides = saved?.overrides ?? {};
    collapsedHeadings = saved?.collapsedHeadings ?? {};
    changedAt = saved?.changedAt ?? null;
    isStateReady = true;
    applyAll();
    // 見出しの開閉は tree.js が適用するので、読み込み後に更新を伝える。
    CTT.tree.update();
  }

  CTT.collapse = {
    applyAll,
    areRowsRecognizable,
    setConversation,
    getSyncState,
    applySyncState,
    readRow,
    findScroller,
    findRow,
    keepAnchor,
    expand,
    isCollapsed,
    toggleCollapsed,
    isHeadingCollapsed,
    expandHeading,
    toggleHeading,
    prependControl,
  };
})();
