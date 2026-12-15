# 作業の手引き

## 読む順
1. `docs/spec.md`（受け入れ基準、持ち分と境界）
2. `src/types.ts`（モジュール間の契約の正本）
3. 自分の設計書: A `docs/design/map.md` / B `simulation.md` / C `cards.md` / D `ui.md`

食い違いを見つけたら: 型と署名は `types.ts`、数値と規則は各設計書が正しい。それでも決まらなければ PL に聞く。

## コマンド
| 用途 | コマンド |
|---|---|
| 準備 | `npm install` |
| 開発 | `npm run dev` |
| 型の確認 | `npm run check` |
| ビルド | `npm run build` |
| 地図の生成 | `npm run map` |
| 観察（調整用） | `node tools/observe.mjs [seed の数]`。無操作の周回を国 × seed で回して表にする。`--chron 国 seed`（年表）、`--stat 国 seed`（列強の毎年の値）、`--json 国 seed`（JSON 往復）。node が `.ts` をそのまま読む。ゲームの定数を変えたら、まずこれで大戦の起き方・戦争の長さ・速さを見る |

## 決まり
- 自分の持ち分の外のファイルを変えない。`src/types.ts`・`package.json`・`docs/` の変更は PL に申し出る（A が使わない開発依存を消すのは可）。
- 他モジュールを直接 import しない。組み立ては `src/main.ts` だけ。A〜C は `../types.ts` だけを import する。
- import には拡張子 `.ts` を書く。型は `import type`。enum・namespace・コンストラクタの引数プロパティは使わない（`erasableSyntaxOnly`）。
- 実行時の依存を足さない。外部の URL を読まない。音声・画像・書体のファイルを足さない。
- `src/sim/` と `src/cards/` で `Math.random`・`Date` の現在時刻を使わない。乱数は `nextRandom`。
- World と Run は JSON 化できる値だけ。書き換えてよいのは、World は B、Run は C だけ。
- 画面の文は日本語。効果の文は C が効果型から作る。記章・実在の人物・虐殺や核の褒美を入れない。
- 自動テストは書かない（D-015）。調整用の使い捨てスクリプトはコミットしない。
- ブランチ運用: `main` = 確認済みの区切り、`develop` = 日々の開発。作業は `develop` から `t1048/<名>` を切る（現在は `t1048/prototype`）。`main`・`develop` に直接コミットしない。push と取り込みは PL が行う。リモートは GitHub の非公開。

## 落とし穴
- `tsc` は TypeScript 7。`vite build` は `src/main.ts` ができるまで失敗する。
- node は `.ts` をそのまま読める（型を外すだけ）。`tools/` からデータを読むときに使う。
- 地図は西経 30 度で切ってある。大西洋は左右の端に分かれる。
- `world.end` が `playerDefeated` でも `stepDay` は動く（観戦のため）。
