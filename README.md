# CSV文字化け修復（MVP）

文字化けしたCSVファイルの文字コード（Shift_JIS / UTF-8 / EUC-JP / UTF-16（BOMあり）/ ISO-2022-JP）を自動判定し、
表計算ソフトで開いても文字化けしない形（BOM付きUTF-8など）に変換する小さい道具。
Microsoft Store向け候補として2026-12-06に作成したローカルMVP。未提出・未公開。

## できること

- CSV / TSV / TXT ファイルのドラッグ＆ドロップ、またはファイル選択
- 文字コードの自動判定（Shift_JIS / UTF-8（BOM有無）/ EUC-JP / UTF-16（BOMあり）/ ISO-2022-JP）と手動切替
- 先頭行の表プレビューで、文字化けが直っているか目視確認
- BOM付きUTF-8（既定）またはBOMなしUTF-8で保存。元のファイルは変更しない
- 本文のコピー
- ファイル内容を外部送信しない。ファイルはPC内だけで処理する
- 50MB超・空ファイル・バイナリ等はエラー表示。置換文字が多い場合や判定信頼度が低い場合は警告表示

## 動かし方

静的ファイルのみ。ローカルサーバーで開くのが確実（Service Workerのため）。

```sh
python3 -m http.server 8931
# http://localhost:8931/index.html を開く
```

動作確認用に `sample-shift_jis.csv`（Shift_JISの名簿風サンプル）を同梱。

## テスト

```sh
node --test test/core.test.js
```

判定・変換・区切り推定・プレビュー解析など17件。

## 構成

- `index.html` … 画面
- `core.js` … 判定・変換ロジック（ブラウザ/Node共通）
- `manifest.webmanifest` / `sw.js` / `icon-*.png` … PWA用
- `docs/store-listing.md` … Store掲載文案
- `PRIVACY.md` … プライバシーポリシー案
- `screenshot-1280x720.png` … 掲載用画面イメージ（モック。提出時は実画面で撮り直す）

## Store提出に向けた残作業（未実施）

- 既存 win-app 系（Tauri）かPWAパッケージ化かの方式決定
- 実画面スクリーンショットの撮影
- プライバシーポリシーの公開URL用意（既存の *-privacy リポジトリ方式）
- Partner Centerでの名前予約・価格・カテゴリ設定
