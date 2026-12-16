/**
 * 大局 — 全モジュール共通の型契約。
 *
 * 持ち分: A = src/data, tools / B = src/sim / C = src/cards / D = src/ui, src/main.ts
 * 各モジュールはこのファイルだけを見て実装する。他モジュールを直接 import しない。
 * 組み立ては D の src/main.ts だけが行う:
 *   import { gameData }    from './data/index.ts';   // GameData
 *   import { createSim }   from './sim/index.ts';    // CreateSim
 *   import { createCards } from './cards/index.ts';  // CreateCards
 *   const sim = createSim(gameData); const cards = createCards(sim, gameData);
 *
 * 約束:
 * - World / Run は JSON 化できる値だけを持つ（Map, Set, undefined の配列要素, NaN, Infinity, 関数は禁止）。
 * - SimApi / CardsApi のうち「変更する」と書いた関数だけが引数を直接書き換える。ほかは読むだけ。
 * - World の項目を書き換えるのは B だけ、Run の項目を書き換えるのは C だけ。D は両方とも読むだけ。
 * - 割合は特記がなければ % の数値（20 = 20%）。
 */

// ───────────────────────── 識別子 ─────────────────────────

/** 操作可能な 8 か国（= 列強） */
export type PlayableId = 'JPN' | 'GER' | 'GBR' | 'SOV' | 'USA' | 'ITA' | 'FRA' | 'CHN';

/** 全 56 か国。並び順・初期値は docs/design/simulation.md の国の表が正本 */
export type CountryId =
  | PlayableId
  | 'POL' | 'CZE' | 'AUT' | 'HUN' | 'ROM' | 'YUG' | 'BUL' | 'GRE' | 'ALB' | 'TUR' | 'SPA'
  | 'POR' | 'BEL' | 'NED' | 'SWI' | 'DEN' | 'NOR' | 'SWE' | 'FIN' | 'BAL' | 'IRE'
  | 'MAN' | 'MON' | 'SIA' | 'IRN' | 'IRQ' | 'SAU' | 'AFG'
  | 'CAN' | 'AUS' | 'NZL' | 'SAF'
  | 'RAJ' | 'MAL' | 'DEI' | 'FIC' | 'PHI'
  | 'ETH' | 'LIB' | 'EGY'
  | 'MEX' | 'BRA' | 'ARG' | 'CHL' | 'PER' | 'COL' | 'VEN' | 'BOL' | 'PAR' | 'URU' | 'ECU' | 'CUB' | 'CAM';

/** 小文字英数と _ 。必須の id は docs/design/map.md */
export type RegionId = string;
export type CardId = string;
export type DoctrineId = string;
export type EventId = string;
export type FluctuationId = string;
export type GoalId = string;

/** 0 = 1936-01-01。日付への変換は文末の純関数を使う */
export type Day = number;

export type Bloc = 'west' | 'axis' | 'comintern' | 'neutral';
export type Terrain = 'plain' | 'forest' | 'hill' | 'mountain' | 'desert' | 'jungle' | 'arctic' | 'urban';
export type SeaZoneId = 'natl' | 'satl' | 'nsea' | 'baltic' | 'med' | 'ind' | 'scs' | 'wpac' | 'epac';
export type DifficultyId = 'easy' | 'normal' | 'hard' | 'brutal';

// ───────────────────────── A: 静的データ ─────────────────────────

export interface CountryDef {
  id: CountryId;
  /** 例: ドイツ */
  name: string;
  /** 見出し・狭い場所用。列強は 1 文字（例: 独）、小国は 1〜5 文字（略すと分かりにくい国は正式名。例: ブルガリア） */
  short: string;
  /** #rrggbb */
  color: string;
  bloc: Bloc;
  /** 操作可能な 8 か国 = true */
  major: boolean;
  capital: RegionId;
  /** 開始時の宗主国 */
  overlord: CountryId | null;
  army: number;
  navy: number;
  air: number;
  /** 0〜100 */
  morale: number;
  /** 兵の質の倍率。0.5〜1.3 */
  quality: number;
  /** 0〜100 */
  mobilization: number;
  /** AI の攻撃性 0〜1 */
  aggression: number;
  /** 首都陥落時に降伏する、本土の喪失率（%） */
  surrenderAt: number;
}

export interface RegionDef {
  id: RegionId;
  name: string;
  lon: number;
  lat: number;
  owner: CountryId;
  /** この地域を本土とみなす国。植民地は null */
  core: CountryId | null;
  industry: number;
  /** 百万人 */
  pop: number;
  terrain: Terrain;
  /** 重要地。喪失率の計算で重くなり、陥落が大きな見出しになる */
  key: boolean;
  /** 冬（12〜2 月、南半球は 6〜8 月）に補給が落ちる */
  cold: boolean;
}

export interface SeaLink {
  a: RegionId;
  b: RegionId;
  zone: SeaZoneId;
  /** 地図の左右の端をまたぐ（大西洋） */
  wraps: boolean;
}

/** 生成物。座標は地図単位（整数。x: 0〜width, y: 0〜height） */
export interface RegionShape {
  id: RegionId;
  /** 各リングは [x0,y0,x1,y1,…]。穴も含む。塗りは evenodd */
  rings: number[][];
  /** ラベル・矢印の基点（必ず陸の上） */
  label: [number, number];
  /** [minX, minY, maxX, maxY] */
  bbox: [number, number, number, number];
  /** 陸の隣接 */
  neighbors: RegionId[];
  /** 小島。ポリゴンに加えて円の印を描き、円でも当たり判定をする */
  tiny: boolean;
}

/** 地域の境界線。b が null なら海岸線 */
export interface BorderLine {
  a: RegionId;
  b: RegionId | null;
  /** [x0,y0,x1,y1,…] */
  line: number[];
}

export interface MapShapes {
  width: number;
  height: number;
  regions: RegionShape[];
  borders: BorderLine[];
}

export interface GameData {
  /** 並び順は固定。World の走査順と controlLog の添字に使う */
  countries: CountryDef[];
  regions: RegionDef[];
  seaLinks: SeaLink[];
  shapes: MapShapes;
}

// ───────────────────────── 効果（C が定義し、B か C が適用） ─────────────────────────

/** 期間つき・永続の倍率。計算での使われ方は simulation.md「倍率の一覧」 */
export type ModKey =
  | 'industry' | 'armyProd' | 'navyProd' | 'airProd' | 'manpower'
  | 'attack' | 'defense' | 'inflict' | 'supply' | 'depth'
  | 'navalPower' | 'landing'
  | 'moraleRegen' | 'exhaustion' | 'occupation' | 'diplomacy';

/** その場で変わる国の値 */
export type StatKey =
  | 'army' | 'navy' | 'air' | 'manpower'     // pct（最低 min）で増減
  | 'morale' | 'exhaustion' | 'mobilization' // add で増減（0〜100）
  | 'industry' | 'quality';                  // add で永続の +% を増減

export type Who = 'self' | 'target' | 'allies';

/** B（sim.applyEffects）が適用する効果 */
export type SimEffect =
  /** army/navy/air/manpower は pct と min（増減の絶対値の下限）、その他は add を使う */
  | { t: 'stat'; who: Who; stat: StatKey; pct?: number; min?: number; add?: number }
  | { t: 'mod'; who: Who; mod: ModKey; pct: number; days: number }
  /** 対象国を攻勢の重点にし、対象国への攻撃だけ +pct% */
  | { t: 'offensive'; pct: number; days: number }
  /** 対象国と交戦中でなければ宣戦する。交戦中なら何もしない */
  | { t: 'declareWar' }
  /** 対象国の側に立って参戦する */
  | { t: 'joinWar' }
  /** 以下、base は成功率の基礎値（%）。式は simulation.md「外交の成功率」 */
  | { t: 'whitePeace'; base: number }
  | { t: 'alliance'; base: number }
  | { t: 'demand'; base: number }
  | { t: 'coup'; base: number }
  | { t: 'pact'; pact: 'nonAggression' | 'guarantee'; days: number; base: number }
  | { t: 'relation'; add: number }
  | { t: 'tension'; add: number };

/** C が自分で適用する効果 */
export type RunEffect =
  | { t: 'draw'; n: number }
  /** 次の閣議の指導力 */
  | { t: 'leadershipNext'; add: number }
  | { t: 'gainCard'; card: CardId };

export type Effect = SimEffect | RunEffect;

/** 永続の特性（国の特性・国是） */
export type Passive =
  | { k: 'mod'; mod: ModKey; pct: number }
  | { k: 'leadership'; add: number }
  | { k: 'hand'; add: number };

/** カードが選べる国の条件。判定は B（sim.validTargets） */
export type TargetRule =
  | 'none'
  /** 交戦中の国 */
  | 'enemy'
  /** 宣戦できる国 */
  | 'attackable'
  /** enemy または attackable */
  | 'enemyOrAttackable'
  /** 交戦しておらず、同じ陣営でも自分の傀儡でもない国 */
  | 'neutral'
  /** 交戦していない他国すべて */
  | 'nonEnemy'
  /** 同じ陣営・自分の傀儡・関係 30 以上の国 */
  | 'friend'
  /** friend のうち、自国が敵対していない相手と戦争中の国 */
  | 'friendAtWar'
  /** 領土要求ができる国（attackable のうち列強以外） */
  | 'demandable'
  /** neutral のうち列強以外 */
  | 'minorNeutral';

export type CauseKind = 'card' | 'event' | 'doctrine' | 'trait' | 'fluctuation' | 'ai' | 'system';

/** 「なぜ起きたか」。倍率・見出し・報告に付いて回る */
export interface Cause {
  kind: CauseKind;
  id: string;
  /** 画面に出す名前。例: 電撃侵攻 */
  label: string;
  /** プレイヤーの 1 回の行動ごとの通し番号（C が採番）。AI などは null */
  playId: number | null;
}

// ───────────────────────── B: 世界の状態 ─────────────────────────

export interface Modifier {
  key: ModKey;
  pct: number;
  /** この日を過ぎたら消える。null = 永続 */
  until: Day | null;
  /** attack のとき、この国への攻撃だけに効く */
  vs: CountryId | null;
  cause: Cause;
}

export interface Focus {
  target: CountryId;
  until: Day;
  cause: Cause;
}

export type CountryStatus =
  | 'active'
  /** 亡命政府。併合されたが元の陣営がまだ戦っている。本土が解放されるとその場で復活する */
  | 'exile'
  /** 滅亡。併合した国の講和で復活することがある */
  | 'dead';

export interface CountryState {
  status: CountryStatus;
  bloc: Bloc;
  overlord: CountryId | null;
  /** 現在の首都。移転することがある */
  capital: RegionId;
  army: number;
  navy: number;
  air: number;
  /** 万人 */
  manpower: number;
  /** 0〜100。継戦意志を兼ねる */
  morale: number;
  /** 0〜100。戦争疲弊 */
  exhaustion: number;
  /** 0〜100 */
  mobilization: number;
  /** 永続の工業 +% */
  industryBonus: number;
  /** 永続の兵の質 +% */
  qualityBonus: number;
  aggression: number;
  focus: Focus | null;
  modifiers: Modifier[];
  /** 今の戦争群に入ってからの累計の損失（陸軍の単位） */
  losses: number;
}

export interface RegionState {
  /** 法律上の所有国 */
  owner: CountryId;
  /** 実際に支配している国。地図の色はこれ */
  controller: CountryId;
  /** 国ごとの、その国の陸軍のうちここにいる割合 0〜1 */
  forces: Partial<Record<CountryId, number>>;
  /** 現在の支配国が失うまでの進み 0〜100 */
  progress: number;
  /** 戦況の運。0.85〜1.15 */
  luck: number;
}

export interface Faction {
  id: string;
  /** 例: 連合国 */
  name: string;
  leader: CountryId;
  /** leader と、加盟国の傀儡を含む */
  members: CountryId[];
}

export interface War {
  id: number;
  /** 例: 日中戦争 */
  name: string;
  start: Day;
  /** 最後に支配地域が変わった日 */
  lastChange: Day;
  attackers: CountryId[];
  defenders: CountryId[];
  attackLeader: CountryId;
  defendLeader: CountryId;
}

export interface PastWar {
  id: number;
  name: string;
  start: Day;
  end: Day;
  /** 例: ポーランドの降伏 / 白紙和平 */
  outcome: string;
  /** 白紙和平は null */
  winner: CountryId | null;
}

export interface Pact {
  kind: 'nonAggression' | 'guarantee' | 'truce';
  /** guarantee では a が b を守る */
  a: CountryId;
  b: CountryId;
  until: Day;
}

export type SettlementChoice = 'annex' | 'puppet' | 'lenient';
export type PeaceAnswer = SettlementChoice | 'accept' | 'refuse';

/** プレイヤーの返事を待つ講和。残っている間、stepDay は日を進めない */
export type PeaceOffer =
  | {
      id: number;
      kind: 'settlement';
      loser: CountryId;
      /** 選べるもの（常に 3 つ）と、選んだ結果の平易な説明 */
      options: { choice: SettlementChoice; text: string }[];
      /** 「任せる」を押したときの選択 */
      recommended: SettlementChoice;
    }
  | {
      id: number;
      kind: 'white';
      from: CountryId;
      warId: number;
      text: string;
      recommended: 'accept' | 'refuse';
    };

export type NewsKind =
  | 'war' | 'join' | 'capture' | 'capital' | 'landing' | 'surrender' | 'peace'
  | 'alliance' | 'diplomacy' | 'politics' | 'economy' | 'player' | 'event' | 'goal';

export interface NewsItem {
  id: number;
  day: Day;
  kind: NewsKind;
  /** 3 = 号外（演出あり）、2 = 年表に残る、1 = 流れるだけ */
  importance: 1 | 2 | 3;
  headline: string;
  body: string;
  countries: CountryId[];
  region: RegionId | null;
  cause: Cause | null;
}

/** 一度きりの地図演出。状態には保存しない */
export type MapFx =
  | { fx: 'capture'; region: RegionId; from: CountryId; by: CountryId }
  | { fx: 'capitalFall'; region: RegionId; from: CountryId; by: CountryId }
  | { fx: 'landing'; from: RegionId; to: RegionId; by: CountryId }
  | { fx: 'war'; a: CountryId; b: CountryId }
  | { fx: 'peace'; countries: CountryId[] }
  | { fx: 'transfer'; regions: RegionId[]; to: CountryId };

/** プレイヤーの行動ごとの成果の集計。B が日々足す */
export interface Credit {
  cause: Cause;
  target: CountryId | null;
  start: Day;
  captured: RegionId[];
  /** その効果が作用して与えた敵の損失 */
  enemyLosses: number;
  /** 倍率によって余分に得た陸軍・海軍・航空の合計 */
  produced: number;
  /** この効果がある間に攻められた（progress が 20 以上になった）自国の支配地域。守り抜いた数は、今も自国側が支配しているものを数える */
  threatened: RegionId[];
  /** 期間つきの効果が最後に切れる日。なければ null */
  until: Day | null;
  /** 即時の結果。例:「同盟成立」「士気 62 → 70」 */
  notes: string[];
}

export interface WorldEnd {
  day: Day;
  reason: 'timeUp' | 'playerDefeated';
  /** 例: 独に降伏 */
  text: string;
}

export interface StatPoint {
  day: Day;
  /** 国力。列強と、国力上位の国だけ */
  power: Partial<Record<CountryId, number>>;
  tension: number;
}

export interface World {
  v: 1;
  seed: string;
  /** 乱数の内部状態（符号なし 32bit）。初期値は hashSeed(seed + '|world|' + player + '|' + difficulty) */
  rng: number;
  day: Day;
  player: CountryId;
  difficulty: DifficultyId;
  /** 0〜100 */
  tension: number;
  fluctuations: FluctuationId[];
  countries: Record<CountryId, CountryState>;
  regions: Record<RegionId, RegionState>;
  factions: Faction[];
  wars: War[];
  pastWars: PastWar[];
  pacts: Pact[];
  /** キーは 2 つの国 id を辞書順に並べた "AAA|BBB"。初期値からの差分だけ */
  relations: Record<string, number>;
  /** 海域ごとの国別海軍力。7 日ごとに更新 */
  fleets: Record<SeaZoneId, Partial<Record<CountryId, number>>>;
  pendingPeace: PeaceOffer[];
  /** importance 2 以上は全件、1 は新しい 200 件だけ */
  news: NewsItem[];
  credits: Credit[];
  nextId: number;
  /** 支配の変化 [day, regions の添字, countries の添字]。初期状態は GameData から分かる */
  controlLog: [number, number, number][];
  /** 1 か月ごと */
  statLog: StatPoint[];
  /**
   * 敗戦の記録（起きた順。同じ国が 2 度敗れたら 2 件）。
   * by = 受益国、side = 敗戦の日に敗戦国と敵対していた全員（by を含む）
   */
  defeated: { country: CountryId; day: Day; by: CountryId; side: CountryId[] }[];
  end: WorldEnd | null;
}

// ───────────────────────── B → D: 表示用の読み取り ─────────────────────────

export interface DayResult {
  news: NewsItem[];
  fx: MapFx[];
}

/** 今日の戦闘 1 本。D は矢印と前線の脈動に使う */
export interface FrontView {
  from: RegionId;
  to: RegionId;
  attacker: CountryId;
  defender: CountryId;
  sea: boolean;
  /** 0〜1。戦っている兵力の大きさ */
  intensity: number;
  /** 0〜1。to の陥落までの進み */
  progress: number;
  /** 攻め手が優勢（進みが増えている）。矢印はこれが true のときだけ描く */
  advancing: boolean;
  /** プレイヤーの重点（focus）による攻勢 */
  byPlayerFocus: boolean;
}

export interface CountryView {
  id: CountryId;
  name: string;
  status: CountryStatus;
  faction: Faction | null;
  overlord: CountryId | null;
  puppets: CountryId[];
  enemies: CountryId[];
  /** 実効工業 */
  industry: number;
  army: number;
  navy: number;
  air: number;
  manpower: number;
  morale: number;
  exhaustion: number;
  /** 国力と、その順位（1 始まり） */
  power: number;
  rank: number;
  /** プレイヤーとの関係 -100〜100 */
  relation: number;
  /** 本土の喪失率 % */
  homeLost: number;
  /** 例:「ソ連へ攻勢中」「平時」 */
  situation: string;
  activeModifiers: { label: string; text: string; until: Day | null }[];
}

export interface ReportLine {
  tone: 'good' | 'bad' | 'info';
  /** 例:「電撃侵攻 → ポーランドで 3 地域を奪取、敵の損失 12」 */
  text: string;
  cause: Cause | null;
  region: RegionId | null;
}

export interface QuarterReport {
  from: Day;
  to: Day;
  /** 自分の行動の結果。行動ごとに 1 行 */
  mine: ReportLine[];
  /** 世界の主な出来事。最大 5 行 */
  world: ReportLine[];
  /** 前回の閣議と今の、自国の値 */
  before: PlayerStats;
  after: PlayerStats;
}

export interface PlayerStats {
  industry: number;
  army: number;
  navy: number;
  air: number;
  morale: number;
  exhaustion: number;
}

export interface EffectOutcome {
  ok: boolean;
  /** 例:「ルーマニアが陣営に加わった」「要求は拒否された」 */
  text: string;
}

export interface EffectResult extends DayResult {
  outcomes: EffectOutcome[];
}

export interface TargetPreview {
  /** 成功率（%）。確率のない効果だけなら null */
  chance: number | null;
  /** 最大 3 行。例:「フランスが参戦する見込み（独立保障）」「戦力比 1.8 : 1」 */
  lines: string[];
  /** 注意。例:「接する前線がない。攻勢は届かない」「同盟国が攻められると自動で参戦する」 */
  warnings: string[];
}

export interface FluctuationDef {
  id: FluctuationId;
  name: string;
  text: string;
}

export interface EpilogueItem {
  title: string;
  text: string;
}

export interface NewWorldOptions {
  seed: string;
  player: PlayableId;
  difficulty: DifficultyId;
  passives: { country: CountryId; passives: Passive[]; cause: Cause }[];
}

export interface SimApi {
  fluctuationDefs: FluctuationDef[];
  /** AI の行動は含まない、1936-01-01 の世界 */
  createWorld(o: NewWorldOptions): World;
  /**
   * 変更する。1 日進める。end.reason が timeUp か、pendingPeace が残る間は何もせず空の結果を返す。
   * playerDefeated の後も動く（観戦）。敗戦で時計を止めるのは D
   */
  stepDay(w: World): DayResult;
  /** 変更する。効果を順に適用する。対象が無効になっていた効果は ok:false で飛ばす（例外を投げない） */
  applyEffects(w: World, by: CountryId, target: CountryId | null, effects: SimEffect[], cause: Cause): EffectResult;
  /** 変更する。永続の倍率を足す（k:'mod' だけを使い、他は無視） */
  addPassives(w: World, country: CountryId, passives: Passive[], cause: Cause): void;
  /** 変更する。不明な offerId は何もしない */
  resolvePeace(w: World, offerId: number, answer: PeaceAnswer): DayResult;
  /** 変更する。C が作る見出し（イベント・目標達成）を world.news に足す */
  pushNews(w: World, n: Omit<NewsItem, 'id' | 'day'>): NewsItem;

  validTargets(w: World, by: CountryId, rule: TargetRule): CountryId[];
  previewTarget(w: World, by: CountryId, target: CountryId, effects: SimEffect[]): TargetPreview;
  countryView(w: World, id: CountryId): CountryView;
  fronts(w: World): FrontView[];
  atWar(w: World, a: CountryId, b: CountryId): boolean;
  isAtWar(w: World, id: CountryId): boolean;
  /** 自国・傀儡・同じ陣営のどれかが支配しているか */
  heldBySide(w: World, region: RegionId, id: CountryId): boolean;
  /** 国力の高い順。dead と exile は除く */
  ranking(w: World): { id: CountryId; power: number }[];
  /** before は前回の報告の after（C が run.lastStats に保存）。null なら今の値を使う */
  quarterReport(w: World, from: Day, before: PlayerStats | null): QuarterReport;
  /** その日の終わりの支配国。添字は GameData.regions の順 */
  controlAt(w: World, day: Day): CountryId[];
  /** その後の世界。3〜6 項目 */
  epilogue(w: World): EpilogueItem[];
}
export type CreateSim = (data: GameData) => SimApi;

// ───────────────────────── C: カードと周回 ─────────────────────────

export type CardKind = 'attack' | 'defense' | 'diplomacy' | 'industry' | 'home' | 'intrigue' | 'special';
export type Rarity = 'basic' | 'common' | 'rare';

export interface CardDef {
  id: CardId;
  name: string;
  kind: CardKind;
  rarity: Rarity;
  cost: 1 | 2 | 3;
  target: TargetRule;
  effects: Effect[];
  upgraded: { cost: 1 | 2 | 3; effects: Effect[] };
  /** 使うとこの周回の山札から消える */
  exhaust: boolean;
  flavor: string;
}

export interface CardInst {
  /** 周回内で一意 */
  uid: number;
  id: CardId;
  upgraded: boolean;
}

/** 画面に出す文。効果の行は効果型から C が自動生成する */
export interface CardText {
  name: string;
  cost: number;
  kind: CardKind;
  rarity: Rarity;
  target: TargetRule;
  /** 例:「対象国への攻撃 +35%（90 日）」 */
  lines: string[];
  flavor: string;
  exhaust: boolean;
}

export interface DoctrineDef {
  id: DoctrineId;
  name: string;
  text: string;
  passives: Passive[];
}

/** イベント・目標の条件。複数はすべて満たす */
export type Cond =
  | { c: 'player'; in: CountryId[] }
  | { c: 'notPlayer'; in: CountryId[] }
  /** 'YYYY-MM'。from の月の 1 日から to の月の末日まで（両端を含む） */
  | { c: 'date'; from: string; to: string }
  | { c: 'tension'; min?: number; max?: number }
  | { c: 'playerAtWar'; is: boolean }
  | { c: 'countryAtWar'; id: CountryId; is: boolean }
  | { c: 'warBetween'; a: CountryId; b: CountryId; is: boolean }
  | { c: 'active'; id: CountryId }
  | { c: 'morale'; min?: number; max?: number }
  | { c: 'exhaustion'; min: number }
  /** プレイヤーと同じ陣営でも交戦中でもない */
  | { c: 'neutralToPlayer'; id: CountryId }
  /** その国に宗主がいるか。国が World に無いときは満たさない */
  | { c: 'hasOverlord'; id: CountryId; is: boolean };

export interface EventChoice {
  text: string;
  effects: Effect[];
  /** 選んだ後の 1 文 */
  result: string;
}

export interface EventDef {
  id: EventId;
  title: string;
  body: string;
  conds: Cond[];
  /** 条件を満たす閣議ごとの発生率（%） */
  chance: number;
  /** 効果の target に入る国 */
  target: CountryId | null;
  choices: EventChoice[];
  /** 「任せる」で選ぶ番号 */
  defaultChoice: number;
}

export type GoalCheck =
  /** regions のうち n 以上を自国・傀儡・陣営が支配 */
  | { g: 'hold'; regions: RegionId[]; n: number }
  /** date（'YYYY-MM-DD'）の当日に regions すべてを自国・傀儡・陣営が支配 */
  | { g: 'holdAt'; regions: RegionId[]; date: string }
  /** 自国が参戦していた戦争で敵の列強が n か国敗戦 */
  | { g: 'defeatMajors'; n: number }
  | { g: 'industry'; min: number }
  /** 自国を除く、陣営の国と傀儡の合計 */
  | { g: 'allies'; n: number }
  | { g: 'rankAt'; rank: number; date: string };

export interface GoalDef {
  id: GoalId;
  text: string;
  check: GoalCheck;
}

export interface NationSetup {
  id: PlayableId;
  /** 例: 海と大陸のはざまで */
  tagline: string;
  intro: string;
  /** 1〜3 */
  difficultyStars: 1 | 2 | 3;
  traits: { name: string; text: string; passives: Passive[] }[];
  /** 12 枚 */
  deck: CardId[];
  /** 3 つ */
  goals: GoalDef[];
}

export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  text: string;
  scoreMul: number;
}

/** 閣議の冒頭で 1 つずつ答えるもの。先頭から処理する */
export type Prompt =
  | { p: 'event'; event: EventId; target: CountryId | null }
  | { p: 'doctrine'; options: DoctrineId[]; reason: string }
  | { p: 'reform'; addOptions: CardId[] };

export type PromptAnswer =
  | { p: 'event'; choice: number }
  | { p: 'doctrine'; id: DoctrineId }
  | { p: 'reform'; act: 'add'; card: CardId }
  | { p: 'reform'; act: 'upgrade'; uid: number }
  | { p: 'reform'; act: 'remove'; uid: number }
  | { p: 'reform'; act: 'skip' }
  /** 任せる。どの Prompt にも使える */
  | { p: 'auto' };

export type CardRef = { from: 'hand'; uid: number } | { from: 'standing'; id: CardId };

export interface PlayRecord {
  playId: number;
  day: Day;
  card: CardId;
  upgraded: boolean;
  target: CountryId | null;
  outcomes: EffectOutcome[];
}

export interface Cabinet {
  day: Day;
  report: QuarterReport | null;
  /** 空になるまでカードは出せない */
  prompts: Prompt[];
  hand: CardInst[];
  leadership: number;
  leadershipMax: number;
  standingUsed: CardId[];
  plays: PlayRecord[];
}

export interface Run {
  v: 1;
  /** 初期値は hashSeed(seed + '|run|' + nation + '|' + difficulty) */
  rng: number;
  nation: PlayableId;
  /** playing = 通常 / observing = 敗戦後の観戦（閣議なし） */
  phase: 'playing' | 'observing';
  deck: CardInst[];
  draw: number[];
  discard: number[];
  doctrines: DoctrineId[];
  /** 次の閣議で出す国是の理由 */
  doctrineQueue: string[];
  seenEvents: EventId[];
  goalsDone: { id: GoalId; day: Day }[];
  victoryDay: Day | null;
  leadershipNext: number;
  lastCabinetDay: Day | null;
  /** 前回の閣議の時点の自国の値 */
  lastStats: PlayerStats | null;
  /** 直近の平和の連続四半期数 */
  peaceQuarters: number;
  /** 平和だった四半期の合計（得点用） */
  peaceTotal: number;
  cabinet: Cabinet | null;
  history: PlayRecord[];
  nextUid: number;
  nextPlayId: number;
  /** 結果を profile に加算済み */
  scored: boolean;
}

/** セーブの単位 */
export interface Session {
  world: World;
  run: Run;
}

export interface Profile {
  v: 1;
  points: number;
  runs: number;
  wins: number;
  best: Partial<Record<PlayableId, number>>;
}

export interface UnlockDef {
  points: number;
  text: string;
  cards: CardId[];
  doctrines: DoctrineId[];
  difficulty: DifficultyId | null;
}

export interface ActionResult extends DayResult {
  ok: boolean;
  /** ok:false の理由、または結果の要約 */
  message: string;
  outcomes: EffectOutcome[];
}

export interface Playability {
  ok: boolean;
  /** ok:false の理由。例:「指導力が足りない」「対象になる国がない」 */
  reason: string;
  /** target が none のとき空 */
  targets: CountryId[];
}

export type RunSignal =
  | { s: 'goal'; goal: GoalDef }
  /** 3 つの目標をすべて達成 */
  | { s: 'victory' }
  | { s: 'defeat'; text: string }
  | { s: 'timeUp' };

export interface ScoreLine {
  label: string;
  points: number;
}

export interface RunResult {
  outcome: 'victory' | 'survived' | 'defeat';
  lines: ScoreLine[];
  total: number;
  before: Profile;
  after: Profile;
  newUnlocks: UnlockDef[];
}

export interface CardsApi {
  nations: Record<PlayableId, NationSetup>;
  difficulties: DifficultyDef[];
  unlocks: UnlockDef[];
  standing: CardId[];
  doctrineDef(id: DoctrineId): DoctrineDef;
  eventDef(id: EventId): EventDef;
  cardText(id: CardId, upgraded: boolean): CardText;
  /** 効果を平易な日本語の行にする。イベントの選択肢にも使う */
  effectLines(effects: Effect[]): string[];

  /** 空文字の seed は呼び出し側（D）が作って渡す。sim.createWorld を呼ぶ */
  newSession(o: { seed: string; nation: PlayableId; difficulty: DifficultyId }): Session;

  /** 四半期の初日で、まだその日の閣議を開いていない（phase が playing のときだけ true） */
  cabinetDue(s: Session): boolean;
  /** 変更する。報告・イベント・手札を用意して run.cabinet を作る */
  beginCabinet(s: Session): DayResult;
  /** 変更する。prompts[0] に答える */
  answerPrompt(s: Session, a: PromptAnswer): ActionResult;
  canPlay(s: Session, ref: CardRef): Playability;
  previewPlay(s: Session, ref: CardRef, target: CountryId): TargetPreview;
  /** 変更する。失敗（ok:false）なら何も変わらない */
  playCard(s: Session, ref: CardRef, target: CountryId | null): ActionResult;
  /** 変更する。残った prompts は auto で処理し、手札を捨てて閣議を閉じる */
  endCabinet(s: Session): DayResult;

  /** 変更する。stepDay と resolvePeace の後に毎回呼ぶ。目標・国是・終了を調べる */
  onDay(s: Session, r: DayResult): RunSignal[];
  goalStatus(s: Session): { goal: GoalDef; done: boolean; text: string }[];
  /** 変更する。敗戦後に世界の続きを眺める */
  startObserving(s: Session): void;
  /** 変更する。点を計算し profile に加える。2 回目以降は加算しない */
  finish(s: Session): RunResult;

  loadProfile(): Profile;
  /** 書けなければ false（例外を投げない） */
  save(s: Session): boolean;
  /** 例外を投げない。セーブがなければ null / false、壊れているか版が違えば null / true */
  load(): { session: Session | null; broken: boolean };
  clearSave(): void;
}
export type CreateCards = (sim: SimApi, data: GameData) => CardsApi;

// ───────────────────────── 共通の純関数 ─────────────────────────

const DAY_MS = 86400000;
const EPOCH_MS = Date.UTC(1936, 0, 1);

/** 1948-12-31 */
export const LAST_DAY: Day = Math.round((Date.UTC(1948, 11, 31) - EPOCH_MS) / DAY_MS);

export function dayToDate(day: Day): { y: number; m: number; d: number } {
  const t = new Date(EPOCH_MS + day * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 'YYYY-MM-DD' → Day */
export function dateToDay(iso: string): Day {
  return Math.round((Date.parse(iso + 'T00:00:00Z') - EPOCH_MS) / DAY_MS);
}

export function isQuarterStart(day: Day): boolean {
  const { m, d } = dayToDate(day);
  return d === 1 && (m === 1 || m === 4 || m === 7 || m === 10);
}

/** 文字列の seed → 符号なし 32bit（FNV-1a） */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32。holder.rng を進めて [0,1) を返す。World と Run はそれぞれ自分の rng を使う */
export function nextRandom(holder: { rng: number }): number {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
