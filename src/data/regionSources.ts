import type { RegionId } from '../types.ts';

// 地図の生成だけが使う割り当て（docs/design/map.md §2 手順 4）。
// 近代国（world-atlas の name）→ その国の陸を分け合う地域 id。陸の各点は、候補の地域の基点のうち最も近いものに属す。
// ここにない近代国は捨てる（海として扱う）。グリーンランド・アイスランド・南極も捨てる。
export const countryRegions: Record<string, RegionId[]> = {
  // 日本と旧植民地
  'Japan': ['tokyo', 'osaka', 'fukuoka', 'sapporo'],
  'North Korea': ['seoul'], 'South Korea': ['seoul'], 'Taiwan': ['taipei'],
  'Micronesia': ['truk'], 'Marshall Is.': ['truk'], 'N. Mariana Is.': ['truk'], 'Palau': ['truk'],
  // 中国と満州・モンゴル
  'China': ['nanjing', 'beiping', 'qingdao', 'wuhan', 'guangzhou', 'chongqing', 'xian', 'lanzhou', 'kunming', 'urumqi', 'lhasa', 'hsinking', 'harbin'],
  'Hong Kong': ['guangzhou'], 'Macao': ['guangzhou'], 'Mongolia': ['ulaanbaatar'],
  // ドイツ・ポーランドと周辺（1936 年の境は基点で表す）
  'Germany': ['berlin', 'hamburg', 'cologne', 'munich'],
  'Poland': ['warsaw', 'krakow', 'danzig', 'breslau', 'stettin', 'konigsberg'],
  'Czechia': ['prague'], 'Slovakia': ['bratislava'], 'Austria': ['vienna'], 'Hungary': ['budapest'],
  'Romania': ['bucharest'], 'Moldova': ['chisinau'],
  'Serbia': ['belgrade', 'zagreb'], 'Montenegro': ['belgrade', 'zagreb'], 'Kosovo': ['belgrade', 'zagreb'],
  'Macedonia': ['belgrade', 'zagreb'], 'Bosnia and Herz.': ['belgrade', 'zagreb'], 'Croatia': ['belgrade', 'zagreb'], 'Slovenia': ['belgrade', 'zagreb'],
  'Bulgaria': ['sofia'], 'Greece': ['athens'], 'Albania': ['tirana'], 'Turkey': ['ankara', 'istanbul'],
  'Estonia': ['riga'], 'Latvia': ['riga'], 'Lithuania': ['riga'],
  // ソ連
  'Russia': ['moscow', 'leningrad', 'stalingrad', 'baku', 'gorky', 'sverdlovsk', 'novosibirsk', 'irkutsk', 'khabarovsk', 'vladivostok', 'konigsberg'],
  'Ukraine': ['kiev', 'kharkov', 'odessa', 'lwow'], 'Belarus': ['minsk', 'brest'],
  'Georgia': ['baku'], 'Armenia': ['baku'], 'Azerbaijan': ['baku'],
  'Kazakhstan': ['tashkent', 'stalingrad', 'sverdlovsk', 'novosibirsk'],
  'Uzbekistan': ['tashkent'], 'Tajikistan': ['tashkent'], 'Kyrgyzstan': ['tashkent'], 'Turkmenistan': ['tashkent', 'baku'],
  // 西欧・北欧
  'United Kingdom': ['london', 'edinburgh'], 'Isle of Man': ['london'], 'Jersey': ['london'], 'Guernsey': ['london'],
  'Ireland': ['dublin'],
  'France': ['paris', 'lyon', 'marseille', 'bordeaux'], 'Monaco': ['marseille'], 'Andorra': ['bordeaux'],
  'Belgium': ['brussels'], 'Luxembourg': ['brussels'], 'Netherlands': ['amsterdam'],
  'Switzerland': ['bern'], 'Liechtenstein': ['bern'], 'Denmark': ['copenhagen'],
  'Norway': ['oslo', 'narvik'], 'Sweden': ['stockholm'], 'Finland': ['helsinki'], 'Åland': ['helsinki'],
  'Spain': ['madrid', 'seville'], 'Portugal': ['lisbon'],
  'Italy': ['rome', 'milan', 'naples'], 'San Marino': ['rome'], 'Vatican': ['rome'],
  // アジア
  'India': ['delhi', 'bombay', 'calcutta', 'madras', 'karachi'], 'Pakistan': ['karachi', 'delhi'],
  'Bangladesh': ['calcutta'], 'Nepal': ['delhi', 'calcutta'], 'Bhutan': ['calcutta'], 'Sri Lanka': ['colombo'],
  'Myanmar': ['rangoon'], 'Thailand': ['bangkok'], 'Laos': ['hanoi'], 'Vietnam': ['hanoi', 'saigon'], 'Cambodia': ['saigon'],
  'Malaysia': ['singapore'], 'Singapore': ['singapore'], 'Brunei': ['singapore'],
  'Indonesia': ['batavia', 'balikpapan'], 'Timor-Leste': ['balikpapan'], 'Philippines': ['manila'],
  'Papua New Guinea': ['port_moresby'], 'Solomon Is.': ['port_moresby'],
  'Australia': ['canberra', 'brisbane', 'perth', 'darwin'], 'New Zealand': ['wellington'],
  'Afghanistan': ['kabul'], 'Iran': ['tehran', 'shiraz'], 'Iraq': ['baghdad'], 'Kuwait': ['baghdad'],
  'Saudi Arabia': ['riyadh'], 'Yemen': ['riyadh', 'aden'], 'Oman': ['aden'],
  'United Arab Emirates': ['riyadh'], 'Qatar': ['riyadh'], 'Bahrain': ['riyadh'],
  'Syria': ['damascus'], 'Lebanon': ['damascus'], 'Israel': ['jerusalem'], 'Palestine': ['jerusalem'], 'Jordan': ['jerusalem'],
  'Cyprus': ['jerusalem'], 'N. Cyprus': ['jerusalem'],
  // アフリカ
  'Egypt': ['cairo'], 'Libya': ['tripoli'], 'Tunisia': ['tunis'], 'Algeria': ['algiers'],
  'Morocco': ['rabat'], 'W. Sahara': ['rabat'],
  'Mauritania': ['dakar'], 'Senegal': ['dakar'], 'Gambia': ['dakar'], 'Mali': ['dakar'], 'Guinea': ['dakar'], 'Guinea-Bissau': ['dakar'],
  'Niger': ['dakar'], 'Burkina Faso': ['dakar'], "Côte d'Ivoire": ['dakar'], 'Benin': ['dakar'],
  'Nigeria': ['lagos'], 'Ghana': ['lagos'], 'Togo': ['lagos'], 'Sierra Leone': ['lagos'], 'Liberia': ['monrovia'],
  'Chad': ['brazzaville'], 'Central African Rep.': ['brazzaville'], 'Gabon': ['brazzaville'], 'Congo': ['brazzaville'],
  'Cameroon': ['brazzaville'], 'Eq. Guinea': ['brazzaville'],
  'Dem. Rep. Congo': ['leopoldville'], 'Rwanda': ['leopoldville'], 'Burundi': ['leopoldville'],
  'Angola': ['luanda'], 'Mozambique': ['lourenco_marques'],
  'Sudan': ['khartoum'], 'S. Sudan': ['khartoum'], 'Ethiopia': ['addis_ababa'],
  'Eritrea': ['asmara'], 'Djibouti': ['asmara'], 'Somalia': ['mogadishu'], 'Somaliland': ['mogadishu'],
  'Kenya': ['nairobi'], 'Uganda': ['nairobi'], 'Tanzania': ['nairobi'],
  'Zambia': ['salisbury'], 'Malawi': ['salisbury'], 'Zimbabwe': ['salisbury'],
  'Botswana': ['pretoria', 'capetown'], 'Namibia': ['pretoria', 'capetown'], 'Lesotho': ['pretoria', 'capetown'],
  'eSwatini': ['pretoria', 'capetown'], 'South Africa': ['pretoria', 'capetown'],
  'Madagascar': ['antananarivo'],
  // 南北アメリカ
  'United States of America': ['washington', 'newyork', 'chicago', 'atlanta', 'houston', 'losangeles', 'seattle', 'anchorage', 'honolulu'],
  'Canada': ['ottawa', 'winnipeg', 'vancouver', 'halifax'], 'Mexico': ['mexico_city'],
  'Guatemala': ['guatemala'], 'Belize': ['guatemala'], 'Honduras': ['guatemala'], 'El Salvador': ['guatemala'],
  'Nicaragua': ['guatemala'], 'Costa Rica': ['guatemala'], 'Panama': ['guatemala'],
  'Cuba': ['havana'], 'Haiti': ['havana'], 'Dominican Rep.': ['havana'], 'Jamaica': ['havana'], 'Bahamas': ['havana'],
  'Colombia': ['bogota'], 'Venezuela': ['caracas'], 'Guyana': ['caracas'], 'Suriname': ['caracas'],
  'Ecuador': ['quito'], 'Peru': ['lima'], 'Bolivia': ['la_paz'], 'Paraguay': ['asuncion'], 'Uruguay': ['montevideo'],
  'Argentina': ['buenos_aires', 'patagonia'], 'Chile': ['santiago'], 'Brazil': ['rio', 'recife'],
};

// 本土以外の飛び地（海外領）を捨てる。ポリゴンの重心が範囲 [minLon, minLat, maxLon, maxLat] の外なら捨てる。
export const landFilter: Record<string, [number, number, number, number]> = {
  'France': [-6, 41, 10, 52], 'Netherlands': [2, 50, 8, 54], 'Spain': [-10, 35, 5, 44.5], 'Portugal': [-10, 36, -6, 42.5],
  'Norway': [-10, 57, 35, 72], 'Ecuador': [-82, -5.5, -74, 2], 'Chile': [-76, -56, -66, -17],
  'Denmark': [7, 54, 16, 58], 'United Kingdom': [-9, 49, 3, 61],
};

// 基点の補助（同じ地域 id の複数の点）。大きく不自然な境を直す。[経度, 緯度]
export const extraSeeds: Record<RegionId, [number, number][]> = {
  tokyo: [[140.9, 38.3], [140.5, 39.8]],
  sapporo: [[140.9, 42.4], [143.5, 43.5]],
  london: [[-2.5, 53.3]],
  moscow: [[40.5, 64.5]],
  leningrad: [[33, 67.5], [34, 62]],
  sverdlovsk: [[68, 62], [75, 67]],
  novosibirsk: [[90, 66]],
  irkutsk: [[125, 62], [115, 66]],
  khabarovsk: [[150, 60], [160, 58], [170, 66]],
  washington: [[-82, 38]],
  newyork: [[-71.5, 42.4], [-77.5, 43]],
  chicago: [[-83, 42.3], [-97, 41], [-96, 46]],
  atlanta: [[-86.7, 36], [-90, 32]],
  houston: [[-98, 35], [-99, 31]],
  losangeles: [[-112, 33], [-115, 36]],
  seattle: [[-116, 44], [-112, 47]],
  ottawa: [[-78, 53]],
  winnipeg: [[-105, 60], [-95, 68]],
  vancouver: [[-130, 60]],
  halifax: [[-70, 58]],
  milan: [[12.0, 45.5], [13.5, 46]],
  paris: [[-1.5, 48.5], [6.2, 48.7]],
  guangzhou: [[119.3, 26.1]],
  beiping: [[112, 41]],
  lanzhou: [[100, 40]],
  hsinking: [[123, 41.8], [121, 41], [118, 42]],
  harbin: [[130, 47.5], [123, 50]],
  madrid: [[2, 41.5]],
  warsaw: [[17.1, 52.4]],
  narvik: [[13, 66]],
  shiraz: [[60, 27]],
  tehran: [[46, 38]],
  riyadh: [[43.5, 17.5]],
  balikpapan: [[135, -3], [122, -3], [127, -1]],
  batavia: [[101, 0], [98, 3.6]],
  brisbane: [[146, -20]],
  perth: [[120, -25]],
  rio: [[-47.9, -15.8], [-52, -28]],
  recife: [[-60, -3], [-48.5, -1.4]],
  buenos_aires: [[-65, -26], [-65, -31], [-68.8, -32.9]],
  istanbul: [[27, 40.5]],
  ankara: [[38, 38], [42, 39]],
};

// 小島だけの地域。島は 0.1 度の格子に載らないため、基点に小さな印を置いて tiny にする。
export const tinyRegions: RegionId[] = ['truk'];
