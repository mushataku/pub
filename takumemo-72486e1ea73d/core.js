// 記録と集計の決まり（画面・保存・時刻には触らない）
import { combosOf, RANKS, SUITS } from './made.js';

export { SUITS };
export const SEAT_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
// GTO の基準は、2人・6人・9人の卓で解いてある。3〜5人は6人卓、7人以上は9人卓の表を、後ろに残る人数が同じ席で読む
export const TABLE_SIZES = [2, 6, 9];
export const tableSizeOf = (n) => TABLE_SIZES.find((size) => n <= size) ?? 9;
export const GAMES = ['cash', 'mtt'];
// トーナメントのスタックの深さの帯（BB）。app/baseline-mtt.js にある深さと同じ
export const DEPTHS = [10, 15, 20, 30, 50, 100];

// 13×13 の表の手。対角より右上がスーテッド、左下がオフスート
export function handAt(row, col) {
  if (row === col) return RANKS[row] + RANKS[row];
  return row < col ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`;
}
export const HANDS = [...RANKS].flatMap((_, r) => [...RANKS].map((_, c) => handAt(r, c)));

export const CARDS = [...SUITS].flatMap((s) => [...RANKS].map((r) => r + s));
// 0〜2 がフロップ、3 がターン、4 がリバー。外した所は null で空け、後ろの札の段をずらさない
export const BOARD_SIZE = 5;

export function newState(count = 9) {
  const s = { mode: 'table', nextId: 1, players: {}, seats: [], button: 0, setup: newSetup(), draft: emptyDraft(), hands: [], last: null, exportedAt: null, homeGuideClosed: false };
  s.seats = Array(count).fill(null);
  for (let i = 0; i < count; i++) sitNew(s, i, i === 0 ? '自分' : `席${i + 1}の人`);
  s.button = count - 1;
  return s;
}

// 卓の設定。depth は卓全体のだいたいのスタック、depths は1人だけ違うときの上書き、isIcm は入賞の直前・決勝卓の印。
// キャッシュの間も、トーナメントに戻したときのために持っておく。ハンドには CASH か、この形で残る（depths の鍵だけ、席でなく人になる）
export const newSetup = () => ({ game: 'cash', depth: DEPTHS.at(-1), depths: {}, isIcm: false });
export const CASH = { game: 'cash' };

export function setGame(s, game) {
  s.setup.game = game;
  settle(s);
}

export function setDepth(s, depth) {
  s.setup.depth = depth;
}

// depth が null なら、卓と同じに戻す
export function setSeatDepth(s, seat, depth) {
  if (depth === null) delete s.setup.depths[seat];
  else s.setup.depths[seat] = depth;
}

export function toggleIcm(s) {
  s.setup.isIcm = !s.setup.isIcm;
}

// フロップ・ターン・リバーの1つぶん。bet は、だれが打ったか（NOBODY＝だれも打たず／NO_CBET＝版4までの記録で、
// 最後のレイズの人が打たなかったことだけ分かる／null＝見てない）。vs は打たれた人の対応、reply はレイズされた打ち手の対応
export const NOBODY = 'none';
export const NO_CBET = 'noCbet';
export const STREETS = [0, 1, 2];
const emptyStreet = () => ({ bet: null, vs: {}, reply: null });
export const emptyStreets = () => STREETS.map(emptyStreet);
export const isBettor = (bet) => bet !== null && bet !== NOBODY && bet !== NO_CBET;

// jams はオールインの印が付いたレイズの人、shown は見えた手、suits はそのスートについて分かっていること（形は made.js）
export function emptyDraft() {
  return { raises: [], calls: [], jams: [], streets: emptyStreets(), shown: {}, suits: {}, board: [] };
}

export function sitNew(s, seat, name) {
  const id = `p${s.nextId++}`;
  s.players[id] = { id, name, note: '' };
  sit(s, seat, id);
  return id;
}

// 席が変わると、途中の入力と「取り消す」の席番号が別人を指すので、その席の入力と取り消しを捨てる。
// 押されていなくても居る BB の入力も消えるよう、いちど空席にして見直してから座らせる
export function sit(s, seat, id) {
  dropFromDraft(s, seat);
  s.seats[seat] = null;
  setSeatDepth(s, seat, null);
  settle(s);
  s.seats[seat] = id;
  s.last = null;
  settle(s);
}

export function leave(s, seat) {
  sit(s, seat, null);
  if (s.button === seat && s.seats.some(Boolean)) setButton(s, nextOccupied(s, seat));
}

export function resize(s, count) {
  const seats = s.seats.slice(0, count);
  while (seats.length < count) seats.push(null);
  s.seats = seats;
  for (const seat of Object.keys(s.setup.depths)) if (seat >= count) setSeatDepth(s, seat, null);
  s.draft = emptyDraft();
  s.last = null;
  if (s.button >= count || !s.seats[s.button]) s.button = s.seats.some(Boolean) ? nextOccupied(s, count - 1) : 0;
}

// 行き先に人がいれば入れ替わる
export function move(s, from, to) {
  const [a, b] = [s.seats[from], s.seats[to]];
  sit(s, from, b);
  sit(s, to, a);
  if (!s.seats[s.button]) setButton(s, nextOccupied(s, s.button));
}

export function nextOccupied(s, from) {
  const n = s.seats.length;
  for (let k = 1; k <= n; k++) if (s.seats[(from + k) % n]) return (from + k) % n;
  return from;
}

// プリフロップで行動する順の席番号。最後が BB。2人のときは BTN が SB を兼ねて先に動く
export function actingOrder(s) {
  const n = s.seats.length;
  const fromSb = [];
  for (let k = 1; k <= n; k++) {
    const i = (s.button + k) % n;
    if (s.seats[i]) fromSb.push(i);
  }
  const shift = fromSb.length === 2 ? 1 : 2;
  return [...fromSb.slice(shift), ...fromSb.slice(0, shift)];
}

// 後ろに残る人数（BB は 0）で決まるポジションの名前。居ない席は undefined
export function positionName(n, behind) {
  if (behind < 0 || behind >= n) return undefined;
  if (n === 2) return ['BB', 'BTN'][behind];
  const names = ['BB', 'SB', 'BTN', 'CO', 'HJ', 'LJ'];
  if (behind === n - 1 && n > 3) return 'UTG';
  return names[behind] ?? `UTG+${n - 1 - behind}`;
}

export function positions(s) {
  const order = actingOrder(s);
  if (order.length < 2) return {};
  return Object.fromEntries(order.map((seat, i) => [seat, positionName(order.length, order.length - 1 - i)]));
}

// ---- フロップ以降にだれが居るか。h は記録か、席の番号で書いた途中の入力＋行動順 ----

export const lastRaiser = (h) => h.raises.at(-1);

// フロップへ進みうる人。だれもレイズしなかったときの BB は、押されていなくてもチェックで残っている
export function entrants(h) {
  const isIn = (x) => h.raises.includes(x) || h.calls.includes(x);
  const isLimped = !h.raises.length && h.calls.length > 0;
  return h.order.filter((x, i) => isIn(x) || (isLimped && i === h.order.length - 1));
}

// フロップ以降に行動する順。SB が最初で BTN が最後。2人のときは BB が先
const afterFlop = (order) => (order.length === 2 ? [order[1], order[0]] : [...order.slice(-2), ...order.slice(0, -2)]);

// 最後のレイズより前に動いた人は、それに降りたかもしれない
function atFlop(h) {
  const raiser = lastRaiser(h);
  const at = (x) => h.order.indexOf(x);
  const isFirstLap = h.raises.every((x) => at(x) <= at(raiser));
  const all = entrants(h);
  return afterFlop(h.order).filter((x) => all.includes(x)).map((who) => ({
    who, sure: raiser === undefined || who === raiser || (isFirstLap && at(who) > at(raiser)),
  }));
}

// そのストリートを終えて、次へ進みうる人
function afterStreet(here, street) {
  const { bet, vs, reply } = street;
  if (bet === NOBODY) return here;
  if (!isBettor(bet)) return here.map(({ who }) => ({ who, sure: false }));
  const from = here.findIndex((x) => x.who === bet);
  const turns = [...here.slice(from), ...here.slice(0, from)].map((x) => x.who);
  const lastRaise = turns.findLastIndex((who) => vs[who] === 'raise');
  const isSure = (who) => {
    if (who === bet) return lastRaise < 0 || reply !== null;
    return vs[who] !== undefined && reply !== 'raise' && turns.indexOf(who) >= lastRaise;
  };
  return here.filter(({ who }) => (who === bet ? reply : vs[who]) !== 'fold').map(({ who }) => ({ who, sure: isSure(who) }));
}

// そのストリートに居る人を、行動する順に。sure=false は、前に降りたかを見ていない人。
// 行動を記録したストリートには2人以上居るので、候補が2人なら2人とも居る
export function standing(h, street) {
  let here = atFlop(h);
  for (let i = 0; ; i++) {
    const { bet, vs } = h.streets[i];
    if (bet !== null) here = here.map((x) => ({ ...x, sure: x.sure || here.length === 2 || x.who === bet || vs[x.who] !== undefined }));
    if (i === street) return here;
    here = afterStreet(here, h.streets[i]);
  }
}

// ---- 途中の入力 ----

const draftHand = (s) => ({ ...s.draft, order: actingOrder(s) });
export const participants = (s) => entrants(draftHand(s));
export const standingSeats = (s, street) => standing(draftHand(s), street).map((x) => x.who);

// 居なくなった人の入力と、前提の消えた入力を捨てる
function settle(s) {
  const d = s.draft;
  d.jams = d.jams.filter((seat) => s.setup.game === 'mtt' && d.raises.includes(seat));
  const all = participants(s);
  if (all.length < 2) d.board = [];
  for (const seat of Object.keys(d.shown).map(Number)) if (!all.includes(seat)) setShown(s, seat, null);
  for (const [seat, suit] of Object.entries(d.suits)) if (!combosOf(d.shown[seat], suit, d.board).length) delete d.suits[seat];
  for (const i of STREETS) {
    const here = standingSeats(s, i);
    const street = d.streets[i];
    if (here.length < 2 || (isBettor(street.bet) && !here.includes(street.bet))) d.streets[i] = emptyStreet();
    for (const seat of Object.keys(street.vs)) if (!here.includes(Number(seat))) delete street.vs[seat];
    if (!Object.values(street.vs).includes('raise')) street.reply = null;
  }
}

// 最後のレイズが変わったら、それを前提にしたフロップ以降の入力を捨てる
function changeDraft(s, change) {
  const before = lastRaiser(s.draft);
  change(s.draft);
  if (lastRaiser(s.draft) !== before) s.draft.streets = emptyStreets();
  settle(s);
}

function dropFromDraft(s, seat) {
  changeDraft(s, (d) => {
    d.raises = d.raises.filter((x) => x !== seat);
    d.calls = d.calls.filter((x) => x !== seat);
  });
}

export function setButton(s, seat) {
  s.button = seat;
  s.last = null;
  settle(s);
}

// タップで フォールド → コール → レイズ → フォールド。何回目のレイズかは押した順で決まる
export function tapSeat(s, seat) {
  if (s.draft.raises.includes(seat)) return dropFromDraft(s, seat);
  changeDraft(s, (d) => {
    if (d.calls.includes(seat)) {
      d.calls = d.calls.filter((x) => x !== seat);
      d.raises.push(seat);
    } else {
      d.calls.push(seat);
    }
  });
}

export function tapJam(s, seat) {
  const { jams } = s.draft;
  s.draft.jams = jams.includes(seat) ? jams.filter((x) => x !== seat) : [...jams, seat];
}

export function actionLabel(draft, seat) {
  if (draft.calls.includes(seat)) return 'コール';
  const i = draft.raises.indexOf(seat);
  return i < 0 ? '' : i === 0 ? 'レイズ' : `${i + 2}ベット`;
}

// フロップ以降の入力は、同じ物をもう一度押すと「見てない」に戻る。who は席の番号か NOBODY
export function tapBet(s, street, who) {
  const isSame = s.draft.streets[street].bet === who;
  s.draft.streets[street] = { ...emptyStreet(), bet: isSame ? null : who };
  settle(s);
}

export const RESPONSES = ['fold', 'call', 'raise'];
export function tapResponse(s, street, seat, response) {
  const { vs } = s.draft.streets[street];
  if (vs[seat] === response) delete vs[seat];
  else vs[seat] = response;
  settle(s);
}

export function tapReply(s, street, response) {
  const at = s.draft.streets[street];
  at.reply = at.reply === response ? null : response;
  settle(s);
}

export function setShown(s, seat, hand) {
  delete s.draft.suits[seat];
  if (hand) s.draft.shown[seat] = hand;
  else delete s.draft.shown[seat];
}

export function setSuit(s, seat, suit) {
  s.draft.suits[seat] = suit;
}

// 選んである札をもう一度選ぶと外す。埋まっていれば足さない
export function tapCard(s, card) {
  const board = s.draft.board;
  const at = board.indexOf(card);
  if (at >= 0) {
    board[at] = null;
    while (board.length && board.at(-1) === null) board.pop();
  } else {
    const hole = board.indexOf(null);
    if (hole >= 0) board[hole] = card;
    else if (board.length < BOARD_SIZE) board.push(card);
  }
  settle(s);
}

export function clearBoard(s) {
  s.draft.board = [];
}

// record=false は「見てなかった」＝ BTN だけ進めて、集計の分母に入れない
export function finishHand(s, now, record) {
  s.last = { draft: structuredClone(s.draft), button: s.button, setup: structuredClone(s.setup), recorded: record };
  if (record) {
    const pid = (i) => s.seats[i];
    const byId = (map) => Object.fromEntries(Object.entries(map).map(([i, x]) => [pid(i), x]));
    s.hands.push({
      t: now,
      setup: s.setup.game === 'cash' ? CASH : { ...s.setup, depths: byId(s.setup.depths) },
      order: actingOrder(s).map(pid),
      raises: s.draft.raises.map(pid),
      calls: s.draft.calls.map(pid),
      jams: s.draft.jams.map(pid),
      streets: s.draft.streets.map(({ bet, vs, reply }) => ({ bet: isBettor(bet) ? pid(bet) : bet, vs: byId(vs), reply })),
      shown: byId(s.draft.shown),
      suits: byId(s.draft.suits),
      board: [...s.draft.board],
    });
  }
  s.draft = emptyDraft();
  s.button = nextOccupied(s, s.button);
}

// 最後に書き出してからこれだけたまったら、バックアップを促す
const BACKUP_EVERY = 30;
export function handsToBackUp(s) {
  const n = s.hands.filter((h) => s.exportedAt === null || h.t > s.exportedAt).length;
  return n >= BACKUP_EVERY ? n : 0;
}

// 卓の設定も、そのハンドのときの物へ戻す
export function undo(s) {
  if (!s.last) return false;
  if (s.last.recorded) s.hands.pop();
  s.draft = s.last.draft;
  s.button = s.last.button;
  s.setup = s.last.setup;
  s.last = null;
  return true;
}

export const handsOf = (hands, game) => hands.filter((h) => h.setup.game === game);
export const isDuel = (n) => n === 2;

const depthOf = ({ depth, depths }, id) => depths[id] ?? depth;

// 最初にレイズした人のオールインを受ける側か。打ち返しても、受けた（コール）と数える。基準にも、受けるか降りるかしか無い
const facesJam = (h, id) => id !== h.raises[0] && h.jams.includes(h.raises[0]);

// その人が最初に選んだ場面。first=まだ誰も入っていない / face=1人のレイズだけに直面 /
// limped=2人の卓で、BTN のリンプに直面した BB（act は raise か call＝チェック） / other=ほかのリンプや複数人が絡む / null=選ぶ機会なし。
// トーナメントには、場面の深さ（1人の相手に直面したら2人の短いほう）と、直面したのがオールインかを足す
export function sceneOf(h, id) {
  const scene = choiceOf(h, id);
  if (!scene || h.setup.game === 'cash') return scene;
  const own = depthOf(h.setup, id);
  if (scene.opener === undefined) return { ...scene, depth: own, isJam: false };
  const isJam = scene.kind === 'face' && facesJam(h, id);
  return { ...scene, depth: Math.min(own, depthOf(h.setup, h.order.at(-1 - scene.opener))), isJam, act: isJam && scene.act === 'raise' ? 'call' : scene.act };
}

function choiceOf(h, id) {
  const at = h.order.indexOf(id);
  if (at < 0) return null;
  const n = h.order.length;
  const behind = n - 1 - at;
  const place = (x) => h.order.indexOf(x);
  const [opener, threeBettor] = h.raises;
  const openAt = opener ? place(opener) : Infinity;
  const called = h.calls.includes(id);
  const raised = h.raises.includes(id);
  // オープンより前の席でレイズ列に居る人は、先にリンプしてから打ち返している
  const act = id === opener || (id === threeBettor && at > openAt) ? 'raise' : called || raised ? 'call' : 'fold';
  const entered = [...h.calls, ...h.raises].map(place).filter((p) => p < at);
  if (!entered.length) return behind ? { kind: 'first', n, behind, act } : h.calls.length || h.raises.length ? { kind: 'other', n, behind, act } : null;
  if (entered.length === 1 && entered[0] === openAt) return { kind: 'face', n, behind, opener: n - 1 - openAt, act };
  if (isDuel(n)) return { kind: 'limped', n, behind, opener: n - 1, act: act === 'raise' ? 'raise' : 'call' };
  return { kind: 'other', n, behind, act };
}

// プリフロップの全部の場面をそのまま数えた実測
export function stats(hands, id) {
  const r = { n: 0, vpip: 0, pfr: 0, limp: 0, tb: 0, tbN: 0 };
  for (const h of hands) {
    const scene = sceneOf(h, id);
    if (!scene) continue;
    const at = h.order.indexOf(id);
    const [opener, threeBettor] = h.raises;
    const openAt = opener ? h.order.indexOf(opener) : Infinity;
    const called = h.calls.includes(id);
    const raised = h.raises.includes(id);
    const isJam = facesJam(h, id);
    r.n++;
    if (called || raised) r.vpip++;
    if (raised && !isJam) r.pfr++;
    if (called && at < openAt) r.limp++;
    if (isJam) continue;
    const threeBetAt = threeBettor ? h.order.indexOf(threeBettor) : Infinity;
    if (id === threeBettor || (at > openAt && (at < threeBetAt || threeBetAt < openAt))) r.tbN++;
    if (id === threeBettor) r.tb++;
  }
  return r;
}
