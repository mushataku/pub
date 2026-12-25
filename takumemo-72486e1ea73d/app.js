import * as core from './core.js';
import * as range from './range.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
// 読めなくても記録は続けられるように、失敗を null で受けて分析の画面で知らせる
const baseline = await import('./baseline.js').then((m) => m.BASELINE ?? null, () => null);

// 自分（席1）を手前の中央に置き、そこから時計回り。[列, 行]
const LAYOUT = {
  6: [[2, 3], [1, 3], [1, 1], [2, 1], [3, 1], [3, 3]],
  8: [[2, 3], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3]],
  9: [[2, 4], [1, 4], [1, 3], [1, 2], [1, 1], [3, 1], [3, 2], [3, 3], [3, 4]],
  10: [[2, 4], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [3, 4]],
};
const RESPONSE = { fold: '降りた', call: 'コール', raise: 'レイズ' };
const KINDS = { raise: ['●', 'レイズしそう'], call: ['○', 'コールしそう'], maybe: ['△', 'あり得る'] };
const DIFFS = { wide: ['＋', 'GTO より広い'], tight: ['−', 'GTO より狭い'], same: ['・', 'GTO で入る手'] };
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_NAME = { s: 'スペード', h: 'ハート', d: 'ダイヤ', c: 'クラブ' };
const BOARDS_AT_FIRST = 20;
const METRIC = { enter: '参加', open: '最初のレイズ', threeBet: '3ベット', coldCall: 'レイズへのコール' };
const TIPS = {
  enter: { high: '弱い手でも入ってくる。強い手は大きめに打って、コールさせる。', low: '入ってくる手が強い。参加してきたら、弱めの手では付き合わない。' },
  open: { high: '開くレンジが広い。3ベットとコールを増やす。', low: 'レイズは強い手に寄っている。境目の手は降りる。' },
  threeBet: { high: '打ち返しが多い。開く手を絞り、強い手は降りずに受ける。', low: '3ベットは強い手に寄っている。境目の手は降りる。' },
  coldCall: { high: 'レイズに降りない。強い手のレイズを大きくし、ブラフを減らす。', low: 'レイズに受けてこない。この人が後ろにいるときは、開く手を広げる。' },
};

let state = null; // 読めない記録があるときは null のまま。書き込まない
let blockedText = '';
let view = { id: null, behind: 2, opener: null, diff: false, allBoards: false }; // 分析で見ている相手と場面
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
const pct = (x) => `${Math.round(x * 100)}%`;
const ratio = (k, n) => (n ? `${k}/${n}（${pct(k / n)}）` : '記録なし');
const guess = (b) => `推定 ${pct(b.mid)}（${Math.round(b.lo * 100)}〜${pct(b.hi)}）`;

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
  const d = state.draft;
  const seats = core.participants(state);
  const raiser = core.lastRaiser(d);
  const act = (fn) => () => { fn(); commit(); };
  const rows = seats.map((i) => {
    const name = state.players[state.seats[i]].name;
    const buttons = [];
    let ask = '';
    if (i === raiser && seats.length > 1) {
      ask = 'Cベットは？';
      buttons.push(
        choice('打った', d.cbet === true, act(() => core.tapCbet(state, true)), `${name} Cベットを打った`),
        choice('打たず', d.cbet === false, act(() => core.tapCbet(state, false)), `${name} Cベットを打たず`),
      );
    } else if (d.cbet) {
      ask = 'Cベットに';
      for (const r of core.RESPONSES) buttons.push(choice(RESPONSE[r], d.vs[i] === r, act(() => core.tapResponse(state, i, r)), `${name} Cベットに${RESPONSE[r]}`));
    }
    const hand = d.shown[i];
    const shown = choice(hand ?? '見えた手', Boolean(hand), () => openHand(i), `${name}の見えた手 ${hand ?? ''}`);
    shown.classList.add('shown');
    return el(
      'div',
      { className: 'post-row' },
      el('div', { className: 'post-name' }, el('span', { className: 'name', textContent: name }), el('span', { className: 'sub', textContent: ask })),
      el('div', { className: 'post-buttons' }, ...buttons, shown),
    );
  });
  $('post-rows').replaceChildren(...rows);
  $('post').hidden = rows.length === 0;
  $('board').hidden = seats.length < 2;
  $('board').replaceChildren('ボード', ...(d.board.length ? [boardMarks(d.board)] : []));
}

function renderBoardSheet() {
  const board = state.draft.board;
  const full = board.filter(Boolean).length === core.BOARD_SIZE;
  for (const b of $('board-grid').querySelectorAll('button')) {
    const on = board.includes(b.dataset.card);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = full && !on;
  }
  $('board-now').replaceChildren(board.length ? boardMarks(board) : 'まだ選んでいません');
  $('board-clear').disabled = !board.length;
}

function buildBoardGrid() {
  $('board-grid').replaceChildren(...[...core.SUITS].map((suit) => el('div', { className: 'suit-block' }, ...core.CARDS.filter((c) => c[1] === suit).map((card) => {
    const b = el('button', { onclick: () => { core.tapCard(state, card); commit(); renderBoardSheet(); } }, cardMark(card));
    b.dataset.card = card;
    b.setAttribute('aria-label', `${SUIT_NAME[suit]}の${card[0]}`);
    return b;
  }))));
}

function openHand(seat) {
  $('hand-title').textContent = `${state.players[state.seats[seat]].name}の手`;
  const set = (hand) => () => { core.setShown(state, seat, hand); $('hand-sheet').close(); commit(); };
  $('hand-grid').replaceChildren(...core.HANDS.map((h) => choice(h, state.draft.shown[seat] === h, set(h))));
  $('hand-clear').onclick = set(null);
  $('hand-sheet').showModal();
  $('hand-frame').scrollTo(0, 0);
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
  $('baseline-unread').hidden = Boolean(baseline);
  renderCredits();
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
      { className: 'player', onclick: () => { view = { ...view, id: p.id, allBoards: false }; render(); scrollTo(0, 0); } },
      el('span', { className: 'player-name', textContent: p.name }),
      el('span', { textContent: `${n}ハンドの記録` }),
      el('span', { className: 'sub', textContent: p.note }),
    ));
  $('players').replaceChildren(...(rows.length ? rows : [el('p', { textContent: '当てはまる人がいません。別の言葉で探してください。' })]));
}

function renderSelects(n) {
  view.behind = Math.min(view.behind, n - 1);
  if (view.opener === null && view.behind === 0) view.opener = 2;
  if (view.opener !== null && (view.opener <= view.behind || view.opener >= n)) view.opener = view.behind ? null : 2;
  const seats = Array.from({ length: n }, (_, i) => n - 1 - i);
  const option = (value, textContent, selected) => el('option', { value, textContent, selected });
  $('r-position').replaceChildren(...seats.map((b) => option(b, core.positionName(n, b), b === view.behind)));
  $('r-scene').replaceChildren(
    ...(view.behind ? [option('', '最初に入る', view.opener === null)] : []),
    ...seats.filter((b) => b > view.behind).map((b) => option(b, `${core.positionName(n, b)} がレイズ`, b === view.opener)),
  );
}

function renderPlayer(p) {
  const raw = core.stats(state.hands, p.id);
  $('r-name').textContent = p.name;
  $('r-note').textContent = p.note;
  $('r-note').hidden = !p.note;
  const line = (label, k, of) => el('li', { textContent: `${label} ${ratio(k, of)}` });
  $('r-post').replaceChildren(
    line('Cベットを打った', raw.cbet, raw.cbetN),
    ...core.RESPONSES.map((r) => line(`Cベットに${RESPONSE[r]}`, raw[r], raw.vsN)),
  );
  renderBoards(p.id);
  $('r-analysis').hidden = $('r-baseline').hidden = !baseline;
  if (baseline) renderAnalysis(p, raw);
}

// 打ち方や見えた手と同じ場面の言い方
function where(s) {
  const at = core.positionName(s.n, s.behind);
  if (s.kind === 'other') return `${at}・リンプや複数人の場面`;
  return `${at}・${s.kind === 'first' ? '最初に入る' : `${core.positionName(s.n, s.opener)} がレイズ`}`;
}

function renderBoards(id) {
  const all = core.boardHands(state.hands, id);
  const rows = (view.allBoards ? all : all.slice(0, BOARDS_AT_FIRST)).map((h) => {
    const after = id === core.lastRaiser(h)
      ? h.cbet !== null && `Cベットを${h.cbet ? '打った' : '打たず'}`
      : h.vs[id] && `Cベットに${RESPONSE[h.vs[id]]}`;
    const facts = [`${where(core.sceneOf(h, id))}・${core.actionLabel(h, id)}`, after, h.shown[id] && `見えた手 ${h.shown[id]}`];
    return el('li', { className: 'metric' }, boardMarks(h.board), el('span', { textContent: facts.filter(Boolean).join(' ／ ') }));
  });
  $('r-boards').hidden = !all.length;
  $('r-board-list').replaceChildren(...rows);
  $('r-board-more').hidden = rows.length === all.length;
  $('r-board-more').textContent = `残り${all.length - rows.length}件を開く`;
}

function renderAnalysis(p, raw) {
  const n = state.seats.length;
  const model = range.fit(range.scenesOf(state.hands, p.id), baseline);
  const list = range.metrics(model, n);
  renderSelects(n);
  const scene = { kind: view.opener === null ? 'first' : 'face', n, behind: view.behind, opener: view.opener ?? undefined };
  renderChart(p, model, scene);
  renderGaps(list, model.seen);
  $('r-metrics').replaceChildren(...list.map((m) => el(
    'div',
    { className: 'metric' },
    el('strong', { textContent: METRIC[m.key] }),
    el('span', { textContent: `${m.gto === null ? '基準なし・' : `GTO ${pct(m.gto)} に対し`}${guess(m)}・実測 ${m.n ? `${m.k}/${m.n}` : '記録なし'}${m.weak ? '（この基準はコールが少なめ。多くてもずれとは限りません）' : ''}` }),
  )));
  const uncovered = list.find((m) => m.key === 'enter').uncovered;
  $('r-excluded').textContent = [
    model.other && `リンプや複数人が絡んだ${model.other}回は、基準と比べられないので上の数字に入れていません。`,
    uncovered && `GTO の基準が無い場面の${uncovered}回は、数字の行から外しています。`,
    raw.n && `すべての場面の実測: 参加 ${raw.vpip}/${raw.n}・レイズ ${raw.pfr}/${raw.n}・リンプ ${raw.limp}/${raw.n}・3ベット ${raw.tb}/${raw.tbN}`,
  ].filter(Boolean).join(' ');
  renderBaseline(n);
}

// 基準が弱く、ずれと言わない側があるときの断り
function cautionOf(gto) {
  if (gto.high.enter === null) return 'この場面の基準はコールが少なめです。広く参加していても、ずれとは言いません。';
  if (gto.low.enter === null) return 'オープンが大きい卓やレーキの高い卓では、GTO の参加はこれより下がります。どこまで下がるかを計算していないので、降りすぎとは言いません。';
  if (gto.low.enter < gto.enter) return `オープンが 3BB でレーキの高い卓なら、GTO の参加は ${pct(gto.low.enter)} まで下がります。それより少ないときだけ、降りすぎと言います。`;
  return '';
}

function renderChart(p, model, scene) {
  const rate = range.sceneRate(model, scene);
  const cells = new Map(range.chart(rate).map((c) => [c.hand, c]));
  const shown = core.shownHands(state.hands, p.id);
  const marked = new Set(shown.filter((x) => x.scene?.kind === scene.kind).map((x) => x.hand));
  const marks = view.diff ? DIFFS : KINDS;
  $('show-range').setAttribute('aria-pressed', String(!view.diff));
  $('show-diff').setAttribute('aria-pressed', String(view.diff));
  const rows = Array.from({ length: 13 }, (_, r) => el('tr', {}, ...Array.from({ length: 13 }, (_, c) => {
    const hand = core.handAt(r, c);
    const kind = cells.get(hand)[view.diff ? 'diff' : 'kind'];
    const td = el('td', {}, el('span', { textContent: hand.slice(0, 2) }), el('span', { className: 'mark', textContent: marks[kind]?.[0] ?? '' }));
    td.dataset.kind = kind;
    td.dataset.hand = hand;
    td.dataset.seen = String(marked.has(hand));
    td.setAttribute('aria-label', [hand, marks[kind]?.[1] ?? '入らない見込み', marked.has(hand) && '見えた手'].filter(Boolean).join(' '));
    return td;
  })));
  $('chart').tBodies[0].replaceChildren(...rows);
  const noBase = !rate.gto;
  $('r-rate').textContent = view.diff && noBase
    ? '基準なし。この場面の GTO の基準が無いので、比べられません。'
    : `参加 ${guess(rate.enter)}・${noBase ? '基準なし' : `GTO ${pct(rate.gto.enter)}`} ／ うちレイズ ${guess(rate.raise)}・${noBase ? '基準なし' : `GTO ${pct(rate.gto.raise)}`}`;
  $('r-caution').textContent = noBase ? '' : cautionOf(rate.gto);
  const item = (kind, [mark, label]) => {
    const key = el('span', { className: 'key', textContent: mark });
    key.dataset.kind = kind;
    return el('li', {}, key, label);
  };
  const seenKey = el('span', { className: 'key' });
  seenKey.dataset.seen = 'true';
  $('legend').replaceChildren(...Object.entries(marks).map(([k, m]) => item(k, m)), el('li', {}, seenKey, '見えた手（推定でなく実物）'));

  const scened = (s) => (!s || s.kind === 'other' ? 'リンプや複数人の場面（推定の対象外）' : `${where(s)}${s.act === 'raise' ? '・レイズ' : '・コール'}`);
  $('r-shown').replaceChildren(...(shown.length ? [
    el('h3', { textContent: '見えた手' }),
    el('ul', { className: 'plain' }, ...shown.map(({ hand, scene: s }) => el('li', {
      textContent: `${hand}（${scened(s)}）${s && s.kind !== 'other' && range.isOutside(model, s, hand) ? '＝推定の外' : ''}`,
    }))),
  ] : []));
}

const FIRST_LOOK = 30; // これより少ない間の推定は、ほとんど仮の平均なので、先の見込みを言わない

function renderGaps(list, seen) {
  const found = range.gaps(list);
  const skipped = (g) => list.find((m) => m.key === g.key).n - g.n;
  if (found.length) {
    $('r-gaps').replaceChildren(el('ol', {}, ...found.map((g) => el(
      'li',
      {},
      el('strong', { textContent: `${METRIC[g.key]}が${g.side === 'high' ? '多い' : '少ない'}` }),
      el('div', { textContent: `GTO ${g.isFloor ? 'は低く見ても ' : ''}${pct(g.gto)} に対し${guess(g)}・実測 ${g.k}/${g.n}${skipped(g) ? `（基準の弱い場面の${skipped(g)}回を除く）` : ''}` }),
      el('div', { textContent: `対策: ${TIPS[g.key][g.side]}` }),
    ))));
    return;
  }
  const text = [];
  if (list.every((m) => m.gto === null)) {
    text.push('基準なし。この卓の人数の GTO の基準が無いので、ずれは出せません。推定だけ見られます。');
  } else {
    text.push('まだ言えるずれはありません。');
    const need = range.handsNeeded(list, seen);
    text.push(
      seen < FIRST_LOOK ? `まず${FIRST_LOOK}ハンドほど記録すると、傾向が見え始めます。`
        : need ? `いまの傾向が続けば、あと${need}ハンドほどで言える見込みです。`
          : 'いまの傾向は GTO に近く、300ハンド足しても言えるずれは出ない見込みです。',
    );
  }
  $('r-gaps').replaceChildren(...text.map((t) => el('p', { textContent: t })));
}

function renderCredits() {
  if (!baseline) return $('credits').replaceChildren();
  const link = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noopener noreferrer' });
  $('credits').replaceChildren(
    el('h2', { textContent: 'GTO の基準の出典' }),
    el('ul', { className: 'plain' }, ...baseline.meta.sources.map((s) => el(
      'li', {}, link(s.url, s.title), `（${s.license}）。`, link(s.dataUrl, s.dataTitle), '（', link(s.dataLicenseUrl, s.dataLicense), '）',
    ))),
    el('p', { className: 'sub', textContent: 'リンクは新しいタブで開きます。' }),
  );
}

function renderBaseline(n) {
  const title = el('h2', { textContent: 'GTO の基準の前提' });
  const table = range.baselineTable(baseline, n);
  if (!table) {
    $('r-baseline').replaceChildren(title, el('p', { textContent: '基準なし。推定の土台には、席の順番から計算した仮の値を使っています。' }));
    return;
  }
  const src = baseline.meta.sources.find((s) => s.id === table.source);
  const rows = [
    ['対象', `${n <= 6 ? 6 : 9}人卓のキャッシュゲーム${n === 6 || n === 9 ? '' : `（${n}人卓は、後ろに残る人数が同じ席で読む）`}`],
    ['スタック', `${baseline.meta.stackBb}BB`], ['レーキ', table.rake], ['オープンの大きさ', table.openBb],
    ['リンプ', table.limps ? 'あり' : 'なし'], ['解の誤差', `${table.gapBb}BB`],
    ['作り方', src.how], ['日付', src.date],
  ];
  $('r-baseline').replaceChildren(title, el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])));
}

// ---- 押したときの動き ----

$('save').onclick = () => finish(true);
$('skip').onclick = () => finish(false);
$('undo').onclick = () => { core.undo(state); commit(); say('1つ前のハンドに戻しました'); };
$('count').onchange = () => { core.resize(state, Number($('count').value)); commit(); };
$('board').onclick = () => { renderBoardSheet(); $('board-sheet').showModal(); };
$('board-clear').onclick = () => { core.clearBoard(state); commit(); renderBoardSheet(); };
$('r-board-more').onclick = () => { view.allBoards = true; render(); };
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
$('p-button').onclick = () => { state.button = sheet.seat; state.last = null; $('player-sheet').close(); };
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
$('r-scene').onchange = () => { view.opener = $('r-scene').value === '' ? null : Number($('r-scene').value); render(); };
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

store.onOtherTab(() => {
  for (const d of document.querySelectorAll('dialog[open]')) {
    sheet = null;
    d.close();
  }
  start();
});
buildBoardGrid();
start();
navigator.storage?.persist?.();
navigator.serviceWorker?.register('./sw.js');
