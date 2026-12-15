/** 歴史イベント（docs/design/cards.md §8）。表の順に判定する。ev_incident・ev_pact は自国で相手が変わるため 2 つずつ */
import type { Cond, CountryId, EventDef } from '../types.ts';
import { add, declareWar, demand, leadNext, pactGuar, pactNap, rel, sm, tension, tm, unit } from './defs.ts';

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
