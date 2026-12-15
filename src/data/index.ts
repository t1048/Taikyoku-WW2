import type { GameData, MapShapes } from '../types.ts';
import { countries } from './countries.ts';
import { regions } from './regions.ts';
import { seaLinks } from './seaLinks.ts';
import mapJson from './generated/map.json';

// 静的データの入口。地図は tools/build-map.mjs（npm run map）で生成した src/data/generated/map.json。
export const gameData: GameData = {
  countries,
  regions,
  seaLinks,
  shapes: mapJson as unknown as MapShapes,
};
