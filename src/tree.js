// 親子付け。「ここに質問」で親を指定し、次に生成された回答を子として記録する。
globalThis.CTT = globalThis.CTT || {};

(() => {
  const S = CTT.selectors;
  const { t, fill } = CTT.i18n;
  const TEXT = {
    expand: t("toggleExpand"),
    collapse: t("toggleCollapse"),
    noText: t("noText"),
    askHere: t("askHere"),
    askHereAnswerTitle: t("askHereAnswerTitle"),
    askHereChildTitle: t("askHereChildTitle"),
    askHereHeadingTitle: t("askHereHeadingTitle"),
    unlink: t("unlink"),
    cancelAsk: t("cancelAsk"),
    askBanner: t("askBanner"),
    answerFallback: t("answerFallback"),
    label: t("labelTemplate"),
  };
  const ASK_BUTTON_CLASS = "ctt-ask-here";
  const BANNER_GAP_PX = 8;
  const CHILD_BOX_CLASS = "ctt-child-box";
  const BOX_SIGNATURE_ATTR = "ctt-signature";
  const ASK_BUTTON_IN_FLOW_ATTR = "ctt-in-flow";
  const CHILD_KEY_ATTR = "ctt-child-key";
  const HIDDEN_CHILD_ATTR = "ctt-child-hidden";
  const STEP_ATTR = "ctt-step";
  const FAMILY_ATTR = "ctt-family";
  // 色と大きさの段階の上限。それより深い階層は同じ見た目にする。
  const MAX_STEP = 4;
  // 日本語の印〔「A > B」について〕、英語の印 [Re: "A > B"]、過去の会話の印〔親: A > B〕を、
  // ブラウザの言語にかかわらず印として見分ける。
  const LABEL_PATTERN = /^(?:〔(?:「[^〕]*」について|親: [^〕]*)〕|\[Re: "[^\]]*"\])/;
  const LABEL_TEXT_LENGTH = 30;
  const LABEL_TEXT_LENGTH_DEEP = 20;
  const BOX_HEADING_ATTR = "ctt-box-heading";
  const BOX_LEVEL_ATTR = "ctt-box-level";
  const HEADING_ATTR = "ctt-heading";
  const HEADING_CONTROLS_CLASS = "ctt-heading-controls";
  const HEADING_TOGGLE_CLASS = "ctt-heading-toggle";
  const HEADING_COLLAPSED_ATTR = "ctt-heading-collapsed";
  const HEADING_HAS_BODY_ATTR = "ctt-heading-has-body";
  const SECTION_HIDDEN_ATTR = "ctt-section-hidden";
  // h1〜h6 の下に入る、太字の見出しのレベル。
  const BOLD_HEADING_LEVEL = 7;
  const MAX_BOLD_HEADING_LENGTH = 60;
  const MAX_TEXT_AFTER_BOLD_LENGTH = 12;
  // 生成完了の直後は描画が続くことがあるので、少し待ってから内容を保存する。
  const CAPTURE_SETTLE_MS = 500;
  const UNSAFE_SELECTOR = "script, style, iframe, object, embed, button";
  // 保存する画像の大きさ。同期先にも送るので、長い辺を縮めて1枚100KB前後にする。
  const MAX_IMAGE_SIDE_PX = 800;
  const IMAGE_QUALITY = 0.85;
  const IMAGE_LOAD_WAIT_MS = 5000;

  let conversationId = null;
  let isReady = false;
  let loadToken = 0;
  // 子の質問キー → { parentKey, status, question, answerHtml, savedAt }
  // status は pending（保存待ち）、done（保存済み）、failed（本文が取れなかった）
  let children = {};
  // 解除した子のキー → 解除した時刻。他のPCとの同期で子が戻らないように残す。
  let unlinked = {};
  const sectionsCache = new WeakMap();
  // 画像の取り込みを試した枚数。「質問キー:種類」→ 枚数
  const imageAttempts = new Map();
  const finishedSeenAt = new Map();
  // この画面で親を指定して生成した子。完了したら箱へ画面を移動する。
  const childrenAwaitingMove = new Set();
  let pendingMoveKey = null;
  let armedParentKey = null;
  let armedHeading = null; // 見出しへの質問のとき { id, text }
  let armedLabel = null;
  let armedKnownKeys = null;
  let banner = null;
  let bannerText = null;

  function persist() {
    if (conversationId) {
      CTT.storage.save(CTT.storage.treeKey(conversationId), {
        children: { ...children },
        unlinked: { ...unlinked },
      });
    }
    CTT.outline.refresh();
  }

  function readRows() {
    return [...document.querySelectorAll(S.transcriptRow)].map((row) => ({
      row,
      info: CTT.collapse.readRow(row),
    }));
  }

  function ensureBanner() {
    if (!banner) {
      banner = document.createElement("div");
      banner.className = "ctt-ask-banner";
      bannerText = document.createElement("span");
      const cancelButton = document.createElement("button");
      cancelButton.type = "button";
      cancelButton.className = "ctt-ask-banner-cancel";
      cancelButton.textContent = TEXT.cancelAsk;
      cancelButton.addEventListener("click", () => {
        removeLabel();
        disarm();
      });
      banner.append(bannerText, cancelButton);
    }
    if (!banner.isConnected) document.body.appendChild(banner);
  }

  // 入力欄は内容に応じて高さが変わるので、親を指定している間は位置を合わせ続ける。
  function syncBanner() {
    ensureBanner();
    banner.hidden = !armedParentKey;
    if (!armedParentKey) return;
    const input = document.querySelector(S.chatInput);
    if (!input) return;
    const rect = input.getBoundingClientRect();
    banner.style.left = `${Math.round(rect.left)}px`;
    banner.style.bottom = `${Math.round(window.innerHeight - rect.top + BANNER_GAP_PX)}px`;
  }

  function arm(parentKey, heading = null) {
    // 保存できない状態で親を指定すると、印だけ付いて親子が記録されない。
    if (!isReady || !CTT.storage.isContextAlive()) return;
    armedParentKey = parentKey;
    armedHeading = heading;
    armedKnownKeys = CTT.outline.knownKeys();
    for (const { info } of readRows()) {
      if (info) armedKnownKeys.add(info.questionKey);
    }
    syncBanner();
    const segments = readLabelSegments(parentKey, heading);
    bannerText.textContent = fill(TEXT.askBanner, { path: segments.join(" > ") });
    if (CTT.runtime.settings.insertLabel) {
      armedLabel = buildLabel(segments);
      writeLabel(armedLabel);
    } else {
      armedLabel = null;
      document.querySelector(S.chatInput)?.focus();
    }
  }

  // 一番上の親から、指定した親（と見出し）までの階層を順に返す。
  function readLabelSegments(parentKey, heading) {
    const segments = heading ? headingTexts(heading) : [];
    let key = parentKey;
    while (key) {
      segments.unshift(readParentText(key) || TEXT.answerFallback);
      const child = children[key];
      if (child?.heading) segments.unshift(...headingTexts(child.heading));
      key = child?.parentKey;
    }
    return segments;
  }

  // 外側の見出しから順に返す。path がない以前の子は、その見出しだけにする。
  // 一時期、外側の見出しだけを path に保存していたので、最後が見出し自身でなければ付け足す。
  function headingTexts(heading) {
    const path = heading.path ?? [];
    return path[path.length - 1] === heading.text ? [...path] : [...path, heading.text];
  }

  // 見出しを囲む外側の見出しと、その見出し自身の文字を、外側から順に返す。
  function readHeadingPath(questionKey, sectionId, fallbackText) {
    const answerRow = CTT.collapse.findRow(questionKey, "answer");
    const message = answerRow && CTT.collapse.readRow(answerRow)?.assistantMessage;
    if (!message) return [fallbackText];
    const sections = readSections(questionKey, message);
    const target = sections.find((section) => section.id === sectionId);
    if (!target) return [fallbackText];
    // sections は本文の順なので、外側の見出しは対象より前に並んでいる。
    const outer = sections.filter((section) => section.elements.includes(target.element));
    return [...outer.map((section) => section.text), target.text];
  }

  function stripLabel(text) {
    return text.replace(LABEL_PATTERN, "").trim();
  }

  function readParentText(parentKey) {
    const text = CTT.outline.textOf(parentKey) || children[parentKey]?.question || "";
    const firstLine = text.split("\n").map(stripLabel).find(Boolean);
    return firstLine ?? "";
  }

  // 印の終わりの記号が文字に含まれると、後から印を見分けられなくなるので置き換える。
  function shortenForLabel(text, maxLength) {
    return text.slice(0, maxLength).replaceAll("〕", ")").replaceAll("]", ")");
  }

  // Claudeの個人設定に説明がなくても通じるよう、「どこについての質問か」を文で示す。
  // 階層が深いと印が長くなるので、3段以上では1段あたりの文字数を減らす。
  function buildLabel(segments) {
    const maxLength = segments.length >= 3 ? LABEL_TEXT_LENGTH_DEEP : LABEL_TEXT_LENGTH;
    const path = segments.map((segment) => shortenForLabel(segment, maxLength)).join(" > ");
    return fill(TEXT.label, { path });
  }

  function firstInputText(input) {
    return document.createTreeWalker(input, NodeFilter.SHOW_TEXT).nextNode();
  }

  function placeCaret(input, toStart) {
    input.focus();
    const range = document.createRange();
    range.selectNodeContents(input);
    range.collapse(toStart);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function selectRange(range) {
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function warnIfFailed(succeeded) {
    if (!succeeded) {
      console.warn("[Thread Tree for Claude] 入力欄を書き換えられませんでした。印は付きません");
    }
    return succeeded;
  }

  // エディタの内部状態と同期させるため、DOMを直接変えず通常の入力に近い方法で書き換える。
  function writeLabel(label) {
    const input = document.querySelector(S.chatInput);
    if (!input) {
      console.warn("[Thread Tree for Claude] 入力欄が見つからないため、印を付けられません");
      return;
    }
    input.focus();
    const textNode = firstInputText(input);
    const existing = textNode?.textContent.match(LABEL_PATTERN);
    if (existing) {
      const range = document.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, existing[0].length);
      selectRange(range);
      warnIfFailed(document.execCommand("insertText", false, label));
    } else {
      placeCaret(input, true);
      if (warnIfFailed(document.execCommand("insertText", false, label))) {
        document.execCommand("insertParagraph");
      }
    }
    placeCaret(input, false);
  }

  // 書き換えられた印には触らない。印だけの行は、行ごと取り除く。
  function removeLabel() {
    const input = document.querySelector(S.chatInput);
    const textNode = input && firstInputText(input);
    if (!armedLabel || !textNode?.textContent.startsWith(armedLabel)) return;

    input.focus();
    const range = document.createRange();
    range.setStart(textNode, 0);
    const firstBlock = input.firstElementChild;
    const secondBlock = firstBlock?.nextElementSibling;
    if (secondBlock && firstBlock.textContent === armedLabel) {
      range.setStart(firstBlock, 0);
      range.setEnd(secondBlock, 0);
    } else {
      range.setEnd(textNode, armedLabel.length);
    }
    selectRange(range);
    warnIfFailed(document.execCommand("delete"));
    placeCaret(input, false);
  }

  function disarm() {
    armedParentKey = null;
    armedHeading = null;
    armedLabel = null;
    armedKnownKeys = null;
    syncBanner();
  }

  function createAskButton() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = ASK_BUTTON_CLASS;
    button.textContent = TEXT.askHere;
    button.title = TEXT.askHereAnswerTitle;
    // 行は再利用されることがあるので、キーは押した時点の行から読む。
    button.addEventListener("click", () => {
      const info = CTT.collapse.readRow(button.parentElement);
      if (info?.role === "answer") arm(info.questionKey);
    });
    return button;
  }

  function syncAskButton(row, info) {
    let button = row.querySelector(`:scope > .${ASK_BUTTON_CLASS}`);
    if (info?.role !== "answer") {
      button?.remove();
      return;
    }
    if (!button) {
      button = createAskButton();
      row.appendChild(button);
    }
    button.disabled = info.isStreaming;
  }

  // 親の指定後に、見たことのないキーの回答が生成され始めたら、それを子とする。
  function detectChild(rows) {
    if (!armedParentKey) return;
    const child = rows.find(
      ({ info }) =>
        info?.role === "answer" && info.isStreaming && !armedKnownKeys.has(info.questionKey)
    );
    if (!child) return;
    const childKey = child.info.questionKey;
    children[childKey] = { parentKey: armedParentKey, status: "pending" };
    if (armedHeading) children[childKey].heading = armedHeading;
    childrenAwaitingMove.add(childKey);
    persist();
    disarm();
  }

  function removeUnsafeContent(root) {
    root
      .querySelectorAll(
        `${UNSAFE_SELECTOR}, ${S.hiddenHeading}, .${HEADING_CONTROLS_CLASS}, .${CHILD_BOX_CLASS}`
      )
      .forEach((el) => el.remove());
    for (const el of root.querySelectorAll("*")) {
      for (const { name, value } of [...el.attributes]) {
        const isHandler = name.toLowerCase().startsWith("on");
        const isScriptUrl = /^\s*javascript:/i.test(value);
        const isExtensionAttr = name.startsWith("ctt-");
        if (isHandler || isScriptUrl || isExtensionAttr) el.removeAttribute(name);
      }
    }
  }

  // 本文ブロックだけを写す。本文の外の画像は readImage で別に保存する（ボタンのアイコンを拾わないため）。
  function extractAnswerHtml(assistantMessage) {
    const parts = [...assistantMessage.querySelectorAll(S.answerBody)].filter(
      (el) => !el.parentElement.closest(S.answerBody)
    );
    const wrapper = document.createElement("div");
    wrapper.append(...parts.map((part) => part.cloneNode(true)));
    removeUnsafeContent(wrapper);
    return wrapper.innerHTML;
  }

  function capture(childKey, child, question, answer) {
    const answerHtml = extractAnswerHtml(answer.info.assistantMessage);
    if (!answerHtml) {
      child.status = "failed";
      persist();
      console.warn(
        `[Thread Tree for Claude] 回答の本文を取得できませんでした。元の行のまま表示します: ${childKey.slice(0, 8)}`
      );
      return;
    }
    child.status = "done";
    child.question = question.info.userMessage.innerText.trim();
    child.answerHtml = answerHtml;
    child.savedAt = Date.now();
    persist();
    if (childrenAwaitingMove.delete(childKey)) pendingMoveKey = childKey;
  }

  // 画像を縮小したデータにする。添付画像のURL（blob:）は再読み込みで使えなくなるので、URLではなく中身を保存する。
  async function readImage(img) {
    if (!img.complete) {
      await new Promise((resolve) => {
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", resolve, { once: true });
        setTimeout(resolve, IMAGE_LOAD_WAIT_MS);
      });
    }
    const { naturalWidth: width, naturalHeight: height } = img;
    if (!width || !height) return null;
    const scale = Math.min(1, MAX_IMAGE_SIDE_PX / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    try {
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/webp", IMAGE_QUALITY);
    } catch (error) {
      console.warn("[Thread Tree for Claude] 画像を保存できませんでした:", error.message);
      return null;
    }
  }

  // 箱へ移した子の元の行が画面に現れたら、まだ保存していない画像を取り込む。
  // 画像は回答の完了より遅れて現れることがあるので、子を保存した後も行が現れるたびに確かめる。
  function collectImages(info, row) {
    const child = children[info.questionKey];
    const isQuestion = info.role === "question";
    const field = isQuestion ? "questionImages" : "answerImages";
    const elements = [
      ...(isQuestion ? row : info.assistantMessage).querySelectorAll(
        isQuestion ? S.questionImage : S.deliveredImage
      ),
    ];
    const jobKey = `${info.questionKey}:${field}`;
    const savedCount = child[field]?.length ?? 0;
    // 同じ枚数ではこのページで一度しか試さない（読み込めない画像で繰り返さないため）。
    if (elements.length <= savedCount || (imageAttempts.get(jobKey) ?? 0) >= elements.length) return;
    imageAttempts.set(jobKey, elements.length);

    const token = loadToken;
    Promise.all(elements.map(readImage)).then((images) => {
      const current = children[info.questionKey];
      const valid = images.filter(Boolean);
      if (token !== loadToken || !current || valid.length <= (current[field]?.length ?? 0)) return;
      current[field] = valid;
      persist();
      update();
    });
  }

  // 保存した画像を表示する。同期先から来たデータなので、画像のデータ以外は使わない。
  function buildImages(images, className) {
    const safeImages = (images ?? []).filter((src) => /^data:image\/(webp|png|jpeg);base64,/.test(src));
    if (safeImages.length === 0) return null;
    const container = document.createElement("div");
    container.className = className;
    for (const src of safeImages) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      container.appendChild(img);
    }
    return container;
  }

  // 箱の中の子へ画面を移動する。親から順に開かないと、子の位置を測れない。
  function moveToChild(childKey) {
    const chain = [];
    let rootKey = childKey;
    while (children[rootKey]) {
      chain.push(rootKey);
      rootKey = children[rootKey].parentKey;
    }
    CTT.outline.jumpTo(rootKey, () => {
      for (const key of chain) {
        CTT.collapse.expand(key);
        expandHeadingsAround(key);
      }
      update();
      const childElement = document.querySelector(`[${CHILD_KEY_ATTR}="${childKey}"]`);
      const questionRow = CTT.collapse.findRow(rootKey, "question");
      const rect = childElement?.getBoundingClientRect();
      if (!rect || rect.height === 0 || !questionRow) {
        console.warn(
          `[Thread Tree for Claude] 移動先の子を表示できませんでした: 要素 ${!!childElement}、高さ ${rect?.height ?? "なし"}、質問の行 ${!!questionRow}`
        );
        return 0;
      }
      return rect.top - questionRow.getBoundingClientRect().top;
    });
  }

  // 子の見出しと、それを囲む外側の見出しをすべて開く。
  function expandHeadingsAround(childKey) {
    const { heading, parentKey } = children[childKey];
    if (!heading) return;
    CTT.collapse.expandHeading(heading.id);

    const answerRow = CTT.collapse.findRow(parentKey, "answer");
    const message = answerRow && CTT.collapse.readRow(answerRow).assistantMessage;
    if (!message) return;
    const sections = readSections(parentKey, message);
    const target = sections.find((section) => section.id === heading.id);
    if (!target) return;
    for (const section of sections) {
      if (section.elements.includes(target.element)) CTT.collapse.expandHeading(section.id);
    }
  }

  // 親子を解除すると元の行が表示に戻る。孫は解除した子の行の下の箱に移る。
  function unlink(childKey) {
    delete children[childKey];
    unlinked[childKey] = Date.now();
    childrenAwaitingMove.delete(childKey);
    persist();
    update();
    CTT.outline.jumpTo(childKey);
  }

  function isHiddenChild(questionKey) {
    return children[questionKey]?.status === "done";
  }

  // 箱に入っている子だけを親子として扱う。保存前の子は元の行のまま、目次でも普通の質問になる。
  function parentOf(questionKey) {
    return isHiddenChild(questionKey) ? children[questionKey].parentKey : null;
  }

  function childEntries(parentKey) {
    return childrenOf(parentKey).map(([key, child]) => {
      const question =
        (child.question ?? "").split("\n").map(stripLabel).find(Boolean) ?? "";
      return {
        key,
        text: child.heading ? `${child.heading.text} > ${question || TEXT.noText}` : question,
      };
    });
  }

  function childrenOf(parentKey) {
    return Object.entries(children)
      .filter(([, child]) => child.parentKey === parentKey && child.status === "done")
      .sort(([, a], [, b]) => a.savedAt - b.savedAt);
  }

  // 箱の中身が変わったときだけ作り直すための目印。
  function boxSignature(entries) {
    return entries
      .map(([key, child]) => {
        const collapsed = CTT.collapse.isCollapsed(key) ? 1 : 0;
        // 画像は保存より後に増えることがあるので、枚数も目印に入れる。
        const imageCount = (child.questionImages?.length ?? 0) + (child.answerImages?.length ?? 0);
        return `${key}:${child.savedAt}:${imageCount}:${collapsed}[${boxSignature(childrenOf(key))}]`;
      })
      .join(",");
  }

  function parseSavedHtml(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    removeUnsafeContent(template.content);
    return template.content;
  }

  function buildChild(key, child, step, family) {
    const collapsed = CTT.collapse.isCollapsed(key);
    const wrapper = document.createElement("div");
    wrapper.className = "ctt-child";
    wrapper.setAttribute(CHILD_KEY_ATTR, key);
    wrapper.toggleAttribute("ctt-collapsed", collapsed);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "ctt-child-toggle";
    toggle.setAttribute(STEP_ATTR, String(Math.min(step, MAX_STEP)));
    toggle.setAttribute(FAMILY_ATTR, family);
    // macOS では ▶（U+25B6）が絵文字として表示されるので、VS15（U+FE0E）を付けて文字として描かせる。
    toggle.textContent = collapsed ? "▶\uFE0E" : "▼";
    toggle.title = collapsed ? TEXT.expand : TEXT.collapse;
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.addEventListener("click", () => {
      CTT.collapse.toggleCollapsed(key);
      update();
    });

    const question = document.createElement("div");
    question.className = "ctt-child-question";
    question.textContent = stripLabel(child.question ?? "") || TEXT.noText;

    const header = document.createElement("div");
    header.className = "ctt-child-header";
    header.append(toggle, question);
    wrapper.appendChild(header);
    if (collapsed) return wrapper;

    const questionImages = buildImages(child.questionImages, "ctt-child-images");
    if (questionImages) wrapper.appendChild(questionImages);

    const answer = document.createElement("div");
    answer.className = "ctt-child-answer";
    answer.appendChild(parseSavedHtml(child.answerHtml));
    const answerImages = buildImages(child.answerImages, "ctt-child-images");
    if (answerImages) answer.appendChild(answerImages);

    const askButton = document.createElement("button");
    askButton.type = "button";
    askButton.className = "ctt-child-ask";
    askButton.textContent = TEXT.askHere;
    askButton.title = TEXT.askHereChildTitle;
    askButton.addEventListener("click", () => arm(key));

    const unlinkButton = document.createElement("button");
    unlinkButton.type = "button";
    unlinkButton.className = "ctt-child-unlink";
    unlinkButton.textContent = TEXT.unlink;
    unlinkButton.addEventListener("click", () => unlink(key));

    const actions = document.createElement("div");
    actions.className = "ctt-child-actions";
    actions.append(unlinkButton, askButton);

    wrapper.append(answer, actions);
    const nestedBox = buildBox(childrenOf(key), step + 1, family);
    if (nestedBox) wrapper.appendChild(nestedBox);
    return wrapper;
  }

  // family は色の系統で、step は色と大きさの段階。見出しへの子から続く孫も、見出しの系統にする。
  function buildBox(entries, step = 1, family = "answer") {
    if (entries.length === 0) return null;
    const box = document.createElement("div");
    box.className = CHILD_BOX_CLASS;
    box.setAttribute(STEP_ATTR, String(Math.min(step, MAX_STEP)));
    box.setAttribute(FAMILY_ATTR, family);
    box.append(...entries.map(([key, child]) => buildChild(key, child, step, family)));
    return box;
  }

  // 回答末尾の箱に入れる子。見出しが見つからない子もここに入れて、見失わないようにする。
  function answerBoxEntries(info) {
    const isFinished = info.assistantMessage.getAttribute(S.streamingAttr) === "false";
    const sectionIds = new Set(
      isFinished
        ? readSections(info.questionKey, info.assistantMessage).map((section) => section.id)
        : []
    );
    return childrenOf(info.questionKey).filter(
      ([, child]) => !child.heading || !sectionIds.has(child.heading.id)
    );
  }

  // 見出しの範囲の直後に箱を入れる。同じ位置では、小さい見出しの箱を先に並べる。
  function insertSectionBox(box, section) {
    const last = section.elements[section.elements.length - 1] ?? section.element;
    let next = last.nextElementSibling;
    while (
      next?.classList.contains(CHILD_BOX_CLASS) &&
      Number(next.getAttribute(BOX_LEVEL_ATTR)) >= section.level
    ) {
      next = next.nextElementSibling;
    }
    last.parentElement.insertBefore(box, next);
  }

  function syncSectionBox(section, questionKey, isHidden) {
    const block = section.element.parentElement;
    let box = [...block.children].find(
      (element) => element.getAttribute(BOX_HEADING_ATTR) === section.id
    );
    const entries = childrenOf(questionKey).filter(
      ([, child]) => child.heading?.id === section.id
    );
    const signature = boxSignature(entries);
    if (box?.getAttribute(BOX_SIGNATURE_ATTR) !== signature) {
      // 見出しの中の子なので、その見出しより1段階小さくする。
      const nextBox = buildBox(entries, section.depth + 1, "heading");
      if (nextBox) {
        nextBox.setAttribute(BOX_SIGNATURE_ATTR, signature);
        nextBox.setAttribute(BOX_HEADING_ATTR, section.id);
        nextBox.setAttribute(BOX_LEVEL_ATTR, String(section.level));
        if (box) {
          box.replaceWith(nextBox);
        } else {
          insertSectionBox(nextBox, section);
        }
      } else {
        box?.remove();
      }
      box = nextBox;
    }
    box?.toggleAttribute(SECTION_HIDDEN_ATTR, isHidden);
  }

  function syncChildBox(row, info) {
    const existing = row.querySelector(`:scope > .${CHILD_BOX_CLASS}`);
    // 隠している子の行に箱を出すと、親の箱の中の表示と二重になる。
    const needsBox = info?.role === "answer" && !isHiddenChild(info.questionKey);
    const entries = needsBox ? answerBoxEntries(info) : [];
    const signature = boxSignature(entries);
    if (existing?.getAttribute(BOX_SIGNATURE_ATTR) === signature) return;
    existing?.remove();
    if (!signature) return;
    const box = buildBox(entries);
    box.setAttribute(BOX_SIGNATURE_ATTR, signature);
    row.appendChild(box);
  }

  // 箱があるときは、どの回答のボタンか分かるように、回答と箱の間に置く。
  function placeAskButton(row) {
    const button = row.querySelector(`:scope > .${ASK_BUTTON_CLASS}`);
    if (!button) return;
    const box = row.querySelector(`:scope > .${CHILD_BOX_CLASS}`);
    button.toggleAttribute(ASK_BUTTON_IN_FLOW_ATTR, !!box);
    if (box && button.nextElementSibling !== box) row.insertBefore(button, box);
  }

  // 質問と回答の両方が描画されたときに保存する。画面外なら次に描画されるまで待つ。
  function capturePendingChildren(rows) {
    for (const [childKey, child] of Object.entries(children)) {
      if (child.status !== "pending") continue;
      const findRole = (role) =>
        rows.find(({ info }) => info?.role === role && info.questionKey === childKey);
      const question = findRole("question");
      const answer = findRole("answer");
      if (!question || !answer) continue;

      const isFinished = answer.info.assistantMessage.getAttribute(S.streamingAttr) === "false";
      if (!isFinished) {
        finishedSeenAt.delete(childKey);
        continue;
      }
      if (!finishedSeenAt.has(childKey)) {
        finishedSeenAt.set(childKey, Date.now());
        setTimeout(update, CAPTURE_SETTLE_MS);
        continue;
      }
      if (Date.now() - finishedSeenAt.get(childKey) < CAPTURE_SETTLE_MS) continue;
      finishedSeenAt.delete(childKey);
      capture(childKey, child, question, answer);
    }
  }

  // 拡張のボタンと空白を除いた、見出しの中身。
  function headingContentNodes(element) {
    return [...element.childNodes].filter((node) => {
      if (node.nodeType === Node.TEXT_NODE) return !!node.textContent.trim();
      return !node.classList?.contains(HEADING_CONTROLS_CLASS);
    });
  }

  // 太字で始まる段落のうち、見出しの形をしたものの太字部分を返す。
  // 文の書き出しを太字にしただけの段落を除くため、太字の後が長いものや、文で終わるものは対象外。
  function boldHeadingText(element) {
    if (element.tagName !== "P") return null;
    const nodes = headingContentNodes(element);
    if (!nodes[0]?.matches?.(S.boldStart)) return null;
    const bold = nodes[0].textContent.trim();
    if (!bold || bold.length > MAX_BOLD_HEADING_LENGTH) return null;

    let rest = "";
    for (const node of nodes.slice(1)) {
      if (node.nodeName === "BR") break;
      const newlineIndex = node.textContent.indexOf("\n");
      if (newlineIndex !== -1) {
        rest += node.textContent.slice(0, newlineIndex);
        break;
      }
      rest += node.textContent;
    }
    rest = rest.trim();
    if (rest.length > MAX_TEXT_AFTER_BOLD_LENGTH) return null;
    return /[。！？.!?]$/.test(rest || bold) ? null : bold;
  }

  function readHeading(element) {
    if (element.matches(S.realHeading) && !element.matches(S.hiddenHeading)) {
      const text = headingContentNodes(element)
        .map((node) => node.textContent)
        .join("")
        .trim();
      return { level: Number(element.tagName[1]), text };
    }
    const text = boldHeadingText(element);
    return text ? { level: BOLD_HEADING_LEVEL, text } : null;
  }

  // 次の同じレベル以上の見出しまでを範囲にする。太字の見出しは区切り線でも終わる。
  function collectSection(heading, level) {
    const section = [];
    let element = heading.nextElementSibling;
    while (element) {
      const next = readHeading(element);
      if (next && next.level <= level) break;
      if (level === BOLD_HEADING_LEVEL && element.matches(S.sectionBreak)) break;
      // 拡張が差し込んだ箱は範囲に含めない（作り直すと参照が古くなるため別に隠す）。
      if (!element.classList.contains(CHILD_BOX_CLASS)) section.push(element);
      element = element.nextElementSibling;
    }
    return section;
  }

  // 回答の完了後は本文が変わらないので、要素の数が同じなら前回の結果を使う。
  function readSections(questionKey, assistantMessage) {
    // 見出しへの子の箱は本文の中にあるので、箱の中の本文は対象から外す。
    const blocks = [...assistantMessage.querySelectorAll(S.answerBody)].filter(
      (block) => !block.closest(`.${CHILD_BOX_CLASS}`)
    );
    const countOriginalElements = (block) =>
      [...block.children].filter((element) => !element.classList.contains(CHILD_BOX_CLASS)).length;
    const signature = `${questionKey}:${blocks.map(countOriginalElements).join(",")}`;
    const cached = sectionsCache.get(assistantMessage);
    if (cached?.signature === signature) return cached.sections;

    const occurrences = new Map();
    const sections = [];
    for (const block of blocks) {
      for (const element of block.children) {
        const heading = readHeading(element);
        if (!heading) continue;
        const occurrence = occurrences.get(heading.text) ?? 0;
        occurrences.set(heading.text, occurrence + 1);
        const hasBody = heading.level === BOLD_HEADING_LEVEL && !!element.querySelector("br");
        const elements = collectSection(element, heading.level);
        sections.push({
          element,
          id: `${questionKey}|${heading.text}#${occurrence}`,
          text: heading.text,
          level: heading.level,
          hasBody,
          elements,
          isCollapsible: hasBody || elements.length > 0,
        });
      }
    }
    // 回答の中で使われている見出しのレベルを順に並べて、一番大きいものを段階0にする。
    const levels = [...new Set(sections.map((section) => section.level))].sort((a, b) => a - b);
    for (const section of sections) {
      section.depth = Math.min(levels.indexOf(section.level), MAX_STEP);
    }
    sectionsCache.set(assistantMessage, { signature, sections });
    return sections;
  }

  function createHeadingControls(section, questionKey) {
    const controls = document.createElement("span");
    controls.className = HEADING_CONTROLS_CLASS;

    if (section.isCollapsible) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = HEADING_TOGGLE_CLASS;
      toggle.setAttribute(STEP_ATTR, String(section.depth));
      toggle.setAttribute(FAMILY_ATTR, "heading");
      toggle.addEventListener("click", () => {
        CTT.collapse.toggleHeading(section.id);
        update();
      });
      controls.appendChild(toggle);
    }

    const askButton = document.createElement("button");
    askButton.type = "button";
    askButton.className = "ctt-heading-ask";
    askButton.textContent = TEXT.askHere;
    askButton.title = TEXT.askHereHeadingTitle;
    askButton.addEventListener("click", () =>
      arm(questionKey, {
        id: section.id,
        text: section.text,
        path: readHeadingPath(questionKey, section.id, section.text),
      })
    );
    controls.appendChild(askButton);
    return controls;
  }

  function syncHeadingControls(section, collapsed, questionKey) {
    section.element.setAttribute(HEADING_ATTR, "");
    let controls = section.element.querySelector(`:scope > .${HEADING_CONTROLS_CLASS}`);
    if (!controls) {
      controls = createHeadingControls(section, questionKey);
      section.element.prepend(controls);
    }
    const toggle = controls.querySelector(`.${HEADING_TOGGLE_CLASS}`);
    if (!toggle) return;
    // macOS では ▶（U+25B6）が絵文字として表示されるので、VS15（U+FE0E）を付けて文字として描かせる。
    const label = collapsed ? "▶\uFE0E" : "▼";
    if (toggle.textContent !== label) toggle.textContent = label;
    toggle.title = collapsed ? TEXT.expand : TEXT.collapse;
    toggle.setAttribute("aria-expanded", String(!collapsed));
  }

  function syncHeadings(info) {
    const { assistantMessage, questionKey } = info;
    // 生成中は見出しが増えていくので、完了してからボタンを付ける。
    if (assistantMessage.getAttribute(S.streamingAttr) !== "false") return;

    const sections = readSections(questionKey, assistantMessage);
    const hiddenElements = new Set();
    for (const section of sections) {
      const collapsed = section.isCollapsible && CTT.collapse.isHeadingCollapsed(section.id);
      section.element.toggleAttribute(HEADING_COLLAPSED_ATTR, collapsed);
      section.element.toggleAttribute(HEADING_HAS_BODY_ATTR, section.hasBody);
      syncHeadingControls(section, collapsed, questionKey);
      if (collapsed) section.elements.forEach((element) => hiddenElements.add(element));
    }
    for (const section of sections) {
      for (const element of section.elements) {
        element.toggleAttribute(SECTION_HIDDEN_ATTR, hiddenElements.has(element));
      }
      const collapsed = section.isCollapsible && CTT.collapse.isHeadingCollapsed(section.id);
      syncSectionBox(section, questionKey, collapsed || hiddenElements.has(section.element));
    }
  }

  function update() {
    if (CTT.runtime?.isStopped) return;
    syncBanner();
    if (!isReady) return;
    const rows = readRows();
    for (const { row, info } of rows) syncAskButton(row, info);
    detectChild(rows);
    capturePendingChildren(rows);
    for (const { row, info } of rows) {
      row.toggleAttribute(HIDDEN_CHILD_ATTR, !!info && isHiddenChild(info.questionKey));
      if (info && isHiddenChild(info.questionKey)) collectImages(info, row);
      syncChildBox(row, info);
      placeAskButton(row);
      if (info?.role === "answer" && !isHiddenChild(info.questionKey)) syncHeadings(info);
    }
    if (pendingMoveKey) {
      const childKey = pendingMoveKey;
      pendingMoveKey = null;
      moveToChild(childKey);
    }
  }

  async function setConversation(nextConversationId) {
    conversationId = nextConversationId;
    isReady = false;
    children = {};
    unlinked = {};
    finishedSeenAt.clear();
    imageAttempts.clear();
    childrenAwaitingMove.clear();
    pendingMoveKey = null;
    armedParentKey = null;
    armedHeading = null;
    armedLabel = null;
    armedKnownKeys = null;

    const token = ++loadToken;
    if (!conversationId) return;

    const saved = await CTT.storage.load(CTT.storage.treeKey(conversationId));
    // 読み込み中に別の会話へ移っていたら、古い結果は捨てる。
    if (token !== loadToken) return;

    children = saved?.children ?? {};
    unlinked = saved?.unlinked ?? {};
    isReady = true;
    CTT.outline.refresh();
    update();
  }

  function getSyncState() {
    const hasData = Object.keys(children).length > 0 || Object.keys(unlinked).length > 0;
    return hasData ? { children: { ...children }, unlinked: { ...unlinked } } : null;
  }

  function applySyncState(state) {
    if (!state || !conversationId) return;
    children = state.children ?? {};
    unlinked = state.unlinked ?? {};
    persist();
    update();
  }

  CTT.tree = {
    setConversation,
    getSyncState,
    applySyncState,
    update,
    moveToChild,
    parentOf,
    childEntries,
    stripLabel,
  };
})();
