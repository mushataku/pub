// 記録と集計の決まり（画面・保存・時刻には触らない）
export const SEAT_COUNTS = [6, 8, 9, 10];
const RANKS = 'AKQJT98765432';

// 13×13 の表の手。対角より右上がスーテッド、左下がオフスート
export function handAt(row, col) {
  if (row === col) return RANKS[row] + RANKS[row];
  return row < col ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`;
}
export const HANDS = [...RANKS].flatMap((_, r) => [...RANKS].map((_, c) => handAt(r, c)));

export const SUITS = 'shdc';
export const CARDS = [...SUITS].flatMap((s) => [...RANKS].map((r) => r + s));
// 0〜2 がフロップ、3 がターン、4 がリバー。外した所は null で空け、後ろの札の段をずらさない
export const BOARD_SIZE = 5;

export function newState(count = 9) {
  const s = { mode: 'table', nextId: 1, players: {}, seats: [], button: 0, draft: emptyDraft(), hands: [], last: null, exportedAt: null, homeGuideClosed: false };
  s.seats = Array(count).fill(null);
  for (let i = 0; i < count; i++) sitNew(s, i, i === 0 ? '自分' : `席${i + 1}の人`);
  s.button = count - 1;
  return s;
}

export function emptyDraft() {
  return { raises: [], calls: [], cbet: null, vs: {}, shown: {}, board: [] };
}

export function sitNew(s, seat, name) {
  const id = `p${s.nextId++}`;
  s.players[id] = { id, name, note: '' };
  sit(s, seat, id);
  return id;
}

// 席が変わると、途中の入力と「取り消す」の席番号が別人を指すので、その席の入力と取り消しを捨てる
export function sit(s, seat, id) {
  dropFromDraft(s, seat);
  s.seats[seat] = id;
  s.last = null;
}

export function leave(s, seat) {
  sit(s, seat, null);
  if (s.button === seat && s.seats.some(Boolean)) s.button = nextOccupied(s, seat);
}

export function resize(s, count) {
  const seats = s.seats.slice(0, count);
  while (seats.length < count) seats.push(null);
  s.seats = seats;
  s.draft = emptyDraft();
  s.last = null;
  if (s.button >= count || !s.seats[s.button]) s.button = s.seats.some(Boolean) ? nextOccupied(s, count - 1) : 0;
}

// 行き先に人がいれば入れ替わる
export function move(s, from, to) {
  const [a, b] = [s.seats[from], s.seats[to]];
  sit(s, from, b);
  sit(s, to, a);
  if (!s.seats[s.button]) s.button = nextOccupied(s, s.button);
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

export const lastRaiser = (draft) => draft.raises.at(-1);

// 最後のレイズが変わるか、相手がいなくなったら、それを前提にしたフロップ以降の入力を捨てる
function changeDraft(s, change) {
  const d = s.draft;
  const before = lastRaiser(d);
  change(d);
  if (lastRaiser(d) !== before || d.raises.length + d.calls.length < 2) {
    d.cbet = null;
    d.vs = {};
  }
  if (d.raises.length + d.calls.length < 2) d.board = [];
  for (const seat of [...Object.keys(d.vs), ...Object.keys(d.shown)].map(Number)) {
    if (d.raises.includes(seat) || d.calls.includes(seat)) continue;
    delete d.vs[seat];
    delete d.shown[seat];
  }
}

function dropFromDraft(s, seat) {
  changeDraft(s, (d) => {
    d.raises = d.raises.filter((x) => x !== seat);
    d.calls = d.calls.filter((x) => x !== seat);
  });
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

export function actionLabel(draft, seat) {
  if (draft.calls.includes(seat)) return 'コール';
  const i = draft.raises.indexOf(seat);
  return i < 0 ? '' : i === 0 ? 'レイズ' : `${i + 2}ベット`;
}

export function participants(s) {
  return actingOrder(s).filter((i) => s.draft.raises.includes(i) || s.draft.calls.includes(i));
}

// フロップ以降の3つは、同じ物をもう一度押すと「見てない」に戻る
export function tapCbet(s, did) {
  s.draft.cbet = s.draft.cbet === did ? null : did;
  if (s.draft.cbet !== true) s.draft.vs = {};
}

export const RESPONSES = ['fold', 'call', 'raise'];
export function tapResponse(s, seat, response) {
  if (s.draft.vs[seat] === response) delete s.draft.vs[seat];
  else s.draft.vs[seat] = response;
}

export function setShown(s, seat, hand) {
  if (hand) s.draft.shown[seat] = hand;
  else delete s.draft.shown[seat];
}

// 選んである札をもう一度選ぶと外す。埋まっていれば足さない
export function tapCard(s, card) {
  const board = s.draft.board;
  const at = board.indexOf(card);
  if (at >= 0) {
    board[at] = null;
    while (board.length && board.at(-1) === null) board.pop();
    return;
  }
  const hole = board.indexOf(null);
  if (hole >= 0) board[hole] = card;
  else if (board.length < BOARD_SIZE) board.push(card);
}

export function clearBoard(s) {
  s.draft.board = [];
}

// record=false は「見てなかった」＝ BTN だけ進めて、集計の分母に入れない
export function finishHand(s, now, record) {
  s.last = { draft: structuredClone(s.draft), button: s.button, recorded: record };
  if (record) {
    const pid = (i) => s.seats[i];
    s.hands.push({
      t: now,
      order: actingOrder(s).map(pid),
      raises: s.draft.raises.map(pid),
      calls: s.draft.calls.map(pid),
      cbet: s.draft.cbet,
      vs: Object.fromEntries(Object.entries(s.draft.vs).map(([i, x]) => [pid(i), x])),
      shown: Object.fromEntries(Object.entries(s.draft.shown).map(([i, x]) => [pid(i), x])),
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

export function undo(s) {
  if (!s.last) return false;
  if (s.last.recorded) s.hands.pop();
  s.draft = s.last.draft;
  s.button = s.last.button;
  s.last = null;
  return true;
}

// その人が最初に選んだ場面。first=まだ誰も入っていない / face=1人のレイズだけに直面 / other=リンプや複数人が絡む / null=選ぶ機会なし
export function sceneOf(h, id) {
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
  return { kind: 'other', n, behind, act };
}

// 全部の場面をそのまま数えた実測。見ていない物は分母に入れない
export function stats(hands, id) {
  const r = { n: 0, vpip: 0, pfr: 0, limp: 0, tb: 0, tbN: 0, cbet: 0, cbetN: 0, fold: 0, call: 0, raise: 0, vsN: 0 };
  for (const h of hands) {
    const scene = sceneOf(h, id);
    if (!scene) continue;
    const at = h.order.indexOf(id);
    const [opener, threeBettor] = h.raises;
    const openAt = opener ? h.order.indexOf(opener) : Infinity;
    const called = h.calls.includes(id);
    const raised = h.raises.includes(id);
    r.n++;
    if (called || raised) r.vpip++;
    if (raised) r.pfr++;
    if (called && at < openAt) r.limp++;
    const threeBetAt = threeBettor ? h.order.indexOf(threeBettor) : Infinity;
    if (id === threeBettor || (at > openAt && (at < threeBetAt || threeBetAt < openAt))) r.tbN++;
    if (id === threeBettor) r.tb++;
    if (id === lastRaiser(h) && h.cbet !== null) {
      r.cbetN++;
      if (h.cbet) r.cbet++;
    }
    if (h.vs[id]) {
      r.vsN++;
      r[h.vs[id]]++;
    }
  }
  return r;
}

export function shownHands(hands, id) {
  return hands.filter((h) => h.shown[id]).map((h) => ({ hand: h.shown[id], scene: sceneOf(h, id) }));
}

// その人が参加し、ボードを記録したハンド。新しい順
export function boardHands(hands, id) {
  return hands.filter((h) => h.board.length && (h.raises.includes(id) || h.calls.includes(id))).reverse();
}
