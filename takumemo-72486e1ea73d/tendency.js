// フロップ以降の打ち方の数え方と、言葉にする線（画面・保存・時刻には触らない）
import { entrants, isBettor, lastRaiser, NO_CBET, NOBODY, RESPONSES, sceneOf, standing, STREETS } from './core.js';
import { heldAt } from './made.js';
import { atLeast, FIRST_LOOK, MAX_WAIT, MIN_SCENES, TAIL } from './range.js';

// 1対1で打たれたとき、降りる割合がこれを超えればポット以下のブラフが、降ろすだけで得になる
export const FOLDS_TOO_MUCH = 1 / 2;
// これを下回れば、ハーフポット以上のブラフは、降ろすだけでは得にならない
export const FOLDS_TOO_LITTLE = 1 / 3;
// 線ちょうどの人に、どちらかの言葉を言ってしまう見込みを、合わせて5%以下にする
const CHANCE = 0.05 / 2;

// ---- 1ハンドの1ストリート ----

// その人がしたこと。見ていないか居なければ null。
// bet: true=打った / false=自分より前の全員がチェックした所でチェック / null=打つ機会が無いか、居たか分からない。
// NO_CBET だけは、先に打たれた回かもしれないまま false にする。外すと「打った」だけが残り、割合が高く出る
// response: 打たれたときの対応。reply: 打ってレイズされたときの対応。isDuel: 1対1で打たれた
export function actsOf(h, id, street) {
  const { bet, vs, reply } = h.streets[street];
  if (bet === null) return null;
  const here = standing(h, street);
  const at = here.findIndex((x) => x.who === id);
  if (at < 0) return null;
  const { sure } = here[at];
  const acts = { bet: null, response: null, reply: null, isDuel: false, isCbet: street === 0 && bet === lastRaiser(h) };
  const isCheck = (bet === NOBODY && sure) || (bet === NO_CBET && id === lastRaiser(h));
  if (!isBettor(bet)) return { ...acts, bet: isCheck ? false : null };
  if (id === bet) return { ...acts, bet: true, reply };
  const isBefore = at < here.findIndex((x) => x.who === bet);
  return { ...acts, bet: isBefore && sure ? false : null, response: vs[id] ?? null, isDuel: here.length === 2 };
}

export const isCheckRaise = (acts) => acts.bet === false && acts.response === 'raise';

// ---- その人の全部の記録 ----

const responses = () => ({ n: 0, fold: 0, call: 0, raise: 0 });
function respond(count, response) {
  if (!response) return;
  count.n++;
  count[response]++;
}

export const ACTIONS = ['bet', 'check', ...RESPONSES];
export const didOf = (acts) => (acts ? [acts.bet === true && 'bet', acts.bet === false && 'check', acts.response].filter(Boolean) : []);

// ストリートごとの { bet: 打つ機会のうち打った数, again: 前のストリートまで続けて打った後（フロップは最後のレイズの後）に打った数,
// faced: 打たれた対応, checkRaise: チェックした後に打たれたうちのレイズ, reraised: 打ってレイズされた対応,
// held: 行動ごとの、見えた手の中身 { 名前: 数 } }
export function streets(hands, id) {
  const out = STREETS.map(() => ({
    bet: { k: 0, n: 0 }, again: { k: 0, n: 0 }, faced: responses(), checkRaise: { k: 0, n: 0 }, reraised: responses(),
    held: Object.fromEntries(ACTIONS.map((a) => [a, {}])),
  }));
  const add = (count, hit) => { count.n++; if (hit) count.k++; };
  for (const h of hands) {
    let isLeading = id === lastRaiser(h);
    for (const i of STREETS) {
      const acts = actsOf(h, id, i);
      if (acts) {
        const at = out[i];
        if (acts.bet !== null) {
          add(at.bet, acts.bet);
          if (isLeading) add(at.again, acts.bet);
        }
        respond(at.faced, acts.response);
        if (acts.bet === false && acts.response) add(at.checkRaise, isCheckRaise(acts));
        respond(at.reraised, acts.reply);
        const held = h.shown[id] && heldAt(h.shown[id], h.suits[id], h.board, i);
        if (held?.sure) for (const a of didOf(acts)) at.held[a][held.text] = (at.held[a][held.text] ?? 0) + 1;
      }
      isLeading &&= acts?.bet === true;
    }
  }
  return out;
}

// 打たれた対応を、3つのストリートを合わせて数え直した物。duel=1対1だけ / cbet=Cベットだけ
export function faced(hands, id) {
  const out = { duel: responses(), cbet: responses() };
  for (const h of hands) for (const i of STREETS) {
    const acts = actsOf(h, id, i);
    if (acts?.isDuel) respond(out.duel, acts.response);
    if (acts?.isCbet) respond(out.cbet, acts.response);
  }
  return out;
}

// ---- 言葉にする線 ----

// n 回中 k 回の幅。両端は、それより極端な回数が TAIL の確率でしか起きない割合
export function rateBand(k, n) {
  const solve = (hits) => {
    if (!hits) return 0;
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 30; i++) {
      const p = (lo + hi) / 2;
      if (atLeast(hits, n, p) > TAIL) hi = p;
      else lo = p;
    }
    return lo;
  };
  return { lo: solve(k), hi: 1 - solve(n - k) };
}

// 打たれた n 回中 k 回降りた人に、言い切れる言葉。much=降りすぎ / little=降りない / null
export function foldWord(k, n) {
  if (n < MIN_SCENES) return null;
  if (atLeast(k, n, FOLDS_TOO_MUCH) <= CHANCE && rateBand(k, n).lo > FOLDS_TOO_MUCH) return 'much';
  if (atLeast(n - k, n, 1 - FOLDS_TOO_LITTLE) <= CHANCE && rateBand(k, n).hi < FOLDS_TOO_LITTLE) return 'little';
  return null;
}

// いまの割合が続くとして、言えるまでにあと何ハンド要るか。線の内側にいるか、遠すぎれば null。seen はその人の全ハンド数
export function foldNeeds(k, n, seen) {
  if (!n || seen < FIRST_LOOK || foldWord(k, n)) return null;
  const rate = (k + 1) / (n + 2); // 記録が少ない間、0% や 100% と見なさない
  if (rate <= FOLDS_TOO_MUCH && rate >= FOLDS_TOO_LITTLE) return null;
  const perHand = n / seen;
  for (let more = 1; more <= MAX_WAIT * perHand; more++) {
    if (foldWord(Math.round(rate * (n + more)), n + more)) return Math.ceil(more / perHand / 10) * 10;
  }
  return null;
}

// ---- ハンドの一覧 ----

// その人が参加し、見えた手・ボード・フロップ以降のどれかが残っているハンド。新しい順
export function history(hands, id) {
  return hands.filter((h) => entrants(h).includes(id)).map((h) => ({
    h,
    hand: h.shown[id] ?? null,
    suit: h.suits[id],
    scene: sceneOf(h, id),
    streets: STREETS.map((i) => {
      const acts = actsOf(h, id, i);
      const cards = i ? h.board.slice(i + 2, i + 3) : h.board.slice(0, 3);
      return { cards, acts, held: acts && h.shown[id] ? heldAt(h.shown[id], h.suits[id], h.board, i) : null };
    }),
  })).filter((x) => x.hand || x.h.board.length || x.streets.some((s) => didOf(s.acts).length)).reverse();
}
