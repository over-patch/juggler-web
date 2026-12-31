# ジャグラー設定推測 - overslot

総ゲーム数とBB・RBの回数を入力すると、設定ごとの推測結果を表示する静的サイトです。ぶどうを数えた区間が分かる場合は、その回数も推測に使えます。計算はブラウザ内で行い、直近の入力だけを同じブラウザに保存します。

## ローカル開発

Node.js 24 と pnpm 10.15.1 を使います。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

[機種データ](src/data/machines.ts) から機種選択、機種別ページ、サイトマップを生成します。[推測の計算](src/lib/bonus.ts) と [表示用の処理](src/lib/display.ts) は分けています。

## 検証

```sh
pnpm exec playwright install chromium webkit
pnpm verify
BROWSER=webkit pnpm test:browser
```

`pnpm verify` で型、計算結果、ビルド後のページとリンク、Chromiumでの操作を検証します。ブラウザテストはビルド済みのファイルを使い、外部への通信を遮断します。

## ビルドと配信

`pnpm build` で静的ファイルを `dist/` に生成します。独自ドメインのルートでの配信を想定しています。

[環境変数](.env.example) はどちらも任意です。`PUBLIC_GA_ID` は同意後に利用するGA4の測定ID、`PUBLIC_APPLE_PROVIDER_TOKEN` はApp Storeリンクの公開パラメーターです。値は配信ファイルに含まれるため、秘密情報を設定しないでください。

GitHub Pages の配信元は GitHub Actions です。公開先で `PAGES_ENABLED` を `true` にすると、main への push または手動実行で、検証後に本番用に再ビルドした `dist/` を配信します。
