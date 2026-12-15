# 地図とデータの設計（担当 A: `tools/`, `src/data/`）

## 1. 成果物
| ファイル | 内容 |
|---|---|
| `src/data/countries.ts` | `CountryDef[]` 56 件。`simulation.md` §12 の表の写し。並びも表の順 |
| `src/data/regions.ts` | `RegionDef[]` 159 件。人が編集する表 |
| `src/data/seaLinks.ts` | `SeaLink[]` 手書き。70〜110 本 |
| `src/data/regionSources.ts` | 生成だけで使う「近代国 → その中の地域 id」の割り当て |
| `src/data/generated/map.json` | `MapShapes`。生成してコミットする。目標 900 KB 以下 |
| `src/data/index.ts` | `export const gameData: GameData` |
| `tools/build-map.mjs` | 生成。`npm run map` |

`tools/` は node で直接動かす。node は `.ts` の型を自動で外すので、データを `import { … } from '../src/data/regions.ts'` で読める（拡張子を書く。enum など消せない構文は使わない。型は `import type`）。`src/` の実行時コードに外部ライブラリを入れない。

## 2. 生成の手順
1. `world-atlas/countries-50m.json` を GeoJSON にする（`topojson-client`）。南極を除く。**グリーンランドとアイスランドも除く**（ゲームの国にない。海として扱う）。
2. 経度を**西経 30 度で切る**（中心は東経 150 度）。左端にヨーロッパとアフリカ、中央に太平洋、右端に南北アメリカ。太平洋戦争が 1 枚で見える。大西洋は左右の端に分かれるため、海路の線は端で切って続ける（`wraps`）。日付変更線で切れたポリゴン（ロシア・フィジー・アラスカの西端の島）は、一方を 360 度ずらして 1 つにつなぐ。西経 30 度をまたぐ島は、重心の側に丸ごと寄せる。
3. 投影: `x = (lon − (−30)) × 10`（0〜3600）、`y` はミラー図法の緯度を同じ縮尺で。北緯 78 度〜南緯 56 度。整数に丸める。北緯 78 度より北は切り落とす。
4. 近代国ごとに、割り当てられた地域の基点で区切る（投影後の平面で最も近い基点）。複数の近代国を 1 地域にまとめてもよい（バルト三国、コンゴとルワンダ・ブルンジなど）。大きく不自然な境は、補助の基点（同じ地域 id に複数の点）で直す。
5. 共有する境界にすき間や重なりを作らない。区切りの線が別の近代国の国境に T 字で当たる点で、片側にだけ頂点ができやすい。**勧める方法: 0.1 度前後の格子に「どの地域か」を塗り、境界をたどって共有の線を作り、間引きと軽い平滑化を線ごとに 1 回だけ掛ける**（両側が同じ線を使うので合う）。多角形の切り抜き（`polygon-clipping`・`d3-delaunay`・`topojson-server`）で合わせられるなら、そちらでもよい。使わなかった開発依存は `package.json` から消す。
6. 間引き: 最小の線分が約 2 単位（0.2 度）。面積 12 平方単位 未満の島は捨てる。ただし地域の唯一のポリゴンなら残し、`tiny: true`。
7. `neighbors`: 8 単位以上の境界線を共有する地域。`borders`: 地域の組ごとの線と、海岸線。
8. `label`: ポリゴンの中で縁から最も遠い点（近似でよい）。基点の都市と離れすぎる場合は基点を使う。

**生成の中で行う検査**（失敗したら終了コード 1）:
- 地域 id の重複なし。基点が割り当てた近代国の陸にある。全地域に形がある。
- `neighbors` が相互。海路の両端が実在して海に面する。全地域が陸か海路で 1 つにつながる。
- 56 か国すべてに首都と 1 地域以上。首都の `owner` と `core` が自国。
- 工業・人口の合計が国の表の ±5%（本土と植民地を別に見る。1 未満の値は ±0.1）。
- §4 の必須 id がすべてある。
最後に国ごとの合計の表を出力する。

## 3. 地域表の規約
- `owner` は 1936-01-01 の支配。植民地は宗主国が owner、`core: null`。独立国・傀儡・自治領の本土は `core = owner`。
- `core` が owner と違う国になる地域は作らない（満州国は MAN が core）。
- `key` は 30〜40 件。列強の首都と主要工業地、戦略地点（下の表の ＊）。
- `name` は当時の日本語の通称（例: レニングラード、サイゴン、新京、京城、ラングーン）。都市名か広い地方名で、8 字以内。
- `cold`: ソ連の大半、北欧、カナダ、アラスカ、満州、モンゴル、アルプス。
- 植民地の工業・人口は、国の表の `+` の右側の合計に合わせる。

## 4. 必須の地域 id
カード・目標・戦争・海路が参照する。**この一覧で 159 地域**。原則これで全部とし、形が大きく不自然なときだけ数件まで足してよい（合計 165 以下）。＊ = key。「植」の後は植民地。

| 国 | id |
|---|---|
| JPN | tokyo＊ osaka＊ fukuoka sapporo 植 seoul＊ taipei truk（南洋、tiny） |
| GER | berlin＊ hamburg cologne＊ munich breslau＊ stettin konigsberg |
| GBR | london＊ edinburgh 植 jerusalem aden khartoum nairobi salisbury lagos delhi＊ bombay calcutta＊ madras karachi rangoon singapore＊ |
| SOV | moscow＊ leningrad＊ minsk kiev＊ kharkov odessa stalingrad＊ baku＊ gorky sverdlovsk＊ novosibirsk irkutsk khabarovsk vladivostok tashkent |
| USA | washington＊ newyork＊ chicago＊ atlanta houston losangeles＊ seattle anchorage 植 honolulu＊ manila＊ |
| ITA | rome＊ milan＊ naples 植 tripoli asmara mogadishu |
| FRA | paris＊ lyon marseille bordeaux 植 algiers＊ tunis rabat dakar brazzaville damascus hanoi saigon＊ antananarivo |
| CHN | nanjing＊ beiping＊ qingdao wuhan＊ guangzhou＊ chongqing＊ xian lanzhou kunming urumqi lhasa |
| POL CZE AUT HUN | warsaw＊ krakow danzig lwow brest / prague＊ bratislava / vienna / budapest |
| ROM YUG BUL GRE ALB | bucharest＊ chisinau / belgrade zagreb / sofia / athens / tirana |
| TUR SPA POR | ankara istanbul＊ / madrid seville / lisbon 植 luanda lourenco_marques |
| BEL NED SWI DEN | brussels 植 leopoldville / amsterdam 植 batavia＊ balikpapan / bern / copenhagen |
| NOR SWE FIN BAL IRE | oslo narvik / stockholm / helsinki / riga / dublin |
| MAN MON SIA IRN IRQ SAU AFG | hsinking＊ harbin / ulaanbaatar / bangkok / tehran shiraz / baghdad / riyadh / kabul |
| CAN AUS NZL SAF | ottawa＊ winnipeg vancouver halifax / canberra＊ brisbane perth darwin 植 port_moresby / wellington / pretoria capetown |
| ETH LIB EGY | addis_ababa / monrovia / cairo＊ |
| MEX BRA ARG CHL PER COL | mexico_city / rio＊ recife / buenos_aires＊ patagonia / santiago / lima / bogota |
| VEN BOL PAR URU ECU CUB CAM | caracas / la_paz / asuncion / montevideo / quito / havana / guatemala |

1936 年の境のために分ける近代国:
- ポーランド: 波の warsaw krakow danzig と、独の breslau stettin konigsberg（南半分）
- ロシアの飛び地カリーニングラード: konigsberg
- ウクライナ: kiev kharkov odessa と、波の lwow
- ベラルーシ: minsk と、波の brest。モルドバ: chisinau（羅）
- 朝鮮（南北をまとめて seoul）、台湾（taipei）、中国東北（hsinking harbin）
- イエメン: 北は riyadh（SAU）、南は aden。西サハラは rabat に含める。インドネシア・マレーシア・パプア、旧仏領の西・赤道アフリカも上の id へ割り当てる。

ビリニュス、カレリア、南樺太などの細かい差は無視する。小さな国（ルクセンブルク、カリブの島、太平洋の島）は近い地域に含めるか捨てる。

## 5. 海路
1 本 = 船で攻め込める・補給できる組。**近い組だけ**にし、遠い組は島を飛び石にする。内陸国は海路なし。`wraps` は左右の端をまたぐものだけ true。

必須の組:
| 海域 | 組 |
|---|---|
| nsea・baltic | london–paris、london–amsterdam、london–hamburg、london–oslo、edinburgh–narvik、edinburgh–dublin、copenhagen–oslo、stockholm–stettin、helsinki–stockholm |
| natl | london–halifax（wraps）、london–newyork（wraps）、rabat–newyork（wraps）、lisbon–rabat、seville–rabat、houston–havana、caracas–havana |
| satl | dakar–recife（wraps）、lagos–capetown |
| med | naples–tunis、naples–tripoli、naples–athens、naples–cairo、marseille–algiers、cairo–athens、london–cairo（ジブラルタル経由）、odessa–istanbul、**naples–asmara（スエズ経由。イタリアの補給に必要）** |
| ind | aden–asmara、aden–mogadishu、cairo–aden、bombay–aden、karachi–shiraz、bombay–nairobi、madras–rangoon、madras–singapore、perth–batavia、nairobi–antananarivo、nairobi–capetown |
| scs | taipei–guangzhou、taipei–manila、saigon–singapore、saigon–manila、singapore–batavia、batavia–darwin、manila–balikpapan |
| wpac | fukuoka–seoul、fukuoka–nanjing、fukuoka–taipei、osaka–qingdao、sapporo–vladivostok、tokyo–truk、truk–manila、truk–port_moresby、port_moresby–brisbane、wellington–canberra |
| epac | losangeles–honolulu、honolulu–truk、honolulu–tokyo、honolulu–brisbane、sapporo–anchorage、seattle–anchorage |

- 宗主国の本土からすべての植民地まで、道が通ること（平時の補給の到達）。通れるのは、陸の隣接と海路で、**自国・自国の傀儡・同じ陣営の国が所有する地域**（シミュレーションの補給と同じ規則）。生成時に検査し、届かない植民地を一覧にする。0 件にする。大英帝国の太平洋側は ind から、フランスのインドシナは marseille–cairo を避けて **marseille–damascus、damascus–saigon（スエズ経由、zone ind）** を足して通す。オランダ領東インドは amsterdam–batavia（zone ind、遠いが必要）、ベルギー領は brussels–leopoldville（zone satl）、ポルトガル領は lisbon–luanda と luanda–lourenco_marques（zone satl）。
- 日本の南洋から先は truk を中継にする。

## 6. 描画の負荷（D への約束）
- 全地域の頂点の合計 45,000 以下。`borders` も同じ線から作る。
- D は地域ごとに `Path2D` を 1 度だけ作り、塗りは支配が変わったときだけ裏の Canvas に描き直す（`ui.md` §5）。
- 当たり判定は bbox で絞ってから `isPointInPath`（evenodd）。tiny は半径 8px（画面上）の円も見る。

## 7. 出典の表示
README と「この作品について」に「地図: Natural Earth（パブリックドメイン）を加工。world-atlas 経由」と書く。地図は 1936 年の状況を大きく簡略化したもので、現在の領有の主張とは関係がないことも 1 文で書く。
