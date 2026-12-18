# Thread Tree for Claude

**English summary**

Thread Tree for Claude is a browser extension that makes long [claude.ai](https://claude.ai) conversations read like notes organized by heading. It only changes how a conversation is displayed; it never edits the conversation itself.

- **Collapse** a question and its answer, or a single heading inside an answer
- **Outline** of the questions in the conversation, with jump-to
- **Ask here**: ask a follow-up about a specific answer or heading, and the reply is shown in a box right under it

The UI is available in English and Japanese (it follows your browser language). Your data stays in your browser. To install, see [Installation](#インストール) below: download this repository and load it with "Load unpacked" in `chrome://extensions` (or `brave://extensions`). The rest of this README is in Japanese.

This is an unofficial extension and is not affiliated with Anthropic.

---

claude.ai の長い会話を、見出しごとに整理されたノートのように読めるようにするブラウザ拡張です。会話の内容には手を加えず、表示だけを変えます。

非公式の拡張です。Anthropic とは関係ありません。

<!-- スクリーンショット（フェーズ8の3で追加する） -->

## できること

### 折りたたみ
質問の横の ▼ で、その質問と回答をまとめて畳めます。回答の中の見出しにも ▼ が付き、見出しごとに畳めます。「全部畳む」「全部開く」で会話全体を一度に開け閉めできます。開け閉めの状態は会話ごとに保存されます。

### 目次
「目次」のボタンで、その会話の質問の一覧が開きます。押すとその質問まで移動します。画面の外にある質問へは、スクロールしながら探しに行きます。

### 「ここに質問」と箱
回答や見出しの「ここに質問」を押してから質問を送ると、その回答（見出し）についての質問になります。届いた回答は元の位置から親の下の箱に移るので、本筋の流れを崩さずに続けて読めます。箱の中からさらに質問を重ねることもでき、「親子を解除」で元の位置に戻せます。

### 印
設定で「質問に親の印を自動で付ける」をオンにすると、質問の先頭に `〔「最初の質問 > 見出し」について〕` のような印が入り、どの部分についての質問かが Claude に伝わります。初めはオフです。

### 設定とデータの管理
ツールバーの拡張のアイコンから、拡張のオンとオフ、印、目次や「全部畳む／開く」の表示を切り替えられます。データのバックアップと復元、削除もここから行えます。

インストールすると使い方のページが開きます。あとからでもポップアップの「使い方」から開けます。

## インストール

Chrome ウェブストアにはまだ出していません。GitHub からダウンロードして、パッケージ化されていない拡張として読み込みます。動作確認は Brave で行っています。

1. このページの「Code」→「Download ZIP」でダウンロードし、好きな場所に展開します（`git clone` でも構いません）
2. ブラウザで `chrome://extensions` を開きます（Brave なら `brave://extensions`）
3. 右上の「デベロッパーモード」をオンにします
4. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダ（`manifest.json` があるフォルダ）を選びます
5. すでに claude.ai を開いているタブは再読み込みします

展開したフォルダは、読み込んだあとも消さずに置いておいてください。拡張はそのフォルダから動いています。

### 更新するとき
1. 新しい版をダウンロードし、**前と同じフォルダに上書き**します（`git clone` した場合は `git pull`）
2. 拡張機能のページで、この拡張の再読み込みボタン（↻）を押します
3. 開いている claude.ai のタブを再読み込みします

フォルダの場所を変えて読み込み直すと、ブラウザは別の拡張として扱うため、保存データが引き継がれません。場所を変えるときは、先にポップアップでバックアップを保存しておき、読み込み直したあとで復元してください。

## PC間の同期（上級者向け・サポート外）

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

## 既知の問題

- 畳んだ行がある会話を再読み込みして古いメッセージへ遡ると、読んでいる位置が飛ぶことがあります。回答を畳んだときにも飛ぶことがあります。claude.ai 側のスクロールの仕組みとの兼ね合いで、今は直せていません
- 目次に載るのは、一度画面に表示された質問だけです。古い質問は、一度スクロールして表示させると載ります
- 質問を編集して会話が分岐すると、目次から移動できないことがあります
- 箱の中の子にさらに質問（孫）を送ったあと、スクロールせずに待っていると、回答が届いたときに何もない位置が表示されることがあります。送信後に少しでもスクロールしていれば起きません
- claude.ai の画面の作りが変わると、拡張は自動で止まり、画面の右下に知らせが出ます。保存したデータは消えません
- 拡張を更新すると、開いていたタブでは保存ができなくなります。タブを再読み込みしてください
- Claude Code の画面（`claude.ai/code`）、スマホのアプリとブラウザには対応していません

不具合は [Issues](https://github.com/Runescaler/thread-tree-for-claude/issues) に報告してください。

## データとプライバシー

- 開け閉めの状態、目次（質問の1行目）、親子の記録は、ブラウザの中（`chrome.storage.local`）にだけ保存します
- 箱に表示するため、子にした質問と回答のコピーも保存します
- 外部へは何も送りません。例外は、自分で同期を設定したときの GitHub だけです
- 利用状況の収集や広告はありません

詳しくは [PRIVACY.md](PRIVACY.md) を見てください。

## AI との開発について

この拡張のコードの大部分は、Claude Code（Anthropic の AI）が書きました。作者（Runescaler）が担ったのは、主に次の部分です。

- 何を作るか、何を作らないかの決定（例：会話データは変えず、表示だけを変える）
- claude.ai の画面の実測（仮想スクロールの振る舞い、見出しの書かれ方など）
- 設計の判断（どの不具合を直し、どれを許容するか。試して悪化した方法を採らないこと）
- すべての機能の動作確認

調べた結果と決めたことは [CLAUDE.md](CLAUDE.md) に残しています。

## ライセンス

[MIT](LICENSE)
