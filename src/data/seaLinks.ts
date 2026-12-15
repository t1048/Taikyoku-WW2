import type { RegionId, SeaLink, SeaZoneId } from '../types.ts';

// 海路。docs/design/map.md §5 の必須の組 ＋ 道を通すための追加（末尾の「追加」）。
// 近い組だけにして、遠い組は島を飛び石にする。wraps は左右の端（西経 30 度）をまたぐものだけ true。
const s = (a: RegionId, b: RegionId, zone: SeaZoneId, wraps = false): SeaLink => ({ a, b, zone, wraps });

export const seaLinks: SeaLink[] = [
  // 北海・バルト
  s('london', 'paris', 'nsea'), s('london', 'amsterdam', 'nsea'), s('london', 'hamburg', 'nsea'),
  s('london', 'oslo', 'nsea'), s('edinburgh', 'narvik', 'nsea'), s('edinburgh', 'dublin', 'nsea'),
  s('copenhagen', 'oslo', 'baltic'), s('stockholm', 'stettin', 'baltic'), s('helsinki', 'stockholm', 'baltic'),
  // 北大西洋
  s('london', 'halifax', 'natl', true), s('london', 'newyork', 'natl', true), s('rabat', 'newyork', 'natl', true),
  s('lisbon', 'rabat', 'natl'), s('seville', 'rabat', 'natl'), s('houston', 'havana', 'natl'), s('caracas', 'havana', 'natl'),
  // 南大西洋
  s('dakar', 'recife', 'satl', true), s('lagos', 'capetown', 'satl'),
  // 地中海
  s('naples', 'tunis', 'med'), s('naples', 'tripoli', 'med'), s('naples', 'athens', 'med'), s('naples', 'cairo', 'med'),
  s('marseille', 'algiers', 'med'), s('cairo', 'athens', 'med'), s('london', 'cairo', 'med'), s('odessa', 'istanbul', 'med'),
  s('naples', 'asmara', 'med'),
  // インド洋
  s('aden', 'asmara', 'ind'), s('aden', 'mogadishu', 'ind'), s('cairo', 'aden', 'ind'), s('bombay', 'aden', 'ind'),
  s('karachi', 'shiraz', 'ind'), s('bombay', 'nairobi', 'ind'), s('madras', 'rangoon', 'ind'), s('madras', 'singapore', 'ind'),
  s('perth', 'batavia', 'ind'), s('nairobi', 'antananarivo', 'ind'), s('nairobi', 'capetown', 'ind'),
  // 南シナ海
  s('taipei', 'guangzhou', 'scs'), s('taipei', 'manila', 'scs'), s('saigon', 'singapore', 'scs'), s('saigon', 'manila', 'scs'),
  s('singapore', 'batavia', 'scs'), s('batavia', 'darwin', 'scs'), s('manila', 'balikpapan', 'scs'),
  // 西太平洋
  s('fukuoka', 'seoul', 'wpac'), s('fukuoka', 'nanjing', 'wpac'), s('fukuoka', 'taipei', 'wpac'), s('osaka', 'qingdao', 'wpac'),
  s('sapporo', 'vladivostok', 'wpac'), s('tokyo', 'truk', 'wpac'), s('truk', 'manila', 'wpac'), s('truk', 'port_moresby', 'wpac'),
  s('port_moresby', 'brisbane', 'wpac'), s('wellington', 'canberra', 'wpac'),
  // 東太平洋
  s('losangeles', 'honolulu', 'epac'), s('honolulu', 'truk', 'epac'), s('honolulu', 'tokyo', 'epac'), s('honolulu', 'brisbane', 'epac'),
  s('sapporo', 'anchorage', 'epac'),
  // 植民地への道（§5）
  s('marseille', 'damascus', 'med'), s('damascus', 'saigon', 'ind'), s('amsterdam', 'batavia', 'ind'),
  s('brussels', 'leopoldville', 'satl'), s('lisbon', 'luanda', 'satl'), s('luanda', 'lourenco_marques', 'satl'),
  // 追加
  s('seattle', 'anchorage', 'epac'), s('madras', 'colombo', 'ind'), s('batavia', 'balikpapan', 'scs'),
  s('london', 'dublin', 'nsea'), s('copenhagen', 'stettin', 'baltic'), s('riga', 'stockholm', 'baltic'),
  s('marseille', 'tunis', 'med'), s('darwin', 'port_moresby', 'wpac'), s('colombo', 'bombay', 'ind'),
];
