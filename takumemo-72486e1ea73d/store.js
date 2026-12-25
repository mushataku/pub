// 端末への保存と、保存の形の版。読み書きはここだけ。失敗は返すだけで、利用者に何を見せるかは app.js が決める
import { BOARD_SIZE, CARDS, HANDS, RESPONSES, SEAT_COUNTS } from './core.js';

// 端末に残っている記録の名前。表示名を変えても、これは変えない
const KEY = 'poker-log';
const ASIDE = `${KEY}-aside`;
export const SCHEMA = 4;
// 形を変えるときは SCHEMA を上げ、{ 前の版: (data) => 次の版の data } をここに足す
const MIGRATIONS = {
  2: (data) => ({ ...data, exportedAt: null, homeGuideClosed: false }),
  3: (data) => {
    const boardless = (x) => ({ ...x, board: [] });
    return { ...data, draft: boardless(data.draft), hands: data.hands.map(boardless), last: data.last && { ...data.last, draft: boardless(data.last.draft) } };
  },
};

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

function isAfterFlop(d) {
  return [true, false, null].includes(d.cbet) && isBoard(d.board) &&
    isMap(d.vs) && Object.values(d.vs).every((x) => RESPONSES.includes(x)) &&
    isMap(d.shown) && Object.values(d.shown).every((x) => HANDS.includes(x));
}

function isDraft(d, seats) {
  const isSeat = (i) => Number.isInteger(i) && Boolean(seats[i]);
  return isMap(d) && [d.raises, d.calls].every((x) => Array.isArray(x) && x.every(isSeat)) && isAfterFlop(d) &&
    [...Object.keys(d.vs), ...Object.keys(d.shown)].every((i) => isSeat(Number(i)));
}

function isHand(h) {
  return isMap(h) && isIds(h.order) && isIds(h.raises) && isIds(h.calls) &&
    [...h.raises, ...h.calls].every((id) => h.order.includes(id)) && isAfterFlop(h);
}

function isState(s) {
  if (!isMap(s) || !isMap(s.players) || !Array.isArray(s.seats) || !Array.isArray(s.hands)) return false;
  const people = Object.entries(s.players);
  const seated = s.seats.filter((x) => x !== null);
  return ['table', 'review'].includes(s.mode) && Number.isInteger(s.nextId) &&
    people.every(([id, p]) => p && p.id === id && typeof p.name === 'string' && typeof p.note === 'string') &&
    people.every(([id]) => /^p\d+$/.test(id) && Number(id.slice(1)) < s.nextId) &&
    SEAT_COUNTS.includes(s.seats.length) && seated.every((x) => Object.hasOwn(s.players, x)) &&
    new Set(seated).size === seated.length &&
    Number.isInteger(s.button) && s.button >= 0 && s.button < s.seats.length &&
    (s.exportedAt === null || Number.isFinite(s.exportedAt)) && typeof s.homeGuideClosed === 'boolean' &&
    isDraft(s.draft, s.seats) && s.hands.every(isHand) &&
    (s.last === null || (isMap(s.last) && Number.isInteger(s.last.button) && typeof s.last.recorded === 'boolean' && isDraft(s.last.draft, s.seats)));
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
