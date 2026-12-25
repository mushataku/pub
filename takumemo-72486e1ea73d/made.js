// 札から役とドローを出す（画面・保存・時刻には触らない）。札は `As`、手は `AKs` の形
export const RANKS = 'AKQJT98765432';
export const SUITS = 'shdc';

// ---- 役の強さ ----
// 札の集まりを、スートごと13ビットの数2つで持つ（スペード・ハート／ダイヤ・クラブ）。集まりどうしは | で足せる

const ALL = 8191;
const countOf = new Uint8Array(ALL + 1);
const straightOf = new Uint16Array(ALL + 1); // いちばん高いストレートの、上の端のビット。無ければ 0
for (let m = 1; m <= ALL; m++) {
  countOf[m] = countOf[m >> 1] + (m & 1);
  const run = (m << 1) | (m >> 12); // A を 2 の下にも置く
  const ends = run & (run >> 1) & (run >> 2) & (run >> 3) & (run >> 4);
  if (ends) straightOf[m] = 1 << (34 - Math.clz32(ends));
}
const highest = (m) => 1 << (31 - Math.clz32(m));
function top(m, n) {
  while (countOf[m] > n) m &= m - 1;
  return m;
}

const rankBit = (rank) => 1 << (12 - RANKS.indexOf(rank));
export function bits(cards) {
  const out = [0, 0];
  for (const c of cards) {
    const suit = SUITS.indexOf(c[1]);
    out[suit >> 1] |= rankBit(c[0]) << (suit & 1 ? 13 : 0);
  }
  return out;
}

export const [HIGH, PAIR, TWO_PAIR, TRIPS, STRAIGHT, FLUSH, FULL_HOUSE, QUADS, STRAIGHT_FLUSH] = Array(9).keys();

// 7枚以下の札 bits(cards) の強さ。大きいほど強く、同じなら引き分け。
// 上から役4ビット・役を作る数字13ビット・残りの数字13ビット。何も作らずに答えるので、数え上げの内側で呼べる
export function strength(a, b) {
  const s = a & ALL, h = a >>> 13, d = b & ALL, c = b >>> 13;
  const any = s | h | d | c;
  const flush = countOf[s] > 4 ? s : countOf[h] > 4 ? h : countOf[d] > 4 ? d : countOf[c] > 4 ? c : 0;
  if (flush && straightOf[flush]) return (STRAIGHT_FLUSH << 26) | straightOf[flush];
  const four = s & h & d & c;
  if (four) return (QUADS << 26) | (four << 13) | top(any ^ four, 1);
  const two = (s & h) | (d & c) | ((s | h) & (d | c));
  const three = (s & h & (d | c)) | (d & c & (s | h));
  const trips = three && highest(three);
  if (two ^ trips && trips) return (FULL_HOUSE << 26) | (trips << 13) | highest(two ^ trips);
  if (flush) return (FLUSH << 26) | top(flush, 5);
  if (straightOf[any]) return (STRAIGHT << 26) | straightOf[any];
  if (trips) return (TRIPS << 26) | (trips << 13) | top(any ^ trips, 2);
  if (!two) return top(any, 5);
  const pairs = top(two, 2);
  return countOf[pairs] === 2 ? (TWO_PAIR << 26) | (pairs << 13) | top(any ^ pairs, 1) : (PAIR << 26) | (pairs << 13) | top(any ^ pairs, 3);
}
export const categoryOf = (value) => value >>> 26;
const makersOf = (value) => (value >>> 13) & ALL;

// ---- 役とドローの名前 ----

export const NOTHING = '何もなし';
const BOARD_ONLY = 'ボードの役だけ';
const FLUSHY = ['フラッシュ', 'ストレートフラッシュ', 'フラッシュドロー'];
const NAMES = { [STRAIGHT]: 'ストレート', [FLUSH]: 'フラッシュ', [FULL_HOUSE]: 'フルハウス', [QUADS]: 'フォーカード', [STRAIGHT_FLUSH]: 'ストレートフラッシュ' };

const ranksOf = ([a, b]) => (a | (a >>> 13) | b | (b >>> 13)) & ALL;
const join = (x, y) => [x[0] | y[0], x[1] | y[1]];

function pairName(mine, isPocket, board) {
  if (!isPocket) return mine === highest(board) ? 'トップペア' : mine === (board & -board) ? 'ボトムペア' : 'ミドルペア';
  return mine > highest(board) ? 'オーバーペア' : 'ポケットペア';
}

// 手の札が入って初めて出来た役の名前。無ければ空
function madeName(hole, board) {
  const value = strength(...join(hole, board));
  const category = categoryOf(value);
  const mine = ranksOf(hole);
  const isPocket = countOf[mine] === 1;
  const own = makersOf(value) & mine;
  if (category >= STRAIGHT) {
    const plain = strength(...board);
    const isOwn = category === QUADS ? own : value > plain;
    return isOwn ? NAMES[category] : BOARD_ONLY;
  }
  if (category === TRIPS) return own ? (isPocket ? 'セット' : 'トリップス') : BOARD_ONLY;
  if (!own) return '';
  return countOf[own] === 2 ? 'ツーペア' : pairName(own, isPocket, ranksOf(board));
}

function drawNames(hole, board, category) {
  const out = [];
  const suits = ([a, b]) => [a & ALL, a >>> 13, b & ALL, b >>> 13];
  const all = suits(join(hole, board));
  if (category < FLUSH && suits(hole).some((own, i) => own && countOf[all[i]] === 4)) out.push('フラッシュドロー');
  if (category < STRAIGHT) {
    const [mine, theirs] = [ranksOf(join(hole, board)), ranksOf(board)];
    let ends = 0;
    for (let r = 1; r <= ALL; r <<= 1) if (straightOf[mine | r] > straightOf[theirs | r]) ends++;
    if (ends) out.push(`ストレートドロー（${ends > 1 ? '両面' : '片側'}）`);
  }
  return out;
}

// 2枚の手とボード（3〜5枚）で、そのとき持っていた物。リバーではドローと言わない
export function holding(hole, board) {
  const [mine, theirs] = [bits(hole), bits(board)];
  const made = madeName(mine, theirs);
  const draws = board.length < 5 ? drawNames(mine, theirs, categoryOf(strength(...join(mine, theirs)))) : [];
  const parts = [made, ...draws].filter(Boolean);
  return parts.length ? parts : [NOTHING];
}

// ---- スートの分からない手 ----
// suit は、スートについて分かっていること。`s`＝2枚ともスペード／`As`＝Aがスペード／`-s`＝スペードは無い／undefined＝不明

function fits(cards, suit) {
  if (!suit) return true;
  if (suit.length === 1) return cards.every((c) => c[1] === suit);
  return suit[0] === '-' ? cards.every((c) => c[1] !== suit[1]) : cards.includes(suit);
}

// ボードと答えに矛盾しない2枚の組み合わせ全部
export function combosOf(hand, suit, board) {
  const [x, y, kind] = hand;
  const pairs = [...SUITS].flatMap((p) => [...SUITS].filter((q) => (kind === 's' ? p === q : kind === 'o' ? p !== q : p < q)).map((q) => [x + p, y + q]));
  return pairs.filter((cards) => fits(cards, suit) && !cards.some((c) => board.includes(c)));
}

// そのストリートで見えていたボード。street は 0=フロップ 1=ターン 2=リバー。札が欠けていれば null
export function boardAt(board, street) {
  const cards = board.slice(0, street + 3);
  return cards.length === street + 3 && cards.every(Boolean) ? cards : null;
}

// { text, sure }。スートしだいで変わるときは sure=false で、変わる物を「かも」と書く。分からなければ null
export function heldAt(hand, suit, board, street) {
  const seen = boardAt(board, street);
  if (!seen) return null;
  const all = combosOf(hand, suit, board).map((cards) => holding(cards, seen));
  if (!all.length) return null;
  const texts = new Set(all.map((parts) => parts.join('＋')));
  if (texts.size === 1) return { text: [...texts][0], sure: true };
  const flushy = (parts) => parts.filter((p) => FLUSHY.includes(p));
  const plain = all.reduce((x, y) => (flushy(y).length < flushy(x).length ? y : x)).filter((p) => p !== NOTHING);
  const maybe = FLUSHY.filter((p) => !plain.includes(p) && all.some((parts) => parts.includes(p)));
  return { text: [...plain, `${maybe.join('か')}かも（スート不明）`].join('＋'), sure: false };
}

// 役かドローがスートで変わるときに聞く答えの候補。変わらなければ空
export function suitChoices(hand, board) {
  if ([0, 1, 2].every((street) => heldAt(hand, undefined, board, street)?.sure !== false)) return [];
  const count = (suit) => board.filter((c) => c?.[1] === suit).length;
  const most = [...SUITS].reduce((x, y) => (count(y) > count(x) ? y : x));
  const list = hand[2] === 's' ? [...SUITS] : [...new Set([hand[0] + most, hand[1] + most, `-${most}`])];
  return list.filter((suit) => combosOf(hand, suit, board).length);
}
