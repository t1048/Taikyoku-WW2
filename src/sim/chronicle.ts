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
  { date: '1938-08-14', kind: 'politics', imp: 2, text: '欧州の避暑地に、外交の不安が広がる', body: '休暇の町でも、国境の向こうの話し合いが話題から離れない。', countries: ['GER', 'GBR', 'FRA'], skip: (w) => w.player === 'GER' || w.player === 'GBR' || w.player === 'FRA' },
  { date: '1938-12-16', kind: 'economy', imp: 1, text: '合成ゴムの試験生産が報じられる', body: '天然のゴムに頼らない材料が、工場で試され始めた。', countries: ['GER', 'USA'], skip: (w) => w.countries.GER?.status !== 'active' && w.countries.USA?.status !== 'active' },
  { date: '1939-04-30', kind: 'event', imp: 1, text: 'ニューヨーク万博が開幕', body: '未来の暮らしを見せる展示に、各国から人が集まった。', countries: ['USA'], skip: (w, at) => w.countries.USA?.status !== 'active' || at('USA') },
  { date: '1940-08-18', kind: 'event', imp: 1, text: '沿岸の防空監視に、電波探知が加わる', body: '空からの襲来を、目だけでなく電波で追う仕組みが実戦に入った。', countries: ['GBR'], skip: (w, at) => w.countries.GBR?.status !== 'active' || !at('GBR') },
  { date: '1941-02-12', kind: 'economy', imp: 1, text: 'カビから得た薬が、臨床で広く試される', body: '感染症の治療に、新しい薬が病棟で使われ始めた。', countries: ['GBR', 'USA'], skip: (w) => w.countries.GBR?.status !== 'active' && w.countries.USA?.status !== 'active' },
  { date: '1942-07-27', kind: 'event', imp: 1, text: 'ジェット機の試験飛行が報じられる', body: 'プロペラを持たない飛行機が、短い試験飛行に成功したと伝えられた。', countries: ['GER', 'GBR'], skip: (w) => w.countries.GER?.status !== 'active' && w.countries.GBR?.status !== 'active' },
  { date: '1943-05-11', kind: 'economy', imp: 1, text: '大西洋の長距離輸送が太くなる', body: '船団の航路に、より多くの貨物が載るようになった。', countries: ['GBR', 'USA'], skip: (_w, at) => !at('GBR') && !at('USA') },
  { date: '1944-10-06', kind: 'event', imp: 1, text: '戦時下でも、出版と映画が人を集める', body: '紙と映写機が、銃後の夜を埋めている。', countries: ['GBR', 'USA', 'FRA'], skip: (w) => w.wars.length === 0 },
  { date: '1945-04-25', kind: 'politics', imp: 2, text: '国際会議で、戦後の枠組みを話す機運', body: '戦いのさなかでも、終わったあとの世界の形が議題に上り始めた。', countries: ['USA', 'GBR', 'SOV'], skip: (w) => w.countries.USA?.status !== 'active' && w.countries.GBR?.status !== 'active' && w.countries.SOV?.status !== 'active' },
  { date: '1946-08-19', kind: 'economy', imp: 1, text: '復員が進み、住宅が不足する', body: '戻った人々の住まいが、どの街でも足りない。', countries: ['USA', 'GBR', 'FRA'], skip: (_w, at) => at('USA') || at('GBR') || at('GER') || at('JPN') },
  { date: '1947-06-05', kind: 'politics', imp: 1, text: '復興のための資金と計画が議論される', body: '荒れた都市と工場を立て直す金と手順が、会議のテーブルに載った。', countries: ['USA', 'GBR', 'FRA'], skip: (w) => w.countries.USA?.status !== 'active' && w.countries.GBR?.status !== 'active' && w.countries.FRA?.status !== 'active' },
  { date: '1948-04-16', kind: 'economy', imp: 1, text: '都市の復興工事が進む', body: '壊れた街区に、足場と煉瓦が戻ってきた。', countries: ['GER', 'FRA', 'JPN'], skip: (w) => w.countries.GER?.status !== 'active' && w.countries.FRA?.status !== 'active' && w.countries.JPN?.status !== 'active' },
];
const BY_DAY = new Map<number, Fixed[]>();
for (const f of LIST) {
  const day = dateToDay(f.date);
  BY_DAY.set(day, [...(BY_DAY.get(day) ?? []), f]);
}
export function chronicleFor(w: World, atWar: (a: CountryId, b?: CountryId) => boolean): Fixed[] {
  return (BY_DAY.get(w.day) ?? []).filter((f) => !(f.skip && f.skip(w, atWar)));
}
