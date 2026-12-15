import { startApp } from './ui/app.ts';
import { showBootError } from './ui/failure.ts';

// 組み立て。読み込みの失敗も画面に出せるよう、各モジュールは動的に読む。
const root = document.getElementById('app')!;

async function boot(): Promise<void> {
  const [{ gameData }, { createSim }, { createCards, warKind }, { createMapView }, { charts }] = await Promise.all([
    import('./data/index.ts'),
    import('./sim/index.ts'),
    import('./cards/index.ts'),
    import('./ui/map.ts'),
    import('./ui/charts.ts'),
  ]);
  const sim = createSim(gameData);
  startApp(root, { data: gameData, sim, cards: createCards(sim, gameData), createMapView, charts, warKind });
}

boot().catch((e: unknown) => showBootError(root, e));
