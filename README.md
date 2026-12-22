# Thread Tree for Claude

[日本語](#日本語) | [English](#english)

### claude.ai の長い会話を、見出しごとに整理されたノートのように読めるようにするブラウザ拡張です。会話の内容には手を加えず、表示だけを変えます。

非公式の拡張です。Anthropic とは関係ありません。

---

## 日本語

### デモ動画

[![デモ動画「Claudeの長い会話を「木」にする拡張機能【Thread Tree for Claude】」](https://img.youtube.com/vi/5y4CgiDerVs/maxresdefault.jpg)](https://youtu.be/5y4CgiDerVs)

動画は YouTube で見られます（限定公開）。

<img src="docs/screenshots/01-overview.png" width="600" alt="見出しの折りたたみと、目次・全部畳む・全部開くのボタンが表示された会話の画面">

### できること

#### 折りたたみ
質問の横の ▼ で、その質問と回答をまとめて畳めます。回答の中の見出しにも ▼ が付き、見出しごとに畳めます。「全部畳む」「全部開く」で会話全体を一度に開け閉めできます。開け閉めの状態は会話ごとに保存されます。

#### 目次
「目次」のボタンで、その会話の質問の一覧が開きます。押すとその質問まで移動します。画面の外にある質問へは、スクロールしながら探しに行きます。

#### 「ここに質問」と箱
回答や見出しの「ここに質問」を押してから質問を送ると、その回答（見出し）についての質問になります。届いた回答は元の位置から親の下の箱に移るので、本筋の流れを崩さずに続けて読めます。箱の中からさらに質問を重ねることもでき、「親子を解除」で元の位置に戻せます。

<img src="docs/screenshots/03-boxes.png" width="600" alt="見出しの下の箱に、子の質問と2つの孫の質問が表示された画面">

#### 印
「質問に親の印を自動で付ける」がオン（初めはオン）のとき、質問の先頭に `〔「最初の質問 > 見出し」について〕` のような印が入り、どの部分についての質問かが Claude に伝わります。設定でオフにできます。

<img src="docs/screenshots/02-ask-here.png" width="600" alt="入力欄に親の印が入り、質問の対象が表示された画面">

#### 設定とデータの管理
ツールバーの拡張のアイコンから、拡張のオンとオフ、印、目次や「全部畳む／開く」の表示を切り替えられます。データのバックアップと復元、削除もここから行えます。

インストールすると使い方のページが開きます。あとからでもポップアップの「使い方」から開けます。

### インストール

Chrome ウェブストアにはまだ出していません。GitHub からダウンロードして、パッケージ化されていない拡張として読み込みます。動作確認は Brave で行っています。

1. このページの「Code」→「Download ZIP」でダウンロードし、好きな場所に展開します（`git clone` でも構いません）
2. ブラウザで `chrome://extensions` を開きます（Brave なら `brave://extensions`）
3. 右上の「デベロッパーモード」をオンにします
4. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダ（`manifest.json` があるフォルダ）を選びます
5. すでに claude.ai を開いているタブは再読み込みします

展開したフォルダは、読み込んだあとも消さずに置いておいてください。拡張はそのフォルダから動いています。

#### 更新するとき
1. 新しい版をダウンロードし、**前と同じフォルダに上書き**します（`git clone` した場合は `git pull`）
2. 拡張機能のページで、この拡張の再読み込みボタン（↻）を押します
3. 開いている claude.ai のタブを再読み込みします

フォルダの場所を変えて読み込み直すと、ブラウザは別の拡張として扱うため、保存データが引き継がれません。場所を変えるときは、先にポップアップでバックアップを保存しておき、読み込み直したあとで復元してください。

### PC間の同期（上級者向け・サポート外）

2台のPCで、開け閉めや目次、親子の記録をそろえたい人向けの機能です。GitHub の非公開リポジトリを同期先に使います。サポートの対象外で、不具合があっても対応できないことがあります。

必要なもの
- 同期専用の GitHub の**非公開**リポジトリ（公開リポジトリには接続しません）
- そのリポジトリだけを対象にした fine-grained personal access token（Permissions の Contents を「Read and write」）

設定のしかた
1. ポップアップの「PC間の同期（上級者向け・サポート外）」を開きます
2. リポジトリ（`所有者/名前`）とトークンを入れ、「保存して接続を確認」を押します
3. GitHub（`api.github.com`）との通信の許可を求められるので、許可します
4. もう1台のPCでも同じ設定をします

注意
- 同期先のリポジトリには、子にした質問と回答のコピーが置かれます
- トークンはこのブラウザの中に保存されます（暗号化はしていません）。バックアップのファイルと同期先には入りません
- 「接続の設定を削除」を押すと、トークンを消し、GitHub との通信の許可も外します

### 既知の問題

- 畳んだ行がある会話を再読み込みして古いメッセージへ遡ると、読んでいる位置が飛ぶことがあります。回答を畳んだときにも飛ぶことがあります。claude.ai 側のスクロールの仕組みとの兼ね合いで、今は直せていません
- 目次に載るのは、一度画面に表示された質問だけです。古い質問は、一度スクロールして表示させると載ります
- 質問を編集して会話が分岐すると、目次から移動できないことがあります
- 箱の中の子にさらに質問（孫）を送ったあと、スクロールせずに待っていると、回答が届いたときに何もない位置が表示されることがあります。送信後に少しでもスクロールしていれば起きません
- claude.ai の画面の作りが変わると、拡張は自動で止まり、画面の右下に知らせが出ます。保存したデータは消えません
- 拡張を更新すると、開いていたタブでは保存ができなくなります。タブを再読み込みしてください
- Claude Code の画面（`claude.ai/code`）、スマホのアプリとブラウザには対応していません

不具合は [Issues](https://github.com/Runescaler/thread-tree-for-claude/issues) に報告してください。

### データとプライバシー

- 開け閉めの状態、目次（質問の1行目）、親子の記録は、ブラウザの中（`chrome.storage.local`）にだけ保存します
- 箱に表示するため、子にした質問と回答のコピーも保存します
- 外部へは何も送りません。例外は、自分で同期を設定したときの GitHub だけです
- 利用状況の収集や広告はありません

詳しくは [PRIVACY.md](PRIVACY.md) を見てください。

### AI との開発について

この拡張のコードの大部分は、Claude Code（Anthropic の AI）が書きました。作者（Runescaler）が担ったのは、主に次の部分です。

- 何を作るか、何を作らないかの決定（例：会話データは変えず、表示だけを変える）
- claude.ai の画面の実測（仮想スクロールの振る舞い、見出しの書かれ方など）
- 設計の判断（どの不具合を直し、どれを許容するか。試して悪化した方法を採らないこと）
- すべての機能の動作確認

### ライセンス

[MIT](LICENSE)

---

## English

A browser extension that makes long [claude.ai](https://claude.ai) conversations read like notes organized by heading. It only changes how a conversation is displayed and never edits the conversation itself.

This is an unofficial extension and is not affiliated with Anthropic.

### Demo video

[![Demo video: Claudeの長い会話を「木」にする拡張機能【Thread Tree for Claude】](https://img.youtube.com/vi/5y4CgiDerVs/maxresdefault.jpg)](https://youtu.be/5y4CgiDerVs)

Watch on YouTube (the video is unlisted).

<img src="docs/screenshots/01-overview.png" width="600" alt="A conversation with collapsible headings and Outline / Collapse all / Expand all buttons">

### What it does

#### Collapse
Use the ▼ next to a question to collapse that question and its answer together. Headings inside answers also get a ▼ so you can collapse them one at a time. "Collapse all" and "Expand all" open or close the whole conversation at once. The open/closed state is saved per conversation.

#### Outline
The "Outline" button opens a list of the questions in the conversation. Click a question to jump to it. For questions that are off screen, the extension scrolls to find them.

#### "Ask here" and boxes
Press "Ask here" on an answer or heading and then send your question; it becomes a question about that answer (or heading). The reply is moved from its original position into a box under the parent, so you can keep reading without breaking the flow of the conversation. You can ask further questions from inside a box, and "Unlink" returns the reply to its original position.

<img src="docs/screenshots/03-boxes.png" width="600" alt="A box under a heading containing a child question and two grandchild questions">

#### Labels
When "Add a parent label to questions" is on (it is on by default), a label such as `[Re: "first question > heading"]` is added to the start of your question, so Claude knows which part you are asking about. You can turn it off in the settings.

<img src="docs/screenshots/02-ask-here.png" width="600" alt="The input box with a parent label and a bar showing which part the question is about">

#### Settings and data
From the extension icon in the toolbar, you can turn the extension on or off, and toggle labels, the Outline button, and "Collapse all / Expand all". You can also back up, restore, and delete data here.

A welcome page opens after installation. You can open it again later from "How to use" in the popup.

### Installation

Not on the Chrome Web Store yet. Download it from GitHub and load it as an unpacked extension. It is tested in Brave.

1. On this page, click "Code" → "Download ZIP" and extract it wherever you like (`git clone` also works)
2. Open `chrome://extensions` in your browser (`brave://extensions` in Brave)
3. Turn on "Developer mode" in the top right
4. Click "Load unpacked" and select the extracted folder (the one containing `manifest.json`)
5. Reload any claude.ai tabs that are already open

Keep the extracted folder after loading; the extension runs from it.

#### Updating
1. Download the new version and **overwrite the same folder** (`git pull` if you cloned it)
2. On the extensions page, click the reload button (↻) for this extension
3. Reload open claude.ai tabs

If you move the folder and load it again, the browser treats it as a different extension, so saved data is not carried over. Before moving it, save a backup from the popup, then restore it after loading.

### Syncing between PCs (advanced, unsupported)

For people who want to keep collapse state, the outline, and parent-child records in sync across two PCs. It uses a private GitHub repository as the sync destination. This feature is unsupported, and some issues may not be fixed.

Requirements
- A **private** GitHub repository dedicated to syncing (public repositories are never connected)
- A fine-grained personal access token scoped only to that repository (Permissions → Contents: "Read and write")

Setup
1. Open "Sync between computers (advanced, unsupported)" in the popup
2. Enter the repository (`owner/name`) and token, then click "Save and test connection"
3. You will be asked to allow communication with GitHub (`api.github.com`); allow it
4. Do the same setup on the other PC

Notes
- Copies of questions and answers that you made into children are stored in the sync repository
- The token is stored in this browser (not encrypted). It is not included in backup files or synced data
- "Remove connection settings" deletes the token and also revokes the extension's permission to communicate with GitHub

### Known issues

- In a conversation with collapsed rows, scrolling back to older messages after reloading can jump the reading position. Collapsing an answer can also cause a jump. This comes from how claude.ai's scrolling works and is not fixed yet
- The outline only includes questions that have appeared on screen. Older questions are added once you scroll to them
- If you edit a question and the conversation branches, the outline may not be able to jump to it
- If you ask a further question (a grandchild) inside a box and wait without scrolling, an empty area may be shown when the reply arrives. Scrolling even a little after sending avoids this
- If claude.ai changes its page structure, the extension stops automatically and shows a notice at the bottom right of the screen. Saved data is not deleted
- After updating the extension, open tabs can no longer save data. Reload the tab
- Not supported on the Claude Code screen (`claude.ai/code`), mobile apps, or mobile browsers

Report bugs on [Issues](https://github.com/Runescaler/thread-tree-for-claude/issues).

### Data and privacy

- Collapse state, the outline (the first line of each question), and parent-child records are stored only in your browser (`chrome.storage.local`)
- Copies of questions and answers made into children are also stored so they can be shown in boxes
- Nothing is sent externally, except to GitHub if you set up sync yourself
- No usage analytics or ads

See [PRIVACY.md](PRIVACY.md) for details.

### Development with AI

Most of the code for this extension was written by Claude Code (Anthropic's AI). The author (Runescaler) was mainly responsible for:

- Deciding what to build and what not to build (for example, never changing conversation data, only the display)
- Measuring claude.ai's actual behavior (virtual scrolling, how headings are written, etc.)
- Design decisions (which bugs to fix and which to tolerate; not adopting approaches that made things worse when tried)
- Testing every feature

### License

[MIT](LICENSE)
