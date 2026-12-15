/** 8 か国の設定・目標・難易度・解放表（docs/design/cards.md §7, §9） */
import type { DifficultyDef, GoalDef, ModKey, NationSetup, Passive, PlayableId, UnlockDef } from '../types.ts';
import { passiveLines } from './text.ts';

const pm = (mod: ModKey, pct: number): Passive => ({ k: 'mod', mod, pct });
const trait = (name: string, ...passives: Passive[]) => ({ name, text: passiveLines(passives).join('、'), passives });

function expand(spec: string): string[] {
  return spec.split(' ').flatMap((t) => {
    const m = /^(\w+)×(\d+)$/.exec(t);
    return m ? Array<string>(Number(m[2])).fill(m[1]) : [t];
  });
}

const hold = (id: string, text: string, regions: string[], n: number): GoalDef => ({ id, text, check: { g: 'hold', regions, n } });
const holdAt = (id: string, text: string, regions: string[], date: string): GoalDef => ({ id, text, check: { g: 'holdAt', regions, date } });

export const NATIONS: Record<PlayableId, NationSetup> = {
  JPN: {
    id: 'JPN', tagline: '海と大陸のはざまで', intro: '強い海軍と乏しい資源。どこまで手を広げるか。', difficultyStars: 2,
    traits: [trait('連合艦隊', pm('navalPower', 15), pm('landing', 20)), trait('資源の乏しさ', pm('industry', -5))],
    deck: expand('offensive blitz×2 landing ships×2 aircraft fortify speech×2 conscript goodwill'),
    goals: [
      hold('g_jpn_1', '大陸の要衝：南京・武漢・広州のうち 2 つを支配', ['nanjing', 'wuhan', 'guangzhou'], 2),
      hold('g_jpn_2', '南方の資源：シンガポール・バタビア・マニラのうち 2 つを支配', ['singapore', 'batavia', 'manila'], 2),
      holdAt('g_jpn_3', '1946 年元日に東京と大阪を保つ', ['tokyo', 'osaka'], '1946-01-01'),
    ],
  },
  GER: {
    id: 'GER', tagline: '早い足音', intro: '最強の陸軍と、四方の隣人。時間は味方ではない。', difficultyStars: 1,
    traits: [trait('機動戦', pm('attack', 8)), trait('狭い背後', pm('exhaustion', 10))],
    deck: expand('blitz×2 offensive×2 tanks×2 aircraft demand speech factory fortify nap'),
    goals: [
      hold('g_ger_1', '中欧の盟主：ウィーン・プラハ・ワルシャワのうち 2 つを支配', ['vienna', 'prague', 'warsaw'], 2),
      hold('g_ger_2', '西への突破：パリを支配', ['paris'], 1),
      holdAt('g_ger_3', '1946 年元日にベルリンを保つ', ['berlin'], '1946-01-01'),
    ],
  },
  GBR: {
    id: 'GBR', tagline: '海の向こうの帝国', intro: '広い領土を、少ない陸軍と大艦隊で守る。', difficultyStars: 1,
    traits: [trait('大艦隊', pm('navalPower', 15)), trait('島国の粘り', pm('defense', 10))],
    deck: expand('fortify×2 ships×2 guarantee alliance lendlease speech×2 factory aircraft offensive'),
    goals: [
      { id: 'g_gbr_1', text: '敵対する列強を 2 つ敗戦させる', check: { g: 'defeatMajors', n: 2 } },
      holdAt('g_gbr_2', '1946 年元日に帝国の要（ロンドン・デリー・シンガポール）を保つ', ['london', 'delhi', 'singapore'], '1946-01-01'),
      { id: 'g_gbr_3', text: '仲間を増やす：陣営と傀儡で 9 か国', check: { g: 'allies', n: 9 } },
    ],
  },
  SOV: {
    id: 'SOV', tagline: '広さという武器', intro: '兵は多いが練度は低い。時間を稼げば巨人になる。', difficultyStars: 1,
    traits: [trait('冬将軍', pm('depth', 20)), trait('人の波', pm('manpower', 20))],
    deck: expand('depth×2 conscript×2 factory×2 tanks offensive×2 nap speech fortify'),
    goals: [
      { id: 'g_sov_1', text: '工業大国：実効工業 80', check: { g: 'industry', min: 80 } },
      holdAt('g_sov_2', '1944 年元日にモスクワとレニングラードを保つ', ['moscow', 'leningrad'], '1944-01-01'),
      { id: 'g_sov_3', text: '敵対する列強を 1 つ敗戦させる', check: { g: 'defeatMajors', n: 1 } },
    ],
  },
  USA: {
    id: 'USA', tagline: '眠れる巨人', intro: '誰よりも豊かで、誰よりも遠い。いつ起きるか。', difficultyStars: 1,
    traits: [trait('巨大な工業', pm('industry', 5)), trait('遠い戦争', pm('moraleRegen', -20))],
    deck: expand('factory×2 aircraft×2 ships×2 goodwill×2 alliance guarantee speech offensive'),
    goals: [
      { id: 'g_usa_1', text: '民主主義の仲間：陣営と傀儡で 9 か国', check: { g: 'allies', n: 9 } },
      { id: 'g_usa_2', text: '敵対する列強を 2 つ敗戦させる', check: { g: 'defeatMajors', n: 2 } },
      { id: 'g_usa_3', text: '1946 年元日に国力 1 位', check: { g: 'rankAt', rank: 1, date: '1946-01-01' } },
    ],
  },
  ITA: {
    id: 'ITA', tagline: '我らの海', intro: '大きな野心と、ほどほどの軍隊。', difficultyStars: 3,
    traits: [trait('地中海', pm('navalPower', 10), pm('landing', 15)), trait('備え不足', pm('armyProd', -10))],
    deck: expand('offensive landing ships×2 speech×2 demand goodwill alliance conscript fortify factory'),
    goals: [
      hold('g_ita_1', 'アディスアベバを支配', ['addis_ababa'], 1),
      hold('g_ita_2', '我らの海：ティラナ・アテネ・チュニス・カイロのうち 2 つを支配', ['tirana', 'athens', 'tunis', 'cairo'], 2),
      holdAt('g_ita_3', '1946 年元日にローマを保つ', ['rome'], '1946-01-01'),
    ],
  },
  FRA: {
    id: 'FRA', tagline: '壁のこちら側', intro: '名高い要塞線の後ろで、同盟を編む。', difficultyStars: 3,
    traits: [trait('要塞線', pm('defense', 18)), trait('揺れる議会', pm('moraleRegen', -20))],
    deck: expand('fortify×2 depth guarantee alliance×2 tanks speech×2 factory offensive conscript'),
    goals: [
      holdAt('g_fra_1', '1942 年元日にパリを保つ', ['paris'], '1942-01-01'),
      { id: 'g_fra_2', text: '防壁の同盟：陣営と傀儡で 9 か国', check: { g: 'allies', n: 9 } },
      { id: 'g_fra_3', text: '敵対する列強を 1 つ敗戦させる', check: { g: 'defeatMajors', n: 1 } },
    ],
  },
  CHN: {
    id: 'CHN', tagline: '長い抵抗', intro: '工業は弱い。だが国土と人は尽きない。', difficultyStars: 3,
    traits: [trait('抗戦', pm('exhaustion', -25), pm('defense', 8)), trait('貧しい工業', pm('armyProd', -10))],
    deck: expand('depth×2 conscript×2 speech×2 goodwill×2 alliance fortify offensive factory'),
    goals: [
      holdAt('g_chn_1', '1941 年元日に奥地の重慶を保つ', ['chongqing'], '1941-01-01'),
      hold('g_chn_2', '東北の回復：新京を支配', ['hsinking'], 1),
      { id: 'g_chn_3', text: '工業の芽：実効工業 18', check: { g: 'industry', min: 18 } },
    ],
  },
};

export const DIFFICULTIES: DifficultyDef[] = [
  { id: 'easy', name: '入門', text: '指導力 +1。他国の生産 −15%。1938 年末まで攻められない。', scoreMul: 0.8 },
  { id: 'normal', name: '標準', text: '基準の難しさ。', scoreMul: 1.0 },
  { id: 'hard', name: '難局', text: '他国の生産 +15%。', scoreMul: 1.3 },
  { id: 'brutal', name: '歴史の重圧', text: '他国の生産 +30%。', scoreMul: 1.6 },
];

export const UNLOCKS: UnlockDef[] = [
  { points: 60, text: 'カード「包囲殲滅」「総攻撃」', cards: ['encircle', 'allout'], doctrines: [], difficulty: null },
  { points: 150, text: '国是「航空主兵」', cards: [], doctrines: ['d_air'], difficulty: null },
  { points: 250, text: '難易度「難局」、カード「技術開発」', cards: ['research'], doctrines: [], difficulty: 'hard' },
  { points: 400, text: '国是「静かな外交」、カード「戦時経済」', cards: ['wareconomy'], doctrines: ['d_quiet'], difficulty: null },
  { points: 600, text: 'カード「最後通牒」', cards: ['ultimatum'], doctrines: [], difficulty: null },
  { points: 800, text: '国是「大きな参謀本部」、難易度「歴史の重圧」', cards: [], doctrines: ['d_staff'], difficulty: 'brutal' },
  { points: 1050, text: 'カード「暗号解読」', cards: ['codebreak'], doctrines: [], difficulty: null },
  { points: 1350, text: '国是「強い内閣」、カード「政変工作」', cards: ['coup'], doctrines: ['d_strong'], difficulty: null },
];
