# カード・周回の設計（担当 C: `src/cards/`）

型は `src/types.ts` が正本。この文書の表が数値の正本。効果の**計算**は B（`simulation.md`）、C は定義・山札・閣議・イベント・目標・得点・セーブを持つ。World を直接書き換えず、必ず `sim.applyEffects` / `sim.addPassives` / `sim.pushNews` を通す。

## 1. 閣議の流れ
1. `cabinetDue` は、`isQuarterStart(world.day)`、`lastCabinetDay !== world.day`、`phase === 'playing'`、`world.end === null` をすべて満たすとき true。開始日（1936-01-01）にも開く。
2. `beginCabinet`: 前回の閣議の日からの報告 → Prompt を積む（イベント最大 1 → 国是 → 年次改革）→ 手札を引く。`lastCabinetDay` と `lastStats`（報告の after）を更新する。**初回は報告も Prompt もなし**（すぐカードを選べる）。初回の `lastStats` は `countryView` の値から作る。
3. 手札 5 枚（`hand` の特性で増える）。山札が尽きたら捨て札を切って山札にし、続きを引く。合計が足りなければあるだけ引く。
4. 指導力 = `3 + leadership の特性 + leadershipNext + (難易度 easy なら 1)`。`leadershipNext` は使ったら 0。
5. カードを出す: `canPlay` の確認 → SimEffect を順に `applyEffects` → RunEffect を C が適用 → 捨て札へ（`exhaust` は `deck` から除く）。**成功率のあるカードが失敗してもコストは戻らない**。出す前に `previewPlay` の確率を見せる。
6. `endCabinet`: 残った Prompt は auto、手札は捨て札へ、`cabinet = null`。カードを 1 枚も出さなくてよい（「任せて進む」）。

- 乱数: `run.rng` の初期値は `hashSeed(seed + '|run|' + nation + '|' + difficulty)`。山札を切る・イベント・国是・改革の抽選は、すべてこの乱数だけを使う（World の乱数は使わない）。最初の山札も `newSession` で切る。
- SimEffect が 1 つもないカード（内閣改造）は `applyEffects` を呼ばない。C が自分で `outcomes` の文（「次の閣議の指導力 +1、2 枚引いた」）を作り、次の報告の `mine` に 1 行足す。ほかのカードの成果は B の `Credit` から出る。
- 出した結果で世界が変わり、残りの手札の対象が減ることがある（`canPlay` は毎回計算し直す）。
- カードで `pendingPeace` ができたら、D は閣議を閉じた後に答えさせる。
- 国の特性と国是のうち `k:'mod'` は B の永続の倍率になる（特性は `createWorld` の `passives`、国是は獲得時に `addPassives`）。`leadership` と `hand` は C が閣議のたびに合計する。操作していない列強の特性も `passives` に入れて渡す。

## 2. 効果の書き方
表の略記 → 型:
- `攻勢 +35/90` = `{t:'offensive',pct:35,days:90}`
- `自 attack +10/180` = `{t:'mod',who:'self',mod:'attack',pct:10,days:180}`。`対` は who:'target'
- `陸 +8%(3)` = `{t:'stat',who:'self',stat:'army',pct:8,min:3}`。海 = navy、空 = air、人 = manpower。かっこは min
- `士気`・`戦争の疲れ`・`動員`・`工業`・`兵の質` = stat の add（who の指定がなければ self）
- `関係`・`緊張度` = relation・tension の add

画面の文は効果型から C が自動生成する（表の略記をそのまま出さない）。例:

| 効果 | 生成する文 |
|---|---|
| offensive | 対象国へ攻勢をかけ、攻撃 +35%（90日） |
| mod self industry | 工業 +10%（1年）。自国の効果に「自国の」は付けない |
| stat army pct | 陸軍 +8%（最低 +3） |
| alliance | 同盟を申し込む（成功率の基礎 35%。関係で変化） |
| declareWar | 未交戦なら宣戦布告する |

札は 168×180 で、6 枚以上なら幅 120 まで縮む。**どの札もこの両方で文が切れない長さ**にする（文を変えたら確かめる）。

## 3. 常備カード（5 種）
山札の外にあり、毎回の閣議で 1 回ずつ使える。強化なし。手札に宣戦手段や外交が来ない不満を防ぐ。同じ役目の手札より弱い。

| id | 名前 | 費 | 対象 | 効果 |
|---|---|---|---|---|
| s_declare | 宣戦布告 | 2 | attackable | declareWar |
| s_focus | 作戦重点 | 1 | enemy | 攻勢 +8/90 |
| s_peace | 和平打診 | 1 | enemy | whitePeace 10 |
| s_envoy | 外交使節 | 1 | nonEnemy | 関係 +10 |
| s_tour | 国内視察 | 1 | none | 士気 +4 |

kind は順に attack / attack / diplomacy / diplomacy / home、rarity は basic。

## 4. カード（38 種）
希 = 希少度: 基 basic / 普 common / 稀 rare。年次改革の抽選の重みは 基 3・普 4・稀 1。★ = 最初は未解放。「強化」の欄は変わる部分だけ（書いていない部分は同じ）。

### 攻撃 attack
| id | 名前 | 希 | 費 | 対象 | 効果 | 強化 | 一言 |
|---|---|---|---|---|---|---|---|
| blitz | 電撃侵攻 | 基 | 2 | enemyOrAttackable | declareWar、攻勢 +35/90 | 攻勢 +50 | 宣戦と攻勢を一度に |
| offensive | 攻勢命令 | 基 | 1 | enemy | 攻勢 +22/90 | 攻勢 +32 | 参謀本部は前を指した |
| allout ★ | 総攻撃 | 普 | 3 | enemy | 攻勢 +60/90、戦争の疲れ +4 | 攻勢 +80 | 後のことは後で考える |
| landing | 上陸作戦 | 基 | 2 | enemy | 攻勢 +15/120、自 landing +60/120、自 navalPower +15/120 | landing +100 | 海の向こうに橋頭堡を |
| encircle ★ | 包囲殲滅 | 普 | 2 | enemy | 攻勢 +20/90、自 inflict +40/90 | inflict +65 | 両翼から閉じる |
| bombing | 戦略爆撃 | 普 | 2 | enemy | 対 industry −15/180、対 士気 −3 | industry −22、士気 −4 | 工場の灯を落とす |
| raiders | 通商破壊 | 普 | 1 | enemy | 対 industry −8/180、対 海 −5%(1) | industry −12、海 −8%(2) | 航路を断つ |
| sortie | 艦隊決戦 | 普 | 2 | enemy | 自 navalPower +40/120、対 海 −8%(2)、海 −4%(1) | navalPower +60、対 海 −12%(3) | 主力、出港 |

### 防衛 defense
| id | 名前 | 希 | 費 | 対象 | 効果 | 強化 | 一言 |
|---|---|---|---|---|---|---|---|
| fortify | 陣地構築 | 基 | 1 | none | 自 defense +20/180 | defense +30 | 塹壕と有刺鉄線 |
| homeguard | 国土防衛令 | 普 | 2 | none | 自 defense +30/180、陸 +4%(2) | defense +40、陸 +7%(3) | すべての街に守り手を |
| depth | 縦深防御 | 基 | 1 | none | 自 depth +25/270、自 defense +6/270 | depth +40 | 土地で時間を買う |
| airshield | 防空網 | 普 | 1 | none | 空 +8%(2)、自 defense +8/180 | 空 +13%(3) | 空を見張る目 |

### 外交 diplomacy
| id | 名前 | 希 | 費 | 対象 | 効果 | 強化 | 一言 |
|---|---|---|---|---|---|---|---|
| goodwill | 親善外交 | 基 | 1 | nonEnemy | 関係 +20、draw 1 | 関係 +30 | まずは晩餐会から |
| alliance | 同盟交渉 | 基 | 2 | neutral | alliance 35 | alliance 50 | 署名にはペンが 2 本要る |
| nap | 不可侵条約 | 基 | 1 | neutral | pact 不可侵 1095 日 base 50、関係 +10 | base 70 | 背中を空けないために |
| guarantee | 独立保障 | 基 | 1 | neutral | pact 保障 1460 日 base 100、関係 +20、緊張度 −1 | 関係 +30、緊張度 −3 | 約束は重い |
| demand | 領土要求 | 基 | 2 | demandable | demand 40 | demand 55 | 地図に引かれた赤い線 |
| lendlease | 武器援助 | 基 | 2 | friend | 対 陸 +10%(4)、対 industry +10/270、関係 +15、陸 −2%(0) | 対 陸 +16%(6)、対 industry +15 | 戦わずに戦う |
| volunteers | 義勇軍 | 普 | 1 | friendAtWar | 対 陸 +6%(3)、対 士気 +4、陸 −2%(0)、緊張度 +1 | 対 陸 +10%(5)、対 士気 +6 | 旗のない兵士たち |
| embargo | 経済制裁 | 普 | 1 | nonEnemy | 対 industry −10/365、関係 −20、緊張度 +1 | 対 industry −16 | 石油は止められる |
| joinwar | 参戦 | 普 | 2 | friendAtWar | joinWar、士気 +5 | 費 1 | 傍観の終わり |
| conference | 国際会議 | 普 | 2 | none | 緊張度 −6、士気 +3 | 緊張度 −10 | 長い机と冷めた珈琲 |

### 工業 industry
| id | 名前 | 希 | 費 | 対象 | 効果 | 強化 | 一言 |
|---|---|---|---|---|---|---|---|
| factory | 工業化計画 | 基 | 2 | none | 工業 +4（永続） | 工業 +6 | 煙突の数だけ未来がある |
| tanks | 戦車増産 | 基 | 1 | none | 自 armyProd +35/180、陸 +3%(1) | armyProd +50、陸 +4%(2) | 鋼は嘘をつかない |
| ships | 建艦計画 | 基 | 1 | none | 海 +6%(2)、自 navyProd +25/365 | 海 +9%(3)、navyProd +35 | 竜骨を据える |
| aircraft | 航空増産 | 基 | 1 | none | 空軍 +9%(2)、自 airProd +25/270 | 空軍 +13%(4)、airProd +35 | 翼の時代 |
| wareconomy ★ | 戦時経済 | 普 | 3 | none | 動員 +15、自 industry +10/540、士気 −4 | industry +15、士気 −2 | バターより大砲 |
| research ★ | 技術開発 | 普 | 2 | none | 兵の質 +3（永続） | 兵の質 +5 | 設計図が戦場を変える |
| resources | 資源確保 | 普 | 1 | none | 自 supply +15/270、自 industry +4/270 | supply +20、industry +7 | 油とゴムと鉄 |

### 内政 home
| id | 名前 | 希 | 費 | 対象 | 効果 | 強化 | 一言 |
|---|---|---|---|---|---|---|---|
| speech | 国民演説 | 基 | 1 | none | 士気 +8 | 士気 +12 | ラジオの前の沈黙 |
| conscript | 徴兵拡大 | 基 | 1 | none | 人 +25%(30)、陸 +5%(2)、士気 −3 | 陸 +8%(3)、士気 −2 | 駅のホームが混みあう |
| rations | 配給と休養 | 普 | 1 | none | 戦争の疲れ −6、士気 +3 | 戦争の疲れ −10 | 温かいスープ |
| mobilize | 総動員 | 普 | 2 | none | 動員 +20、陸 +8%(4)、士気 −5 | 陸 +12%(6)、士気 −3 | 国じゅうが持ち場につく |
| reshuffle | 内閣改造 | 普 | 1 | none | leadershipNext +1、draw 2 | draw 3 | 椅子の数は変わらない |

### 謀略 intrigue（spies・coup）と一発もの special（ultimatum・codebreak。`exhaust: true`）
| id | 名前 | 希 | 費 | 対象 | 効果 | 強化 | 一言 |
|---|---|---|---|---|---|---|---|
| spies | 諜報網 | 普 | 1 | enemyOrAttackable | 対 defense −12/180、draw 1 | 対 defense −18 | 壁にも耳がある |
| coup ★ | 政変工作 | 稀 | 3 | minorNeutral | coup 30 | coup 45 | 官邸の裏口 |
| ultimatum ★ | 最後通牒 | 稀 | 2 | demandable | demand 65、緊張度 +3 | demand 80 | 回答期限は明朝 |
| codebreak ★ | 暗号解読 | 稀 | 2 | none | 自 attack +12/365、自 defense +12/365、自 navalPower +12/365 | それぞれ +18 | 敵はまだ知らない |

未解放のカードは年次改革の候補に出ない（初期デッキには入っていない）。

## 5. 年次改革
1937 年以降の 1 月の閣議。候補 3 枚は、解放済みのカードから重みつきで重複なし。常に通常版。解放で得た稀カード（ultimatum・codebreak・coup）は、解放してから一度も候補に出ていない間、3 枚目の枠に必ず 1 枚入れる（出たことは `Profile` の補助項目 `offered` に残し、周回をまたぐ）。次から 1 つ選ぶ。
- 追加: 3 枚から 1 枚を `deck` と捨て札へ。
- 強化: 未強化の 1 枚を選ぶ。
- 除去: 1 枚を除く。**残りが 6 枚以下になる除去はできない**。
- 見送る。「任せる」= 候補の先頭を追加。

改革のとき手札はすでに用意されている。強化・除去したカードが手札にあれば手札も同時に変える（除去なら手札からも消え、引き直さない）。

## 6. 国是（12 種）
手に入る時: 次のどれかで `doctrineQueue` に理由を積み、次の閣議で 3 択。1 回の閣議に 1 つ、持っているものは出ない、合計 6 つまで。
- 目標を 1 つ達成した
- 列強が敗戦し、その `side` に自国が含まれていた
- 自国が初めて国を降伏させた（周回で 1 度だけ。`world.defeated` のうち `by` が自国のものがちょうど 1 件になった日に積む）
- 平和が 6 四半期続いた（続くたびに 0 から数え直す）

「任せる」= 候補の先頭。候補が 3 未満なら残りだけ、0 なら出さない。

| id | 名前 | 効果（永続） |
|---|---|---|
| d_blitz | 機動戦の教義 | attack +10 |
| d_fort | 要塞国家 | defense +15 |
| d_arsenal | 工廠の国 | industry +8 |
| d_iron | 不屈の銃後 | exhaustion −20、moraleRegen +40 |
| d_sea | 海洋国家 | navalPower +20、landing +20 |
| d_logi | 兵站重視 | supply +12 |
| d_people | 国民軍 | manpower +30、armyProd +8 |
| d_rule | 占領地の復興 | occupation +60、moraleRegen +20 |
| d_air ★ | 航空主兵 | airProd +35、attack +4 |
| d_quiet ★ | 静かな外交 | diplomacy +12 |
| d_staff ★ | 大きな参謀本部 | hand +1 |
| d_strong ★ | 強い内閣 | leadership +1、moraleRegen −20 |

## 7. 国（8 か国）
`traits` は 2 つずつ。`deck` は 12 枚。`goals` は 3 つすべてで勝利。一度達成した目標は取り消されない。

| id | 見出し / 紹介 | 難 | 特性 |
|---|---|---|---|
| JPN | 海と大陸のはざまで / 強い海軍と乏しい資源。どこまで手を広げるか | 2 | 連合艦隊: navalPower +15、landing +20 / 資源の乏しさ: industry −5 |
| GER | 早い足音 / 最強の陸軍と、四方の隣人。時間は味方ではない | 1 | 機動戦: attack +8 / 狭い背後: exhaustion +10 |
| GBR | 海の向こうの帝国 / 広い領土を、少ない陸軍と大艦隊で守る | 1 | 大艦隊: navalPower +15 / 島国の粘り: defense +10 |
| SOV | 広さという武器 / 兵は多いが練度は低い。時間を稼げば巨人になる | 1 | 冬将軍: depth +20 / 人の波: manpower +20 |
| USA | 眠れる巨人 / 誰よりも豊かで、誰よりも遠い。いつ起きるか | 1 | 巨大な工業: industry +5 / 遠い戦争: moraleRegen −20 |
| ITA | 我らの海 / 大きな野心と、ほどほどの軍隊 | 3 | 地中海: navalPower +10、landing +15 / 備え不足: armyProd −10 |
| FRA | 壁のこちら側 / 名高い要塞線の後ろで、同盟を編む | 3 | 要塞線: defense +18 / 揺れる議会: moraleRegen −20 |
| CHN | 長い抵抗 / 工業は弱い。だが国土と人は尽きない | 3 | 抗戦: exhaustion −25、defense +8 / 貧しい工業: armyProd −10 |

| 国 | 初期デッキ（12 枚） |
|---|---|
| JPN | offensive blitz×2 landing ships×2 aircraft fortify speech×2 conscript goodwill |
| GER | blitz×2 offensive×2 tanks×2 aircraft demand speech factory fortify nap |
| GBR | fortify×2 ships×2 guarantee alliance lendlease speech×2 factory aircraft offensive |
| SOV | depth×2 conscript×2 factory×2 tanks offensive×2 nap speech fortify |
| USA | factory×2 aircraft×2 ships×2 goodwill×2 alliance guarantee speech offensive |
| ITA | offensive landing ships×2 speech×2 demand goodwill alliance conscript fortify factory |
| FRA | fortify×2 depth guarantee alliance×2 tanks speech×2 factory offensive conscript |
| CHN | depth×2 conscript×2 speech×2 goodwill×2 alliance fortify offensive factory |

**初期デッキの規則**: 開始時の平時に出せない札（対象が enemy・friendAtWar のもの、開始時に friend がいない国の lendlease）は **12 枚中 2 枚まで**。5 枚引いて最悪でも 3 枚は出せる。GBR は開始時から同じ陣営の国があるので lendlease を出せる。米の武器援助と参戦は、年次改革の候補・`ev_lend`・常備の宣戦布告で手に入る。ITA は開始時に交戦中なので全て出せる。

目標の id は `g_<国の小文字>_<1〜3>`。

| 国 | 目標（画面の文） | 判定 |
|---|---|---|
| JPN | 大陸の要衝: 南京・武漢・広州のうち 2 つを支配 | hold [nanjing,wuhan,guangzhou] 2 |
| JPN | 南方の資源: シンガポール・バタビア・マニラのうち 2 つを支配 | hold [singapore,batavia,manila] 2 |
| JPN | 1946 年元日に東京と大阪を保つ | holdAt [tokyo,osaka] 1946-01-01 |
| GER | 中欧の盟主: ウィーン・プラハ・ワルシャワのうち 2 つを支配 | hold [vienna,prague,warsaw] 2 |
| GER | 西への突破: パリを支配 | hold [paris] 1 |
| GER | 1946 年元日にベルリンを保つ | holdAt [berlin] 1946-01-01 |
| GBR | 敵対する列強を 2 つ敗戦させる | defeatMajors 2 |
| GBR | 1946 年元日に帝国の要（ロンドン・デリー・シンガポール）を保つ | holdAt [london,delhi,singapore] 1946-01-01 |
| GBR | 仲間を増やす: 陣営と傀儡で 9 か国 | allies 9 |
| SOV | 工業大国: 実効工業 80 | industry 80 |
| SOV | 1944 年元日にモスクワとレニングラードを保つ | holdAt [moscow,leningrad] 1944-01-01 |
| SOV | 敵対する列強を 1 つ敗戦させる | defeatMajors 1 |
| USA | 民主主義の仲間: 陣営と傀儡で 9 か国 | allies 9 |
| USA | 敵対する列強を 2 つ敗戦させる | defeatMajors 2 |
| USA | 1946 年元日に国力 1 位 | rankAt 1 1946-01-01 |
| ITA | アディスアベバを支配 | hold [addis_ababa] 1 |
| ITA | 我らの海: ティラナ・アテネ・チュニス・カイロのうち 2 つを支配 | hold [tirana,athens,tunis,cairo] 2 |
| ITA | 1946 年元日にローマを保つ | holdAt [rome] 1946-01-01 |
| FRA | 1942 年元日にパリを保つ | holdAt [paris] 1942-01-01 |
| FRA | 防壁の同盟: 陣営と傀儡で 9 か国 | allies 9 |
| FRA | 敵対する列強を 1 つ敗戦させる | defeatMajors 1 |
| CHN | 1941 年元日に奥地の重慶を保つ | holdAt [chongqing] 1941-01-01 |
| CHN | 東北の回復: 新京を支配 | hold [hsinking] 1 |
| CHN | 工業の芽: 実効工業 18 | industry 18 |

判定の注意:
- `hold`・`holdAt` は `sim.heldBySide` を使う（自国・傀儡・陣営の支配を数える）。
- `holdAt`・`rankAt` は date の当日の `onDay` で 1 回だけ判定し、以後は「期限切れ（未達成）」と表示する（`goalStatus.text`）。
- `allies` は自国を除く陣営の国と自国の傀儡を、重複なしで数える。開始時は GBR が 6（CAN AUS NZL SAF FRA EGY）、FRA も 6（GBR CAN AUS NZL SAF EGY）。陣営の国の傀儡も陣営の `members` に入る（B の規則）。
- `defeatMajors` は `world.defeated` のうち、敗戦国が列強で、**`side` に自国が含まれる**ものを、国の重複なしで数える（受益国が他国でも、敗戦の日に自国がその国と敵対していればよい）。
- 期限切れの目標が 1 つでもあると「勝利」はできないが、ほかの目標の点は入る。

## 8. 歴史イベント（20 種）
閣議ごとに、条件を満たす未発生のイベントを表の順に見て、発生率の抽選に当たった最初の 1 つを出す（1 回の閣議に最大 1 つ、周回で 1 度だけ）。初回の閣議には出さない。「対」は `target` で、その国が active でなければ出さない。選択肢に declareWar を含むイベントは、対象が `validTargets(attackable)` に入るとき（停戦中などでない）だけ出す。**太字**の選択肢が「任せる」の選択（`defaultChoice`）。効果の略記は §2。期間は `date` の条件で、書式は `'YYYY-MM'`、from の月の 1 日から to の月の末日まで（両端を含む）。

| id | 題 / 本文 | 条件 | 率 | 対 | 選択肢 → 効果 |
|---|---|---|---|---|---|
| ev_rhineland | ラインラント進駐 / 非武装地帯に兵を戻すべきだと参謀は言う | player GER、1936-01〜1937-12 | 90 | — | **進駐する** → 士気 +5、陸 +5%(2)、緊張度 +4 ｜ 見送る → 緊張度 −2、工業 +1 |
| ev_rhineland_w | 隣国の進駐 / ドイツが非武装地帯に兵を入れた | player GBR・FRA、1936-01〜1937-12 | 80 | GER | 抗議し備える → 動員 +8、関係 −15、緊張度 +2 ｜ **黙認する** → 士気 −2、緊張度 +1、工業 +1 |
| ev_spain | スペインの内戦 / 両陣営が外からの助けを求めている | 1936-07〜1938-12、neutralToPlayer SPA | 60 | SPA | 援助を送る → 関係 +35、陸 −2%(1)、緊張度 +2、兵の質 +1 ｜ **関わらない** → 士気 +1 |
| ev_incident | 国境の銃声 / 夜間演習中の部隊が撃ち合った | player JPN・CHN、1937-01〜1939-12、warBetween JPN CHN = false | 60 | 相手国 | 強硬に出る → declareWar、士気 +4 ｜ **現地で収める** → 関係 +10、士気 −4、緊張度 −1 |
| ev_vienna | ウィーンからの電話 / 合邦を求める声が高まっている | player GER、1938-01〜1939-12、neutralToPlayer AUT | 80 | AUT | **合邦を迫る** → demand 80 ｜ 自主独立を尊重する → 関係 +30、緊張度 −3 |
| ev_munich | 四か国会談 / 小さな国の運命を、大きな国が話し合う | player GBR・FRA・ITA、1938-06〜1939-12、neutralToPlayer CZE、tension 25 以上 | 70 | CZE | **譲歩を促す** → 緊張度 −6、関係 −20、士気 −2 ｜ 断固守る → pact 保障 1460 日 base 100、緊張度 +3、動員 +6 |
| ev_pact | 意外な握手 / 宿敵から条約の打診が来た | player GER・SOV、1939-04〜1940-12、warBetween GER SOV = false | 75 | 相手国 | **署名する** → pact 不可侵 900 日 base 100、関係 +20、士気 −2 ｜ 断る → 緊張度 +1、動員 +5 |
| ev_oil | 石油の禁輸 / 輸入が止まる。備蓄は長くもたない | player JPN、1940-07〜1942-12、tension 45 以上、active USA、warBetween JPN USA = false | 70 | USA | 南へ活路を求める → 自 navalPower +20/365、自 landing +25/365、緊張度 +4 ｜ **節約でしのぐ** → 自 industry −8/365、関係 +15 |
| ev_lend | 武器を貸すべきか / 議会は割れている | player USA、1939-09〜1942-12、playerAtWar false、countryAtWar GBR = true | 80 | GBR | **貸す** → 対 陸 +12%(5)、対 industry +10/365、関係 +25、緊張度 +2 ｜ 中立を守る → 工業 +2、士気 +3 |
| ev_slump | 景気の後退 / 工場の半分が止まった | 1937-01〜1938-12 | 35 | — | **公共事業** → 工業 +2、士気 −2 ｜ 軍需で支える → 動員 +8、緊張度 +1 ｜ 耐える → 自 industry −6/270、leadershipNext +1 |
| ev_scientist | 国境を越えた科学者 / 彼は鞄ひとつで逃れてきた | 1936-04〜1941-12 | 35 | — | **研究所に迎える** → 兵の質 +3 ｜ 大学に迎える → 工業 +2、士気 +1 |
| ev_strike | 港の長い列 / 労働者が賃上げを求めている | morale 55 以下 | 45 | — | **要求をのむ** → 士気 +8、自 industry −4/180 ｜ 取り締まる → 士気 −5、動員 +5 |
| ev_flu | 兵舎の流行病 / 隣の寝台が空いていく | playerAtWar true | 20 | — | **休ませる** → 陸 −3%(1)、士気 +2 ｜ 前線を保つ → 陸 −6%(2)、士気 −1、自 defense +8/90 |
| ev_harvest | 豊かな実り / 今年の麦は重い | 1936-07〜1948-12 | 15 | — | **蓄える** → 戦争の疲れ −4、自 supply +8/270 ｜ 輸出する → 工業 +2 |
| ev_cipher | 拾われた暗号書 / 沈んだ船から一冊の本が見つかった | playerAtWar true、1939-01〜1948-12 | 25 | — | **静かに使う** → 自 navalPower +15/365、自 defense +6/365 ｜ 大攻勢に使う → 自 attack +18/120 |
| ev_envoy | 深夜の密使 / 敵の側から、戦いをやめたい者が来た | playerAtWar true、exhaustion 40 以上 | 35 | — | 会って話す → 戦争の疲れ −8、士気 −2 ｜ **追い返す** → 士気 +3 |
| ev_airrace | 空の冒険者 / 海を渡る飛行機に世界が沸く | 1936-04〜1939-08、playerAtWar false | 25 | — | **後援する** → 空 +8%(2)、自 airProd +10/365 ｜ 船に賭ける → 海 +6%(2) |
| ev_refugees | 国境の人の列 / 戦火を逃れた人々が門の前にいる | tension 40 以上、1938-01〜1948-12 | 35 | — | **門を開く** → 士気 +3、自 supply −5/180 ｜ 通過だけ認める → 士気 −2 |
| ev_winter | 記録的な寒波 / 列車も銃も凍りついた | playerAtWar true、1939-10〜1948-12 | 25 | — | **冬装備を急ぐ** → 自 industry −4/120、自 supply +12/180 ｜ 春を待つ → 自 attack −10/90、自 defense +10/90 |
| ev_postwar | 戦後の青写真 / まだ見ぬ平和のための会議 | 1943-06〜1948-12、playerAtWar true | 40 | — | **国際機構を描く** → 緊張度 −5、自 diplomacy +10/730、士気 +4 ｜ 勢力圏を描く → 自 occupation +40/730、緊張度 +3 |

`ev_incident` と `ev_pact` は相手国が自国で変わるため、定義を 2 つに分ける（`ev_incident_jpn` `ev_incident_chn` `ev_pact_ger` `ev_pact_sov`。1 周で出るのは自国の方だけ。種類としては 20）。選んだ後の 1 文（`result`）は C が書く。人道上の悲劇（難民・流行病・亡命）を、数値の褒美が目的に見える書き方にしない。

## 9. 難易度・得点・解放
| id | 名前 | 説明 | 得点倍率 |
|---|---|---|---|
| easy | 入門 | 指導力 +1。他国の生産 −15%。1938 年末まで攻められない | 0.8 |
| normal | 標準 | 基準 | 1.0 |
| hard ★ | 難局 | 他国の生産 +15% | 1.3 |
| brutal ★ | 歴史の重圧 | 他国の生産 +30% | 1.6 |

**歴史点**。敗戦の時点・1948 年末・「ここで終える」で計算する。合計に倍率を掛けて四捨五入し、0 未満にしない。
| 項目 | 点 |
|---|---|
| 生き延びた年数 | 1 年 5（最大 65） |
| 目標 | 1 つ 40 |
| 勝利（3 つすべて） | 60 |
| 終了時の国力の順位 | 1 位 40 / 2 位 25 / 3 位 15 |
| 敗戦させた列強（`defeatMajors` と同じ数え方） | 1 つ 15 |
| 平和だった四半期 | 1 つ 1 |
| 敗戦 | −20 |
| 敗戦のとき: 持ちこたえた四半期 | 1 つ 1 |
| 敗戦のとき: 果たした指示（成功した結果が 1 つでもある指示） | 1 つ 1（最大 20） |

1939-01-01 以降まで（3 年以上）持ちこたえて敗れたら、倍率を掛けた後の合計を**最低 30 点**にし、足した分を「3 年以上持ちこたえた」の行で内訳に出す。

`RunResult.outcome`: 勝利日があれば victory（後で敗戦しても）、敗戦なら defeat、ほかは survived。「ここで終える」は、勝利の後か 1940 年以降にメニューから選べる。平和だった四半期の合計は `Run.peaceTotal` に数える。

**解放表**。累計の歴史点 `Profile.points` から毎回計算し、別の状態を持たない。
| 点 | 解放 |
|---|---|
| 60 | カード encircle・allout |
| 150 | 国是 d_air |
| 250 | 難易度 hard、カード research |
| 400 | 国是 d_quiet、カード wareconomy |
| 600 | カード ultimatum |
| 800 | 国是 d_staff、難易度 brutal |
| 1050 | カード codebreak |
| 1350 | 国是 d_strong、カード coup |

## 10. セーブ
- キー: `taikyoku.save`（Session の JSON）、`taikyoku.profile`（Profile）。`taikyoku.settings` は D が持つ。
- **D が `save` を呼ぶ時**: `beginCabinet` の直後、閣議中の操作（answerPrompt・playCard）の後、`endCabinet` の後、`resolvePeace` の後。日ごとには保存しない。再開すると最後の閣議か講和の時点に戻る。
- 終わったとき、D は `finish` → `clearSave` の順に呼ぶ。`finish` は `run.scored` で二重加算を防ぐ。観戦中（observing）は保存しない。
- `load` は、JSON の解析失敗・`v` の不一致・必須項目の欠け（`world.day`、`countries` 56 件、`regions` が `GameData` と同数、`run.deck`）で `{session:null, broken:true}` を返し、壊れた文字列を `taikyoku.save.broken` に移す。profile が壊れていれば 0 点の Profile を返す。
- localStorage が使えない・満杯のとき `save` は false。D は「自動保存できません」を 1 度だけ出し、ゲームは続ける。

## 11. `onDay` の処理
1. `phase === 'observing'` なら、`world.end.reason === 'timeUp'` のとき `timeUp` を返すだけで終わる。
2. 目標の判定（未達成だけ）。新しく達成したら `goalsDone`、見出し（kind goal、importance 3）、`doctrineQueue` の理由、signal `goal`。
3. 3 つそろったら `victoryDay` と signal `victory`（1 度だけ）。
4. 国是の理由を積む（§6）。四半期の初日に `isAtWar` を見て `peaceQuarters` と `peaceTotal` を数える（開始日は数えない）。
5. `world.end` を見て signal `defeat` か `timeUp`。

`history` は PlayRecord をそのまま残す（結末の「あなたの指示」）。
