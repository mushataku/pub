// 画面を止めずに勝率を計算する。受け取るのは { id, problems }、返すのは { id, answers, isDone }（answers は equity.js の solve の答え）か、計算が途中で失敗したときの { id, isFailed }
import { solve } from './equity.js';

const REST_MS = 30; // これだけ計算したら、入力が変わっていないかを見る
let latest = null;

async function run(id, problems) {
  const runs = problems.map((p) => solve(p));
  const answers = problems.map(() => undefined);
  const live = new Set(runs.keys());
  let rested = performance.now();
  while (live.size) {
    let isNew = false;
    for (const i of [...live]) {
      const { value, done } = runs[i].next();
      if (done) live.delete(i);
      else if (value !== undefined) { answers[i] = value; isNew = true; }
    }
    if (performance.now() - rested > REST_MS) {
      await new Promise((resolve) => setTimeout(resolve));
      if (latest !== id) return;
      rested = performance.now();
    }
    if ((isNew || !live.size) && answers.every((x) => x !== undefined)) self.postMessage({ id, answers, isDone: !live.size });
  }
}

// async の中の失敗は、画面側の onerror に届かない
self.onmessage = ({ data: { id, problems } }) => {
  latest = id;
  run(id, problems).catch((error) => {
    console.error(error);
    self.postMessage({ id, isFailed: true });
  });
};
