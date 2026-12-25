// 勝率・勝敗の内訳・ぶれの計算（画面・保存・時刻には触らない）
import { CARDS } from './core.js';
import { bits, strength } from './made.js';
import { chart } from './range.js';

export const MOST_PLAYERS = 4;
export const BOARD_COUNTS = [0, 3, 4, 5];
export const MOST_RUNS = 3;

const BITS = CARDS.map((c) => bits([c]));
const [A, B] = [0, 1].map((i) => Int32Array.from(BITS, (x) => x[i]));
const SIZE = CARDS.length;
const indexOf = new Map(CARDS.map((c, i) => [c, i]));

// ---- 手の決め方 ----

// 推定の幅の下・真ん中・上のそれぞれで、その行動（raise・call）をする手 { lo, mid, hi }。表と同じ chart に、真ん中の代わりに幅の端を渡す
export function rangeHands(rate, act) {
  const at = (band, end) => ({ ...band, mid: band[end] });
  return Object.fromEntries(['lo', 'mid', 'hi'].map((end) => [end, chart({ ...rate, enter: at(rate.enter, end), raise: at(rate.raise, end) }).filter((c) => c.kind === act).map((c) => c.hand)]));
}

// ほかの人とカードを取り合わない手の組。limit 組で打ち切る
function dealsOf(hands, limit) {
  const out = [];
  const pick = (i, used, deal) => {
    if (out.length >= limit) return;
    if (i === hands.length) { out.push(deal); return; }
    for (const cards of hands[i]) if (!cards.some((c) => used.includes(c))) pick(i + 1, [...used, ...cards], [...deal, cards]);
  };
  pick(0, [], []);
  return out;
}

const orders = (list) => (list.length ? list.flatMap((x) => orders(list.filter((y) => y !== x)).map((rest) => [x, ...rest])) : [[]]);
const SUIT_ORDERS = orders([0, 1, 2, 3]);

// スートを入れ替えると同じになる手の組を1つにまとめ、何組ぶんかを添える。入れ替えてよいのは、ボードが変わらないスートだけ
function classesOf(deals, boards) {
  const swap = (order, card) => order[Math.floor(card / 13)] * 13 + (card % 13);
  const key = (order, cards) => cards.map((c) => swap(order, c)).sort((x, y) => x - y).join();
  const same = SUIT_ORDERS.filter((order) => boards.every((board) => key(order, board) === key(SUIT_ORDERS[0], board)));
  const classes = new Map();
  for (const deal of deals) {
    const name = same.map((order) => deal.map((cards) => key(order, cards)).join('/')).reduce((x, y) => (y < x ? y : x));
    if (classes.has(name)) classes.get(name).weight++;
    else classes.set(name, { deal, weight: 1 });
  }
  return [...classes.values()];
}

// ---- 1つのボードの勝者 ----
// 勝者は人ごとの1ビットの集まりで表す（1人目だけ＝1、1人目と2人目の同点＝3）

const join = (cards) => cards.reduce(([a, b], c) => [a | A[c], b | B[c]], [0, 0]);

function winners(holes, a, b) {
  let best = -1;
  let mask = 0;
  for (let i = 0; i < holes.length; i++) {
    const value = strength(a | holes[i][0], b | holes[i][1]);
    if (value > best) { best = value; mask = 1 << i; } else if (value === best) mask |= 1 << i;
  }
  return mask;
}

// ---- 数え上げ ----
// 答えは「1本目の勝者・2本目の勝者…」の組ごとの回数。kinds（勝者の表し方の数）進数の位置に入れる。
// 長くかかるので、最初の配り方1つごとに手を離す（yield）。呼ぶ側はそこで止められる

function* countOne(deck, holes, board, left, kinds) {
  const out = new Float64Array(kinds);
  const deal = (from, a, b, n) => {
    if (!n) { out[winners(holes, a, b)]++; return; }
    for (let i = from; i < deck.length; i++) deal(i + 1, a | A[deck[i]], b | B[deck[i]], n - 1);
  };
  const [a, b] = join(board);
  if (!left) deal(0, a, b, 0);
  else for (let i = 0; i < deck.length; i++) { deal(i + 1, a | A[deck[i]], b | B[deck[i]], left - 1); yield; }
  return out;
}

// 残り2枚までのボードの、配り方ごとの勝者。all は全部、using はそのカードを使う配り方だけを数えた物
function tableOf(deck, holes, board, left, kinds) {
  const [a, b] = join(board);
  const runouts = left === 0 ? [[]] : left === 1 ? deck.map((c) => [c]) : deck.flatMap((c, i) => deck.slice(i + 1).map((d) => [c, d]));
  const all = new Int32Array(kinds);
  const using = new Int32Array(SIZE * kinds);
  const pair = new Uint8Array(SIZE * SIZE);
  const wins = runouts.map((cards) => {
    const [x, y] = join(cards);
    const mask = winners(holes, a | x, b | y);
    all[mask]++;
    for (const c of cards) using[c * kinds + mask]++;
    if (left === 2) pair[cards[0] * SIZE + cards[1]] = pair[cards[1] * SIZE + cards[0]] = mask;
    return mask;
  });
  return { runouts, wins, all, using, pair };
}

// 同じ山から戻さずに配る。最後の1本は、前の回で出たカードを使う配り方を全部の数から引いて求める
function* countMany(tables, left, kinds) {
  const out = new Float64Array(kinds ** tables.length);
  const used = [];
  const rest = new Int32Array(kinds);
  const finish = ({ all, using, pair }, at) => {
    rest.set(all);
    for (let i = 0; i < used.length; i++) {
      for (let k = 0; k < kinds; k++) rest[k] -= using[used[i] * kinds + k];
      // 2枚とも前の回で出た配り方は、2度引いたので戻す
      if (left === 2) for (let j = 0; j < i; j++) rest[pair[used[i] * SIZE + used[j]]]++;
    }
    for (let k = 0; k < kinds; k++) out[at * kinds + k] += rest[k];
  };
  const visit = (n, at) => {
    if (n === tables.length - 1) return finish(tables[n], at);
    const { runouts, wins } = tables[n];
    for (let i = 0; i < runouts.length; i++) {
      if (runouts[i].some((c) => used.includes(c))) continue;
      used.push(...runouts[i]);
      visit(n + 1, at * kinds + wins[i]);
      used.length -= left;
    }
  };
  const first = tables[0];
  for (let i = 0; i < first.runouts.length; i++) {
    used.push(...first.runouts[i]);
    visit(1, first.wins[i]);
    used.length = 0;
    yield;
  }
  return out;
}

const choose = (n, k) => { let x = 1; for (let i = 0; i < k; i++) x = (x * (n - i)) / (i + 1); return x; };

// 先頭 n 本を数え上げる手間。役の判定1回を1とする。表づくりと、配り方1つごとの引き算（勝者の表し方が多いほど長い）は、測った時間からの概算
const TABLE_COST = 10000;
const visitCost = (kinds) => 5 + kinds / 2;
function costOf({ players, deckSize, left }, n) {
  if (n > 1 && left > 2) return Infinity;
  let visits = 1;
  for (let i = 0; i < n - 1; i++) visits *= choose(deckSize - i * left, left);
  const judged = n * choose(deckSize, left) * players;
  return n > 1 ? judged + n * TABLE_COST + visits * visitCost(2 ** players) : judged;
}

function* countDeals(classes, boards, left, kinds) {
  const out = new Float64Array(kinds ** boards.length);
  for (const { deal, weight } of classes) {
    const holes = deal.map(join);
    const gone = [...deal.flat(), ...boards.flat()];
    const deck = CARDS.map((_, i) => i).filter((c) => !gone.includes(c));
    const part = boards.length === 1
      ? yield* countOne(deck, holes, boards[0], left, kinds)
      : yield* countMany(boards.map((board) => tableOf(deck, holes, board, left, kinds)), left, kinds);
    part.forEach((x, i) => (out[i] += x * weight));
  }
  return out;
}

// ---- 乱数での見積もり ----

function random(seed) {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

// 手の組は、1人ずつ引いてカードを取り合ったら全員引き直す（あり得る組がどれも同じ確率になる）。手は全部のボードで同じ
function sampler(hands, boards, left, kinds) {
  const pick = random(1);
  const combos = hands.map((list) => list.map(join));
  const starts = boards.map(join);
  const [goneA, goneB] = join(boards.flat());
  const holes = Array(hands.length);
  const out = new Float64Array(kinds ** boards.length);
  return (times) => {
    for (let t = 0; t < times; t++) {
      let [usedA, usedB] = [goneA, goneB];
      for (let i = 0; i < combos.length; i++) {
        const hole = combos[i][pick(combos[i].length)];
        if (usedA & hole[0] || usedB & hole[1]) { i = -1; usedA = goneA; usedB = goneB; continue; }
        holes[i] = hole;
        usedA |= hole[0];
        usedB |= hole[1];
      }
      let at = 0;
      for (let n = 0; n < starts.length; n++) {
        let [a, b] = starts[n];
        for (let i = 0; i < left; i++) {
          let c = pick(SIZE);
          while (usedA & A[c] || usedB & B[c]) c = pick(SIZE);
          usedA |= A[c]; usedB |= B[c];
          a |= A[c]; b |= B[c];
        }
        at = at * kinds + winners(holes, a, b);
      }
      out[at]++;
    }
    return out;
  };
}

// ---- 回数の表を、確率の表へ ----

// 表が何本のボードの物か
const depthOf = (odds, kinds) => Math.round(Math.log(odds.length) / Math.log(kinds));
function digits(at, kinds, n) {
  const out = Array(n);
  for (let i = n - 1; i >= 0; i--) { out[i] = at % kinds; at = Math.floor(at / kinds); }
  return out;
}

function normalized(counts) {
  const total = counts.reduce((x, y) => x + y, 0);
  return counts.map((x) => x / total);
}

// 先頭 n 本だけを争うときの確率
function firstOf(odds, kinds, n) {
  const out = new Float64Array(kinds ** n);
  const block = odds.length / out.length;
  odds.forEach((p, i) => (out[Math.floor(i / block)] += p));
  return out;
}

// 同じボードを何本も配るとき、どの本も立場は同じ。順番ちがいを平均して、何本目を見ても同じ勝率にする
function evened(odds, kinds) {
  const n = depthOf(odds, kinds);
  const sums = new Map();
  const names = Array.from(odds, (p, i) => {
    const name = digits(i, kinds, n).sort((x, y) => x - y).join();
    const got = sums.get(name) ?? { p: 0, n: 0 };
    sums.set(name, { p: got.p + p, n: got.n + 1 });
    return name;
  });
  return Float64Array.from(names, (name) => sums.get(name).p / sums.get(name).n);
}

// 1本ごとの勝者の割合が、数え上げた答え（exact）と同じになるように重みを付け直す
function fitted(odds, kinds, exact) {
  const n = depthOf(odds, kinds);
  let out = odds;
  for (let round = 0; round < 30; round++) {
    const now = firstOf(out, kinds, 1);
    const weight = exact.map((p, k) => (now[k] ? (p / now[k]) ** (1 / n) : 1));
    out = evened(normalized(out.map((p, i) => digits(i, kinds, n).reduce((x, k) => x * weight[k], p))), kinds);
  }
  return out;
}

// ---- 答えの形 ----

const SURE = 1.96; // 誤差は、95% の見込みで収まる幅
const shareOf = (mask, i) => { let n = 0; for (let m = mask; m; m &= m - 1) n++; return (mask >> i) & 1 ? 1 / n : 0; };

// 1人ぶんの答え。取り分はポットを1とする。rows は勝敗の内訳の全部、boards は1本ごとの勝ち・引き分け・勝率
function answerOf(odds, kinds, i, trials, isShareExact) {
  const n = depthOf(odds, kinds);
  const rows = [];
  for (let win = n; win >= 0; win--) for (let lose = 0; lose <= n - win; lose++) rows.push({ win, lose, tie: n - win - lose, p: 0 });
  const boards = Array.from({ length: n }, () => ({ win: 0, tie: 0, equity: 0 }));
  const shares = new Float64Array(odds.length);
  odds.forEach((p, at) => {
    if (!p) return;
    let [win, tie] = [0, 0];
    digits(at, kinds, n).forEach((mask, k) => {
      const share = shareOf(mask, i);
      if (share === 1) { win++; boards[k].win += p; } else if (share) { tie++; boards[k].tie += p; }
      boards[k].equity += p * share;
      shares[at] += share / n;
    });
    rows.find((r) => r.win === win && r.tie === tie).p += p;
  });
  const mean = (f) => odds.reduce((sum, p, at) => sum + (p ? p * f(shares[at]) : 0), 0);
  const equity = mean((x) => x);
  const variance = mean((x) => (x - equity) ** 2);
  const sd = Math.sqrt(variance);
  const error = (spread) => (trials ? (SURE * Math.sqrt(Math.max(0, spread))) / Math.sqrt(trials) : 0);
  return {
    equity, variance, sd, rows, boards,
    errors: {
      equity: isShareExact ? 0 : error(variance),
      rows: error(Math.max(...rows.map((r) => r.p * (1 - r.p)))),
      sd: sd ? error(mean((x) => (x - equity) ** 4) - variance ** 2) / (2 * sd) : 0,
    },
  };
}

// ---- 入口 ----

const COUNT_LIMIT = 4e7; // これより手間のかかる数え上げはせず、見積もりにする。4倍遅い CPU で4秒ほど
const DEALS_LIMIT = 5000;
const TRIALS = 400000;
const STEP = 20000;

// hands: 人ごとの、あり得る2枚の組の並び。boards: 争うボードの並び（途中まで。枚数はそろえる）。
//   2回・3回勝負は同じボードを並べ、ダブルボードは違うボードを2つ並べる。残りは同じ山から戻さずに配る。
// 途中の見積もり → 最後の答えの順に yield する。計算が続くだけのときは undefined、あり得ない組なら null。
// 答えは、先頭 1本・2本…だけを争うときの { trials, players } の並び。trials は乱数で試した回数で、0 なら数え上げ
export function* solve({ hands, boards }, { countLimit = COUNT_LIMIT, trials = TRIALS } = {}) {
  const known = boards.map((board) => board.map((c) => indexOf.get(c)));
  const gone = known.flat();
  const combos = hands.map((list) => list.map((cards) => cards.map((c) => indexOf.get(c))).filter((cards) => !cards.some((c) => gone.includes(c))));
  const deals = dealsOf(combos, DEALS_LIMIT + 1);
  if (!deals.length) { yield null; return; }

  const total = boards.length;
  const players = hands.length;
  const kinds = 2 ** players;
  const left = 5 - known[0].length;
  const isSame = known.every((board) => String(board) === String(known[0]));
  const answers = (odds, times, isShareExact) => Array.from({ length: players }, (_, i) => answerOf(odds, kinds, i, times, isShareExact));

  const sample = sampler(combos, known, left, kinds);
  let done = 0;
  // exact は、先頭の何本かを数え上げた確率。無ければ null
  const answer = (exact) => {
    const counted = exact ? depthOf(exact, kinds) : 0;
    let odds = null;
    if (counted < total) {
      odds = normalized(sample(0));
      if (isSame) odds = evened(odds, kinds);
      if (isSame && exact) odds = fitted(odds, kinds, firstOf(exact, kinds, 1));
    }
    return Array.from({ length: total }, (_, i) => {
      const n = i + 1;
      return n <= counted
        ? { trials: 0, players: answers(firstOf(exact, kinds, n), 0, true) }
        : { trials: done, players: answers(firstOf(odds, kinds, n), done, isSame && counted > 0) };
    });
  };
  const run = () => { sample(STEP); done += STEP; };

  run();
  yield answer(null);

  let exact = null;
  if (deals.length <= DEALS_LIMIT) {
    const classes = classesOf(deals, known);
    const deckSize = SIZE - 2 * players - new Set(gone).size;
    let n = total;
    while (n && classes.length * costOf({ players, deckSize, left }, n) > countLimit) n--;
    if (n) exact = normalized(yield* countDeals(classes, known.slice(0, n), left, kinds));
    if (n === total) { yield answer(exact); return; }
    if (n) yield answer(exact);
  }
  while (done < trials) { run(); yield; }
  yield answer(exact);
}
