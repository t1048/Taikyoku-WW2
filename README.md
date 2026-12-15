# 大局 — Taikyoku

1936〜1948 年の世界で、四半期ごとに方針カードを出し、あとは世界がどう動くかを眺めるブラウザゲーム。部隊や補給の操作はない。

**現在の状態: 製造中。** 設計と型契約ができた段階で、まだ遊べない。公開 URL はない。確認結果は [docs/test-report.md](docs/test-report.md)（すべて未確認）。

## 動かし方
Node.js が要る（開発時に使ったのは 26）。

```
npm install
npm run dev      # 開発（画面の製造後に動く）
npm run check    # 型の確認
npm run build    # dist/ に静的ファイルを作る
npm run preview  # ビルドしたものを開く
npm run map      # 地図データの生成（製造後に動く）
```

`dist/` は任意の静的サーバーに置ける。外部との通信はしない。進行と設定はブラウザの localStorage に保存する。

## 構成
| 場所 | 中身 |
|---|---|
| `src/types.ts` | 共通の型とモジュール間の契約 |
| `src/data/` `tools/` | 国・地域・海路・地図の生成 |
| `src/sim/` | 世界のシミュレーション |
| `src/cards/` | カード・閣議・イベント・得点・セーブ |
| `src/ui/` `src/main.ts` | 画面と音 |

## 文書
- [仕様書](docs/spec.md)（目的、受け入れ基準、計画、設計の目次）
- [決定ログ](docs/pm/decisions.md)
- [確認結果](docs/test-report.md)
- [作業の手引き](AGENTS.md)

## 出典と断り
地図は Natural Earth（パブリックドメイン）を world-atlas 経由で加工する。1936 年の状況を大きく簡略化しており、現在の領有の主張とは関係がない。戦争と人道に対する罪によって数千万の人が命を落とした時代を扱うが、特定の国や思想をたたえるものではない。
