// 世界シミュレーションの定数。数値の初期値は docs/design/simulation.md が正本。
// 初期値から変えたものは行末に「初期値 X。理由」を書く。
import type { DifficultyId } from '../types.ts';

export const K = {
  // ── 経済（§3）──
  MULT_MIN: 0.3,
  MULT_MAX: 3,
  K_CONQUERED: 0.6,
  K_OCCUPIED: 0.35,
  IND_MORALE_BASE: 0.7,
  IND_MORALE: 0.3,
  PUPPET_TRIBUTE: 0.3,
  PUPPET_KEEP: 0.7,
  SHARE_LAND: { army: 0.65, navy: 0.1, air: 0.25 },
  SHARE_BOTH: { army: 0.63, navy: 0.21, air: 0.16 }, // 設計になし: 大陸でも海でも戦う日本とイタリア。海の国の配分では日中戦争で陸軍が尽きる
  SHARE_SEA: { army: 0.4, navy: 0.34, air: 0.26 }, // 初期値 0.30・0.45・0.25
  PROD_ARMY: 0.0055, // 初期値 0.0042。損失に生産が追いつかず、中規模の国の軍がすり減って消えるため
  PROD_NAVY: 0.003,
  PROD_AIR: 0.005,
  DECAY_ARMY: 0.0004,
  DECAY_NAVY: 0.0002,
  DECAY_AIR: 0.0008,
  VOLUNTEER: 0.00013, // 初期値 0.00006。人口の多い中国・ソ連が長く抵抗できるように
  MANPOWER_PER_ARMY: 1.5,
  MANPOWER_START_HOME: 4,
  MANPOWER_START_COLONY: 1,
  MANPOWER_DAY_HOME: 0.004,
  MANPOWER_DAY_COLONY: 0.001,
  MANPOWER_CAP: 8,
  MANPOWER_RETURN: 0.4,
  MOB_TENSION: 0.55, // 初期値 0.3。緊張の高まりで各国が備え、独の一強を抑える
  MOB_PEACE_MAX: 80, // 初期値 60
  MOB_WAR: 90,
  MOB_UP_PEACE: 0.04,
  MOB_UP_WAR: 0.1,
  MOB_DOWN: 0.03,
  GROWTH: 2,
  GROWTH_SOV: 7, // 初期値 5
  GROWTH_CHN: 3,

  // ── 部隊の配分（§4.1）──
  FRONT_SHARE: 0.85,
  FRONT_MOVE: 0.08,
  FORCE_MIN: 0.002,
  FRONT_ALLY: 0.7, // 初期値 0.5
  /** 味方の土地では、補給がこれ未満の戦線に兵を出さない */
  FRONT_ALLY_SUPPLY: 0.35,
  FRONT_VALUE_DIV: 4,
  FRONT_SUPPLY_POW: 2, // 初期値は 1 乗: 補給の届かない遠い戦線へ主力を送らないように
  FRONT_FOCUS: 2,
  FRONT_ENEMY_MIN: 0.5,
  FRONT_ENEMY_MAX: 1.6, // 初期値 2
  SEA_FRONT: 0.6, // 初期値 0.35。海軍国が上陸に兵を割くように（日中・太平洋が動かないため）
  LAND_VALUE_DIV: 3,
  LAND_VALUE_MIN: 0.25,

  // ── 補給（§4.2）──
  TERRAIN_COST: { plain: 1, urban: 0.8, forest: 1.3, hill: 1.3, mountain: 2, desert: 2, jungle: 2, arctic: 2 },
  SEA_COST: 1.5,
  OCCUPIED_COST: 2, // 設計になし: 占領地は補給の足が遅い。大国どうしの戦争が数か月で決着しないように
  SEA_BLOCK: 1.5,
  SUPPLY_BASE: 1.15,
  SUPPLY_STEP: 0.085, // 初期値 0.07
  SUPPLY_MIN: 0.15, // 初期値 0.25
  SUPPLY_MAX: 1.1,
  WINTER: 0.75,
  WINTER_HOME: 0.95,

  // ── 戦闘（§4.3〜4.4）──
  Q_MORALE: 0.5,
  Q_EXHAUST: 0.0045, // 初期値 0.003。長く攻め続けた側が息切れし、勝者が固定しないように
  Q_AIR: 0.25,
  HOME_DEF: 1.25, // 設計になし: 自国の本土で守る兵の強さ。大国が数か月で崩れないように
  MILITIA_BASE: 0.5,
  MILITIA_POP: 0.05, // 初期値 0.03。人口の多い地域ほど守りが厚く、小さな軍で大国を抜けないように
  MILITIA_MAX: 3.3, // 初期値 4
  TERRAIN_DEF: { plain: 1, forest: 1.25, desert: 1.1, hill: 1.45, jungle: 1.3, arctic: 1.45, urban: 1.3, mountain: 2.05 }, // 初期値 hill 1.2・mountain 1.5
  ATT_FOCUS: 3,
  ATT_SOFT: 0.5,
  LANDING_BASE: 0.46, // 初期値 0.35
  LANDING_SEA_DIV: 1.3,
  LANDING_SEA_MAX: 1.8,
  LANDING_AIR: 0.3,
  /** 設計になし: 遠い上陸ほど弱い。倍率 = NEAR − 距離km / KM（MIN〜1）。島伝いに進む理由になる */
  LANDING_NEAR: 1.15,
  LANDING_KM: 5000,
  LANDING_FAR_MIN: 0.3,
  PROGRESS_RATE: 1.9, // 初期値 4
  PROGRESS_BIAS: 1, // 初期値 0.85
  PROGRESS_MIN: -2,
  PROGRESS_MAX: 2.1, // 初期値 6。どの地域も最短約 48 日。大国どうしの戦争が数か月で終わらないように
  // 設計になし: 本土が VAST_REGIONS 以上ある国（ソ連だけ）の本土は広く、占領の進みが遅い。独ソ戦が 1 年で終わらないように
  VAST_REGIONS: 12,
  VAST_MUL: 0.55,
  PROGRESS_IDLE: -2,
  /** 小国の足場から攻めたとき、その小国の取り分になる貢献の割合 */
  OCCUPY_MINOR: 0.4,
  CAPTURE_MOVE: 0.4,
  CAPTURE_LOSS: 0.2,
  CAPTURE_LOSS_CUT: 0.6,
  LOSS_RATE: 0.0022, // 初期値 0.002
  /** 損失を割る兵の質の下限。0.1 だと質の低い大軍（中国・ソ連）が数か月で消える */
  LOSS_Q_MIN: 0.7,
  LOSS_CAP: 1.5,
  AIR_WAR_DECAY: 0.0005,
  LUCK_MIN: 0.85,
  LUCK_MAX: 1.15,
  LUCK_DAYS: 10,

  // ── 海（§5）──
  FLEET_DAYS: 7,
  FLEET_HOME: 3,
  /** 敵の海岸が本土の海岸と直接向き合う海域 */
  FLEET_THREAT: 3,
  /** 1 つの海域で数える海路の上限 */
  FLEET_LINK_MAX: 3,
  FLEET_AIR: 0.08, // 初期値 0.15
  SEA_CROSS: 1.3,
  SEA_CROSS_MIN: 0.5,
  SEA_ATTRITION: 0.004,

  // ── 士気・降伏（§6）──
  MORALE_PEACE: 0.05,
  EXHAUST_PEACE: 0.06,
  MORALE_WAR: 0.015,
  MORALE_WAR_EXH: 0.0004,
  MORALE_WAR_REGEN: 0.01,
  EXHAUST_WAR: 0.03,
  EXHAUST_LOSS: 4,
  LOSE_REGION: 2,
  LOSE_KEY: 5,
  LOSE_CAPITAL: 12,
  GAIN_REGION: 0.5,
  GAIN_KEY: 2,
  GAIN_CAPITAL: 5,
  RELOCATE_MORALE: 10, // 設計になし: 首都を移して戦い続ける国の結束。中国とソ連の長い抵抗のため
  SURRENDER_ALL: 85,
  SURRENDER_MORALE_LOST: 10,
  SURRENDER_MORALE_EXH: 60,
  STALE_MAJOR: 540,
  STALE_MINOR: 300,
  WAR_LIMIT: 2555,
  TIRED: 70,
  TIRED_CHANCE: 0.25,
  OFFER_EXH: 55,
  OFFER_LOST: 15,
  OFFER_CHANCE: 0.2,
  OFFER_DAYS: 60,
  OFFER_ACCEPT_EXH: 45,
  OFFER_PLAYER_DAYS: 180,
  TRUCE_SETTLE: 1825,
  TRUCE_WHITE: 1095,
  TRUCE_FREE: 365,
  AGGRESSION_DEFEATED: 0.1, // 設計になし: 敗戦した国がすぐ同じ侵略を繰り返さないため
  REVIVE_ARMY: 5,
  REVIVE_MORALE: 60,
  PUPPET_ARMY: 0.3,
  PUPPET_NAVY: 0.5,
  PUPPET_AIR: 0.3,
  LENIENT_ARMY: 0.4,
  ANNEX_EXH: 5,
  ANNEX_WEST_REL: -15,
  LENIENT_REL: 40,
  LENIENT_MORALE: 5,
  SETTLED_MORALE: 40, // 設計になし: 降伏した国の士気の下限（0 のままだと次の戦争で即降伏する）
  SETTLED_EXH: 30, // 設計になし: 同じく疲弊の上限
  ALLY_ATTACK_JOIN: 0.7,
  DEFEND_MORALE: 5,
  // 備えの足りない開戦（設計になし: 1936 年の初手の宣戦だけで列強が倒れるのを防ぐ）。
  // 1936 年は全部、RAW_END までに 0 へ減る（AI がプレイヤーを攻めない期間と同じ）。緊張度が RAW_T 以上でも 0
  RAW_FROM: '1937-01-01',
  RAW_END: '1937-07-01',
  RAW_T: 30,
  RAW_SPAN: 10,
  RAW_DAYS: 550,
  /** 仕掛けた列強の攻撃と士気 */
  RAW_ATTACK: -40,
  RAW_MORALE: -10,
  /** 巻き込まれた列強の攻撃。攻め返しても、すぐには崩せない */
  RAW_COUNTER: -60,
  /** 両側の列強の守り */
  RAW_DEFENSE: 150,
  GUARANTEE_BASE: 25, // 初期値 35
  GUARANTEE_TENSION: 0.45,
  /** 攻め手と停戦・不可侵の期間中の保障国が動く割合 */
  GUARANTEE_TRUCE: 0.3,
  GUARANTEE_RED: -30, // 設計になし: 西側はソ連の侵攻には動きにくい（独とソの両方と同時に戦って崩れるのを防ぐ）

  // ── 傀儡（§7）──
  PUPPET_FREE_MORALE: 25,
  PUPPET_FREE_CHANCE: 0.05,

  // ── AI（§8.4）──
  AI_DAYS: 30,
  JOIN_TENSION: 55,
  JOIN_RATE: 0.08, // 初期値 0.2。大戦が毎回同じ顔ぶれ・同じ年にならないように
  JOIN_OFFSET: 50,
  JOIN_CAPITAL: 4,
  JOIN_EXH: 50,
  FACTION_REL: 20,
  FACTION_MAJOR: 0.025, // 初期値 0.03
  FACTION_MAJOR_T: 45,
  FACTION_MINOR: 0.06,
  FACTION_MINOR_T: 50,
  GUAR_T: 30,
  GUAR_CHANCE: 0.1, // 初期値 0.12
  GUAR_MAX: 3,
  GUAR_LOOKAHEAD: 240,
  GUAR_DAYS: 1460,
  AMB_ENEMY: 0.8, // 初期値 0.6
  AMB_EXH: 50,
  AMB_T0: 10,
  AMB_T1: 45,
  AMB_TMAX: 1.2,
  AMB_R0: 0.8,
  AMB_R1: 1.0,
  AMB_DEMAND_BASE: 45,
  AMB_REFUSED_REL: -50,
  GREED_AGG: 0.5,
  GREED_T: 65, // 初期値 40。緊張が高いときだけ、野心の表にない隣国へ手を出す
  GREED_W: 0.02, // 初期値 0.1。野心の表にない小国への宣戦の連発を防ぐ
  FOCUS_DAYS: 90,
  FOCUS_PCT: 8, // 初期値 15
  FOCUS_EXH: 60,
  POLICY_EVERY: 3,
  POLICY_IND: 1,
  POLICY_ARMY: 2, // 初期値 3
  POLICY_ARMY_WAR: 2, // 初期値 4。複利で増え、大きな軍ほど際限なく膨らむため
  POLICY_MORALE: 4,
  POLICY_LOW_MORALE: 45,
  POLICY_MINOR: 0.5,
  JITTER_W: 0.3,
  JITTER_D: 150,
  GRACE: '1937-06-30',
  GRACE_EASY: '1938-12-31',
  JOIN_ALLY: 1,
  GUAR_RED: 0.3, // 設計になし: 西側の保障は、まず枢軸の標的に向ける
  GUAR_USA: 0.2, // 設計になし: 米国が早くから欧州の小国を保障しないように
  AMB_SEA_FOE: 0.5, // 設計になし: 海でしか接していない敵は、次の開戦をためらう理由として半分に数える

  // ── 緊張度（§9）──
  TENSION_START: 12,
  /** これを超えると上がり方が半分になる（100 に張り付くのを防ぐ） */
  TENSION_SOFT: 60,
  TENSION_SOFT_MUL: 0.5,
  TENSION_EARLY: 0.01,
  TENSION_MID: 0.025,
  TENSION_LATE: 0.005,
  TENSION_CALM: -0.01,
  TENSION_CALM_LATE: -0.04,
  T_MAJOR_MINOR: 4, // 初期値 5
  T_MAJOR_MAJOR: 6, // 初期値 10
  T_MINOR: 2,
  T_DEMAND_OK: 5,
  T_DEMAND_NO: 2,
  T_ANNEX: 5,
  T_LENIENT: -4,
  T_MAJOR_FALL: -8,
  T_WAR_END: -3,

  CREDIT_KEEP: 200,
  /** 攻められたとみなす進み */
  THREAT: 20,
  REPORT_MINE: 6,
  REPORT_WORLD: 5,
  STAT_TOP: 10,
  ETH_ARMY: 28, // 初期値 30。山地を厚くしたうえでも、開戦からおよそ 4〜8 か月戦線が残るように
  FRIEND_REL: 30,
  RATIO_ALLY: 0.5,
  INTENSITY_DIV: 60,
  ARROW_SHARE: 0.15,
  NEWS_MINOR_KEEP: 200,
} as const;

export const DIFFICULTY: Record<DifficultyId, number> = { easy: 0.85, normal: 1, hard: 1.15, brutal: 1.3 };
