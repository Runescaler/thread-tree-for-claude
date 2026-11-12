// Claudeの画面の目印。セレクタと属性名はこのファイルにだけ書く。
globalThis.CTT = globalThis.CTT || {};

CTT.selectors = Object.freeze({
  transcriptList: '[data-testid="transcript-list"]',
  transcriptRow: '[data-testid="transcript-row"]',
  userMessage: '[data-testid="user-message"]',
  assistantMessage: '[data-testid="assistant-message"]',
  answerBody: ".standard-markdown",
  hiddenHeading: "h3.sr-only",
  realHeading: "h1,h2,h3,h4,h5,h6",
  boldStart: "strong,b",
  sectionBreak: "hr",
  // 質問に添付した画像（質問の本文の外にある）と、Claudeが出力した画像（回答の本文の外にある）。
  questionImage: '[data-testid="file-thumbnail"] img',
  deliveredImage: '[data-testid="delivered-image-tile"] img',
  chatInput: '[data-testid="chat-input"]',
  turnKey: "[data-turn-key]",
  turnKeyAttr: "data-turn-key",
  streamingAttr: "data-is-streaming",
  replyKeySuffix: "-hub-reply",
});
