export interface Settings {
  /** 0〜1 */
  volume: number;
  mute: boolean;
  reduceMotion: boolean;
  speed: 1 | 2 | 4;
  tutorialSeen: boolean;
}

const KEY = 'taikyoku.settings';

/** 壊れている項目は既定値に戻す */
export function loadSettings(): Settings {
  const s: Settings = {
    volume: 0.6,
    mute: false,
    reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    speed: 1,
    tutorialSeen: false,
  };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      const o = raw as Record<string, unknown>;
      if (typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) s.volume = o.volume;
      if (typeof o.mute === 'boolean') s.mute = o.mute;
      if (typeof o.reduceMotion === 'boolean') s.reduceMotion = o.reduceMotion;
      if (o.speed === 1 || o.speed === 2 || o.speed === 4) s.speed = o.speed;
      if (typeof o.tutorialSeen === 'boolean') s.tutorialSeen = o.tutorialSeen;
    }
  } catch { /* 既定値のまま */ }
  return s;
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 保存できなくても遊べる */ }
}
