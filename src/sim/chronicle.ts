// 固定の見出し（simulation.md §13）。世界の状態と乱数には影響しない。
import type { CountryId, NewsKind, World } from '../types.ts';
import { dateToDay } from '../types.ts';

interface Fixed {
  date: string;
  kind: NewsKind;
  imp: 1 | 2;
  text: string;
  body: string;
  countries: CountryId[];
  skip?: (w: World, atWar: (a: CountryId, b?: CountryId) => boolean) => boolean;
}
const gone = (id: CountryId) => (w: World): boolean => w.countries[id].status !== 'active';

const LIST: Fixed[] = [
  { date: '1936-02-06', kind: 'event', imp: 1, text: '独ガルミッシュで冬季五輪が開幕', body: '雪の町に各国の選手が集まった。', countries: ['GER'] },
  { date: '1936-02-26', kind: 'politics', imp: 2, text: '東京で青年将校が決起、首都に戒厳令', body: '雪の朝、官庁街が占拠された。数日で鎮圧されたが、軍の発言力は増した。', countries: ['JPN'] },
  { date: '1936-03-07', kind: 'politics', imp: 2, text: '独軍、非武装のラインラントへ進駐', body: '条約で兵を置けないはずの土地に、ドイツ軍が入った。英仏は動かなかった。', countries: ['GER', 'FRA'], skip: (w) => ['GER', 'GBR', 'FRA'].includes(w.player) },
  { date: '1936-05-03', kind: 'politics', imp: 1, text: '仏総選挙、人民戦線が勝利', body: '左派の連合が議会の多数を得た。', countries: ['FRA'] },
  { date: '1936-07-18', kind: 'politics', imp: 2, text: 'スペインで軍が蜂起、内戦へ', body: '共和国の政府と反乱軍が国土を二分した。', countries: ['SPA'], skip: gone('SPA') },
  { date: '1936-08-01', kind: 'event', imp: 1, text: 'ベルリン五輪が開幕', body: '大会の映像が各国へ届けられた。', countries: ['GER'] },
  { date: '1936-10-05', kind: 'economy', imp: 1, text: '英の失業者、ロンドンへ長い行進', body: '造船の町の失業者が、仕事を求めて首都まで歩いた。', countries: ['GBR'] },
  { date: '1936-11-25', kind: 'diplomacy', imp: 2, text: '日独、防共で協定', body: '東京とベルリンが、共産主義の広がりに共に備えると約した。', countries: ['JPN', 'GER'], skip: (w, at) => w.player === 'JPN' || w.player === 'GER' || at('JPN', 'GER') },
  { date: '1936-12-12', kind: 'politics', imp: 2, text: '西安で政変、内戦停止へ動く', body: '国内の争いをやめ、外に備えるべきだという声が強まった。', countries: ['CHN'], skip: gone('CHN') },
  { date: '1937-01-25', kind: 'event', imp: 1, text: '米オハイオ川が氾濫、大勢が避難', body: '冬の大雨で流域の町が水に沈んだ。', countries: ['USA'] },
  { date: '1937-04-26', kind: 'politics', imp: 2, text: 'スペインの町ゲルニカ、空襲で壊滅', body: '市の立つ日に爆撃を受け、多くの住民が亡くなった。', countries: ['SPA'], skip: gone('SPA') },
  { date: '1937-05-06', kind: 'event', imp: 1, text: '大型飛行船、米で着陸中に炎上', body: '飛行船の旅の時代が終わりに近づいた。', countries: ['USA'] },
  { date: '1937-05-25', kind: 'event', imp: 1, text: 'パリで万国博覧会が開幕', body: '各国の展示館が川岸に並んだ。', countries: ['FRA'], skip: (_w, at) => at('FRA') },
  { date: '1937-10-19', kind: 'economy', imp: 1, text: '米の株価が急落、景気後退の声', body: '回復しかけた景気に影が差した。', countries: ['USA'] },
  { date: '1937-12-11', kind: 'diplomacy', imp: 2, text: '伊、国際連盟を脱退', body: '話し合いの席がまた一つ空いた。', countries: ['ITA'], skip: (w) => w.player === 'ITA' },
];
const BY_DAY = new Map<number, Fixed[]>();
for (const f of LIST) {
  const day = dateToDay(f.date);
  BY_DAY.set(day, [...(BY_DAY.get(day) ?? []), f]);
}
export function chronicleFor(w: World, atWar: (a: CountryId, b?: CountryId) => boolean): Fixed[] {
  return (BY_DAY.get(w.day) ?? []).filter((f) => !(f.skip && f.skip(w, atWar)));
}
