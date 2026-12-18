# プライバシーポリシー / Privacy Policy

Thread Tree for Claude（以下「この拡張」）が扱うデータについて説明します。English follows the Japanese.

最終更新：2026年12月17日

## 日本語

### 保存するデータ
この拡張は、次のデータをブラウザの中（`chrome.storage.local`）に保存します。

- 会話ごとの開け閉めの状態
- 目次（会話の各質問の1行目）
- 親子の記録。箱に表示するため、子にした質問と回答のコピー（表示用のHTML）を含みます
- 設定（拡張のオンとオフ、印、ボタンの表示、最後にバックアップした日時）
- PC間の同期を設定した場合だけ：同期先のリポジトリ名、アクセストークン、同期の結果（最後に同期した日時とエラー）

会話は、claude.ai の URL にある会話IDで区別します。claude.ai のアカウントの情報やログインの情報は読み取りません。

### 外部への送信
この拡張は、利用状況の収集、広告、外部のサーバーへの送信を行いません。

例外は、利用者が自分で PC間の同期（上級者向け）を設定した場合です。このときだけ、利用者が指定した GitHub の非公開リポジトリへ、`api.github.com` を通じて、会話ごとの開け閉めの状態・目次・親子の記録（子にした質問と回答のコピーを含む）を送ります。通信には利用者のアクセストークンを使います。アクセストークンは GitHub との通信以外には使わず、同期先とバックアップのファイルには入れません。この拡張はアクセストークンを暗号化せずにブラウザの中に保存します。

### 権限の理由
- `storage`：上のデータをブラウザの中に保存するため
- `unlimitedStorage`：子にした質問と回答のコピーが増えても、保存の上限で失われないようにするため
- `https://claude.ai/*` での動作：claude.ai の会話の表示に、折りたたみや目次を加えるため
- `https://api.github.com/*`（任意）：PC間の同期のため。同期の設定を保存するときに初めて許可を求め、「接続の設定を削除」で外します

### バックアップのファイル
ポップアップの「バックアップを保存」で作るファイルには、開け閉めの状態・目次・親子の記録（子にした質問と回答のコピーを含む）が入ります。設定と同期の接続設定（アクセストークンを含む）は入りません。ファイルは利用者のPCに保存され、この拡張がどこかへ送ることはありません。

### データの削除
- ポップアップの「この会話のデータを消す」「すべて消す」で、このブラウザの保存データを消せます。同期の接続設定は「接続の設定を削除」で消します
- 拡張を削除すると、ブラウザの中の保存データもすべて消えます
- 同期先の GitHub のリポジトリにあるデータは、この拡張からは消しません。必要なら利用者がリポジトリから消してください

### 問い合わせ
[GitHub の Issues](https://github.com/Runescaler/thread-tree-for-claude/issues) にお寄せください。

### 変更
このポリシーを変えるときは、このファイルを更新し、最終更新日を書き換えます。

## English

Last updated: December 17, 2026

### Data stored
Thread Tree for Claude ("the extension") stores the following in your browser (`chrome.storage.local`):

- Which questions and headings you collapsed, per conversation
- The outline (the first line of each question in a conversation)
- Nesting ("Ask here") records, including copies (as display HTML) of the nested questions and answers, so they can be shown in boxes
- Settings (on/off, labels, button visibility, and the time of your last backup)
- Only if you set up sync between computers: the repository name, your access token, and the sync status (time of last sync and errors)

Conversations are identified by the conversation ID in the claude.ai URL. The extension does not read your claude.ai account or sign-in information.

### Data sent outside your browser
The extension does not collect analytics, show ads, or send data to any server.

The only exception is sync between computers (an advanced feature), and only if you set it up yourself. In that case, the extension sends the collapse state, outline, and nesting records (including copies of nested questions and answers) for each conversation to a private GitHub repository you specify, through `api.github.com`, using your access token. The token is used only to talk to GitHub and is never written to the sync repository or to backup files. The extension stores the token in your browser without encryption.

### Why each permission is needed
- `storage`: to store the data above in your browser
- `unlimitedStorage`: so that copies of nested questions and answers are not lost to the storage limit
- Running on `https://claude.ai/*`: to add collapsing, the outline, and boxes to claude.ai conversations
- `https://api.github.com/*` (optional): for sync. Requested only when you save sync settings, and removed when you click "Remove connection settings"

### Backup files
A backup file created with "Save a backup" in the popup contains the collapse state, outline, and nesting records (including copies of nested questions and answers). It does not contain settings or sync connection settings (including the token). The file is saved on your computer, and the extension does not send it anywhere.

### Deleting data
- Use "Delete this conversation's data" or "Delete all data" in the popup to delete data stored in this browser. Sync connection settings are deleted with "Remove connection settings"
- Removing the extension deletes all data it stored in the browser
- The extension does not delete data in your sync repository on GitHub. Delete it from the repository yourself if needed

### Contact
Please use [GitHub Issues](https://github.com/Runescaler/thread-tree-for-claude/issues).

### Changes
If this policy changes, this file will be updated along with the "Last updated" date.
