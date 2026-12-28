// 相手のレンジの推定と、GTO の基準との比べ（画面・保存・時刻には触らない）
import { DEPTHS, isDuel, positionName, sceneOf, tableSizeOf } from './core.js';

// 相手3人がランダムな手のときに勝つ割合の高い順。作り直しは tools/hand-order.js
export const HAND_ORDER = `
AA KK QQ JJ TT AKs 99 AQs AKo AJs KQs 88 ATs AQo KJs QJs KTs AJo KQo QTs
A9s 77 ATo JTs KJo A8s K9s QJo KTo A7s Q9s A5s 66 A6s J9s QTo A9o A4s K8s T9s
JTo A3s K7s A8o Q8s K9o A2s J8s K6s T8s 55 A7o 98s Q9o K5s A5o J9o Q7s T9o K4s
A6o J7s K8o A4o Q6s T7s K3s 97s 87s Q5s A3o K2s 44 K7o Q8o J8o Q4s A2o T8o J6s
K6o 76s 98o Q3s T6s 86s 96s J5s K5o Q2s J4s 33 Q7o 65s K4o 75s J3s J7o T5s T7o
85s Q6o 95s 87o 97o K3o T4s J2s 54s Q5o 64s T3s K2o 22 74s Q4o 84s 76o T2s J6o
94s 86o T6o 96o 53s 93s Q3o J5o 63s 43s 92s Q2o 73s 65o J4o 83s 75o 52s 85o J3o
82s T5o 95o 42s 54o 62s T4o J2o 72s 64o 32s T3o 74o 84o 94o T2o 53o 93o 63o 43o
92o 73o 83o 52o 82o 42o 62o 72o 32o`.trim().split(/\s+/);

const COMBOS = 1326;
const combos = (hand) => (hand.length === 2 ? 6 : hand[2] === 's' ? 4 : 12);

// ゆるさ（参加）と攻め（参加したうちのレイズの割合）は、土台からのロジットのずれで表す。
// offset は、相手が先に入った場面だけに足すずれ。根拠は README「推定」
export const PRIOR = {
  enter: { mean: 0.5, sd: 0.7, offsetSd: 0.5 },
  share: { mean: -1.2, sd: 0.9, offsetSd: 0.6 },
};
export const MIN_SCENES = 10; // これより少ない場面からは、ずれを言わない
export const FIRST_LOOK = 30; // これより少ないハンド数の推定は、ほとんど仮の平均なので、先の見込みを言わない
export const MAX_WAIT = 300; // これより先のハンド数の見込みは言わない
const MIN_GAP = 0.03; // これより小さいずれは、対策を変えるほどでない
// 基準どおりの人に、4つの数字の多い・少ないのどれかを言ってしまう見込みを、合わせて5%以下にする
const CHANCE = 0.05 / 8;
const SAMPLES = 1000;

const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const logit = (p) => Math.log(p / (1 - p));
const clamp = (p, lo, hi) => Math.min(hi, Math.max(lo, p));

export const baselineTable = (baseline, n) => baseline.tables[tableSizeOf(n)] ?? null;

function cellOf(table, scene) {
  if (!table) return null;
  const name = (behind) => positionName(tableSizeOf(scene.n), behind);
  if (scene.kind === 'first') return table.rfi[name(scene.behind)];
  const answers = scene.kind === 'limped' ? table.vsLimp : scene.isJam ? table.vsJam : table.vsOpen;
  return answers?.[name(scene.behind)]?.[name(scene.opener)];
}

// その場面の基準。無ければ null。low・high は「少なすぎる」「多すぎる」と言うときに比べる値で、null は基準が弱くて言えない所。
// 深さのある場面（トーナメント）の baseline は、深さごとに BASELINE と同じ形が並んだ物
export function gtoOf(baseline, scene) {
  const cell = cellOf(baselineTable(scene.depth ? baseline[scene.depth] : baseline, scene.n), scene);
  if (!cell) return null;
  const { raise, call, hands } = cell;
  const gto = { enter: raise + call, raise, call };
  return { ...gto, hands, ...(scene.depth ? edgesAtDepth(baseline, scene, cell) : edgesOf(gto, scene, cell)) };
}

// 2人の卓の表は、言ってよい幅を自分で持つ。
// BB 以外のコールは基準が低すぎ、BB の参加は卓のオープンの大きさとレーキで下がる（tools/baseline/README.md「外れた所」「前提を変えると」）
function edgesOf(gto, scene, cell) {
  if (cell.high) return { low: cell.low, high: cell.high };
  const { raise } = gto;
  const isBb = scene.behind === 0;
  return {
    low: isBb ? { enter: cell.low?.enter ?? null, raise, call: cell.low?.call ?? null } : gto,
    high: scene.kind === 'face' && !isBb ? { enter: null, raise, call: null } : gto,
  };
}

// ブラインドが上がったのに深さを替え忘れても成り立つように、1つ浅い帯の幅も合わせて外へ広げる。
// 浅い帯に場面が無いか言えない側なら、確かめようがないので言わない
function edgesAtDepth(baseline, scene, cell) {
  const shallower = DEPTHS[DEPTHS.indexOf(scene.depth) - 1];
  const cells = shallower ? [cell, cellOf(baselineTable(baseline[shallower], scene.n), scene)] : [cell];
  const edge = (side, outermost) => Object.fromEntries(['enter', 'raise', 'call'].map((of) => {
    const all = cells.map((c) => c?.[side][of] ?? null);
    return [of, all.includes(null) ? null : outermost(...all)];
  }));
  return { low: edge('low', Math.min), high: edge('high', Math.max) };
}

// リンプされた BB はもう参加しているので、選ぶのはレイズかチェックだけ。参加（enter）とレイズを同じ物として扱う
const isLimped = (scene) => scene.kind === 'limped';
const isAnswer = (scene) => scene.kind !== 'first';

// 基準が無い場面の仮の土台: 後ろの誰も自分より上の手を持たない確率が五分になる広さ。レイズにはその半分で応じる
// 100BB の話なので、深さのある場面には使わず null を返す
const assumedOpen = (behind) => 1 - 0.5 ** (1 / behind);
const WIDEST = 0.95; // 参加の土台の上限。100% のままだと、1回降りただけで計算できなくなる
function baseOf(baseline, scene) {
  const gto = gtoOf(baseline, scene);
  if (!gto && scene.depth) return null;
  const enter = gto ? gto.enter : scene.kind === 'first' ? assumedOpen(scene.behind) : assumedOpen(scene.opener) / 2;
  const share = gto ? gto.raise / (isLimped(scene) ? 1 : gto.enter || 1) : scene.kind === 'first' ? 0.9 : 0.5;
  return { enter: logit(clamp(enter, 0.01, WIDEST)), share: logit(clamp(share, 0.05, 0.9)) };
}

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// obs: [{ base, face, k, n }]。事後分布を格子で数え、そこから決まった種で引く（同じ記録なら毎回同じ答え）
function posterior(obs, prior, seed) {
  const loglik = (list, shift) => {
    let sum = 0;
    for (const { base, k, n } of list) {
      const e = base + shift;
      sum += k * e - n * (e > 0 ? e + Math.log1p(Math.exp(-e)) : Math.log1p(Math.exp(e)));
    }
    return sum;
  };
  const used = obs.filter((o) => o.n);
  const face = used.filter((o) => o.face);
  const first = used.filter((o) => !o.face);
  const line = ([lo, hi], n) => Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
  const grid = (xs, os) => xs.flatMap((x) => {
    const own = loglik(first, x) - ((x - prior.mean) / prior.sd) ** 2 / 2;
    return os.map((o) => ({ x, o, l: own + loglik(face, x + o) - (o / prior.offsetSd) ** 2 / 2 }));
  });
  // 粗く全体を見てから、濃い所だけを細かく測る。範囲を決め打ちにすると、極端な人の幅が端で切れて狭く見える
  const wideX = line([prior.mean - 10 * prior.sd, prior.mean + 10 * prior.sd], 61);
  const wideO = line([-6 * prior.offsetSd, 6 * prior.offsetSd], 25);
  const rough = grid(wideX, wideO);
  const peak = rough.reduce((m, c) => Math.max(m, c.l), -Infinity);
  const dense = rough.filter((c) => c.l > peak - 9);
  const span = (key, list) => {
    const step = list[1] - list[0];
    const v = dense.map((c) => c[key]);
    return [Math.min(...v) - step, Math.max(...v) + step];
  };
  const xs = line(span('x', wideX), 41);
  const os = line(span('o', wideO), 21);
  const stepX = xs[1] - xs[0];
  const stepO = os[1] - os[0];
  const logs = grid(xs, os);
  const max = logs.reduce((m, c) => Math.max(m, c.l), -Infinity);
  let total = 0;
  for (const c of logs) total += c.w = Math.exp(c.l - max);
  const rand = rng(seed);
  const out = [];
  let at = 0;
  let sum = logs[0].w;
  for (let i = 0; i < SAMPLES; i++) {
    const u = ((i + rand()) / SAMPLES) * total;
    while (sum < u && at < logs.length - 1) sum += logs[++at].w;
    out.push({ x: logs[at].x + (rand() - 0.5) * stepX, o: logs[at].o + (rand() - 0.5) * stepO });
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// 同じ種類（キャッシュかトーナメント）の記録だけを渡す。seen は推定に使えるハンド数、other はリンプなどで比べられない数、
// icm は入賞の直前・決勝卓で外した数（seen に入れない）
export function scenesOf(hands, id) {
  const map = new Map();
  let seen = 0;
  let other = 0;
  let icm = 0;
  for (const h of hands) {
    const s = sceneOf(h, id);
    if (!s) continue;
    if (h.setup.isIcm) {
      icm++;
      continue;
    }
    seen++;
    if (s.kind === 'other') {
      other++;
      continue;
    }
    const { act, ...scene } = s;
    const key = JSON.stringify(scene);
    if (!map.has(key)) map.set(key, { ...scene, fold: 0, call: 0, raise: 0 });
    map.get(key)[act]++;
  }
  return { scenes: [...map.values()], seen, other, icm };
}

// その人の記録がいちばん多い { game, size, depth }。size は読む表の人数。同じ数なら新しいほう、記録が無ければ null
export function mostPlayed(hands, id) {
  const top = (list) => {
    const count = new Map();
    for (const x of [...list].reverse()) count.set(x, (count.get(x) ?? 0) + 1);
    return [...count].reduce((best, x) => (best && best[1] >= x[1] ? best : x), null)?.[0];
  };
  const met = hands.map((h) => ({ game: h.setup.game, scene: sceneOf(h, id) })).filter((x) => x.scene);
  const game = top(met.map((x) => x.game));
  const usual = (of) => top(met.filter((x) => x.game === game).map((x) => of(x.scene)));
  return game ? { game, size: usual((s) => tableSizeOf(s.n)), depth: usual((s) => s.depth) } : null;
}

// 参加の多い・少ないのどちらも言えない基準（SB が最初に入る場面など）からのずれは、ほかの席の推定まで引っぱるので、混ぜない
function isSound(baseline, scene) {
  if (!scene.depth) return true;
  const { low, high } = cellOf(baselineTable(baseline[scene.depth], scene.n), scene);
  return low.enter !== null || high.enter !== null;
}

// 攻めの推定を分ける組。2人の卓の BTN のリンプとレイズは、同じくらいよい打ち方の間で動き、リンプにレイズするかは
// 3ベットするかと別の癖なので、互いの手がかりにしない（混ぜると外れる証拠は tests/short-handed.test.js）
const SPLITS = ['ring', 'first', 'face', 'limped'];
const splitOf = (scene) => (isDuel(scene.n) ? scene.kind : 'ring');

export function fit(record, baseline) {
  const parts = record.scenes.map((s) => ({ ...s, base: baseOf(baseline, s), face: isAnswer(s) })).filter((s) => s.base && isSound(baseline, s));
  const enter = parts.filter((s) => !isLimped(s)).map((s) => ({ base: s.base.enter, face: s.face, k: s.call + s.raise, n: s.call + s.raise + s.fold }));
  const share = (split) => parts.filter((s) => !s.isJam && splitOf(s) === split).map((s) => ({ base: s.base.share, face: s.face, k: s.raise, n: s.call + s.raise }));
  return { ...record, baseline, enter: posterior(enter, PRIOR.enter, 1), share: Object.fromEntries(SPLITS.map((split) => [split, posterior(share(split), PRIOR.share, 2)])) };
}

// 引いた1組ずつの { enter, raise, call }。レイズは参加の一部として作るので、参加を超えない。土台の無い場面は null
function draws(model, scene) {
  const base = baseOf(model.baseline, scene);
  if (!base) return null;
  const face = isAnswer(scene) ? 1 : 0;
  const share = model.share[splitOf(scene)];
  return model.enter.map((e, i) => {
    const s = share[i];
    if (isLimped(scene)) {
      const raise = sigmoid(base.share + s.x + s.o);
      return { enter: raise, raise, call: 0 };
    }
    const enter = sigmoid(base.enter + e.x + face * e.o);
    const raise = scene.isJam ? 0 : enter * sigmoid(base.share + s.x + face * s.o);
    return { enter, raise, call: enter - raise };
  });
}

// 画面に出す幅は 80%。その両側に残す割合
export const TAIL = 0.1;

function band(values) {
  const v = Float64Array.from(values).sort();
  const q = (p) => v[Math.floor(p * (v.length - 1))];
  return { mid: q(0.5), lo: q(TAIL), hi: q(1 - TAIL) };
}

// 土台の無い場面は null
export function sceneRate(model, scene) {
  const d = draws(model, scene);
  if (!d) return null;
  return { enter: band(d.map((x) => x.enter)), raise: band(d.map((x) => x.raise)), gto: gtoOf(model.baseline, scene) };
}

export const entersInGto = (gto, hand) => (gto.hands[hand]?.[0] ?? 0) + (gto.hands[hand]?.[1] ?? 0) >= 0.5;

// 手ごとの { hand, kind: raise|call|maybe|'', diff: wide|tight|same|'' }。並びは、GTO で入る手が先、残りは強さの順
export function chart(rate) {
  const { gto } = rate;
  const order = gto
    ? [...HAND_ORDER.filter((h) => entersInGto(gto, h)), ...HAND_ORDER.filter((h) => !entersInGto(gto, h))]
    : HAND_ORDER;
  let sum = 0;
  return order.map((hand) => {
    const at = (sum + combos(hand) / 2) / COMBOS;
    sum += combos(hand);
    const kind = at <= rate.raise.mid ? 'raise' : at <= rate.enter.mid ? 'call' : at <= rate.enter.hi ? 'maybe' : '';
    if (!gto) return { hand, kind, diff: '' };
    if (entersInGto(gto, hand)) return { hand, kind, diff: at > rate.enter.hi && at <= (gto.low.enter ?? 0) ? 'tight' : 'same' };
    const isBeyond = gto.high.enter !== null && (gto.high.enter === gto.enter || at > gto.high.enter);
    return { hand, kind, diff: isBeyond && at <= rate.enter.lo ? 'wide' : '' };
  });
}

// 見えた手が、その場面で「あり得る」より外か。
// 2人の卓には GTO が全部の手で入る場面がある。推定が土台の上限を超えうる人の、GTO で入る手は、上限で切ったせいで外に見えるだけなので、外と言わない
export function isOutside(model, scene, hand) {
  const rate = sceneRate(model, scene);
  if (!rate || (isDuel(scene.n) && rate.gto && entersInGto(rate.gto, hand) && rate.enter.hi >= WIDEST)) return false;
  return chart(rate).find((c) => c.hand === hand).kind === '';
}

// of: 場面ごとの3つの量（enter・raise・call）のどれを見るか。オールインされた後に3ベットは無い
const METRICS = {
  enter: { isIn: (s) => !isLimped(s), of: 'enter' },
  open: { isIn: (s) => s.kind === 'first', of: 'raise' },
  threeBet: { isIn: (s) => s.kind === 'face' && !s.isJam, of: 'raise' },
  coldCall: { isIn: (s) => s.kind === 'face', of: 'call' },
  iso: { isIn: isLimped, of: 'raise' },
};

function everyScene(n, depth) {
  const out = [];
  for (let behind = n - 1; behind >= 0; behind--) {
    if (behind) out.push({ kind: 'first', n, behind });
    for (let opener = n - 1; opener > behind; opener--) out.push({ kind: 'face', n, behind, opener });
  }
  if (isDuel(n)) out.push({ kind: 'limped', n, behind: 0, opener: 1 });
  return out.map((s) => ({ ...s, depth, fold: 0, call: 0, raise: 0 }));
}

// その人が実際に出会った場面の重みで、推定・GTO・実測を同じ分母でそろえる。その種類の場面に出会っていない数字は、全場面の平均。
// sides は「多すぎる」「少なすぎる」と言ってよいかの材料で、そちら側の基準が弱い場面を除いて数え直した物。
// isEdge は基準の値でなく幅の端と比べた印、weak は「多すぎる」と言えない場面が混ざる印。
// その人数に無い場面の数字（リンプへのレイズは2人の卓だけ）は、行ごと無い。全場面の平均は、depth の深さで出す（キャッシュには無い）。推定できる場面が1つも無い数字は mid が null
export function metrics(model, tableSize, depth) {
  const size = (s) => s.fold + s.call + s.raise;
  const count = (s, of) => (of === 'enter' ? s.call + s.raise : s[of]);
  const sum = (list, f) => list.reduce((t, s) => t + f(s), 0);
  const ready = (scenes) => scenes.map((scene) => ({ scene, gto: gtoOf(model.baseline, scene), draws: draws(model, scene) }));
  const met = ready(model.scenes);
  const pool = (list, of, refOf) => {
    const played = sum(list, (x) => size(x.scene));
    const mean = new Float64Array(SAMPLES);
    let gto = 0;
    for (const x of list) {
      const w = played ? size(x.scene) / played : 1 / list.length;
      x.draws.forEach((r, i) => (mean[i] += w * r[of]));
      gto += w * refOf(x);
    }
    return { ...band(mean), gto, k: sum(list, (x) => count(x.scene, of)), n: played };
  };
  return Object.entries(METRICS).flatMap(([key, { isIn, of }]) => {
    const mine = met.filter((x) => isIn(x.scene));
    const own = mine.length ? mine : ready(everyScene(tableSize, depth).filter(isIn));
    if (!own.length) return [];
    const covered = own.filter((x) => x.gto);
    if (!covered.length) {
      const row = own.every((x) => x.draws) ? pool(own, of, () => 0) : { mid: null, k: sum(own, (x) => count(x.scene, of)), n: sum(own, (x) => size(x.scene)) };
      return { key, ...row, gto: null, uncovered: 0, weak: false, sides: [] };
    }
    const sides = ['high', 'low'].flatMap((side) => {
      const list = covered.filter((x) => x.gto[side][of] !== null);
      if (!list.length) return [];
      return [{ key, side, ...pool(list, of, (x) => x.gto[side][of]), isEdge: list.some((x) => x.gto[side][of] !== x.gto[of]) }];
    });
    const row = pool(covered, of, (x) => x.gto[of]);
    return { key, ...row, uncovered: sum(own, (x) => size(x.scene)) - row.n, weak: covered.some((x) => x.gto.high[of] === null), sides };
  });
}

// 正なら、その側へ外れている
const over = (s, value) => (s.side === 'high' ? value - s.gto : s.gto - value);
const candidates = (list) => list.flatMap((m) => m.sides).filter((s) => over(s, s.mid) >= MIN_GAP);

// n 回とも確率 p のとき、k 回以上起きる見込み。場面ごとに確率が違っても、平均の p で数えれば、これより大きくならない
export function atLeast(k, n, p) {
  let log = 0;
  for (let i = 1; i <= k; i++) log += Math.log(((n - k + i) / i) * p);
  log += (n - k) * Math.log1p(-p);
  let sum = 0;
  for (let i = k; i <= n; i++) {
    sum += Math.exp(log);
    log += Math.log((((n - i) / (i + 1)) * p) / (1 - p));
  }
  return Math.min(1, sum);
}
const byChance = (s) => (s.side === 'high' ? atLeast(s.k, s.n, s.gto) : atLeast(s.n - s.k, s.n, 1 - s.gto));

// 幅が GTO をまたがず、実測の偏りも基準どおりの人の偶然では説明しにくいずれだけ。大きい順に最大3つ（同じ数字を両側では言わない）
export function gaps(list) {
  const odds = (p) => logit(clamp(p, 0.001, 0.999));
  return candidates(list)
    .filter((s) => s.n >= MIN_SCENES && over(s, s.side === 'high' ? s.lo : s.hi) > 0 && over(s, s.k / s.n) > 0 && byChance(s) <= CHANCE)
    .map((s) => ({ ...s, size: Math.abs(odds(s.mid) - odds(s.gto)) }))
    .sort((a, b) => b.size - a.size)
    .filter((s, i, all) => all.findIndex((x) => x.key === s.key) === i)
    .slice(0, 3);
}

// いまの推定が当たっているとして、ずれと言えるまでにあと何ハンド要るか。近い順の [{ key, need }]。
// 遠すぎる数字と、差が小さすぎて言わない数字は入れない
export function handsNeeded(list, seen) {
  if (seen < FIRST_LOOK) return [];
  const need = (s) => {
    const perHand = s.n ? s.n / seen : 0.4;
    const isEnough = (more) => {
      const [k, n] = [s.k + Math.round(s.mid * more), s.n + more];
      return n >= MIN_SCENES && over(s, k / n) > 0 && byChance({ ...s, k, n }) <= CHANCE;
    };
    let more = 0;
    while (more <= MAX_WAIT * perHand && !isEnough(more)) more++;
    // 仮の平均が効いている間は幅の縮み方が鈍いので、いまの幅からの見積もりのほうが多ければ、そちらを取る
    const half = s.side === 'high' ? s.mid - s.lo : s.hi - s.mid;
    more = Math.max(more, s.n * (half / over(s, s.mid)) ** 2 - s.n);
    return Math.max(10, Math.ceil(more / perHand / 10) * 10);
  };
  return candidates(list).map((s) => ({ key: s.key, need: need(s) }))
    .filter((x) => x.need <= MAX_WAIT)
    .sort((a, b) => a.need - b.need)
    .filter((x, i, all) => all.findIndex((y) => y.key === x.key) === i);
}
