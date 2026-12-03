# DDL Review SDK

[English](README.md)

PostgreSQL のスキーマDDLから、テーブル、列、外部キーをブラウザでレビューするビューアです。

[GitHub Pagesで開く](https://mk3008.github.io/ddl-review-sdk/)

## 単体で使う

「ファイルを開く」でUTF-8のSQLファイルを選ぶと、ブラウザ内で解析します。「DDLを表示」では現在のDDLを表示・編集し、「適用」でER図を更新できます。ファイルや編集内容はブラウザ内で処理します。

- 「サブシステム」と「すべて」で関係図の範囲を切り替えられます。範囲外の関連テーブルは、関係する列を含む破線のカードで表示します。
- 左下の「設定」にある「言語」で日本語と英語を選べます。「名前の表示」では現地語名と物理名を切り替えられます。テーブル一覧は両方の名前で検索できます。
- 図の左下にある、リストに上下の矢印が付いたアイコンで、表示中のテーブルの列をまとめて開閉できます。個別に開閉するときはテーブル見出しの矢印を使います。折りたたんだテーブルの関係線は見出しにつながります。
- 参照されるテーブルから外部キーを持つテーブルへ左から右に並べます。カードをドラッグするとカードだけ、背景をドラッグすると関係図全体が移動します。カードをドラッグしたままキャンバスの端に近づけると、その方向の表示範囲が広がります。
- 列を選ぶと関連する外部キーと列を強調し、吹き出しに説明や値の例を表示します。

左メニューの「表示範囲」に、スキーマ、表示対象、サブシステム一覧をまとめています。複数のスキーマがある場合はここで選べます。「表示範囲」を折りたたんでも選択した条件は保たれ、「テーブル」での検索を続けられます。それぞれの見出しの開閉状態は次回も復元します。スマートフォンでは左上のボタンでメニューを開き、キャンバス上では二本指で拡大・縮小できます。

表示言語の初期値は英語です。表示言語、表示名、範囲外の参照先の表示、PC幅でのメニュー開閉をブラウザに保存します。同じDDLを開くと、ドラッグした表の座標が復元されます。座標はサブシステムとスキーマの組み合わせごとに保存し、「すべて」も独立した配置を持ちます。キャンバスの「テーブル配置を初期化」で、いま表示している範囲を自動配置へ戻せます。保存する配置情報は数値の座標とDDLを識別するためのハッシュです。もう一度ファイルを開くと、保存した座標を使えます。

## DDLコメント

```sql
COMMENT ON TABLE booking.rooms IS
  '{"localName":"客室","comment":"予約を受け付ける客室。","sample":"青空の間","subsystem":"予約"}';

COMMENT ON COLUMN booking.rooms.id IS
  '{"localName":"客室ID","comment":"客室を識別する番号。","sample":12}';
```

`localName` はテーブル・列の表示名、`comment` は説明、`sample` は任意のJSON値です。複数の例は `"sample":["青空の間","夕凪の間"]` のように配列で指定できます。サンプルはテーブルや列の吹き出しに表示します。テーブルカードには `comment` の先頭1行を表示します。収まらない説明はクリックで全文を展開でき、もう一度クリックすると折りたためます。`subsystem` はテーブルの所属を設定します。現地語名が空の場合は物理名を表示します。通常のテキストコメントも説明欄に表示します。

`CREATE TABLE` の列・テーブル制約、`ALTER TABLE … ADD CONSTRAINT`、`COMMENT ON TABLE/COLUMN`、通常の列を対象にした無条件の一意インデックスに対応しています。スキーマ省略時は `public` として扱います。マイグレーション履歴を再現する場合は、適用済みの構造を表すDDLを用意してください。ビューとトリガは関係図から除外します。未対応の ALTER TABLE がある場合は警告を表示します。その他の対応外の文や構文エラーは読み込み時に報告し、未解決の参照は「確認事項」に表示します。

多重度は外部キーのNULL可否と一意性から求め、線の両端にクロウズフット記法で表示します。設定の「多重度のキャプション」をオンにすると、`0..1` や `0..N` も併記します。初期値はオフで、選択はブラウザに保存されます。参照先の行に必ず子が存在することを外部キーは保証しないため、子の下限は0です。複合外部キーは制約単位で一本にまとめます。

## ホストアプリへの組み込み

SDKを固定コミットからビルドし、`npm pack` で作成したパッケージをホストアプリから利用できます。ホストが設定パスからDDLを取得し、内容と表示名を渡します。

```js
import { createDdlReviewViewer } from 'ddl-review-sdk';
import 'ddl-review-sdk/style.css';

const viewer = createDdlReviewViewer(document.querySelector('#schema'), { openFile: false, embedded: true, title: 'ER' });
viewer.setDDL({ sql: ddlText, sourceName: configuredPath });
```

SQLite/D1の適用後DDLを渡す場合は、`setDDL` の入力に `dialect: 'sqlite'` を指定します。

ファイルを開く機能とDDLエディターは単体モードで表示され、`embedded: true` では非表示です。必要に応じて `openFile` と `editDDL` で個別に切り替えられます。`embedded: true` は高さのあるホスト領域に収まり、ヘッダーの色は `--ddl-header-background` と `--ddl-header-color` で指定できます。`onClose` を渡すとヘッダーからホストの戻る操作を呼べます。画面を破棄するときは `viewer.destroy()` を呼びます。

`onSelectionChange(ref)` で選択中の表・列・外部キーの物理名を受け取れます。解除時は `null` が渡ります。履歴に残す場合はDDLの版と一緒に保存してください。`viewer.highlightEvidence(ref)` は対象を表示して強調し、対応する要素を一意に特定できない場合は `false` を返します。`parseSchema(sql, { dialect })` で同じ表・外部キー・診断・出典SQLを図の作成前に取得できます。`readTableReferences(sql)` は一つのSELECT文とそのサブクエリが参照する物理表の名前を返します。

## 独自の画面にER図を描画する

`ddl-review-sdk/engine` は、表・列・外部キーの解析結果と描画用の座標を返します。Node.jsとブラウザで使えます。単体ビューアーも同じ計算結果を使います。

```js
import { parseSchema, layoutDiagram } from 'ddl-review-sdk/engine';

const schema = parseSchema(sql, { dialect: 'sqlite' });
const diagram = layoutDiagram(schema);
for (const table of schema.tables.values()) {
  const { x, y, width, height } = diagram.nodes.get(table.id);
  // ホストの描画処理に表と座標を渡す
}
for (const edge of schema.edges) {
  const { d, labels } = diagram.route(edge.id);
  // dは参照先から参照元へのSVGパス、labelsはその順の両端のラベル座標
}
```

`cards` に表IDをキーとするMapを渡すと、表示する表、列の順序、概要の実測高を指定できます。列を折りたたむ場合は `columns: []` を渡します。`positions` で座標を復元し、ドラッグ時は `moveTable` で座標を更新して `route` で関係線を引き直せます。物理名による選択の保存と復元には `describeSelection` と `resolveEvidence` を使います。

ブラウザから直接読み込む場合は、固定コミットでビルドした `dist-sdk/engine.js` と `dist-sdk/THIRD-PARTY-NOTICES.txt` をコピーしてください。

## 開発

Node.js 24以降を使用します。

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

`dist/` に単体サイト、`dist-sdk/` にホストアプリ用のモジュールとスタイルを出力します。

初回表示と列選択の速度は、2つのビルドを用意して `node scripts/benchmark.mjs 旧版のdist-sdk 新版のdist-sdk` で比較できます。64表・512列のSQLite DDLを使い、各版の実行順を交互に入れ替えて中央値と90パーセンタイルを出します。`MOBILE=1` を指定すると、スマートフォン幅でCPU速度を4分の1にした条件で計測します。

## ライセンス

[MIT](LICENSE)
