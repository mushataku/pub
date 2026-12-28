import * as core from './core.js';
import * as range from './range.js';
import * as store from './store.js';
import * as tendency from './tendency.js';
import { suitChoices } from './made.js';
import { baselineView } from './baseline-view.js';
import { cautionOf, ENTRY, FOLDS, GAME, guess, hasNoBase, METRIC, metricText, NO_BASE, pct, premisesOf, SIDE, SIZE, TIPS, where } from './words.js';
import { equityView } from './equity-view.js';

const $ = (id) => document.getElementById(id);
// 読めなくても記録は続けられるように、失敗を null で受けて分析の画面で知らせる
const [cashBaseline, mttBaseline] = await Promise.all([
  import('./baseline.js').then((m) => m.BASELINE ?? null, () => null),
  import('./baseline-mtt.js').then((m) => m.BASELINE_MTT ?? null, () => null),
]);
const BASELINES = { cash: cashBaseline, mtt: mttBaseline };

// 自分（席1）を手前の中央に置き、そこから時計回り。[列, 行]
const LAYOUT = {
  2: [[2, 3], [2, 1]],
  3: [[2, 3], [1, 1], [3, 1]],
  4: [[2, 3], [1, 2], [2, 1], [3, 2]],
  5: [[2, 3], [1, 2], [1, 1], [3, 1], [3, 2]],
  6: [[2, 3], [1, 3], [1, 1], [2, 1], [3, 1], [3, 3]],
  7: [[2, 3], [1, 3], [1, 2], [1, 1], [3, 1], [3, 2], [3, 3]],
  8: [[2, 3], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3]],
  9: [[2, 4], [1, 4], [1, 3], [1, 2], [1, 1], [3, 1], [3, 2], [3, 3], [3, 4]],
  10: [[2, 4], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [3, 4]],
};
const STREET = ['フロップ', 'ターン', 'リバー'];
const AGAIN = ['Cベット', 'フロップに続けて2発目', 'ターンに続けて3発目'];
const ACTION = { bet: 'ベット', check: 'チェック', fold: 'フォールド', call: 'コール', raise: 'レイズ' };
const RESPONSE = { fold: '降りた', call: 'コール', raise: 'レイズ' };
const KINDS = { raise: ['●', 'レイズしそう'], call: ['○', 'コールしそう'], maybe: ['△', 'あり得る'] };
const DIFFS = { wide: ['＋', 'GTO より広い'], tight: ['−', 'GTO より狭い'], same: ['・', 'GTO で入る手'] };
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_NAME = { s: 'スペード', h: 'ハート', d: 'ダイヤ', c: 'クラブ' };
const HANDS_AT_FIRST = 20;
let state = null; // 読めない記録があるときは null のまま。書き込まない
let blockedText = '';
// 分析で見ている相手と場面。after は、フロップ以降と一覧に使う記録の種類（both なら両方）
let view = { id: null, game: 'cash', size: 9, depth: null, behind: 2, opener: null, entry: 'raise', diff: false, after: 'both', isSeenOnly: true, allHands: false };
let openStreets = new Set(); // 開いてあるターンとリバーの欄
let sheet = null; // { id, seat } 名前とメモを直している人

// ---- 保存と、失敗したときに見せる物 ----

const BLOCKED = {
  version: ['この記録は、このアプリの別の版で作られています', '記録は消していません。ページを開き直しても同じなら、書き出して控えを取ってください。'],
  broken: ['記録を読めませんでした', '記録は消していません。書き出して控えを取るか、別に残して新しく始められます。'],
};

function start() {
  const got = store.read();
  if (got.error && got.error !== 'unavailable') {
    state = null;
    blockedText = got.text;
    [$('blocked-title').textContent, $('blocked-text').textContent] = BLOCKED[got.error];
  } else {
    state = got.state ?? core.newState();
    $('unsaved').hidden = got.error !== 'unavailable';
  }
  render();
  $('head-buttons').hidden = false;
}

function commit() {
  $('unsaved').hidden = store.write(state);
  render();
}

let sayTimer;
function say(text) {
  $('toast').textContent = text;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => ($('toast').textContent = ''), 3500);
}

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  el('a', { href: url, download: `${name}-${new Date().toLocaleDateString('sv')}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---- 部品 ----

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function choice(label, on, onclick, name) {
  const b = el('button', { textContent: label, onclick });
  b.setAttribute('aria-pressed', String(on));
  if (name) b.setAttribute('aria-label', name);
  return b;
}

// 記号に異体字セレクタを足すのは、端末が絵文字の形で出して色が効かなくならないように
const cardMark = (card) => el('span', { className: `card suit-${card[1]}`, textContent: `${card[0]}${SUIT[card[1]]}\uFE0E` });
// フロップ・ターン・リバーを分けて出す。外した所は「？」
function boardMarks(board) {
  const streets = [board.slice(0, 3), board.slice(3, 4), board.slice(4)].filter((x) => x.length);
  return el('span', { className: 'board' }, ...streets.map((cards) => el('span', { className: 'street' }, ...cards.map((c) => (c ? cardMark(c) : el('span', { className: 'card sub', textContent: '？' }))))));
}
// スートの答え（形は made.js）の見せ方と読み上げ
const suitMark = (suit) => (suit.length === 1 ? el('span', { className: `card suit-${suit}`, textContent: `${SUIT[suit]}\uFE0E` })
  : suit[0] === '-' ? el('span', { textContent: `${SUIT[suit[1]]}\uFE0Eなし` }) : cardMark(suit));
const suitName = (suit) => (suit.length === 1 ? SUIT_NAME[suit] : suit[0] === '-' ? `${SUIT_NAME[suit[1]]}なし` : `${SUIT_NAME[suit[1]]}の${suit[0]}`);
const ratio = (k, n) => (n ? `${k}/${n}（${pct(k / n)}）` : '記録なし');

function render() {
  const mode = state?.mode ?? 'blocked';
  for (const m of ['blocked', 'table', 'review']) $(`view-${m}`).hidden = m !== mode;
  $('bar').hidden = $('end-table').hidden = mode !== 'table';
  $('back-table').hidden = mode !== 'review';
  if (mode === 'table') renderTable();
  if (mode === 'review') renderReview();
}

// ---- 卓（記録だけ。相手の数字も助言も出さない） ----

// ホーム画面から開いた端末では、記録を消されにくいので案内しない
const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function renderTable() {
  $('rules').hidden = state.hands.length > 0;
  $('home-guide').hidden = state.homeGuideClosed || isInstalled();
  const { game, depth, depths, isIcm } = state.setup;
  const isMtt = game === 'mtt';
  $('mtt').hidden = $('icm').hidden = !isMtt;
  $('depths').replaceChildren(...core.DEPTHS.map((d) => choice(d, d === depth, () => { core.setDepth(state, d); commit(); }, `スタック ${d}BB`)));
  $('icm').setAttribute('aria-pressed', String(isIcm));
  $('icm-why').hidden = !isIcm;
  $('game').value = game;
  const pos = core.positions(state);
  const cells = state.seats.map((id, i) => {
    const [col, row] = LAYOUT[state.seats.length][i];
    const cell = el('div', { className: 'seat' });
    cell.style.gridArea = `${row} / ${col}`;
    if (!id) {
      cell.append(el('button', { className: 'empty', textContent: '＋ 座らせる', onclick: () => openSit(i) }));
      return cell;
    }
    const name = state.players[id].name;
    const action = core.actionLabel(state.draft, i);
    const tap = el(
      'button',
      { className: 'act', onclick: () => { core.tapSeat(state, i); commit(); } },
      el('span', { className: 'pos', textContent: pos[i] ?? '' }),
      ...(isMtt && depths[i] ? [el('span', { className: 'depth', textContent: `${depths[i]}BB` })] : []),
      el('span', { className: 'name', textContent: name }),
      el('span', { className: 'action', textContent: action || '—' }),
    );
    tap.dataset.kind = !action ? 'fold' : action === 'コール' ? 'call' : 'raise';
    tap.dataset.btn = String(i === state.button);
    tap.setAttribute('aria-label', `${name} ${pos[i] ?? ''} ${action || 'フォールド'}`);
    const info = el('button', { className: 'info', textContent: '名前・席', onclick: () => openPlayer(id, i) });
    info.setAttribute('aria-label', `${name}の名前・席`);
    cell.append(tap, info);
    return cell;
  });
  const center = el('div', { className: 'center' }, el('strong', { textContent: state.hands.length + 1 }), el('span', { textContent: 'ハンド目' }));
  center.style.gridArea = state.seats.length >= 9 ? '2 / 2 / 4 / 3' : '2 / 2 / 3 / 3';
  $('table').replaceChildren(...cells, center);
  $('count').value = String(state.seats.length);
  $('undo').disabled = !state.last;
  $('save').disabled = $('skip').disabled = core.actingOrder(state).length < 2;
  renderPost();
}

function renderPost() {
  const seats = core.participants(state);
  $('post-rows').replaceChildren(...streetRows(0, seats));
  $('post-later').replaceChildren(...[1, 2].flatMap((i) => {
    const here = core.standingSeats(state, i);
    if (here.length < 2) return [];
    if (!openStreets.has(i) && state.draft.streets[i].bet === null) {
      return [el('button', { textContent: `＋ ${STREET[i]}`, onclick: () => { openStreets.add(i); render(); } })];
    }
    return [el('section', {}, el('h3', { textContent: STREET[i] }), ...streetRows(i, here))];
  }));
  $('post').hidden = seats.length === 0;
  $('board').hidden = seats.length < 2;
  $('board').replaceChildren('ボード', ...(state.draft.board.length ? [boardMarks(state.draft.board)] : []));
}

// 1ストリートの入力。だれが打ったか → 打たれた人の対応 → レイズが入ったら打った人の対応
function streetRows(i, seats) {
  const d = state.draft;
  const { bet, vs, reply } = d.streets[i];
  const raiser = i === 0 ? core.lastRaiser(d) : undefined;
  const isBet = core.isBettor(bet);
  const act = (fn) => () => { fn(); commit(); };
  const isRaised = Object.values(vs).includes('raise');
  const rows = seats.map((seat) => {
    const { name } = state.players[state.seats[seat]];
    const answer = (ask, now, tap, names = RESPONSE) => core.RESPONSES.map((r) => choice(names[r], now === r, act(() => tap(r)), `${name} ${ask}${names[r]}`));
    const line = (ask, buttons) => [
      el('div', { className: 'post-name' }, el('span', { className: 'name', textContent: name }), el('span', { className: 'sub', textContent: ask })),
      el('div', { className: 'post-buttons' }, ...buttons),
    ];
    const shown = i === 0 ? [shownButton(seat, name)] : [];
    const jam = i === 0 && state.setup.game === 'mtt' && d.raises.includes(seat) ? [choice('オールイン', d.jams.includes(seat), act(() => core.tapJam(state, seat)), `${name}のレイズはオールイン`)] : [];
    for (const b of jam) b.classList.add('jam');
    const betName = seat === raiser ? 'Cベットを' : `${STREET[i]}で`;
    const bets = seats.length < 2 ? [] : [choice('打った', bet === seat, act(() => core.tapBet(state, i, seat)), `${name} ${betName}打った`)];
    if (isBet && seat !== bet) {
      const isCbet = bet === raiser;
      return el('div', { className: 'post-row' }, ...line(isCbet ? 'Cベットに' : 'ベットに', [
        ...answer(isCbet ? 'Cベットに' : `${STREET[i]}のベットに`, vs[seat], (r) => core.tapResponse(state, i, seat, r)), ...shown, ...jam,
      ]));
    }
    return el('div', { className: 'post-row' }, ...line(seat === raiser && !isBet && seats.length > 1 ? 'Cベットは？' : '', [...bets, ...jam, ...shown]),
      ...(isBet && isRaised ? line('レイズに', answer(`${STREET[i]}のレイズに`, reply, (r) => core.tapReply(state, i, r), { ...RESPONSE, raise: 'もう一度レイズ' })) : []));
  });
  if (isBet || seats.length < 2) return rows;
  return [...rows, choice('だれも打たず', bet !== null, act(() => core.tapBet(state, i, bet ?? core.NOBODY)), `${STREET[i]}はだれも打たず`)];
}

function shownButton(seat, name) {
  const { shown, suits, board } = state.draft;
  const hand = shown[seat];
  const isUnsure = hand && !suits[seat] && suitChoices(hand, board).length > 0;
  const text = hand ? [hand, ...(suits[seat] ? [' ', suitMark(suits[seat])] : isUnsure ? ['？'] : [])] : ['見えた手'];
  const b = choice('', Boolean(hand), () => openHand(seat), `${name}の見えた手 ${hand ?? ''}${suits[seat] ? ` ${suitName(suits[seat])}` : isUnsure ? ' スートは選んでいません' : ''}`);
  b.classList.add('shown');
  b.append(...text);
  return b;
}

// カードを選ぶ窓。of は { title, cards(), isOff(card), tap(card), clear() }。tap が true を返したら、選び終わりとして閉じる
let picking = null;
function pickCards(of) {
  picking = of;
  $('board-title').textContent = of.title;
  renderBoardSheet();
  $('board-sheet').showModal();
}
function renderBoardSheet() {
  const cards = picking.cards();
  for (const b of $('board-grid').querySelectorAll('button')) {
    const on = cards.includes(b.dataset.card);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !on && picking.isOff(b.dataset.card);
  }
  $('board-now').replaceChildren(cards.length ? boardMarks(cards) : 'まだ選んでいません');
  $('board-clear').disabled = !cards.length;
}
const draftBoard = {
  title: 'ボード',
  cards: () => state.draft.board,
  isOff: () => state.draft.board.filter(Boolean).length === core.BOARD_SIZE,
  tap: (card) => { core.tapCard(state, card); commit(); },
  clear: () => { core.clearBoard(state); commit(); },
};

function buildBoardGrid() {
  $('board-grid').replaceChildren(...[...core.SUITS].map((suit) => el('div', { className: 'suit-block' }, ...core.CARDS.filter((c) => c[1] === suit).map((card) => {
    const b = el('button', { onclick: () => (picking.tap(card) ? $('board-sheet').close() : renderBoardSheet()) }, cardMark(card));
    b.dataset.card = card;
    b.setAttribute('aria-label', `${SUIT_NAME[suit]}の${card[0]}`);
    return b;
  }))));
}

// 169通りの表から手を1つ選ぶ窓
function pickHand(title, hand, onpick) {
  $('hand-title').textContent = title;
  $('hand-suits').hidden = $('hand-clear').hidden = true;
  $('hand-pick').hidden = false;
  $('hand-close').textContent = '閉じる';
  $('hand-grid').replaceChildren(...core.HANDS.map((h) => choice(h, hand === h, () => onpick(h))));
  if (!$('hand-sheet').open) $('hand-sheet').showModal();
  $('hand-frame').scrollTo(0, 0);
}

// 手を選ぶ → スートで役かドローが変わるときだけ、続けてスートを聞く
function openHand(seat, isPicked = false) {
  const { shown, suits, board } = state.draft;
  const hand = shown[seat];
  const choices = hand ? suitChoices(hand, board) : [];
  const pick = (h) => {
    core.setShown(state, seat, h);
    commit();
    if (h && suitChoices(h, state.draft.board).length) openHand(seat, true);
    else $('hand-sheet').close();
  };
  pickHand(`${state.players[state.seats[seat]].name}の手${isPicked ? ` ${hand}` : ''}`, hand, pick);
  $('hand-suits').hidden = !choices.length;
  $('hand-suit-buttons').replaceChildren(...choices.map((suit) => {
    const b = choice('', suits[seat] === suit, () => { core.setSuit(state, seat, suit); $('hand-sheet').close(); commit(); }, suitName(suit));
    b.append(suitMark(suit));
    return b;
  }));
  // スートを聞いている間の「見てない」は、手ごと消すと読み取れないので出さない
  $('hand-pick').hidden = $('hand-clear').hidden = isPicked;
  if (isPicked) $('hand-close').textContent = 'スートは分からない';
  $('hand-clear').onclick = () => pick(null);
}

function openSit(seat) {
  const known = Object.values(state.players).filter((p) => !state.seats.includes(p.id));
  const choose = (fn) => () => { fn(); $('sit-sheet').close(); commit(); };
  $('sit-list').replaceChildren(
    el('button', { className: 'primary', textContent: '新しい人', onclick: choose(() => core.sitNew(state, seat, `席${seat + 1}の人`)) }),
    ...known.map((p) => el('button', { textContent: p.name + (p.note ? `（${p.note}）` : ''), onclick: choose(() => core.sit(state, seat, p.id)) })),
  );
  $('sit-sheet').showModal();
}

function finish(record) {
  core.finishHand(state, Date.now(), record);
  openStreets = new Set();
  commit();
  if ($('unsaved').hidden) say(record ? '記録しました。BTN を次へ進めました' : '記録せずに BTN を次へ進めました');
  scrollTo(0, 0);
}

// ---- 名前・メモ・席 ----

function openPlayer(id, seat) {
  sheet = { id, seat };
  const p = state.players[id];
  $('p-title').textContent = p.name;
  $('p-name').value = p.name;
  $('p-note').value = p.note;
  $('p-seat').hidden = seat === null;
  $('p-delete').hidden = seat !== null || state.seats.includes(id);
  $('p-delete').textContent = 'この人を消す';
  delete $('p-delete').dataset.armed;
  if (seat !== null) {
    $('p-move').replaceChildren(
      el('option', { value: '', textContent: `いまは席${seat + 1}` }),
      ...state.seats.flatMap((other, i) => (i === seat ? [] : [el('option', { value: i, textContent: other ? `席${i + 1}（${state.players[other].name}と入れ替え）` : `席${i + 1}（空き）` })])),
    );
    $('p-depth-box').hidden = state.setup.game !== 'mtt';
    $('p-depth').replaceChildren(...[null, ...core.DEPTHS].map((d) => el('option', {
      value: d ?? '', textContent: d ? `${d}BB` : `卓と同じ（いまは${state.setup.depth}BB）`, selected: d === (state.setup.depths[seat] ?? null),
    })));
  }
  $('player-sheet').showModal();
}

function savePlayerText() {
  const p = sheet && state.players[sheet.id];
  if (!p) return;
  p.name = $('p-name').value.trim() || p.name;
  p.note = $('p-note').value.trim();
  $('p-title').textContent = p.name;
  commit();
}

// ---- 分析（卓を終えた後だけ） ----

function renderReview() {
  const player = state.players[view.id];
  $('review-list').hidden = Boolean(player);
  $('review-player').hidden = !player;
  const due = core.handsToBackUp(state);
  $('backup-due').hidden = !due;
  $('backup-due-text').textContent = `書き出しを確かめていない記録が${due}ハンドあります。端末から消えたときのために、バックアップを書き出してください。`;
  const unread = (player ? [view.game] : core.GAMES).filter((g) => !BASELINES[g]);
  $('baseline-unread').hidden = !unread.length;
  $('baseline-unread').textContent = `${unread.map((g) => GAME[g]).join('と')}の GTO の基準のファイルを読めなかったので、推定レンジとずれを出せません。電波のある所で開き直してください。記録は消えていません。`;
  sources.renderCredits();
  if (player) renderPlayer(player);
  else renderList();
}

function renderList() {
  const q = $('search').value.trim().toLowerCase();
  const rows = Object.values(state.players)
    .filter((p) => `${p.name} ${p.note}`.toLowerCase().includes(q))
    .map((p) => ({ p, n: core.stats(state.hands, p.id).n }))
    .sort((x, y) => y.n - x.n)
    .map(({ p, n }) => el(
      'button',
      { className: 'player', onclick: () => {
        const { game, size } = range.mostPlayed(state.hands, p.id) ?? { game: state.setup.game, size: core.tableSizeOf(state.seats.length) };
        view = { ...view, id: p.id, game, size, depth: usualDepth(p.id), after: 'both', isSeenOnly: true, allHands: false };
        render();
        scrollTo(0, 0);
      } },
      el('span', { className: 'player-name', textContent: p.name }),
      el('span', { textContent: `${n}ハンドの記録` }),
      el('span', { className: 'sub', textContent: p.note }),
    ));
  $('players').replaceChildren(...(rows.length ? rows : [el('p', { textContent: '当てはまる人がいません。別の言葉で探してください。' })]));
}

const usualDepth = (id) => range.mostPlayed(core.handsOf(state.hands, 'mtt'), id)?.depth ?? state.setup.depth;

// 表と場面の選択肢を、何人の卓の席で出すか。7人以上は、いまの席の数に合わせる
const seatsShown = (size) => (size === 9 && core.tableSizeOf(state.seats.length) === 9 ? state.seats.length : size);

function renderSelects(n) {
  view.behind = Math.min(view.behind, n - 1);
  const usual = Math.min(2, n - 1);
  if (view.opener === null && view.behind === 0) view.opener = usual;
  if (view.opener !== null && (view.opener <= view.behind || view.opener >= n)) view.opener = view.behind ? null : usual;
  const seats = Array.from({ length: n }, (_, i) => n - 1 - i);
  const option = (value, textContent, selected) => el('option', { value, textContent, selected });
  $('r-position').replaceChildren(...seats.map((b) => option(b, core.positionName(n, b), b === view.behind)));
  const openers = seats.filter((b) => b > view.behind);
  const entries = ['raise', ...(view.game === 'mtt' ? ['jam'] : []), ...(core.isDuel(n) ? ['limp'] : [])];
  if (!entries.includes(view.entry)) view.entry = 'raise';
  $('r-scene').replaceChildren(
    ...(view.behind ? [option('', '最初に入る', view.opener === null)] : []),
    ...entries.flatMap((entry) => openers.map((b) => option(`${b} ${entry}`, `${core.positionName(n, b)} が${ENTRY[entry]}`, b === view.opener && entry === view.entry))),
  );
}

// 1つの種類の、2人の卓かそれ以外かの片方の記録だけで出した推定。2人の卓のゆるさは、ほかの人数のゆるさの手がかりにならない。
// 基準を読めなければ model と list は null
function analyze(game, size, id) {
  const hands = core.handsOf(state.hands, game).filter((h) => core.isDuel(h.order.length) === core.isDuel(size));
  const model = BASELINES[game] && range.fit(range.scenesOf(hands, id), BASELINES[game]);
  return { game, size, raw: core.stats(hands, id), model, list: model && range.metrics(model, seatsShown(size), game === 'mtt' ? view.depth : undefined) };
}
const handsAfter = () => (view.after === 'both' ? state.hands : core.handsOf(state.hands, view.after));

function renderPlayer(p) {
  $('r-name').textContent = p.name;
  $('r-note').textContent = p.note;
  $('r-note').hidden = !p.note;
  const ring = core.isDuel(view.size) ? 9 : view.size;
  const found = core.GAMES.flatMap((g) => [ring, 2].map((size) => analyze(g, size, p.id)));
  const foundAt = (game, n) => found.find((x) => x.game === game && core.isDuel(x.size) === core.isDuel(n));
  const played = found.filter((x) => x.raw.n);
  const shown = foundAt(view.game, view.size);
  const hands = handsAfter();
  const faced = tendency.faced(hands, p.id);
  const streets = tendency.streets(hands, p.id);
  renderGlance(played.length ? played : [shown], core.stats(hands, p.id).n, faced.duel);
  renderAnalysis(shown, tendency.history(state.hands, p.id));
  $('r-after').hidden = new Set(played.map((x) => x.game)).size < 2;
  $('after-games').replaceChildren(...Object.entries({ both: '両方', ...GAME }).map(([g, label]) => choice(label, view.after === g, () => { view.after = g; view.allHands = false; render(); })));
  renderHistory(tendency.history(hands, p.id), p.id, foundAt);
  renderStreets(streets);
  renderFaced(faced, streets[0].faced);
}

// ---- ひと目で分かる欄。言い切れる傾向だけ ----

// found は種類ごとの推定、seen と duel はフロップ以降に使う記録の、ハンド数と1対1で打たれた対応
function renderGlance(found, seen, duel) {
  const said = (title, fact, tip) => el('li', {}, el('strong', { textContent: title }), `（${fact}）`, el('div', { textContent: `対策: ${tip}` }));
  const soon = (items) => (items.length ? [el('li', { textContent: `まだ言い切れない。いまのままなら、${items.map(([name, need]) => `${name}はあと${need}ハンドほど`).join('、')}で言える見込み` })] : []);
  const lines = (rows) => el('ul', { className: 'plain' }, ...(rows.length ? rows : [el('li', { textContent: 'いまの記録では言い切れる傾向なし' })]));
  const isSplit = found.some((x) => core.isDuel(x.size));
  const preflop = ({ game, size, raw, model, list }) => {
    const title = el('h3', { textContent: `プリフロップ（${GAME[game]}${isSplit ? `・${core.isDuel(size) ? '2人の卓' : '3人以上の卓'}` : ''}の${raw.n}ハンド）` });
    const cannot = !list ? '基準のファイルを読めなかったので、出せません。' : hasNoBase(list) ? `${NO_BASE[game]}言えません。` : '';
    if (cannot) return [title, el('p', { textContent: cannot })];
    const gaps = range.gaps(list);
    const near = range.handsNeeded(list, model.seen).filter((x) => !gaps.some((g) => g.key === x.key));
    return [title, lines([
      ...gaps.map((g) => said(`${METRIC[g.key]}が${SIDE[g.side]}`, `実測 ${g.k}/${g.n}`, TIPS[g.key][g.side])),
      ...soon(near.map((x) => [METRIC[x.key], x.need])),
    ])];
  };
  const word = FOLDS[tendency.foldWord(duel.fold, duel.n)];
  const need = tendency.foldNeeds(duel.fold, duel.n, seen);
  $('r-glance').replaceChildren(
    ...found.flatMap(preflop),
    el('h3', { textContent: `フロップ以降${view.after === 'both' ? '' : `（${GAME[view.after]}だけ）`}` }),
    lines([
      ...(word ? [said(word.title, `1対1で打たれた${duel.n}回のうち、降りたのは${duel.fold}回`, word.tip)] : []),
      ...soon(need ? [['打たれたときの降り方', need]] : []),
    ]),
    el('p', { className: 'sub', textContent: `1対1で打たれたとき、降りる割合が${pct(tendency.FOLDS_TOO_MUCH)}を超える人にはポット以下のブラフが降ろすだけで得になり、${pct(tendency.FOLDS_TOO_LITTLE)}を下回る人にはハーフポット以上のブラフが降ろすだけでは得にならない、という算数の線で言っています。` }),
  );
}

// ---- 見えた手の一覧 ----

function renderHistory(past, id, foundAt) {
  const seen = past.filter((x) => x.hand);
  const all = view.isSeenOnly ? seen : past;
  $('show-seen').textContent = `見えた手だけ（${seen.length}）`;
  $('show-every').textContent = `全部（${past.length}）`;
  $('show-seen').setAttribute('aria-pressed', String(view.isSeenOnly));
  $('show-every').setAttribute('aria-pressed', String(!view.isSeenOnly));
  const rows = (view.allHands ? all : all.slice(0, HANDS_AT_FIRST)).map((x) => handRow(x, id, foundAt(x.h.setup.game, x.h.order.length).model));
  $('r-hand-list').replaceChildren(...(rows.length ? rows : [el('li', { textContent: view.isSeenOnly ? '見えた手の記録はまだありません。' : 'ボードやフロップ以降の記録はまだありません。' })]));
  $('r-hand-more').hidden = all.length <= HANDS_AT_FIRST || view.allHands;
  $('r-hand-more').textContent = `残り${all.length - rows.length}件を開く`;
}

// リンプにチェックした BB。表はレイズする手だけなので、持っていた手を表と比べない
const isChecked = (scene) => scene.kind === 'limped' && scene.act === 'call';

function handRow({ h, hand, suit, scene, streets }, id, model) {
  const { isIcm } = h.setup;
  const isOut = model && hand && scene && !isIcm && scene.kind !== 'other' && !isChecked(scene) && range.isOutside(model, scene, hand);
  const facts = [scene && where(scene), core.actionLabel(h, id) || 'チェック', h.jams.includes(id) && 'オールイン', isIcm && '入賞の直前・決勝卓'].filter(Boolean).join('・');
  return el(
    'li',
    { className: 'metric' },
    el('strong', {}, hand ?? '手は見ていない', ...(suit ? [' ', suitMark(suit)] : [])),
    el('span', { textContent: `${facts}${isOut ? '＝推定の外' : ''}` }),
    ...streets.flatMap(({ cards, acts, held }, i) => {
      const did = didText(acts);
      if (!cards.length && !did) return [];
      return [el('span', {}, `${STREET[i]} `, ...(cards.length ? [boardMarks(cards)] : []), did && `: ${held ? `${held.text}で` : ''}${did}`)];
    }),
    ...(hand ? [el('button', { textContent: 'この手で勝率を計算', onclick: () => equity.openHand(h, id, state.players, chosenRange) })] : []),
  );
}

function didText(acts) {
  if (!acts) return '';
  if (acts.bet) return `${acts.isCbet ? 'Cベット' : 'ベット'}${acts.reply ? `し、レイズに${RESPONSE[acts.reply]}` : ''}`;
  if (tendency.isCheckRaise(acts)) return 'チェックレイズ';
  return [acts.bet === false && 'チェック', acts.response && RESPONSE[acts.response]].filter(Boolean).join('して');
}

// 表の印から、そのハンドへ
function jumpTo(h) {
  if (view.after !== h.setup.game) view.after = 'both';
  const at = tendency.history(handsAfter(), view.id).filter((x) => x.hand).findIndex((x) => x.h === h);
  view.isSeenOnly = true;
  view.allHands ||= at >= HANDS_AT_FIRST;
  render();
  const row = $('r-hand-list').children[at];
  row.classList.add('jumped');
  row.tabIndex = -1;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: 'center' });
}

// ---- フロップ以降の数字 ----

const span = ({ k, n }) => {
  if (!n) return '記録なし';
  const { lo, hi } = tendency.rateBand(k, n);
  return `${k}/${n}（${pct(k / n)}・幅 ${Math.round(lo * 100)}〜${pct(hi)}）`;
};
const answers = (r) => core.RESPONSES.map((x) => `${RESPONSE[x]} ${ratio(r[x], r.n)}`).join('・');
const fact = (label, text) => el('li', { className: 'metric' }, el('strong', { textContent: label }), el('span', { textContent: text }));

function renderStreets(streets) {
  $('r-streets').replaceChildren(...streets.flatMap((s, i) => {
    const total = { bet: s.bet.k, check: s.bet.n - s.bet.k, fold: s.faced.fold, call: s.faced.call, raise: s.faced.raise };
    const only = i ? '。記録した回のみ' : '';
    const held = tendency.ACTIONS.flatMap((a) => {
      const kinds = Object.entries(s.held[a]).sort((x, y) => y[1] - x[1]);
      const n = kinds.reduce((sum, [, k]) => sum + k, 0);
      return n ? [`${STREET[i]}の${ACTION[a]} ${total[a]}回中${n < total[a] ? `、見えた${n}回` : ''}: ${kinds.map(([name, k]) => `${name}${k}`).join('・')}`] : [];
    });
    const rows = [
      s.bet.n && fact('打つ・チェック', `打った ${span(s.bet)}・チェック ${ratio(total.check, s.bet.n)}${only}`),
      s.again.n && fact(AGAIN[i], `${span(s.again)}${only}`),
      s.faced.n && fact('打たれたとき', `${answers(s.faced)}${s.checkRaise.n ? `。チェックした後では、チェックレイズ ${ratio(s.checkRaise.k, s.checkRaise.n)}` : ''}`),
      s.reraised.n && fact('打ってレイズされたとき', answers(s.reraised)),
      held.length && el('li', { className: 'metric' }, el('strong', { textContent: '見えた手だけの内訳' }), ...held.map((t) => el('span', { textContent: t }))),
    ].filter(Boolean);
    return [el('h3', { textContent: STREET[i] }), rows.length ? el('ul', { className: 'plain' }, ...rows) : el('p', { textContent: '記録なし' })];
  }));
}

// ひと目で分かる欄の元の数。Cベットへの対応は、フロップの数字と違うときだけ
function renderFaced({ duel, cbet }, flop) {
  $('r-faced').replaceChildren(
    fact('1対1で打たれて降りた（3つのストリートの合計）', span({ k: duel.fold, n: duel.n })),
    ...(cbet.n && cbet.n !== flop.n ? [fact('フロップのうち、Cベットに', answers(cbet))] : []),
  );
}

function renderAnalysis({ game, size, raw, model, list }, past) {
  const n = seatsShown(size);
  const isMtt = game === 'mtt';
  const isDuel = core.isDuel(size);
  $('r-game').value = game;
  $('r-size').value = size;
  $('r-depth-box').hidden = !isMtt;
  $('r-depth').replaceChildren(...core.DEPTHS.map((d) => el('option', { value: d, textContent: `${d}BB`, selected: d === view.depth })));
  const pooled = [isMtt && 'スタックの深さ', !isDuel && '3人以上なら卓の人数'].filter(Boolean).join('と、');
  $('r-source').textContent = `${GAME[game]}・${isDuel ? '2人の卓' : '3人以上の卓'}の記録 ${raw.n}ハンドだけで出しています。${pooled && `${pooled}が違っても、GTO から同じだけずれると仮定して、記録をまとめています。`}`;
  $('r-range').hidden = $('r-gto').hidden = $('r-baseline').hidden = !model;
  chosenRange = null;
  if (!model) return;
  renderSelects(n);
  const scene = {
    kind: view.opener === null ? 'first' : view.entry === 'limp' ? 'limped' : 'face', n, behind: view.behind, opener: view.opener ?? undefined,
    ...(isMtt && { depth: view.depth, isJam: view.opener !== null && view.entry === 'jam' }),
  };
  renderChart(model, scene, past.filter((x) => x.h.setup.game === game && core.isDuel(x.h.order.length) === isDuel && !x.h.setup.isIcm));
  renderGaps(list, model.seen, game);
  $('r-range-note').hidden = !isMtt && !isDuel;
  $('r-range-note').textContent = `比べる相手は、GTO の値そのものでなく、${premisesOf(game, size)}まで入れた幅です。その外に出たときだけ、ずれと言います。`;
  $('r-metrics').replaceChildren(...list.map((m) => el(
    'div',
    { className: 'metric' },
    el('strong', { textContent: METRIC[m.key] }),
    el('span', { textContent: metricText(m, isMtt, isDuel) }),
  )));
  const uncovered = list.find((m) => m.key === 'enter').uncovered;
  $('r-excluded').textContent = [
    model.other && `リンプや複数人が絡んだ${model.other}回は、基準と比べられないので上の数字に入れていません。`,
    uncovered && `GTO の基準が無い場面の${uncovered}回は、数字の行から外しています。`,
    model.icm && `入賞の直前・決勝卓の${model.icm}回は、GTO と比べず、推定にも使っていません。`,
    raw.n && `すべての場面の実測: 参加 ${raw.vpip}/${raw.n}・レイズ ${raw.pfr}/${raw.n}・リンプ ${raw.limp}/${raw.n}・3ベット ${raw.tb}/${raw.tbN}`,
  ].filter(Boolean).join(' ');
  sources.renderPremise(game, size, view.depth);
}

let chosenRange = null; // 表に出ている推定。勝率の計算へ渡す
function renderChart(model, scene, past) {
  const rate = range.sceneRate(model, scene);
  $('r-table').hidden = !rate;
  if (!rate) {
    $('r-rate').textContent = 'この場面の基準はありません。推定レンジも出せません。';
    $('r-caution').textContent = '';
    return;
  }
  chosenRange = { who: state.players[view.id].name, where: `${scene.depth ? '' : `${GAME.cash}・`}${where(scene)}`, act: scene.isJam ? 'call' : 'raise', rate };
  const cells = new Map(range.chart(rate).map((c) => [c.hand, c]));
  // 手ごとの、いちばん新しいハンド
  const marked = new Map(past.filter((x) => x.hand && x.scene?.kind === scene.kind && x.scene.isJam === scene.isJam && !isChecked(x.scene)).reverse().map((x) => [x.hand, x.h]));
  const isLimped = scene.kind === 'limped';
  const marks = isLimped ? (view.diff ? { ...DIFFS, same: ['・', 'GTO でレイズする手'] } : { raise: KINDS.raise, maybe: KINDS.maybe }) : view.diff ? DIFFS : KINDS;
  $('show-range').setAttribute('aria-pressed', String(!view.diff));
  $('show-diff').setAttribute('aria-pressed', String(view.diff));
  const rows = Array.from({ length: 13 }, (_, r) => el('tr', {}, ...Array.from({ length: 13 }, (_, c) => {
    const hand = core.handAt(r, c);
    const kind = cells.get(hand)[view.diff ? 'diff' : 'kind'];
    const inside = [el('span', { textContent: hand.slice(0, 2) }), el('span', { className: 'mark', textContent: marks[kind]?.[0] ?? '' })];
    const td = el('td', {}, ...(marked.has(hand) ? [el('button', {}, ...inside)] : inside));
    td.dataset.kind = kind;
    td.dataset.hand = hand;
    td.dataset.seen = String(marked.has(hand));
    (marked.has(hand) ? td.firstChild : td).setAttribute('aria-label', [hand, marks[kind]?.[1] ?? (isLimped ? 'チェックの見込み' : '入らない見込み'), marked.has(hand) && '見えた手。押すとハンドへ'].filter(Boolean).join(' '));
    return td;
  })));
  $('chart').tBodies[0].replaceChildren(...rows);
  const noBase = !rate.gto;
  const part = (band, of) => `${guess(band)}・${noBase ? '基準なし' : `GTO ${pct(rate.gto[of])}`}`;
  const isSplitOpen = core.isDuel(scene.n) && scene.kind === 'first' && !noBase;
  $('r-rate').textContent = view.diff && noBase
    ? '基準なし。この場面の GTO の基準が無いので、比べられません。'
    : isLimped ? `レイズ ${part(rate.raise, 'raise')} ／ 残りはチェック`
      : `参加 ${part(rate.enter, 'enter')} ／ うちレイズ ${isSplitOpen ? guess(rate.raise) : part(rate.raise, 'raise')}`;
  $('r-caution').textContent = noBase ? '' : cautionOf(rate.gto, scene);
  const item = (kind, [mark, label]) => {
    const key = el('span', { className: 'key', textContent: mark });
    key.dataset.kind = kind;
    return el('li', {}, key, label);
  };
  const seenKey = el('span', { className: 'key' });
  seenKey.dataset.seen = 'true';
  $('chart').onclick = (e) => {
    const hand = seenNear(e);
    if (hand) jumpTo(marked.get(hand));
  };
  $('legend').replaceChildren(...Object.entries(marks).map(([k, m]) => item(k, m)), el('li', {}, seenKey, '見えた手（実物）。押すとハンドへ'));
}

// 表のマスは指より小さいので、押した所にいちばん近い印を選ぶ。キーボードで押したときは位置が無い
function seenNear(e) {
  const own = e.target.closest('[data-seen="true"]');
  if (own) return own.dataset.hand;
  const far = (td) => {
    const r = td.getBoundingClientRect();
    return Math.hypot(e.clientX - (r.left + r.right) / 2, e.clientY - (r.top + r.bottom) / 2);
  };
  const near = [...$('chart').querySelectorAll('[data-seen="true"]')].filter((td) => far(td) <= 32).sort((a, b) => far(a) - far(b));
  return near[0]?.dataset.hand;
}

function renderGaps(list, seen, game) {
  const found = range.gaps(list);
  const skipped = (g) => list.find((m) => m.key === g.key).n - g.n;
  if (found.length) {
    $('r-gaps').replaceChildren(el('ol', {}, ...found.map((g) => el(
      'li',
      {},
      el('strong', { textContent: `${METRIC[g.key]}が${SIDE[g.side]}` }),
      el('div', { textContent: `GTO ${g.isEdge ? `は${g.side === 'low' ? '低く' : '高く'}見ても ` : ''}${pct(g.gto)} に対し${guess(g)}・実測 ${g.k}/${g.n}${skipped(g) ? `（基準の弱い場面の${skipped(g)}回を除く）` : ''}` }),
    ))));
    return;
  }
  const text = [];
  if (hasNoBase(list)) {
    text.push(`${NO_BASE[game]}ずれは出せません。${game === 'cash' ? '推定だけ見られます。' : ''}`);
  } else {
    text.push('まだ言えるずれはありません。');
    if (seen < range.FIRST_LOOK) text.push(`まず${range.FIRST_LOOK}ハンドほど記録すると、傾向が見え始めます。`);
    else if (!range.handsNeeded(list, seen).length) text.push(`いまのままなら、${range.MAX_WAIT}ハンド足しても言えるずれは出ない見込みです。`);
  }
  $('r-gaps').replaceChildren(...text.map((t) => el('p', { textContent: t })));
}

// ---- 押したときの動き ----

const sources = baselineView({ el, gameName: GAME, baselines: BASELINES });
const equity = equityView({ el, choice, cardMark, suitMark, boardMarks, pickCards, pickHand });
$('equity-range').onclick = () => equity.openRange(chosenRange);

$('save').onclick = () => finish(true);
$('skip').onclick = () => finish(false);
$('undo').onclick = () => {
  const before = JSON.stringify(state.setup);
  core.undo(state);
  openStreets = new Set();
  commit();
  say(`1つ前のハンドに戻しました${before === JSON.stringify(state.setup) ? '' : '。卓の種類やスタックも、そのときの物に戻しています'}`);
};
$('game').onchange = () => { core.setGame(state, $('game').value); commit(); };
$('icm').onclick = () => { core.toggleIcm(state); commit(); };
$('count').onchange = () => { core.resize(state, Number($('count').value)); commit(); };
$('board').onclick = () => pickCards(draftBoard);
$('board-clear').onclick = () => { picking.clear(); renderBoardSheet(); };
$('r-hand-more').onclick = () => { view.allHands = true; render(); };
$('show-seen').onclick = () => { view.isSeenOnly = true; view.allHands = false; render(); };
$('show-every').onclick = () => { view.isSeenOnly = false; view.allHands = false; render(); };
$('help').onclick = () => $('help-sheet').showModal();
$('end-table').onclick = () => $('end-sheet').showModal();
$('end-ok').onclick = () => { $('end-sheet').close(); state.mode = 'review'; view.id = null; commit(); scrollTo(0, 0); };
$('back-table').onclick = () => { state.mode = 'table'; commit(); scrollTo(0, 0); };

$('p-name').onchange = $('p-note').onchange = savePlayerText;
$('player-sheet').addEventListener('close', () => { savePlayerText(); sheet = null; });
$('p-move').onchange = () => {
  if ($('p-move').value === '') return;
  savePlayerText();
  core.move(state, sheet.seat, Number($('p-move').value));
  $('player-sheet').close();
};
$('p-depth').onchange = () => { core.setSeatDepth(state, sheet.seat, Number($('p-depth').value) || null); commit(); };
$('p-button').onclick = () => { core.setButton(state, sheet.seat); $('player-sheet').close(); };
$('p-leave').onclick = () => { savePlayerText(); core.leave(state, sheet.seat); $('player-sheet').close(); };
$('p-delete').onclick = () => {
  const b = $('p-delete');
  if (!b.dataset.armed) {
    b.dataset.armed = '1';
    b.textContent = 'もう一度押すと消えます（元に戻せません）';
    return;
  }
  delete state.players[sheet.id];
  sheet = null;
  view.id = null;
  $('player-sheet').close();
  commit();
};
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

$('search').oninput = renderList;
$('to-list').onclick = () => { view.id = null; render(); scrollTo(0, 0); };
$('r-edit').onclick = () => openPlayer(view.id, null);
$('r-position').onchange = () => { view.behind = Number($('r-position').value); render(); };
$('r-scene').onchange = () => {
  const { value } = $('r-scene');
  view.opener = value === '' ? null : parseInt(value, 10);
  if (value) view.entry = value.split(' ')[1];
  render();
};
$('r-game').onchange = () => { view.game = $('r-game').value; view.depth = usualDepth(view.id); render(); };
$('r-size').onchange = () => { view.size = Number($('r-size').value); render(); };
$('r-depth').onchange = () => { view.depth = Number($('r-depth').value); render(); };
$('show-range').onclick = () => { view.diff = false; render(); };
$('show-diff').onclick = () => { view.diff = true; render(); };

// 保存を取り消したかはブラウザから分からないので、本人が保存できたと答えたときだけ、書き出し済みにする。
// 書き出した時刻はファイルにも入れる。読み込んだ端末で、書き出し済みの分をもう一度促さないため
$('export').onclick = $('backup-due-export').onclick = () => {
  const exportedAt = Date.now();
  download(store.encode({ ...state, exportedAt }), 'poker-log');
  $('export-ok').onclick = () => { state.exportedAt = exportedAt; $('export-sheet').close(); commit(); };
  $('export-sheet').showModal();
};
$('home-guide-close').onclick = () => { state.homeGuideClosed = true; commit(); };
$('import-button').onclick = () => $('import').click();
$('import').onchange = async () => {
  const file = $('import').files[0];
  $('import').value = '';
  if (!file) return;
  const got = store.decode(await file.text().catch(() => ''));
  if (got.error) {
    say(got.error === 'version' ? '読み込めませんでした。このアプリの別の版で作られたファイルです' : '読み込めませんでした。このアプリで書き出したファイルを選んでください');
    return;
  }
  $('import-text').textContent = `いまの${state.hands.length}ハンドを消して、バックアップの${got.state.hands.length}ハンドに置き換えます。`;
  $('import-ok').onclick = () => {
    state = { ...got.state, mode: 'review', homeGuideClosed: state.homeGuideClosed };
    view.id = null;
    $('import-sheet').close();
    commit();
    say('バックアップを読み込みました');
  };
  $('import-sheet').showModal();
};

$('blocked-export').onclick = () => download(blockedText, 'poker-log-unread');
$('blocked-new').onclick = () => {
  if (store.setAside()) start();
  else say('別に残せませんでした。先に書き出してください');
};

// 勝率の計算だけのタブ。記録は読まず、書かない。閉じると記録のほうへ戻る
function startEquityTab() {
  document.title = `勝率の計算 | ${document.title}`;
  document.body.classList.add('equity-tab');
  equity.openEmpty();
  $('equity-sheet').addEventListener('cancel', (e) => { if (e.target === $('equity-sheet')) e.preventDefault(); });
  $('equity-sheet').addEventListener('close', (e) => { if (e.target === $('equity-sheet')) location.replace('./'); });
}

$('count').replaceChildren(...core.SEAT_COUNTS.map((n) => el('option', { value: n, textContent: `${n}席` })));
$('r-size').replaceChildren(...core.TABLE_SIZES.map((size) => el('option', { value: size, textContent: SIZE[size] })));
buildBoardGrid();
if (new URLSearchParams(location.search).has('equity')) startEquityTab();
else {
  store.onOtherTab(() => {
    for (const d of document.querySelectorAll('dialog[open]')) {
      sheet = null;
      d.close();
    }
    start();
  });
  start();
}
navigator.storage?.persist?.();
navigator.serviceWorker?.register('./sw.js');
