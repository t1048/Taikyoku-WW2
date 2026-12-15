/** 画面内の契約: D1 = 地図と図表（map.ts, mapFx.ts, charts.ts） / D2 = 画面の流れ（その他）。 */
import type { CountryId, FrontView, GameData, MapFx, RegionId, StatPoint, World } from '../types.ts';

/** 地図が見える範囲を狭める余白（CSS px）。カメラの寄せはこの内側の中央に合わせる */
export interface MapInsets { top: number; right: number; bottom: number; left: number }

export interface MapHover {
  region: RegionId | null;
  country: CountryId | null;
  /** 地図の要素の左上からの CSS px */
  x: number;
  y: number;
}

export interface MapViewOptions {
  host: HTMLElement;
  data: GameData;
  onHover(h: MapHover): void;
  /** ドラッグの後には呼ばない。海を押したら両方 null */
  onClick(h: MapHover): void;
  onContextMenu(): void;
}

export interface MapView {
  /** 色・国名・前線を最新にする。日が変わった時・閣議の操作の後に呼ぶ。変化がなければ塗り直さない */
  update(world: World, fronts: FrontView[]): void;
  /** 一度きりの演出を待ち行列に足す */
  playFx(fx: MapFx[]): void;
  /** リプレイ・タイトル用。地域の順に支配国を与える。前線・矢印・占領の斜線は出さない。滲みもなし */
  showControl(control: CountryId[]): void;
  /** 対象選び。null で解除。選べる国を明るく、ほかを沈める */
  setTargets(valid: CountryId[] | null, color: string): void;
  /** 強調の輪郭。null で解除 */
  highlight(c: CountryId | null): void;
  setPlayer(c: CountryId | null): void;
  setInsets(i: MapInsets): void;
  /** これらの国の本土が入る位置へ動かす。空配列なら世界全体 */
  focusCountries(ids: CountryId[], animate: boolean): void;
  focusRegion(id: RegionId, animate: boolean): void;
  zoomBy(factor: number): void;
  /** 拡大・移動の操作を受け付けるか（タイトルでは false） */
  setInteractive(on: boolean): void;
  /** speed は 1 / 2 / 4。4 では演出の時間を半分に */
  setPace(speed: number, reducedMotion: boolean): void;
  destroy(): void;
}
export type CreateMapView = (o: MapViewOptions) => MapView;

export interface BarRow { label: string; value: number; color: string; self: boolean }
export interface ChartsApi {
  /** 勢力比の横棒 */
  powerBars(rows: BarRow[]): HTMLElement;
  /** 勢力の推移。country ごとの線。線の端に国名。触れると日付と値 */
  powerLines(log: StatPoint[], data: GameData, countries: CountryId[], size: { width: number; height: number }): HTMLElement;
}
// 実装: map.ts は `export const createMapView: CreateMapView`、charts.ts は `export const charts: ChartsApi`
