// 地図生成の検査に使う表（docs/design/map.md §4 の必須 id と、ありえない陸隣接）。
const table = `
tokyo osaka fukuoka sapporo seoul taipei truk
berlin hamburg cologne munich breslau stettin konigsberg
london edinburgh jerusalem aden khartoum nairobi salisbury lagos delhi bombay calcutta madras karachi rangoon singapore
moscow leningrad minsk kiev kharkov odessa stalingrad baku gorky sverdlovsk novosibirsk irkutsk khabarovsk vladivostok tashkent
washington newyork chicago atlanta houston losangeles seattle anchorage honolulu manila
rome milan naples tripoli asmara mogadishu
paris lyon marseille bordeaux algiers tunis rabat dakar brazzaville damascus hanoi saigon antananarivo
nanjing beiping qingdao wuhan guangzhou chongqing xian lanzhou kunming urumqi lhasa
warsaw krakow danzig lwow brest prague bratislava vienna budapest
bucharest chisinau belgrade zagreb sofia athens tirana
ankara istanbul madrid seville lisbon luanda lourenco_marques
brussels leopoldville amsterdam batavia balikpapan bern copenhagen
oslo narvik stockholm helsinki riga dublin
hsinking harbin ulaanbaatar bangkok tehran shiraz baghdad riyadh kabul
ottawa winnipeg vancouver halifax canberra brisbane perth darwin port_moresby wellington pretoria capetown
addis_ababa monrovia cairo
mexico_city rio recife buenos_aires patagonia santiago lima bogota
caracas la_paz asuncion montevideo quito havana guatemala`;
export const requiredRegions = table.split(/\s+/).filter(Boolean);

// 陸でつながってはいけない組（別の島・海峡の向こう）
export const forbiddenLandPairs = [
  ['fukuoka', 'seoul'], ['tokyo', 'seoul'], ['osaka', 'seoul'], ['taipei', 'guangzhou'], ['taipei', 'nanjing'],
  ['london', 'paris'], ['london', 'dublin'], ['london', 'amsterdam'], ['london', 'hamburg'],
  ['sapporo', 'vladivostok'], ['sapporo', 'khabarovsk'], ['tokyo', 'truk'], ['singapore', 'batavia'],
  ['copenhagen', 'stockholm'], ['copenhagen', 'oslo'], ['seville', 'rabat'], ['naples', 'tunis'], ['naples', 'athens'],
  ['cairo', 'athens'], ['wellington', 'canberra'], ['port_moresby', 'brisbane'], ['havana', 'houston'],
];
