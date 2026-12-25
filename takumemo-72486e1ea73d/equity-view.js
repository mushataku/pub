// 勝率の計算の画面。入力は記録に残さず、開くたびに新しく始める
import { BOARD_SIZE } from './core.js';
import { BOARD_COUNTS, MOST_PLAYERS, MOST_RUNS, rangeHands } from './equity.js';
import { boardAt, combosOf } from './made.js';

const ACTS = { raise: 'レイズ', call: 'コール' };
const ENDS = { lo: '下', mid: '真ん中', hi: '上' };
const UNTIL = { 0: 'プリフロップ', 3: 'フロップ', 4: 'ターン', 5: 'リバー' };

const percent = (x) => (x * 100).toFixed(1);
const score = ({ win, lose, tie }) => `${win}勝${lose}敗${tie}分`;
const isHalf = (row) => row.win === row.lose && !row.tie;

// 部品（ボタン・札・選ぶ窓）は app.js の物を受け取る。range は { who, where, act: 最初に選んでおく行動, rate }
export function equityView({ el, choice, cardMark, suitMark, boardMarks, pickCards, pickHand }) {
  // seats の hand は null・{ cards }・{ hand, suit }（AKs の形）・{ act }（推定レンジ）のどれか
  let input = null;
  let answers = null;
  let ends = []; // answers の1つずつが、推定の幅のどこのレンジか。レンジを使わなければ1つだけ
  let isDone = false;
  let trouble = ''; // 計算できなかったときに出す文

  // ---- 計算を頼む ----

  let worker = null;
  let asked = 0;
  function ask(problems) {
    asked++;
    answers = null;
    isDone = false;
    trouble = '';
    if (!worker) {
      worker = new Worker(new URL('./equity-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.id !== asked) return;
        if (data.isFailed) trouble = '計算の途中で失敗しました。手かボードを変えるか、ページを開き直してください。';
        else ({ answers, isDone } = data);
        renderResult();
      };
      worker.onerror = () => {
        worker = null;
        trouble = '計算の部品を読めませんでした。電波のある所でページを開き直してください。';
        renderResult();
      };
    }
    worker.postMessage({ id: asked, problems });
  }

  // ---- 入力 ----

  const nameOf = (seat, i) => (seat.hand?.act ? input.range.who : seat.name ?? `${i + 1}人目`);
  const shownBoards = () => input.boards.slice(0, input.isDouble ? 2 : 1);
  const boardsNow = () => shownBoards().map((b) => b.slice(0, input.upTo ?? BOARD_SIZE));
  const canRepeat = () => !input.isDouble && boardsNow()[0].length < BOARD_SIZE;
  const runsNow = () => (input.isDouble ? 2 : canRepeat() ? input.runs : 1);
  const used = () => [...input.seats.flatMap((s) => s.hand?.cards ?? []), ...shownBoards().flat()];

  // 足りない入力。そろっていれば空
  function missing() {
    const seat = input.seats.findIndex((s) => !s.hand || (s.hand.cards && s.hand.cards.length < 2));
    if (seat >= 0) return `${nameOf(input.seats[seat], seat)}の手を選んでください。`;
    const counts = boardsNow().map((b) => b.length);
    if (counts.some((n) => !BOARD_COUNTS.includes(n))) return 'ボードは 0・3・4・5枚のどれかで計算します。フロップは3枚とも選んでください。';
    return new Set(counts).size > 1 ? '2つのボードの枚数をそろえてください。' : '';
  }

  // 推定レンジがあれば、幅の下・真ん中・上のレンジごとに1問。手の残らないレンジは飛ばす
  function problems() {
    const boards = canRepeat() ? Array(MOST_RUNS).fill(boardsNow()[0]) : boardsNow();
    const range = input.seats.find((s) => s.hand.act);
    const lists = range ? rangeHands(input.range.rate, range.hand.act) : { mid: [] };
    ends = Object.keys(lists).filter((k) => !range || lists[k].length);
    return ends.map((k) => ({
      boards,
      hands: input.seats.map(({ hand }) => (hand.cards ? [hand.cards] : hand.act ? lists[k].flatMap((h) => combosOf(h, undefined, [])) : combosOf(hand.hand, hand.suit, []))),
    }));
  }

  function change(fn) {
    fn();
    renderForm();
    ask(missing() ? [] : problems());
    renderResult();
  }
  const toggleCard = (list, card, size) => {
    const at = list.indexOf(card);
    if (at >= 0) list.splice(at, 1);
    else if (list.length < size) list.push(card);
  };
  // 選ぶ先の並びは、押すたびに get で引き直す
  const pickInto = (title, get, size, { isAutoClose = false, after = () => {} }) => pickCards({
    title,
    cards: get,
    isOff: (card) => get().length === size || used().includes(card),
    tap: (card) => { change(() => { toggleCard(get(), card, size); after(); }); return isAutoClose && get().length === size; },
    clear: () => change(() => { get().length = 0; after(); }),
  });

  // ---- 画面の骨組み ----

  const box = (className) => el('div', { className });
  const [seats, board, runs, result] = ['eq-seats', 'eq-board', 'eq-runs', 'eq-result'].map(box);
  const pot = el('input', { id: 'eq-pot', type: 'number', min: '0', inputMode: 'decimal', oninput: () => renderResult() });
  const status = el('p', { id: 'eq-status' });
  status.setAttribute('role', 'status');
  const title = el('h2', { id: 'eq-title', textContent: '勝率の計算' });
  const sheet = el('dialog', { id: 'equity-sheet' },
    el('div', { className: 'eq-head' }, title, el('button', { textContent: '閉じる', onclick: () => sheet.close() })),
    seats, board, runs,
    el('label', { htmlFor: 'eq-pot', textContent: 'ポットの額（任意。ぶれを額でも出します）' }), pot,
    el('h3', { textContent: '結果' }), status, result);
  sheet.setAttribute('aria-labelledby', 'eq-title');
  sheet.addEventListener('close', () => ask([]));
  document.body.append(sheet);

  const group = (label, className, ...buttons) => {
    const g = el('div', { className: `eq-group ${className}` }, ...buttons);
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', label);
    return g;
  };

  function handMarks(hand) {
    if (!hand || hand.cards?.length === 0) return [el('span', { className: 'sub', textContent: 'まだ選んでいません' })];
    if (hand.cards) return hand.cards.flatMap((c) => [cardMark(c), ' ']);
    if (hand.act) return [`推定レンジ（${input.range.where}・${ACTS[hand.act]}）`];
    return [hand.hand, ...(hand.suit ? [' ', suitMark(hand.suit)] : [])];
  }

  function seatRow(seat, i) {
    const name = nameOf(seat, i);
    const { hand } = seat;
    const toCards = () => {
      if (!hand?.cards) change(() => (seat.hand = { cards: [] }));
      pickInto(`${name}の手`, () => seat.hand.cards, 2, { isAutoClose: true });
    };
    const toShape = () => pickHand(`${name}の手`, hand?.hand, (h) => { document.getElementById('hand-sheet').close(); change(() => (seat.hand = { hand: h })); });
    const isTaken = input.seats.some((s) => s !== seat && s.hand?.act);
    const toRange = choice('推定レンジ', Boolean(hand?.act), () => change(() => (seat.hand = { act: hand?.act ?? input.range.act })), `${name} 推定レンジ`);
    toRange.disabled = !input.range || isTaken;
    return el('div', { className: 'eq-seat' },
      el('div', { className: 'eq-name' }, el('strong', { textContent: name }), el('span', { className: 'eq-hand' }, ...handMarks(hand))),
      group(`${name}の手の入れ方`, 'three',
        choice('カード2枚', Boolean(hand?.cards), toCards, `${name} カード2枚`),
        choice('AKs の形', Boolean(hand?.hand), toShape, `${name} AKs の形`),
        toRange),
      ...(hand?.act ? [group(`${name}がした行動`, 'two', ...Object.entries(ACTS).map(([act, label]) => choice(`${label}した`, hand.act === act, () => change(() => (hand.act = act)))))] : []),
      ...(input.seats.length > 2 ? [el('button', { textContent: `${name}を外す`, onclick: () => change(() => input.seats.splice(i, 1)) })] : []));
  }

  function renderForm() {
    const longest = Math.min(...shownBoards().map((b) => b.length));
    seats.replaceChildren(...input.seats.map(seatRow),
      ...(input.seats.length < MOST_PLAYERS ? [el('button', { textContent: '＋ 人を足す', onclick: () => change(() => input.seats.push({ hand: null })) })] : []),
      ...(input.range ? [] : [el('p', { className: 'sub', textContent: '推定レンジは、相手の画面の「この推定レンジで勝率を計算」から開くと使えます。' })]));
    board.replaceChildren(el('h3', { textContent: 'ボード' }),
      group('ボードの数', 'two',
        choice('ボード1つ', !input.isDouble, () => change(() => { input.isDouble = false; input.boards[1] = []; input.upTo = null; })),
        choice('ダブルボード', input.isDouble, () => change(() => { input.isDouble = true; input.upTo = null; }))),
      ...shownBoards().map((cards, i) => {
        const name = input.isDouble ? `ボード${i + 1}` : 'ボード';
        return el('button', { className: 'eq-cards', onclick: () => pickInto(name, () => input.boards[i], BOARD_SIZE, { after: () => (input.upTo = null) }) }, `${name} `, cards.length ? boardMarks(cards) : '（まだ開いていない）');
      }),
      ...(longest >= 3 ? [
        el('p', { className: 'sub', textContent: 'どこまで開いた時点の勝率を見るか' }),
        group('どこまで開いた時点か', 'four', ...BOARD_COUNTS.map((n) => {
          const b = choice(UNTIL[n], boardsNow().every((x) => x.length === n), () => change(() => (input.upTo = n)));
          b.disabled = n > longest;
          return b;
        })),
      ] : []));
    const times = Array.from({ length: MOST_RUNS }, (_, i) => {
      const b = choice(`${i + 1}回`, !input.isDouble && runsNow() === i + 1, () => { input.runs = i + 1; renderForm(); renderResult(); }, `${i + 1}回勝負`);
      b.disabled = !canRepeat();
      return b;
    });
    runs.replaceChildren(el('h3', { textContent: '勝負の回数' }), group('勝負の回数', 'three', ...times),
      ...(canRepeat() ? [] : [el('p', { className: 'sub', textContent: input.isDouble ? 'ダブルボードとは同時に選べません。' : 'ボードが5枚そろっているので、選べません。' })]));
  }

  // ---- 結果 ----

  // 人 i の数字を、レンジごとに集めて書く。レンジを使ったときは「真ん中」と「（いちばん下〜いちばん上）」の2つに分ける
  function spanOf(got, i, read, write, isRough) {
    const all = got.map(({ answer }) => read(answer.players[i]));
    const about = got.some(({ answer }) => isRough(answer.players[i], answer)) ? '約' : '';
    if (!input.seats.some((s) => s.hand.act)) return [`${about}${write(all[0])}`];
    const mid = got.findIndex(({ end }) => end === 'mid');
    const width = `${write(Math.min(...all))}〜${write(Math.max(...all))}`;
    return mid < 0 ? [`${about}${width}`] : [`${about}${write(all[mid])}`, `（${width}）`];
  }

  function table(caption, names, rows) {
    const head = (textContent, scope) => { const th = el('th', { textContent }); th.scope = scope; return th; };
    return el('div', { className: 'eq-frame' }, el('table', { className: 'eq-table' }, el('caption', { textContent: caption }),
      el('thead', {}, el('tr', {}, el('td'), ...names.map((n) => head(n, 'col')))),
      el('tbody', {}, ...rows.map(([label, ...cells]) => el('tr', {}, head(label, 'row'), ...cells.map((parts) => el('td', {}, ...parts.map((textContent) => el('span', { textContent })))))))));
  }

  const isRoughShare = (p) => p.errors.equity > 0;
  const isRoughRest = (_, answer) => answer.trials > 0;

  function rowLabel(row, n) {
    if (n === 1) return row.win ? '勝ち' : row.lose ? '負け' : '引き分け';
    const share = row.win === n ? '全部取る' : row.lose === n ? '取れない' : isHalf(row) ? '半分' : '';
    if (!input.isDouble) return score(row);
    return `${score(row)}${share && `（${row.win === n ? '両方取る＝スクープ' : share}）`}`;
  }

  function resultTables(all) {
    const n = runsNow();
    const got = all.map(({ answer, end }) => ({ answer: answer[n - 1], end }));
    const names = input.seats.map(nameOf);
    const line = (label, read, write, isRough) => [label, ...names.map((_, i) => spanOf(got, i, read, write, isRough))];
    const share = (label, read) => line(label, read, (x) => `${percent(x)}%`, isRoughShare);
    const spread = (label, read, digits = 3) => line(label, read, (x) => x.toFixed(digits), isRoughRest);
    const each = !input.isDouble ? (n > 1 ? [share('1回ごとの勝ち', (p) => p.boards[0].win), share('1回ごとの引き分け', (p) => p.boards[0].tie)] : [])
      : [0, 1].map((k) => share(`ボード${k + 1}の勝率`, (p) => p.boards[k].equity));
    const amount = Number(pot.value);
    const money = amount > 0 ? [line('標準偏差（額）', (p) => p.sd * amount, (x) => x.toLocaleString('ja-JP', { maximumFractionDigits: amount < 100 ? 1 : 0 }), isRoughRest)] : [];
    const rows = got[0].answer.players[0].rows.map((row, k) => line(rowLabel(row, n), (p) => p.rows[k].p, (x) => `${percent(x)}%`, n === 1 ? isRoughShare : isRoughRest));
    const tables = [
      table('勝率（引き分けは分け前で数えた、ポットの取り分の平均）', names, [share('勝率', (p) => p.equity), ...each]),
      table(n === 1 ? '勝敗の内訳' : '勝敗の内訳の全部', names, rows),
      table('ぶれ（ポットを1としたときの取り分で数える）', names, [spread('分散', (p) => p.variance), spread('標準偏差', (p) => p.sd), ...money]),
    ];
    if (!canRepeat()) return tables;
    const compare = Array.from({ length: MOST_RUNS }, (_, k) => [`${k + 1}回勝負`, ...names.map((_, i) => spanOf(all.map(({ answer, end }) => ({ answer: answer[k], end })), i, (p) => p.sd, (x) => x.toFixed(3), isRoughRest))]);
    return [...tables, table('標準偏差を回数で比べる（ポットを1とした取り分）', names, compare), el('p', { textContent: '回数を変えても勝率は同じで、ぶれだけが変わります。' })];
  }

  function notes(all) {
    const out = [];
    const range = input.seats.find((s) => s.hand.act);
    if (range) {
      out.push(`${input.range.who}の手は推定レンジ（${input.range.where}で${ACTS[range.hand.act]}した手）。プリフロップでこの行動をした時点のレンジで、オールインやフロップ以降の行動では絞っていません。`);
      out.push('かっこ内は、推定の幅の下・真ん中・上の3つのレンジで計算した中の、いちばん小さい値といちばん大きい値です。');
      const gone = Object.keys(ENDS).filter((k) => !all.some(({ end }) => end === k));
      if (gone.length) out.push(`推定の幅の${gone.map((k) => ENDS[k]).join('と')}のレンジには、この行動をする手が残らないので、計算に入れていません。`);
    }
    if (input.seats.length > 2) out.push('「勝ち」は単独で勝つこと、「引き分け」は同点の1人になることです。');
    const shown = all.map(({ answer }) => answer[runsNow() - 1]);
    const compared = canRepeat() ? all.flatMap(({ answer }) => answer) : shown;
    const worst = (list, key) => Math.max(...list.flatMap((a) => a.players.map((p) => p.errors[key])));
    const trials = Math.max(...compared.map((a) => a.trials));
    if (trials) {
      const points = (x) => `±${(Math.ceil(x * 1000) / 10).toFixed(1)}ポイント`;
      const parts = [
        worst(shown, 'equity') && `勝率 ${points(worst(shown, 'equity'))}`,
        worst(shown, 'rows') && `内訳 ${points(worst(shown, 'rows'))}`,
        `標準偏差 ±${(Math.ceil(worst(compared, 'sd') * 1000) / 1000).toFixed(3)}`,
      ].filter(Boolean);
      out.push(`「約」は、乱数で${trials / 10000}万回配った見積もり。誤差は、95%の見込みで ${parts.join('・')}（ポットを1とした値）に収まります。「約」の無い数字は、全部の配り方を数え上げた値です。`);
    } else out.push('全部の配り方を数え上げた値です。');
    return out.map((textContent) => el('p', { className: 'sub', textContent }));
  }

  function renderResult() {
    const lack = missing();
    const all = (answers ?? []).map((answer, k) => ({ answer, end: ends[k] })).filter(({ answer }) => answer);
    const isEmpty = !lack && !ends.length;
    const isImpossible = !lack && isDone && !all.length;
    status.textContent = lack || (trouble || (isEmpty ? 'この場面の推定レンジには、この行動をする手がありません。もう一方の行動を選んでください。'
        : isImpossible ? '同じカードを取り合うので、この組み合わせはあり得ません。手かボードを直してください。'
          : isDone ? '計算しました。' : all.length ? '計算中。先に見積もりを出しています。' : '計算中。'));
    result.replaceChildren(...(lack || trouble || !all.length ? [] : [...resultTables(all), ...notes(all)]));
  }

  // ---- 入口 ----

  function open(range, list, cards = []) {
    input = { range, seats: list, boards: [cards, []], isDouble: false, upTo: null, runs: 1 };
    pot.value = '';
    change(() => {});
    sheet.showModal();
    sheet.scrollTo(0, 0);
  }

  return {
    openEmpty: () => open(null, [{ hand: null }, { hand: null }]),
    openRange: (range) => open(range, [{ hand: null }, { hand: { act: range.act } }]),
    // 記録した1ハンドから。見えた手を id の人から順に入れ、1人だけなら、もう1人は空けておく
    openHand(h, id, players, range) {
      const ids = [id, ...Object.keys(h.shown).filter((x) => x !== id)].slice(0, MOST_PLAYERS);
      const board = [2, 1, 0].map((street) => boardAt(h.board, street)).find(Boolean) ?? [];
      const list = ids.map((x) => {
        const combos = combosOf(h.shown[x], h.suits[x], h.board);
        return { name: players[x]?.name ?? '消した人', hand: combos.length === 1 ? { cards: combos[0] } : { hand: h.shown[x], suit: h.suits[x] } };
      });
      open(range, list.length > 1 ? list : [...list, { hand: null }], board);
    },
  };
}
