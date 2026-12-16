/** 歴史イベント（docs/design/cards.md §8）。表の順に判定する。ev_incident・ev_pact は自国で相手が変わるため 2 つずつ */
import type { Cond, CountryId, EventDef } from '../types.ts';
import { add, declareWar, demand, leadNext, off, pactGuar, pactNap, rel, sm, tension, tm, unit } from './defs.ts';

const player = (...ids: CountryId[]): Cond => ({ c: 'player', in: ids });
const date = (from: string, to: string): Cond => ({ c: 'date', from, to });
const atWar: Cond = { c: 'playerAtWar', is: true };
const notAtWar: Cond = { c: 'playerAtWar', is: false };

export const EVENTS: EventDef[] = [
  {
    id: 'ev_rhineland', title: 'ラインラント進駐', body: '非武装地帯に兵を戻すべきだと参謀は言う。',
    conds: [player('GER'), date('1936-01', '1937-12')], chance: 90, target: null, defaultChoice: 0,
    choices: [
      { text: '進駐する', effects: [add('morale', 5), unit('army', 5, 2), tension(4)], result: '部隊は静かな街を行進した。国内は沸き、隣国は身構えた。' },
      { text: '見送る', effects: [tension(-2), add('industry', 1)], result: '機会は見送られた。緊張は少し和らぎ、工場には余力が残った。' },
    ],
  },
  {
    id: 'ev_rhineland_w', title: '隣国の進駐', body: 'ドイツが非武装地帯に兵を入れた。',
    conds: [player('GBR', 'FRA'), date('1936-01', '1937-12')], chance: 80, target: 'GER', defaultChoice: 1,
    choices: [
      { text: '抗議し備える', effects: [add('mobilization', 8), rel(-15), tension(2)], result: '強く抗議し、国境の備えを固めた。ドイツとの溝は深まった。' },
      { text: '黙認する', effects: [add('morale', -2), tension(1), add('industry', 1)], result: '政府は動かなかった。国民には不安が残った。' },
    ],
  },
  {
    id: 'ev_spain', title: 'スペインの内戦', body: '両陣営が外からの助けを求めている。',
    conds: [date('1936-07', '1938-12'), { c: 'neutralToPlayer', id: 'SPA' }], chance: 60, target: 'SPA', defaultChoice: 1,
    choices: [
      { text: '援助を送る', effects: [rel(35), unit('army', -2, 1), tension(2), add('quality', 1)], result: '武器と顧問を送った。実戦の知識が持ち帰られた。' },
      { text: '関わらない', effects: [add('morale', 1)], result: '政府は不介入を選んだ。国内は落ち着いている。' },
    ],
  },
  {
    id: 'ev_incident_jpn', title: '国境の銃声', body: '夜間演習中の部隊が撃ち合った。',
    conds: [player('JPN'), date('1937-01', '1939-12'), { c: 'warBetween', a: 'JPN', b: 'CHN', is: false }], chance: 60, target: 'CHN', defaultChoice: 1,
    choices: [
      { text: '強硬に出る', effects: [declareWar, add('morale', 4)], result: '事件は戦争へと広がった。' },
      { text: '現地で収める', effects: [rel(10), add('morale', -4), tension(-1)], result: '現地の司令官どうしで話がつき、事件は収まった。不満をもつ者もいた。' },
    ],
  },
  {
    id: 'ev_incident_chn', title: '国境の銃声', body: '夜間演習中の部隊が撃ち合った。',
    conds: [player('CHN'), date('1937-01', '1939-12'), { c: 'warBetween', a: 'JPN', b: 'CHN', is: false }], chance: 60, target: 'JPN', defaultChoice: 1,
    choices: [
      { text: '強硬に出る', effects: [declareWar, add('morale', 4)], result: '事件は戦争へと広がった。' },
      { text: '現地で収める', effects: [rel(10), add('morale', -4), tension(-1)], result: '現地の司令官どうしで話がつき、事件は収まった。不満をもつ者もいた。' },
    ],
  },
  {
    id: 'ev_vienna', title: 'ウィーンからの電話', body: '合邦を求める声が高まっている。',
    conds: [player('GER'), date('1938-01', '1939-12'), { c: 'neutralToPlayer', id: 'AUT' }], chance: 80, target: 'AUT', defaultChoice: 0,
    choices: [
      { text: '合邦を迫る', effects: [demand(80)], result: '強い圧力のもと、回答が求められた。' },
      { text: '自主独立を尊重する', effects: [rel(30), tension(-3)], result: '独立を認める声明を出した。隣国との関係は穏やかになった。' },
    ],
  },
  {
    id: 'ev_munich', title: '四か国会談', body: '小さな国の運命を、大きな国が話し合う。',
    conds: [player('GBR', 'FRA', 'ITA'), date('1938-06', '1939-12'), { c: 'neutralToPlayer', id: 'CZE' }, { c: 'tension', min: 25 }], chance: 70, target: 'CZE', defaultChoice: 0,
    choices: [
      { text: '譲歩を促す', effects: [tension(-6), rel(-20), add('morale', -2)], result: '会談はまとまり、危機は先送りされた。当事国の信頼は失われた。' },
      { text: '断固守る', effects: [pactGuar(1460, 100), tension(3), add('mobilization', 6)], result: '独立を守ると表明した。軍は準備を急いでいる。' },
    ],
  },
  {
    id: 'ev_pact_ger', title: '意外な握手', body: '宿敵から条約の打診が来た。',
    conds: [player('GER'), date('1939-04', '1940-12'), { c: 'warBetween', a: 'GER', b: 'SOV', is: false }], chance: 75, target: 'SOV', defaultChoice: 0,
    choices: [
      { text: '署名する', effects: [pactNap(900, 100), rel(20), add('morale', -2)], result: '条約に署名した。国内には戸惑いが広がった。' },
      { text: '断る', effects: [tension(1), add('mobilization', 5)], result: '打診は断られた。国境の備えが厚くなった。' },
    ],
  },
  {
    id: 'ev_pact_sov', title: '意外な握手', body: '宿敵から条約の打診が来た。',
    conds: [player('SOV'), date('1939-04', '1940-12'), { c: 'warBetween', a: 'GER', b: 'SOV', is: false }], chance: 75, target: 'GER', defaultChoice: 0,
    choices: [
      { text: '署名する', effects: [pactNap(900, 100), rel(20), add('morale', -2)], result: '条約に署名した。国内には戸惑いが広がった。' },
      { text: '断る', effects: [tension(1), add('mobilization', 5)], result: '打診は断られた。国境の備えが厚くなった。' },
    ],
  },
  {
    id: 'ev_oil', title: '石油の禁輸', body: '輸入が止まる。備蓄は長くもたない。',
    conds: [player('JPN'), date('1940-07', '1942-12'), { c: 'tension', min: 45 }, { c: 'active', id: 'USA' }, { c: 'warBetween', a: 'JPN', b: 'USA', is: false }], chance: 70, target: 'USA', defaultChoice: 1,
    choices: [
      { text: '南へ活路を求める', effects: [sm('navalPower', 20, 365), sm('landing', 25, 365), tension(4)], result: '艦隊は資源のある南へ向かう準備を始めた。世界は緊張している。' },
      { text: '節約でしのぐ', effects: [sm('industry', -8, 365), rel(15)], result: '消費を切り詰めた。工場の稼働は落ちたが、交渉の道は残った。' },
    ],
  },
  {
    id: 'ev_lend', title: '武器を貸すべきか', body: '議会は割れている。',
    conds: [player('USA'), date('1939-09', '1942-12'), notAtWar, { c: 'countryAtWar', id: 'GBR', is: true }], chance: 80, target: 'GBR', defaultChoice: 0,
    choices: [
      { text: '貸す', effects: [unit('army', 12, 5, 'target'), tm('industry', 10, 365), rel(25), tension(2)], result: '船団が武器を積んで出港した。戦う国への支えになった。' },
      { text: '中立を守る', effects: [add('industry', 2), add('morale', 3)], result: '議会は中立を守ると決めた。国内は静かだ。' },
    ],
  },
  {
    id: 'ev_spain_end', title: '内戦の終結', body: 'スペインの内戦が収まった。送った兵と武器を、どう扱うか。',
    conds: [date('1939-01', '1939-06'), { c: 'active', id: 'SPA' }], chance: 80, target: 'SPA', defaultChoice: 0,
    choices: [
      { text: '派遣部隊が戻る', effects: [add('quality', 1), add('morale', 2), rel(15)], result: '兵が経験を持って戻った。スペインとの結びつきは強まった。' },
      { text: '顧問を残す', effects: [rel(10), tension(1)], result: '少数の顧問を残した。関与は続き、緊張は少し残る。' },
    ],
  },
  {
    id: 'ev_sudeten', title: 'ズデーテンの要求', body: '山岳の国境地帯を、譲らせよという声が強い。',
    conds: [player('GER'), date('1938-07', '1938-12'), { c: 'neutralToPlayer', id: 'CZE' }], chance: 80, target: 'CZE', defaultChoice: 0,
    choices: [
      { text: '領土を要求する', effects: [demand(70)], result: '要求は突きつけられた。答えは相手次第だ。' },
      { text: '時期を待つ', effects: [tension(-2)], result: '今は動かないことにした。緊張は少し和らいだ。' },
    ],
  },
  {
    id: 'ev_memel', title: 'メーメルの港', body: 'バルトの港町へ、圧力をかけよという意見が強い。',
    conds: [player('GER'), date('1939-01', '1939-06'), { c: 'neutralToPlayer', id: 'BAL' }], chance: 75, target: 'BAL', defaultChoice: 0,
    choices: [
      { text: '圧力をかける', effects: [add('industry', 1), add('morale', 2), tension(2), rel(-25)], result: '港への圧力を強めた。国内は沸き、バルトとの溝は深まった。' },
      { text: '見送る', effects: [tension(-1)], result: '要求は見送られた。周辺の空気は少し緩んだ。' },
    ],
  },
  {
    id: 'ev_danzig', title: 'ダンツィヒの要求', body: '回廊の港をめぐり、最後の話し合いが迫っている。',
    conds: [player('GER'), date('1939-06', '1939-08'), { c: 'neutralToPlayer', id: 'POL' }, { c: 'countryAtWar', id: 'POL', is: false }], chance: 85, target: 'POL', defaultChoice: 0,
    choices: [
      { text: '最後通牒を出す', effects: [demand(70)], result: '期限付きの要求を出した。答えは相手次第だ。' },
      { text: '開戦する', effects: [declareWar, off(15, 90)], result: '交渉は打ち切られ、軍が動き出した。' },
      { text: '外交を続ける', effects: [rel(12)], result: '話し合いを続けることにした。関係は少し改善し、緊張は上げなかった。' },
    ],
  },
  {
    id: 'ev_purge', title: '指揮系統の整理', body: '軍の上層を入れ替え、体制を固める案が出ている。',
    conds: [player('SOV'), date('1937-01', '1938-12'), notAtWar], chance: 80, target: null, defaultChoice: 0,
    choices: [
      { text: '体制を固める', effects: [add('morale', 6), add('quality', -3)], result: '指揮は一つにまとまった。熟練した将校は減り、国内の結束は強まった。' },
      { text: '穏健に収める', effects: [add('morale', -4)], result: '大幅な入れ替えは見送られた。軍の質は保たれたが、国内には不満が残った。' },
    ],
  },
  {
    id: 'ev_ural', title: '工場の東方移転', body: '首都の周辺が危うい。工場を東方の山の向こうへ移す案がある。',
    conds: [player('SOV'), date('1941-06', '1942-12'), { c: 'warBetween', a: 'SOV', b: 'GER', is: true }], chance: 80, target: null, defaultChoice: 0,
    choices: [
      { text: 'ウラルへ移す', effects: [sm('industry', -12, 180), add('industry', 4)], result: '工場は列車で東へ運ばれた。しばらく生産は落ちるが、奥地の工業は太くなった。' },
      { text: '現地で守る', effects: [sm('defense', 15, 365)], result: '工場は動かさず、首都圏の守りを厚くした。' },
    ],
  },
  {
    id: 'ev_nomonhan', title: '国境の草原', body: '北方の国境で部隊が衝突している。北へ進むか、南の海を優先するか。',
    conds: [player('JPN'), date('1939-05', '1939-09'), { c: 'warBetween', a: 'JPN', b: 'SOV', is: false }], chance: 85, target: 'SOV', defaultChoice: 1,
    choices: [
      { text: '北へ圧力をかける', effects: [rel(-30), add('morale', 3), tension(3)], result: '北方の国境は険しくなった。国内は勢いづき、世界の緊張は上がった。' },
      { text: '南進を優先する', effects: [rel(10), sm('navalPower', 12, 180), sm('landing', 15, 180)], result: '衝突は広げず、艦隊と上陸の準備を南へ向けた。北方との関係は少し戻った。' },
    ],
  },
  {
    id: 'ev_indochina', title: '南方の進駐', body: 'フランスが屈服した。インドシナへ兵を進める案がある。アメリカは黙っていない。',
    conds: [player('JPN'), date('1940-07', '1941-03'), { c: 'active', id: 'FIC' }, { c: 'active', id: 'USA' }], chance: 80, target: 'USA', defaultChoice: 0,
    choices: [
      { text: '進駐を要求する', effects: [rel(-30), tension(4), sm('landing', 18, 180)], result: '南方に足場を求めた。アメリカとの溝は深まり、上陸の準備が進んだ。' },
      { text: '見送る', effects: [tension(-1)], result: '進駐は見送られた。緊張はわずかに和らいだ。' },
    ],
  },
  {
    id: 'ev_dunkirk', title: '大陸からの撤退', body: 'フランスが屈服し、大陸に残った陸軍の扱いが迫っている。',
    conds: [player('GBR'), date('1940-05', '1940-07')], chance: 85, target: null, defaultChoice: 0,
    choices: [
      { text: '陸軍を船で戻す', effects: [add('morale', 4)], result: '兵を船で本国へ戻した。士気は保たれ、大陸の動員は増やさなかった。' },
      { text: '大陸に残す', effects: [unit('army', -8, 2), sm('defense', 12, 180), add('morale', -2)], result: '橋頭堡を守り続けた。兵は減り、士気は沈んだが、守りは厚くなった。' },
    ],
  },
  {
    id: 'ev_britain', title: '本土の空', body: '本土の空を、どう守るかが問われている。',
    conds: [player('GBR'), date('1940-07', '1941-06'), atWar], chance: 80, target: null, defaultChoice: 0,
    choices: [
      { text: '防空を優先する', effects: [unit('air', 8, 2), sm('defense', 12, 270), add('morale', 4), sm('industry', -6, 120)], result: '戦闘機と対空の網を厚くした。国民は落ち着き、工場は一時的に守りの生産へ回った。' },
      { text: '反撃を準備する', effects: [sm('attack', 10, 180), sm('airProd', 18, 270)], result: '守るだけでなく、打ち返すための飛行機と攻勢を準備した。' },
    ],
  },
  {
    id: 'ev_ethiopia', title: '併合の宣言', body: 'エチオピアは併合された。勝利を大きく告げるか、静かに済ませるか。',
    conds: [player('ITA'), date('1936-05', '1937-06'), { c: 'active', id: 'GBR' }], chance: 80, target: 'GBR', defaultChoice: 0,
    choices: [
      { text: '英仏に勝利を告げる', effects: [add('morale', 6), tension(3), rel(-20)], result: '勝利を宣言した。イギリスとフランスとの溝が深まり、国内は沸いた。' },
      { text: '静かにする', effects: [add('morale', 2)], result: '式典は行わず、国内にだけ短く伝えた。' },
    ],
  },
  {
    id: 'ev_albania', title: 'アルバニアへの要求', body: '対岸の小国を、自国へ併合せよという声がある。',
    conds: [player('ITA'), date('1939-03', '1939-06'), { c: 'neutralToPlayer', id: 'ALB' }], chance: 85, target: 'ALB', defaultChoice: 0,
    choices: [
      { text: '併合を要求する', effects: [demand(80)], result: '併合の要求を突きつけた。答えは相手次第だ。' },
      { text: '見送る', effects: [tension(-1)], result: '要求は出さなかった。周辺は少し静かになった。' },
    ],
  },
  {
    id: 'ev_maginot', title: '国境の要塞', body: 'ドイツとの国境を、要塞で固めるか、動ける軍で備えるか。',
    conds: [player('FRA'), date('1936-03', '1938-06'), notAtWar], chance: 75, target: null, defaultChoice: 0,
    choices: [
      { text: '要塞を延ばす', effects: [sm('defense', 15, 730), add('morale', 2)], result: '国境にコンクリートの線が伸びた。国民は安心し、守りは長く厚くなる。' },
      { text: '機動戦力を整える', effects: [unit('army', 6, 2), sm('attack', 10, 365), add('industry', -1)], result: '戦車とトラックに予算を回した。攻撃の足は速くなるが、工場の余力は減った。' },
    ],
  },
  {
    id: 'ev_arsenal', title: '兵器廠への転換', body: '工場を、軍のための生産へ振り向けよという声が強い。',
    conds: [player('USA'), date('1941-01', '1942-06')], chance: 80, target: null, defaultChoice: 0,
    choices: [
      { text: '戦時生産へ移す', effects: [add('mobilization', 15), add('industry', 3), unit('army', 8, 3)], result: '工場は軍需へ移った。兵も工業も増えた。' },
      { text: 'まだ民間を優先する', effects: [add('industry', 1), add('morale', 2)], result: '暮らしの生産を残した。工業は少し増え、国民は落ち着いている。' },
    ],
  },
  {
    id: 'ev_xian', title: '国内の停戦', body: '内戦をやめ、外の脅威に備える統一が求められている。',
    conds: [player('CHN'), date('1936-12', '1937-06'), { c: 'warBetween', a: 'JPN', b: 'CHN', is: false }], chance: 80, target: null, defaultChoice: 0,
    choices: [
      { text: '統一戦線を組む', effects: [add('morale', 6), add('mobilization', 10)], result: '内輪の戦いを止め、一つの戦線を組んだ。士気と動員が上がった。' },
      { text: '慎重に進める', effects: [add('morale', -2), add('industry', 1)], result: '大がかりな統一は見送った。工場には余力が残り、国内には不満もある。' },
    ],
  },
  {
    id: 'ev_chongqing', title: '奥地への抗戦', body: '日本との戦争が続く。政府の機能を奥地へ移し、長く戦う案がある。',
    conds: [player('CHN'), date('1937-08', '1938-12'), { c: 'warBetween', a: 'JPN', b: 'CHN', is: true }], chance: 80, target: null, defaultChoice: 0,
    choices: [
      { text: '徹底抗戦する', effects: [add('exhaustion', -8), sm('defense', 12, 365), add('morale', 4)], result: '政府は奥地で戦い続けると決めた。疲れは和らぎ、山の守りと士気が上がった。' },
      { text: '局地でしのぐ', effects: [add('exhaustion', -3)], result: '全面の抗戦は掲げず、局地で時間を稼ぐことにした。疲れは少し和らいだ。' },
    ],
  },
  {
    id: 'ev_slump', title: '景気の後退', body: '工場の半分が止まった。',
    conds: [date('1937-01', '1938-12')], chance: 35, target: null, defaultChoice: 0,
    choices: [
      { text: '公共事業', effects: [add('industry', 2), add('morale', -2)], result: '道路と港を造って雇用をつないだ。財政は苦しくなった。' },
      { text: '軍需で支える', effects: [add('mobilization', 8), tension(1)], result: '軍の注文が工場を動かした。兵の数も増えた。' },
      { text: '耐える', effects: [sm('industry', -6, 270), leadNext(1)], result: '政府は景気の回復を待ち、手元の時間を政策に回した。' },
    ],
  },
  {
    id: 'ev_scientist', title: '国境を越えた科学者', body: '彼は鞄ひとつで逃れてきた。',
    conds: [date('1936-04', '1941-12')], chance: 35, target: null, defaultChoice: 0,
    choices: [
      { text: '研究所に迎える', effects: [add('quality', 3)], result: '研究所に席を用意した。設計の質が上がった。' },
      { text: '大学に迎える', effects: [add('industry', 2), add('morale', 1)], result: '大学で教えることになった。若い技術者が育っている。' },
    ],
  },
  {
    id: 'ev_strike', title: '港の長い列', body: '労働者が賃上げを求めている。',
    conds: [{ c: 'morale', max: 55 }], chance: 45, target: null, defaultChoice: 0,
    choices: [
      { text: '要求をのむ', effects: [add('morale', 8), sm('industry', -4, 180)], result: '賃金が上がり、港は再び動き出した。' },
      { text: '取り締まる', effects: [add('morale', -5), add('mobilization', 5)], result: '列は解散させられた。不満は残っている。' },
    ],
  },
  {
    id: 'ev_flu', title: '兵舎の流行病', body: '隣の寝台が空いていく。',
    conds: [atWar], chance: 20, target: null, defaultChoice: 0,
    choices: [
      { text: '休ませる', effects: [unit('army', -3, 1), add('morale', 2)], result: '病人を後方へ下げ、手厚く看病した。前線の兵は一時的に減った。' },
      { text: '前線を保つ', effects: [unit('army', -6, 2), add('morale', -1), sm('defense', 8, 90)], result: '病人を抱えたまま前線を守った。損害は大きかった。' },
    ],
  },
  {
    id: 'ev_harvest', title: '豊かな実り', body: '今年の麦は重い。',
    conds: [date('1936-07', '1948-12')], chance: 15, target: null, defaultChoice: 0,
    choices: [
      { text: '蓄える', effects: [add('exhaustion', -4), sm('supply', 8, 270)], result: '倉庫が満たされた。当分は食糧の心配がない。' },
      { text: '輸出する', effects: [add('industry', 2)], result: '穀物が船に積まれ、外貨が入った。' },
    ],
  },
  {
    id: 'ev_cipher', title: '拾われた暗号書', body: '沈んだ船から一冊の本が見つかった。',
    conds: [atWar, date('1939-01', '1948-12')], chance: 25, target: null, defaultChoice: 0,
    choices: [
      { text: '静かに使う', effects: [sm('navalPower', 15, 365), sm('defense', 6, 365)], result: '解読は秘密にされ、敵の動きがよく見えるようになった。' },
      { text: '大攻勢に使う', effects: [sm('attack', 18, 120)], result: '情報をもとに大攻勢を計画した。秘密は長くはもたない。' },
    ],
  },
  {
    id: 'ev_envoy', title: '深夜の密使', body: '敵の側から、戦いをやめたい者が来た。',
    conds: [atWar, { c: 'exhaustion', min: 40 }], chance: 35, target: null, defaultChoice: 1,
    choices: [
      { text: '会って話す', effects: [add('exhaustion', -8), add('morale', -2)], result: '密かに話を聞いた。戦いを終える道を探る動きが広がり、軍の中には動揺もあった。' },
      { text: '追い返す', effects: [add('morale', 3)], result: '使者は追い返された。最後まで戦うという空気が強まった。' },
    ],
  },
  {
    id: 'ev_airrace', title: '空の冒険者', body: '海を渡る飛行機に世界が沸く。',
    conds: [date('1936-04', '1939-08'), notAtWar], chance: 25, target: null, defaultChoice: 0,
    choices: [
      { text: '後援する', effects: [unit('air', 8, 2), sm('airProd', 10, 365)], result: '空軍に資金を出した。飛行機の工場が増えた。' },
      { text: '船に賭ける', effects: [unit('navy', 6, 2)], result: '空よりも船に投資した。造船所が忙しくなった。' },
    ],
  },
  {
    id: 'ev_refugees', title: '国境の人の列', body: '戦火を逃れた人々が門の前にいる。',
    conds: [{ c: 'tension', min: 40 }, date('1938-01', '1948-12')], chance: 35, target: null, defaultChoice: 0,
    choices: [
      { text: '門を開く', effects: [add('morale', 3), sm('supply', -5, 180)], result: '人々を迎え入れた。食糧の負担は増えたが、国民は誇りを感じた。' },
      { text: '通過だけ認める', effects: [add('morale', -2)], result: '通過だけを認めた。国内に後味の悪さが残った。' },
    ],
  },
  {
    id: 'ev_winter', title: '記録的な寒波', body: '列車も銃も凍りついた。',
    conds: [atWar, date('1939-10', '1948-12')], chance: 25, target: null, defaultChoice: 0,
    choices: [
      { text: '冬装備を急ぐ', effects: [sm('industry', -4, 120), sm('supply', 12, 180)], result: '工場は防寒具の生産に切り替わった。兵は凍えずに済んだ。' },
      { text: '春を待つ', effects: [sm('attack', -10, 90), sm('defense', 10, 90)], result: '攻めるのをやめて陣地で冬を越すことにした。' },
    ],
  },
  {
    id: 'ev_postwar', title: '戦後の青写真', body: 'まだ見ぬ平和のための会議。',
    conds: [date('1943-06', '1948-12'), atWar], chance: 40, target: null, defaultChoice: 0,
    choices: [
      { text: '国際機構を描く', effects: [tension(-5), sm('diplomacy', 10, 730), add('morale', 4)], result: '戦争が終わった後の枠組みを話し合った。希望が語られている。' },
      { text: '勢力圏を描く', effects: [sm('occupation', 40, 730), tension(3)], result: '占領地をどう扱うかの線引きを進めた。他国は警戒している。' },
    ],
  },
];
