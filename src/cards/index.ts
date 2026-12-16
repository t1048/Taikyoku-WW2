/** C: カード・周回・イベント・目標・得点・セーブ。World は必ず sim 経由で変える */
import type {
  ActionResult, Cabinet, CardDef, CardId, CardInst, CardRef, CardsApi, Cause, Cond, CountryId, Day, DayResult,
  DifficultyId, DoctrineDef, DoctrineId, Effect, EffectOutcome, EventDef, GameData, GoalDef, Passive, PlayableId,
  Playability, PlayerStats, PlayRecord, Profile, Prompt, PromptAnswer, ReportLine, Run, RunResult, RunSignal,
  ScoreLine, Session, SimApi, SimEffect, TargetPreview, TargetRule, World,
} from '../types.ts';
import { LAST_DAY, dateToDay, dayToDate, hashSeed, isQuarterStart, nextRandom } from '../types.ts';
import { CARDS, DOCTRINES, STANDING } from './defs.ts';
import { EVENTS } from './events.ts';
import { DIFFICULTIES, NATIONS, UNLOCKS } from './nations.ts';
import { effectLines as effectLinesOf } from './text.ts';

const SAVE_KEY = 'taikyoku.save';
const BROKEN_KEY = 'taikyoku.save.broken';
const PROFILE_KEY = 'taikyoku.profile';
const BASE_HAND = 5;
const BASE_LEADERSHIP = 3;
/** これ未満の枚数のときは除去できない（除いた後に 7 枚以上残す） */
const MIN_DECK_TO_REMOVE = 8;
const MAX_DOCTRINES = 6;
const RARITY_WEIGHT = { basic: 3, common: 4, rare: 1 } as const;

/** Run に足す補助項目（JSON 化できる数だけ。型契約の外だが Run は C の持ち物なので追加してよい） */
/** 解放後に一度でも年次改革の候補に出た稀カード（周回をまたぐので Profile に置く） */
type ProfileX = Profile & { offered?: CardId[] };
/** これ以上持ちこたえて敗れたら、歴史点は最低 DEFEAT_FLOOR */
const HOLD_OUT_DAYS = dateToDay('1939-01-01');
const DEFEAT_FLOOR = 30;
/** 敗戦の時に数える「果たした指示」の上限 */
const MAX_ORDER_POINTS = 20;
type RunX = Run & { peaceDay?: number; defSeen?: number; endDay?: number };

const NO_TARGET_REASON: Record<TargetRule, string> = {
  none: '',
  enemy: '戦争中の国がない',
  attackable: '宣戦できる国がない',
  enemyOrAttackable: '戦争中の国も、宣戦できる国もない',
  neutral: '交渉できる中立の国がない',
  nonEnemy: '対象になる国がない',
  friend: '友好的な国（同盟国・傀儡・関係の良い国）がない',
  friendAtWar: '戦争中の友好国がない',
  demandable: '領土を要求できる小国がない',
  minorNeutral: '政変を仕掛けられる中立の小国がない',
};

const isSim = (e: Effect): e is SimEffect => e.t !== 'draw' && e.t !== 'leadershipNext' && e.t !== 'gainCard';

function emptyDay(): DayResult { return { news: [], fx: [] }; }
function failResult(message: string): ActionResult { return { ok: false, message, news: [], fx: [], outcomes: [] }; }

interface StoreLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
function store(): StoreLike | null {
  try {
    const s = (globalThis as unknown as { localStorage?: StoreLike }).localStorage;
    return s ?? null;
  } catch { return null; }
}

/** その札を使うと始まる戦争の種類。main.ts が画面へ渡す（宣戦の確認用） */
export function warKind(id: CardId): 'declareWar' | 'joinWar' | null {
  const effects = [...CARDS, ...STANDING].find((c) => c.id === id)?.effects ?? [];
  return effects.some((e) => e.t === 'declareWar') ? 'declareWar' : effects.some((e) => e.t === 'joinWar') ? 'joinWar' : null;
}

export function createCards(sim: SimApi, data: GameData): CardsApi {
  const cardMap = new Map<CardId, CardDef>();
  for (const c of [...CARDS, ...STANDING]) cardMap.set(c.id, c);
  const doctrineMap = new Map<DoctrineId, DoctrineDef>(DOCTRINES.map((d) => [d.id, d]));
  const eventMap = new Map(EVENTS.map((e) => [e.id, e]));
  const majors = new Set<CountryId>(data.countries.filter((c) => c.major).map((c) => c.id));
  const countryName = (id: CountryId): string => data.countries.find((c) => c.id === id)?.name ?? id;
  const standing = STANDING.map((c) => c.id);
  const lockedCards = new Set<CardId>(UNLOCKS.flatMap((u) => u.cards));
  const lockedDoctrines = new Set<DoctrineId>(UNLOCKS.flatMap((u) => u.doctrines));

  const cardName = (id: string): string => cardMap.get(id)?.name ?? id;
  const def = (id: CardId): CardDef => {
    const d = cardMap.get(id);
    if (!d) throw new Error(`unknown card ${id}`);
    return d;
  };
  const effectsOf = (inst: { id: CardId; upgraded: boolean }): Effect[] => {
    const d = def(inst.id);
    return inst.upgraded ? d.upgraded.effects : d.effects;
  };
  const costOf = (inst: { id: CardId; upgraded: boolean }): number => {
    const d = def(inst.id);
    return inst.upgraded ? d.upgraded.cost : d.cost;
  };
  const effectLines = (effects: Effect[]): string[] => effectLinesOf(effects, cardName);

  // ───────── 乱数・山札（乱数は Run.rng だけ） ─────────
  function shuffle<T>(a: T[], run: Run): T[] {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(run) * (i + 1));
      const t = r[i]; r[i] = r[j]; r[j] = t;
    }
    return r;
  }

  function drawCards(run: Run, n: number): CardInst[] {
    const out: CardInst[] = [];
    const byUid = new Map(run.deck.map((c) => [c.uid, c]));
    while (out.length < n) {
      if (run.draw.length === 0) {
        if (run.discard.length === 0) break;
        run.draw = shuffle(run.discard, run);
        run.discard = [];
      }
      const uid = run.draw.shift() as number;
      const c = byUid.get(uid);
      if (c) out.push({ ...c });
    }
    return out;
  }

  function passivesOf(run: Run): Passive[] {
    const ps: Passive[] = NATIONS[run.nation].traits.flatMap((t) => t.passives);
    for (const id of run.doctrines) { const d = doctrineMap.get(id); if (d) ps.push(...d.passives); }
    return ps;
  }
  function sumPassive(run: Run, k: 'leadership' | 'hand'): number {
    let n = 0;
    for (const p of passivesOf(run)) if (p.k === k) n += p.add;
    return n;
  }

  // ───────── 解放・プロフィール ─────────
  function loadProfile(): ProfileX {
    const fresh: ProfileX = { v: 1, points: 0, runs: 0, wins: 0, best: {} };
    try {
      const raw = store()?.getItem(PROFILE_KEY);
      if (!raw) return fresh;
      const p = JSON.parse(raw) as Partial<ProfileX> | null;
      if (!p || p.v !== 1 || typeof p.points !== 'number' || !Number.isFinite(p.points)) return fresh;
      return {
        v: 1, points: Math.max(0, p.points),
        runs: typeof p.runs === 'number' ? p.runs : 0,
        wins: typeof p.wins === 'number' ? p.wins : 0,
        best: p.best && typeof p.best === 'object' ? p.best : {},
        offered: Array.isArray(p.offered) ? p.offered.filter((x) => cardMap.has(x)) : [],
      };
    } catch { return fresh; }
  }
  function saveProfile(p: Profile): void {
    try { store()?.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* 保存できなくても続ける */ }
  }
  function unlockedSets(points: number): { cards: Set<CardId>; doctrines: Set<DoctrineId> } {
    const cards = new Set<CardId>(CARDS.filter((c) => !lockedCards.has(c.id)).map((c) => c.id));
    const doctrines = new Set<DoctrineId>(DOCTRINES.filter((d) => !lockedDoctrines.has(d.id)).map((d) => d.id));
    for (const u of UNLOCKS) if (points >= u.points) { u.cards.forEach((c) => cards.add(c)); u.doctrines.forEach((d) => doctrines.add(d)); }
    return { cards, doctrines };
  }

  // ───────── 状態の読み取り ─────────
  function statsOf(w: World): PlayerStats {
    const v = sim.countryView(w, w.player);
    return { industry: v.industry, army: v.army, navy: v.navy, air: v.air, morale: v.morale, exhaustion: v.exhaustion };
  }

  function condOk(w: World, c: Cond): boolean {
    const d = dayToDate(w.day);
    const ym = d.y * 12 + d.m;
    const parse = (s: string): number => { const [y, m] = s.split('-').map(Number); return y * 12 + m; };
    switch (c.c) {
      case 'player': return c.in.includes(w.player);
      case 'notPlayer': return !c.in.includes(w.player);
      case 'date': return ym >= parse(c.from) && ym <= parse(c.to);
      case 'tension': return (c.min === undefined || w.tension >= c.min) && (c.max === undefined || w.tension <= c.max);
      case 'playerAtWar': return sim.isAtWar(w, w.player) === c.is;
      case 'countryAtWar': return sim.isAtWar(w, c.id) === c.is;
      case 'warBetween': return sim.atWar(w, c.a, c.b) === c.is;
      case 'active': return w.countries[c.id]?.status === 'active';
      case 'morale': {
        const m = sim.countryView(w, w.player).morale;
        return (c.min === undefined || m >= c.min) && (c.max === undefined || m <= c.max);
      }
      case 'exhaustion': return sim.countryView(w, w.player).exhaustion >= c.min;
      case 'neutralToPlayer': {
        if (w.countries[c.id]?.status !== 'active') return false;
        if (sim.atWar(w, w.player, c.id)) return false;
        const v = sim.countryView(w, w.player);
        if (v.faction?.members.includes(c.id)) return false;
        if (v.puppets.includes(c.id)) return false;
        return true;
      }
      case 'hasOverlord': {
        const st = w.countries[c.id];
        if (!st) return false;
        return (st.overlord !== null) === c.is;
      }
    }
  }

  /** 関係の差分キー。sim の pairKey と同じ並び */
  function pairDelta(w: World, a: CountryId, b: CountryId): number {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    return w.relations[key] ?? 0;
  }
  /** 援助の +35 は 30 日に 1 ずつ減る。1939 年前半に 5 以上残っていれば、送った跡がある */
  const SPAIN_AID_LEFT = 5;
  function franceYielded(w: World): boolean {
    const fra = w.countries.FRA;
    if (!fra) return false;
    if (fra.status !== 'active') return true;
    return condOk(w, { c: 'hasOverlord', id: 'FRA', is: true });
  }
  function annexed(w: World, id: CountryId): boolean {
    const st = w.countries[id];
    return !!st && st.status !== 'active';
  }
  /** 既存の Cond だけでは表せない出し分け。国が無いときは出さない */
  function eventGate(w: World, id: string): boolean {
    switch (id) {
      case 'ev_spain_end': return pairDelta(w, w.player, 'SPA') >= SPAIN_AID_LEFT;
      case 'ev_indochina':
      case 'ev_dunkirk': return franceYielded(w);
      case 'ev_ethiopia': return annexed(w, 'ETH');
      case 'ev_arsenal': return sim.isAtWar(w, w.player) || w.tension >= 50;
      default: return true;
    }
  }

  function mkCause(kind: Cause['kind'], id: string, label: string, playId: number | null): Cause {
    return { kind, id, label, playId };
  }

  // ───────── セッション ─────────
  function newSession(o: { seed: string; nation: PlayableId; difficulty: DifficultyId }): Session {
    const passives = (Object.keys(NATIONS) as PlayableId[]).flatMap((id) =>
      NATIONS[id].traits.map((t, i) => ({
        country: id as CountryId, passives: t.passives,
        cause: mkCause('trait', `trait_${id}_${i}`, t.name, null),
      })));
    const world = sim.createWorld({ seed: o.seed, player: o.nation, difficulty: o.difficulty, passives });
    const run: RunX = {
      v: 1, rng: hashSeed(`${o.seed}|run|${o.nation}|${o.difficulty}`), nation: o.nation, phase: 'playing',
      deck: [], draw: [], discard: [], doctrines: [], doctrineQueue: [], seenEvents: [], goalsDone: [], victoryDay: null,
      leadershipNext: 0, lastCabinetDay: null, lastStats: null, peaceQuarters: 0, peaceTotal: 0, cabinet: null,
      history: [], nextUid: 1, nextPlayId: 1, scored: false,
    };
    for (const id of NATIONS[o.nation].deck) run.deck.push({ uid: run.nextUid++, id, upgraded: false });
    run.draw = shuffle(run.deck.map((c) => c.uid), run);
    return { world, run };
  }

  function cabinetDue(s: Session): boolean {
    const { world: w, run } = s;
    return run.phase === 'playing' && w.end === null && isQuarterStart(w.day) && run.lastCabinetDay !== w.day;
  }

  // ───────── 閣議の開始 ─────────
  function pickEvent(s: Session): Prompt | null {
    const { world: w, run } = s;
    for (const e of EVENTS) {
      if (run.seenEvents.includes(e.id)) continue;
      if (!e.conds.every((c) => condOk(w, c))) continue;
      if (!eventGate(w, e.id)) continue;
      if (e.target && w.countries[e.target]?.status !== 'active') continue;
      // 停戦中などで宣戦できない相手との「開戦」は出さない
      if (e.target && e.choices.some((c) => c.effects.some((x) => x.t === 'declareWar'))
        && !sim.validTargets(w, w.player, 'attackable').includes(e.target)) continue;
      if (nextRandom(run) * 100 < e.chance) {
        run.seenEvents.push(e.id);
        return { p: 'event', event: e.id, target: e.target };
      }
    }
    return null;
  }

  function pickDoctrinePrompt(s: Session): Prompt | null {
    const { run } = s;
    if (run.doctrineQueue.length === 0) return null;
    const reason = run.doctrineQueue.shift() as string;
    if (run.doctrines.length >= MAX_DOCTRINES) { run.doctrineQueue = []; return null; }
    const { doctrines } = unlockedSets(loadProfile().points);
    const pool = DOCTRINES.filter((d) => doctrines.has(d.id) && !run.doctrines.includes(d.id)).map((d) => d.id);
    const options = shuffle(pool, run).slice(0, 3);
    return options.length ? { p: 'doctrine', options, reason } : null;
  }

  function pickReform(s: Session): Prompt {
    const { run } = s;
    const profile = loadProfile();
    const { cards } = unlockedSets(profile.points);
    // 解放してからまだ候補に出ていない稀カードを 1 枚、最後の枠に必ず入れる
    const offered = profile.offered ?? [];
    const fresh = UNLOCKS.flatMap((u) => u.cards).find((id) => cards.has(id) && cardMap.get(id)?.rarity === 'rare' && !offered.includes(id));
    let pool = CARDS.filter((c) => cards.has(c.id) && c.id !== fresh);
    const options: CardId[] = [];
    while (options.length < (fresh ? 2 : 3) && pool.length) {
      const total = pool.reduce((a, c) => a + RARITY_WEIGHT[c.rarity], 0);
      let r = nextRandom(run) * total;
      let pick = pool[pool.length - 1];
      for (const c of pool) { r -= RARITY_WEIGHT[c.rarity]; if (r < 0) { pick = c; break; } }
      options.push(pick.id);
      pool = pool.filter((c) => c.id !== pick.id);
    }
    if (fresh) options.push(fresh);
    const shown = options.filter((id) => lockedCards.has(id) && cardMap.get(id)?.rarity === 'rare' && !offered.includes(id));
    if (shown.length) {
      const next: ProfileX = { ...profile, offered: [...offered, ...shown] };
      saveProfile(next);
    }
    return { p: 'reform', addOptions: options };
  }

  function beginCabinet(s: Session): DayResult {
    const { world: w } = s;
    const run = s.run as RunX;
    if (run.phase !== 'playing' || run.cabinet) return emptyDay();
    const prevDay = run.lastCabinetDay;
    let report: Cabinet['report'] = null;
    if (prevDay !== null) {
      const base = sim.quarterReport(w, prevDay, run.lastStats);
      // 世界に効果のないカード（内閣改造など）の成果は C が 1 行足す
      const extra: ReportLine[] = [];
      for (const rec of run.history) {
        if (rec.day !== prevDay) continue;
        const d = cardMap.get(rec.card);
        if (!d || effectsOf({ id: rec.card, upgraded: rec.upgraded }).some(isSim)) continue;
        extra.push({
          tone: 'info', text: `${d.name} → ${rec.outcomes.map((o) => o.text).join('、')}`,
          cause: mkCause('card', rec.card, d.name, rec.playId), region: null,
        });
      }
      report = { ...base, mine: [...base.mine, ...extra] };
      run.lastStats = report.after;
    } else {
      run.lastStats = statsOf(w);
    }

    const prompts: Prompt[] = [];
    if (prevDay !== null) {
      const ev = pickEvent(s); if (ev) prompts.push(ev);
      const dc = pickDoctrinePrompt(s); if (dc) prompts.push(dc);
      const d = dayToDate(w.day);
      if (d.y >= 1937 && d.m === 1) prompts.push(pickReform(s));
    }

    const hand = drawCards(run, BASE_HAND + sumPassive(run, 'hand'));
    const leadership = BASE_LEADERSHIP + sumPassive(run, 'leadership') + run.leadershipNext + (w.difficulty === 'easy' ? 1 : 0);
    run.leadershipNext = 0;
    run.lastCabinetDay = w.day;
    run.cabinet = { day: w.day, report, prompts, hand, leadership, leadershipMax: leadership, standingUsed: [], plays: [] };
    return emptyDay();
  }

  // ───────── プロンプトへの答え ─────────
  function applyRunEffects(run: Run, effects: Effect[], hand: CardInst[]): string[] {
    const texts: string[] = [];
    for (const e of effects) {
      if (e.t === 'draw') {
        const got = drawCards(run, e.n);
        hand.push(...got);
        texts.push(got.length ? `${got.length} 枚引いた` : '引けるカードがなかった');
      } else if (e.t === 'leadershipNext') {
        run.leadershipNext += e.add;
        texts.push(`次の閣議の指導力 ${e.add < 0 ? '−' : '+'}${Math.abs(e.add)}`);
      } else if (e.t === 'gainCard') {
        if (cardMap.has(e.card)) {
          const inst: CardInst = { uid: run.nextUid++, id: e.card, upgraded: false };
          run.deck.push(inst); run.discard.push(inst.uid);
          texts.push(`「${cardName(e.card)}」が山札に加わった`);
        }
      }
    }
    return texts;
  }

  function answerPrompt(s: Session, a: PromptAnswer): ActionResult {
    const { world: w } = s;
    const run = s.run as RunX;
    const cab = run.cabinet;
    if (!cab || cab.prompts.length === 0) return failResult('答える項目がない');
    const p = cab.prompts[0];
    let ans: PromptAnswer = a;
    if (a.p === 'auto') {
      if (p.p === 'event') ans = { p: 'event', choice: eventMap.get(p.event)?.defaultChoice ?? 0 };
      else if (p.p === 'doctrine') ans = { p: 'doctrine', id: p.options[0] };
      else ans = p.addOptions.length ? { p: 'reform', act: 'add', card: p.addOptions[0] } : { p: 'reform', act: 'skip' };
    }
    if (ans.p !== p.p) return failResult('いま答える項目と違う');

    if (p.p === 'event' && ans.p === 'event') {
      const ev = eventMap.get(p.event);
      const ch = ev?.choices[ans.choice];
      if (!ev || !ch) return failResult('その選択肢はない');
      const playId = run.nextPlayId++;
      const cause = mkCause('event', ev.id, ev.title, playId);
      let res: DayResult & { outcomes: EffectOutcome[] } = { news: [], fx: [], outcomes: [] };
      const simE = ch.effects.filter(isSim);
      if (simE.length) res = sim.applyEffects(w, w.player, p.target, simE, cause);
      // 効果の対象は 1 国だけなので、フランスとの関係はここで足す（成果の二重計上はしない）
      if (ev.id === 'ev_ethiopia' && ans.choice === 0 && w.countries.FRA?.status === 'active' && !sim.atWar(w, w.player, 'FRA')) {
        sim.applyEffects(w, w.player, 'FRA', [{ t: 'relation', add: -20 }], { ...cause, playId: null });
      }
      applyRunEffects(run, ch.effects.filter((e) => !isSim(e)), cab.hand);
      const item = sim.pushNews(w, {
        kind: 'event', importance: 2, headline: ev.title, body: ch.result,
        countries: p.target ? [w.player, p.target] : [w.player], region: null, cause,
      });
      cab.prompts.shift();
      return { ok: true, message: ch.result, news: [...res.news, item], fx: res.fx, outcomes: res.outcomes };
    }

    if (p.p === 'doctrine' && ans.p === 'doctrine') {
      const d = doctrineMap.get(ans.id);
      if (!d || !p.options.includes(d.id)) return failResult('その国是は選べない');
      run.doctrines.push(d.id);
      sim.addPassives(w, w.player, d.passives, mkCause('doctrine', d.id, d.name, null));
      const item = sim.pushNews(w, {
        kind: 'politics', importance: 2, headline: `国是「${d.name}」を採用`, body: `${d.text}。`,
        countries: [w.player], region: null, cause: mkCause('doctrine', d.id, d.name, null),
      });
      cab.prompts.shift();
      return { ok: true, message: `国是「${d.name}」を採用した（${d.text}）`, news: [item], fx: [], outcomes: [] };
    }

    if (p.p === 'reform' && ans.p === 'reform') {
      let msg = '';
      if (ans.act === 'add') {
        if (!p.addOptions.includes(ans.card) || !cardMap.has(ans.card)) return failResult('そのカードは選べない');
        const inst: CardInst = { uid: run.nextUid++, id: ans.card, upgraded: false };
        run.deck.push(inst); run.discard.push(inst.uid);
        msg = `「${cardName(ans.card)}」を山札に加えた`;
      } else if (ans.act === 'upgrade') {
        const uid = ans.uid;
        const inst = run.deck.find((c) => c.uid === uid);
        if (!inst || inst.upgraded) return failResult('強化できないカード');
        inst.upgraded = true;
        for (const h of cab.hand) if (h.uid === uid) h.upgraded = true;
        msg = `「${cardName(inst.id)}」を強化した`;
      } else if (ans.act === 'remove') {
        const uid = ans.uid;
        const inst = run.deck.find((c) => c.uid === uid);
        if (!inst) return failResult('そのカードはない');
        if (run.deck.length < MIN_DECK_TO_REMOVE) return failResult('山札が少なすぎて、これ以上は除けない');
        run.deck = run.deck.filter((c) => c.uid !== uid);
        run.draw = run.draw.filter((u) => u !== uid);
        run.discard = run.discard.filter((u) => u !== uid);
        cab.hand = cab.hand.filter((c) => c.uid !== uid);
        msg = `「${cardName(inst.id)}」を山札から除いた`;
      } else {
        msg = '今回は何も変えなかった';
      }
      cab.prompts.shift();
      return { ok: true, message: msg, news: [], fx: [], outcomes: [] };
    }
    return failResult('答えを受け付けられない');
  }

  // ───────── カードを出す ─────────
  type Located = { d: CardDef; inst: { id: CardId; upgraded: boolean } };
  function locate(cab: Cabinet, ref: CardRef): Located | null {
    if (ref.from === 'hand') {
      const h = cab.hand.find((c) => c.uid === ref.uid);
      return h ? { d: def(h.id), inst: h } : null;
    }
    if (!standing.includes(ref.id)) return null;
    return { d: def(ref.id), inst: { id: ref.id, upgraded: false } };
  }

  function canPlay(s: Session, ref: CardRef): Playability {
    const { world: w, run } = s;
    const no = (reason: string): Playability => ({ ok: false, reason, targets: [] });
    const cab = run.cabinet;
    if (!cab) return no('閣議が開かれていない');
    if (cab.prompts.length) return no('先に決めることがある');
    const loc = locate(cab, ref);
    if (!loc) return no(ref.from === 'hand' ? 'そのカードは手札にない' : 'そのカードは使えない');
    if (ref.from === 'standing' && cab.standingUsed.includes(ref.id)) return no('常備カードは閣議ごとに 1 回だけ');
    if (cab.leadership < costOf(loc.inst)) return no('指導力が足りない');
    const rule = loc.d.target;
    if (rule === 'none') return { ok: true, reason: '', targets: [] };
    const targets = sim.validTargets(w, w.player, rule);
    if (!targets.length) return no(NO_TARGET_REASON[rule] || '対象になる国がない');
    return { ok: true, reason: '', targets };
  }

  function previewPlay(s: Session, ref: CardRef, target: CountryId): TargetPreview {
    const cab = s.run.cabinet;
    const loc = cab ? locate(cab, ref) : null;
    if (!loc) return { chance: null, lines: [], warnings: [] };
    const simE = effectsOf(loc.inst).filter(isSim);
    if (!simE.length) return { chance: null, lines: [], warnings: [] };
    return sim.previewTarget(s.world, s.world.player, target, simE);
  }

  function playCard(s: Session, ref: CardRef, target: CountryId | null): ActionResult {
    const { world: w } = s;
    const run = s.run as RunX;
    const ok = canPlay(s, ref);
    if (!ok.ok) return failResult(ok.reason);
    const cab = run.cabinet as Cabinet;
    const loc = locate(cab, ref) as Located;
    let tgt: CountryId | null = null;
    if (loc.d.target !== 'none') {
      if (!target || !ok.targets.includes(target)) return failResult('その国は対象にできない');
      tgt = target;
    }
    cab.leadership -= costOf(loc.inst);
    const playId = run.nextPlayId++;
    const cause = mkCause('card', loc.d.id, loc.d.name, playId);
    const effects = effectsOf(loc.inst);
    const simE = effects.filter(isSim);
    let res: DayResult & { outcomes: EffectOutcome[] } = { news: [], fx: [], outcomes: [] };
    if (simE.length) res = sim.applyEffects(w, w.player, tgt, simE, cause);
    const runTexts = applyRunEffects(run, effects.filter((e) => !isSim(e)), cab.hand);
    const outcomes = res.outcomes.slice();
    if (runTexts.length) outcomes.push({ ok: true, text: runTexts.join('、') });

    if (ref.from === 'hand') {
      const uid = ref.uid;
      cab.hand = cab.hand.filter((c) => c.uid !== uid);
      if (loc.d.exhaust) {
        run.deck = run.deck.filter((c) => c.uid !== uid);
        run.draw = run.draw.filter((u) => u !== uid);
        run.discard = run.discard.filter((u) => u !== uid);
      } else run.discard.push(uid);
    } else cab.standingUsed.push(ref.id);

    const rec: PlayRecord = { playId, day: w.day, card: loc.d.id, upgraded: loc.inst.upgraded, target: tgt, outcomes };
    cab.plays.push(rec);
    run.history.push(rec);
    const message = outcomes.map((o) => o.text).join('。') || `${loc.d.name}を実行した`;
    return { ok: true, message, news: res.news, fx: res.fx, outcomes };
  }

  function endCabinet(s: Session): DayResult {
    const run = s.run;
    if (!run.cabinet) return emptyDay();
    const out = emptyDay();
    let guard = 20;
    while (run.cabinet && run.cabinet.prompts.length && guard-- > 0) {
      const r = answerPrompt(s, { p: 'auto' });
      out.news.push(...r.news); out.fx.push(...r.fx);
      if (!r.ok) run.cabinet.prompts.shift();
    }
    const cur = run.cabinet as Cabinet;
    const held = new Set(run.deck.map((c) => c.uid));
    for (const h of cur.hand) if (held.has(h.uid)) run.discard.push(h.uid);
    run.cabinet = null;
    return out;
  }

  // ───────── 目標 ─────────
  function countHeld(w: World, regions: string[]): number {
    let n = 0;
    for (const r of regions) if (sim.heldBySide(w, r, w.player)) n++;
    return n;
  }
  function majorsDefeated(w: World): number {
    const set = new Set<CountryId>();
    for (const d of w.defeated) if (majors.has(d.country) && d.country !== w.player && d.side.includes(w.player)) set.add(d.country);
    return set.size;
  }
  function alliesCount(w: World): number {
    const v = sim.countryView(w, w.player);
    const set = new Set<CountryId>(v.puppets);
    for (const m of v.faction?.members ?? []) set.add(m);
    set.delete(w.player);
    return set.size;
  }

  /** passed = 今日の時点で条件を満たす。expired = もう期限が過ぎた。progress = 画面に出す途中経過 */
  function evalGoal(w: World, g: GoalDef): { passed: boolean; expired: boolean; progress: string } {
    const ck = g.check;
    switch (ck.g) {
      case 'hold': {
        const n = countHeld(w, ck.regions);
        return { passed: n >= ck.n, expired: false, progress: `いま ${n} / ${ck.n}` };
      }
      case 'holdAt': {
        const day = dateToDay(ck.date);
        const n = countHeld(w, ck.regions);
        return { passed: w.day === day && n === ck.regions.length, expired: w.day > day, progress: `いま ${n} / ${ck.regions.length} か所を保持` };
      }
      case 'defeatMajors': {
        const n = majorsDefeated(w);
        return { passed: n >= ck.n, expired: false, progress: `いま ${n} / ${ck.n}` };
      }
      case 'industry': {
        const n = Math.round(sim.countryView(w, w.player).industry);
        return { passed: n >= ck.min, expired: false, progress: `いま ${n} / ${ck.min}` };
      }
      case 'allies': {
        const n = alliesCount(w);
        return { passed: n >= ck.n, expired: false, progress: `いま ${n} / ${ck.n} か国` };
      }
      case 'rankAt': {
        const day = dateToDay(ck.date);
        const rank = sim.countryView(w, w.player).rank;
        return { passed: w.day === day && rank <= ck.rank, expired: w.day > day, progress: `いま ${rank} 位` };
      }
    }
  }

  function addDoctrineReason(s: Session, reason: string): void {
    const run = s.run;
    if (run.doctrines.length >= MAX_DOCTRINES) return;
    if (run.doctrineQueue.includes(reason)) return;
    run.doctrineQueue.push(reason);
  }

  function dateText(day: Day): string {
    const d = dayToDate(day);
    return `${d.y} 年 ${d.m} 月`;
  }

  function onDay(s: Session, _r: DayResult): RunSignal[] {
    const { world: w } = s;
    const run = s.run as RunX;
    const signals: RunSignal[] = [];
    if (run.phase === 'observing') {
      if (w.end?.reason === 'timeUp') signals.push({ s: 'timeUp' });
      return signals;
    }
    const nation = NATIONS[run.nation];
    // 目標
    for (const g of nation.goals) {
      if (run.goalsDone.some((d) => d.id === g.id)) continue;
      if (!evalGoal(w, g).passed) continue;
      run.goalsDone.push({ id: g.id, day: w.day });
      const name = g.text.includes('：') ? g.text.split('：')[0] : g.text;
      sim.pushNews(w, {
        kind: 'goal', importance: 3, headline: `目標を達成：${name}`, body: `「${g.text}」を達成した。`,
        countries: [w.player], region: null, cause: mkCause('system', g.id, '目標', null),
      });
      addDoctrineReason(s, `目標「${name}」を達成した`);
      signals.push({ s: 'goal', goal: g });
    }
    if (run.victoryDay === null && nation.goals.every((g) => run.goalsDone.some((d) => d.id === g.id))) {
      run.victoryDay = w.day;
      signals.push({ s: 'victory' });
    }
    // 国是の理由: 新しい敗戦（defSeen より後ろだけを見る）
    const seen = run.defSeen ?? 0;
    let ownKills = w.defeated.slice(0, seen).filter((d) => d.by === w.player).length;
    for (let i = seen; i < w.defeated.length; i++) {
      const d = w.defeated[i];
      if (d.by === w.player && d.country !== w.player) {
        ownKills++;
        if (ownKills === 1) addDoctrineReason(s, `初めて ${countryName(d.country)} を降伏させた`);
      }
      if (majors.has(d.country) && d.country !== w.player && d.side.includes(w.player)) {
        addDoctrineReason(s, `${countryName(d.country)} の敗戦（${dateText(d.day)}）に立ち会った`);
      }
    }
    run.defSeen = w.defeated.length;
    // 平和の四半期（開始日は数えない。同じ日に 2 度数えない）
    if (isQuarterStart(w.day) && w.day > 0 && run.peaceDay !== w.day) {
      run.peaceDay = w.day;
      if (!sim.isAtWar(w, w.player)) {
        run.peaceQuarters++; run.peaceTotal++;
        if (run.peaceQuarters >= 6) { addDoctrineReason(s, '平和が 6 四半期続いた'); run.peaceQuarters = 0; }
      } else run.peaceQuarters = 0;
    }
    if (w.end?.reason === 'playerDefeated') signals.push({ s: 'defeat', text: w.end.text });
    else if (w.end?.reason === 'timeUp') signals.push({ s: 'timeUp' });
    return signals;
  }

  function goalStatus(s: Session): { goal: GoalDef; done: boolean; text: string }[] {
    const { world: w, run } = s;
    return NATIONS[run.nation].goals.map((g) => {
      const d = run.goalsDone.find((x) => x.id === g.id);
      if (d) return { goal: g, done: true, text: `達成（${dateText(d.day)}）` };
      const e = evalGoal(w, g);
      return { goal: g, done: false, text: e.expired ? '期限切れ（未達成）' : e.progress };
    });
  }

  function startObserving(s: Session): void {
    const run = s.run as RunX;
    run.endDay = s.world.end?.reason === 'playerDefeated' ? s.world.end.day : s.world.day;
    run.phase = 'observing';
    run.cabinet = null;
  }

  // ───────── 得点 ─────────
  function computeLines(s: Session): { lines: ScoreLine[]; raw: number; floor: number; outcome: RunResult['outcome'] } {
    const { world: w } = s;
    const run = s.run as RunX;
    const defeated = run.phase === 'observing' || w.end?.reason === 'playerDefeated';
    const endDay = Math.min(LAST_DAY, defeated ? (run.endDay ?? w.end?.day ?? w.day) : w.day);
    const years = Math.max(0, Math.min(13, Math.floor((endDay + 1) / 365.25)));
    const lines: ScoreLine[] = [{ label: `生き延びた年数（${years} 年）`, points: years * 5 }];
    if (run.goalsDone.length) lines.push({ label: `達成した目標（${run.goalsDone.length} 個）`, points: run.goalsDone.length * 40 });
    if (run.victoryDay !== null) lines.push({ label: '勝利（目標 3 つ達成）', points: 60 });
    if (!defeated) {
      const idx = sim.ranking(w).findIndex((r) => r.id === w.player);
      const pts = idx === 0 ? 40 : idx === 1 ? 25 : idx === 2 ? 15 : 0;
      if (pts) lines.push({ label: `国力の順位（${idx + 1} 位）`, points: pts });
    }
    const km = majorsDefeated(w);
    if (km) lines.push({ label: `敗戦させた列強（${km} か国）`, points: km * 15 });
    if (run.peaceTotal) lines.push({ label: `平和だった四半期（${run.peaceTotal}）`, points: run.peaceTotal });
    if (defeated) {
      // 敗れても、持ちこたえた時間と指示は残る
      const quarters = Math.floor((endDay + 1) / 91.3);
      const orders = Math.min(MAX_ORDER_POINTS, run.history.filter((p) => p.outcomes.some((o) => o.ok)).length);
      if (quarters) lines.push({ label: `持ちこたえた四半期（${quarters}）`, points: quarters });
      if (orders) lines.push({ label: '果たした指示（1 回 1 点、20 点まで）', points: orders });
      lines.push({ label: '敗戦', points: -20 });
    }
    const raw = lines.reduce((a, l) => a + l.points, 0);
    const outcome = run.victoryDay !== null ? 'victory' : defeated ? 'defeat' : 'survived';
    return { lines, raw, floor: defeated && endDay >= HOLD_OUT_DAYS ? DEFEAT_FLOOR : 0, outcome };
  }

  function finish(s: Session): RunResult {
    const run = s.run;
    const { lines, raw, floor, outcome } = computeLines(s);
    const diff = DIFFICULTIES.find((d) => d.id === s.world.difficulty) ?? DIFFICULTIES[1];
    const scaled = Math.round(raw * diff.scoreMul);
    const total = Math.max(floor, scaled);
    if (scaled !== raw) lines.push({ label: `難易度「${diff.name}」の倍率 ×${diff.scoreMul}`, points: scaled - raw });
    if (total !== scaled) lines.push({ label: floor ? `3 年以上持ちこたえた（最低 ${floor} 点）` : '0 点を下回らない', points: total - scaled });
    const before = loadProfile();
    if (run.scored) return { outcome, lines, total, before, after: before, newUnlocks: [] };
    const after: ProfileX = {
      ...before, v: 1, points: before.points + total, runs: before.runs + 1, wins: before.wins + (outcome === 'victory' ? 1 : 0),
      best: { ...before.best, [run.nation]: Math.max(before.best[run.nation] ?? 0, total) },
    };
    saveProfile(after);
    run.scored = true;
    const newUnlocks = UNLOCKS.filter((u) => u.points > before.points && u.points <= after.points);
    return { outcome, lines, total, before, after, newUnlocks };
  }

  // ───────── セーブ（例外を投げない） ─────────
  function save(s: Session): boolean {
    try {
      const st = store();
      if (!st) return false;
      st.setItem(SAVE_KEY, JSON.stringify(s));
      return true;
    } catch { return false; }
  }

  function validSession(x: unknown): x is Session {
    const o = x as Session | null;
    if (!o || typeof o !== 'object' || !o.world || !o.run) return false;
    if (o.world.v !== 1 || o.run.v !== 1) return false;
    if (typeof o.world.day !== 'number' || !o.world.countries || !o.world.regions) return false;
    if (Object.keys(o.world.countries).length !== 56) return false;
    if (Object.keys(o.world.regions).length !== data.regions.length) return false;
    if (!Array.isArray(o.run.deck) || !Array.isArray(o.run.draw) || !Array.isArray(o.run.discard)) return false;
    if (!NATIONS[o.run.nation]) return false;
    return true;
  }

  function load(): { session: Session | null; broken: boolean } {
    const st = store();
    let raw: string | null = null;
    try { raw = st ? st.getItem(SAVE_KEY) : null; } catch { return { session: null, broken: false }; }
    if (raw === null) return { session: null, broken: false };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (validSession(parsed)) return { session: parsed, broken: false };
    } catch { /* 下で壊れたものとして扱う */ }
    try { st?.setItem(BROKEN_KEY, raw); st?.removeItem(SAVE_KEY); } catch { /* 移せなくても続ける */ }
    return { session: null, broken: true };
  }

  function clearSave(): void {
    try { store()?.removeItem(SAVE_KEY); } catch { /* 何もしない */ }
  }

  return {
    nations: NATIONS,
    difficulties: DIFFICULTIES,
    unlocks: UNLOCKS,
    standing,
    doctrineDef: (id) => doctrineMap.get(id) as DoctrineDef,
    eventDef: (id): EventDef => eventMap.get(id) as EventDef,
    cardText(id, upgraded) {
      const d = def(id);
      const up = upgraded && !standing.includes(id);
      return {
        name: d.name, cost: up ? d.upgraded.cost : d.cost, kind: d.kind, rarity: d.rarity, target: d.target,
        lines: effectLines(up ? d.upgraded.effects : d.effects), flavor: d.flavor, exhaust: d.exhaust,
      };
    },
    effectLines,
    newSession, cabinetDue, beginCabinet, answerPrompt, canPlay, previewPlay, playCard, endCabinet,
    onDay, goalStatus, startObserving, finish, loadProfile, save, load, clearSave,
  };
}

export default createCards;
