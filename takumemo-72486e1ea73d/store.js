// 端末への保存と、保存の形の版。読み書きはここだけ。失敗は返すだけで、利用者に何を見せるかは app.js が決める
import { BOARD_SIZE, CARDS, CASH, DEPTHS, emptyStreets, GAMES, HANDS, isBettor, newSetup, NO_CBET, RESPONSES, SEAT_COUNTS, STREETS } from './core.js';
import { combosOf } from './made.js';

// 端末に残っている記録の名前。表示名を変えても、これは変えない
const KEY = 'poker-log';
const ASIDE = `${KEY}-aside`;
export const SCHEMA = 6;
// 形を変えるときは SCHEMA を上げ、{ 前の版: (data) => 次の版の data } をここに足す
const MIGRATIONS = {
  2: (data) => ({ ...data, exportedAt: null, homeGuideClosed: false }),
  3: (data) => eachHand(data, (x) => ({ ...x, board: [] })),
  // Cベットと対応は、フロップの入力になる
  4: (data) => eachHand(data, ({ cbet, vs, ...x }) => {
    const [flop, ...rest] = emptyStreets();
    const bet = cbet ? x.raises.at(-1) : cbet === false ? NO_CBET : null;
    return { ...x, streets: [{ ...flop, bet, vs }, ...rest], suits: {} };
  }),
  // 版5までの記録と卓は、全部キャッシュ
  5: (data) => {
    const { hands, last, ...rest } = eachHand(data, (x) => ({ ...x, jams: [] }));
    return { ...rest, setup: newSetup(), hands: hands.map((h) => ({ ...h, setup: CASH })), last: last && { ...last, setup: newSetup() } };
  },
};
// 1ハンドの形は、記録・途中の入力・「戻す」の控えの3か所にある
function eachHand(data, change) {
  return { ...data, draft: change(data.draft), hands: data.hands.map(change), last: data.last && { ...data.last, draft: change(data.last.draft) } };
}

// 端末によっては、触っただけで例外になる。必ず try の中で呼ぶ
const place = (storage) => storage ?? globalThis.localStorage;

export function encode(state) {
  return JSON.stringify({ app: KEY, schema: SCHEMA, data: state });
}

// { state } か { error: 'broken' | 'version' }
export function decode(text) {
  try {
    const box = JSON.parse(text);
    if (box?.app !== KEY || !Number.isInteger(box.schema)) return { error: 'broken' };
    let { schema, data } = box;
    while (MIGRATIONS[schema]) data = MIGRATIONS[schema++](data);
    if (schema !== SCHEMA) return { error: 'version' };
    return isState(data) ? { state: data } : { error: 'broken' };
  } catch {
    return { error: 'broken' };
  }
}

const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isIds = (x) => Array.isArray(x) && x.every((id) => typeof id === 'string');

// 外した所の null は途中にだけ在る
function isBoard(b) {
  if (!Array.isArray(b) || b.length > BOARD_SIZE || b.at(-1) === null) return false;
  const cards = b.filter((x) => x !== null);
  return cards.every((x) => CARDS.includes(x)) && new Set(cards).size === cards.length;
}

// who は、打った人・対応した人・手を見せた人として書いてよいか
function isAfterFlop(d, who) {
  const isStreet = (x) => isMap(x) && (!isBettor(x.bet) || who(x.bet)) &&
    isMap(x.vs) && Object.entries(x.vs).every(([i, r]) => who(i) && RESPONSES.includes(r)) &&
    (x.reply === null || RESPONSES.includes(x.reply));
  return isBoard(d.board) && Array.isArray(d.streets) && d.streets.length === STREETS.length && d.streets.every(isStreet) &&
    isMap(d.shown) && Object.entries(d.shown).every(([i, x]) => who(i) && HANDS.includes(x)) &&
    isMap(d.suits) && Object.entries(d.suits).every(([i, x]) => d.shown[i] && isSuit(x) && combosOf(d.shown[i], x, []).length);
}
const isSuit = (x) => typeof x === 'string' && /^[AKQJT2-9-]?[shdc]$/.test(x);

const isJams = (d) => Array.isArray(d.jams) && d.jams.every((x) => d.raises.includes(x));

// who は、上書きの鍵として書いてよいか
function isSetup(x, who) {
  return isMap(x) && GAMES.includes(x.game) && DEPTHS.includes(x.depth) && typeof x.isIcm === 'boolean' &&
    isMap(x.depths) && Object.entries(x.depths).every(([i, depth]) => who(i) && DEPTHS.includes(depth));
}
const isHandSetup = (x, who) => (x?.game === 'cash' ? Object.keys(x).length === 1 : isSetup(x, who));

function isDraft(d, seats) {
  const isSeat = (i) => Number.isInteger(i) && Boolean(seats[i]);
  return isMap(d) && [d.raises, d.calls].every((x) => Array.isArray(x) && x.every(isSeat)) && isJams(d) && isAfterFlop(d, (i) => isSeat(Number(i)));
}

function isHand(h) {
  return isMap(h) && isIds(h.order) && isIds(h.raises) && isIds(h.calls) && isJams(h) && isHandSetup(h.setup, (id) => h.order.includes(id)) &&
    [...h.raises, ...h.calls].every((id) => h.order.includes(id)) && isAfterFlop(h, (id) => h.order.includes(id));
}

function isState(s) {
  if (!isMap(s) || !isMap(s.players) || !Array.isArray(s.seats) || !Array.isArray(s.hands)) return false;
  const people = Object.entries(s.players);
  const seated = s.seats.filter((x) => x !== null);
  const isTable = (x) => isSetup(x, (seat) => Boolean(s.seats[seat]));
  return ['table', 'review'].includes(s.mode) && Number.isInteger(s.nextId) &&
    people.every(([id, p]) => p && p.id === id && typeof p.name === 'string' && typeof p.note === 'string') &&
    people.every(([id]) => /^p\d+$/.test(id) && Number(id.slice(1)) < s.nextId) &&
    SEAT_COUNTS.includes(s.seats.length) && seated.every((x) => Object.hasOwn(s.players, x)) &&
    new Set(seated).size === seated.length &&
    Number.isInteger(s.button) && s.button >= 0 && s.button < s.seats.length &&
    (s.exportedAt === null || Number.isFinite(s.exportedAt)) && typeof s.homeGuideClosed === 'boolean' &&
    isTable(s.setup) && isDraft(s.draft, s.seats) && s.hands.every(isHand) &&
    (s.last === null || (isMap(s.last) && Number.isInteger(s.last.button) && typeof s.last.recorded === 'boolean' && isTable(s.last.setup) && isDraft(s.last.draft, s.seats)));
}

// { state } / { empty: true } / { error: 'broken' | 'version', text } / { error: 'unavailable' }
export function read(storage) {
  let text;
  try {
    text = place(storage).getItem(KEY);
  } catch {
    return { error: 'unavailable' };
  }
  if (text === null) return { empty: true };
  const got = decode(text);
  return got.error ? { ...got, text } : got;
}

export function write(state, storage) {
  try {
    place(storage).setItem(KEY, encode(state));
    return true;
  } catch {
    return false;
  }
}

// 読めない記録を別の名前へ移す。移せたときだけ元の場所を空ける
export function setAside(storage) {
  try {
    const box = place(storage);
    let name = ASIDE;
    for (let i = 2; box.getItem(name) !== null; i++) name = `${ASIDE}-${i}`;
    box.setItem(name, box.getItem(KEY));
    box.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function onOtherTab(fn) {
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) fn();
  });
}
