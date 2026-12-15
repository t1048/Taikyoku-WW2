// AI の野心の表（simulation.md §8.4）と、保障の履行の性格補正。
import type { CountryId } from '../types.ts';

export interface Ambition {
  target: CountryId;
  how: 'demand' | 'war';
  from: string;
  weight: number;
  /** 戦力比が悪くても下回らない見込み（追いつめられての開戦） */
  nerve?: number;
}
const d = (target: CountryId, ym: string, weight: number): Ambition => ({ target, how: 'demand', from: ym + '-01', weight });
const x = (target: CountryId, ym: string, weight: number): Ambition => ({ target, how: 'war', from: ym + '-01', weight });

export const AMBITIONS: Partial<Record<CountryId, Ambition[]>> = {
  GER: [
    d('AUT', '1938-01', 1), d('CZE', '1938-06', 1), x('POL', '1939-04', 1), x('DEN', '1940-01', 0.5), x('NOR', '1940-02', 0.5),
    x('BEL', '1940-02', 0.8), x('NED', '1940-02', 0.7), x('FRA', '1939-09', 0.6), x('YUG', '1941-01', 0.5), x('SOV', '1941-03', 0.8),
  ],
  ITA: [d('ALB', '1938-10', 1), x('GRE', '1940-04', 0.8), x('YUG', '1940-10', 0.4), x('FRA', '1940-04', 0.3)],
  JPN: [
    x('CHN', '1937-04', 1), x('MON', '1939-03', 0.2), x('SOV', '1939-06', 0.2), x('NED', '1941-03', 0.6), { ...x('GBR', '1941-06', 0.6), nerve: 0.25 },
    { ...x('USA', '1941-09', 0.5), nerve: 0.25 },
  ],
  SOV: [
    x('FIN', '1939-09', 0.8), d('BAL', '1939-10', 1), d('ROM', '1940-03', 0.7), x('POL', '1939-08', 0.5), x('IRN', '1941-06', 0.3),
    x('GER', '1942-01', 0.5), x('MAN', '1945-01', 0.6),
  ],
  HUN: [d('CZE', '1938-10', 0.4), d('ROM', '1940-06', 0.4), x('YUG', '1941-03', 0.3)],
  BUL: [x('GRE', '1941-01', 0.3), x('YUG', '1941-03', 0.3)],
  CHN: [x('MAN', '1942-01', 0.4)],
};

/** 保障を履行する確率への性格補正（%） */
export const HONOR_BONUS: Partial<Record<CountryId, number>> = { GBR: 10, FRA: 5, USA: -20, SOV: -10, GER: -10, ITA: -15 };

/** 戦争の定番の名前。キーは辞書順の 2 か国 */
export const WAR_NAMES: Record<string, string> = {
  'CHN|JPN': '日中戦争', 'GER|SOV': '独ソ戦', 'FIN|SOV': '冬戦争', 'JPN|USA': '太平洋戦争', 'JPN|SOV': '日ソ戦争',
  'GBR|JPN': '南方戦争', 'JPN|NED': '蘭印戦争', 'FRA|GER': '独仏戦争', 'GBR|GER': '英独戦争', 'GER|POL': 'ポーランド戦争',
  'POL|SOV': 'ソ波戦争', 'GRE|ITA': '伊希戦争', 'FRA|ITA': '伊仏戦争', 'ETH|ITA': '第二次エチオピア戦争', 'CHN|MAN': '満州戦争',
  'GER|USA': '米独戦争',
};
/** 補給だけに使える遠回りの海路。ここからは上陸できない */
export const SUPPLY_ONLY = [
  'london|cairo', 'naples|asmara', 'amsterdam|batavia', 'brussels|leopoldville', 'damascus|saigon', 'lisbon|luanda', 'luanda|lourenco_marques',
];
export const WORLD_WAR = '第二次世界大戦';
