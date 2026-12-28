// 分析の画面に出す言葉。推定・場面・傾向を文にするだけで、画面と保存には触らない
import { isDuel, positionName } from './core.js';

export const GAME = { cash: 'キャッシュ', mtt: 'トーナメント' };
export const SIZE = { 2: '2人', 6: '3〜6人', 9: '7人以上' };
export const ENTRY = { raise: 'レイズ', jam: 'オールイン', limp: 'リンプ' }; // 相手がどう入ってきたか

export const pct = (x) => `${Math.round(x * 100)}%`;
export const guess = (b) => `推定 ${pct(b.mid)}（${Math.round(b.lo * 100)}〜${pct(b.hi)}）`;

// 打ち方や見えた手と同じ場面の言い方
export function where(s) {
  const at = positionName(s.n, s.behind);
  const what = s.kind === 'other' ? 'リンプや複数人の場面' : s.kind === 'first' ? '最初に入る' : `${positionName(s.n, s.opener)} が${ENTRY[s.kind === 'limped' ? 'limp' : s.isJam ? 'jam' : 'raise']}`;
  return `${s.depth ? `${GAME.mtt} ${s.depth}BB・` : ''}${at}・${what}`;
}

export const SIDE = { high: '多い', low: '少ない' };
export const METRIC = { enter: '参加', open: '最初のレイズ', threeBet: '3ベット', coldCall: 'レイズへのコール', iso: 'リンプへのレイズ' };
export const TIPS = {
  enter: { high: '弱い手でも入ってくる。強い手は大きめに打って、コールさせる。', low: '入ってくる手が強い。参加してきたら、弱めの手では付き合わない。' },
  open: { high: '開くレンジが広い。3ベットとコールを増やす。', low: 'レイズは強い手に寄っている。境目の手は降りる。' },
  threeBet: { high: '打ち返しが多い。開く手を絞り、強い手は降りずに受ける。', low: '3ベットは強い手に寄っている。境目の手は降りる。' },
  iso: { high: 'リンプを強く責めてくる。レイズに応じられない手では、リンプしないで降りるか、自分からレイズする。' },
  coldCall: { high: 'レイズに降りない。強い手のレイズを大きくし、ブラフを減らす。', low: 'レイズに受けてこない。この人が後ろにいるときは、開く手を広げる。' },
};
export const FOLDS = {
  much: { title: '打たれると降りすぎ', tip: '1対1なら、弱い手でもポット以下で打つ。' },
  little: { title: '打たれても降りない', tip: 'ブラフを減らし、強い手で大きめに打つ。' },
};

export const hasNoBase = (list) => list.every((m) => m.gto === null);
export const NO_BASE = { cash: '基準なし。この卓の人数の GTO の基準が無いので、', mtt: '基準なし。記録した場面の GTO の基準が無いので、' };

const NO_SPLIT = 'リンプとレイズの内訳は、同じくらいよい打ち方の間で動くので、GTO と比べません';
const NO_SHALLOW = '1つ浅いスタックの基準が無いので、ずれとは言いません';
const MANY_RAISES = 'この基準はレイズが多めに出ます。少なくても、ずれとは言いません';

// 「ずれ」と言う幅を作るときに動かした前提。解いた前提は tools/baseline/README.md
export const premisesOf = (game, size) => (game === 'mtt' ? `オープンの大きさ・アンテの有無${isDuel(size) ? '・リンプを使うか' : ''}と、1つ浅いスタック` : 'オープンの大きさ・レーキ・リンプを使うか');

export function metricText(m, isMtt, isTwo) {
  const seen = `${m.mid === null ? '' : `${guess(m)}・`}実測 ${m.n ? `${m.k}/${m.n}` : '記録なし'}`;
  if (m.gto === null) return `基準なし・${seen}`;
  if (isTwo && m.key === 'open') return `${seen}（${NO_SPLIT}）`;
  const weak = isTwo && !m.sides.length ? NO_SHALLOW : isTwo && m.key === 'iso' ? MANY_RAISES : !m.weak ? '' : isMtt ? '基準の弱い場面が混ざる。多くてもずれとは限りません' : 'この基準はコールが少なめ。多くてもずれとは限りません';
  return `GTO ${pct(m.gto)} に対し${seen}${weak && `（${weak}）`}`;
}

// 基準が弱く、ずれと言わない側があるときの断り
export function cautionOf(gto, scene) {
  const [low, high] = [gto.low.enter, gto.high.enter];
  if (low === null && high === null) return 'この場面は、基準が当てにならないか、1つ浅いスタックの基準がありません。ずれとは言いません。';
  if (isDuel(scene.n)) {
    if (scene.kind === 'limped') return `${MANY_RAISES}。${pct(high)} より多いときだけ、多いと言います。`;
    return `GTO の参加は、${premisesOf(scene.depth ? 'mtt' : 'cash', scene.n)}で ${pct(low)}〜${pct(high)} の間を動きます。その外に出たときだけ、ずれと言います。${scene.kind === 'first' ? `${NO_SPLIT}。` : ''}`;
  }
  if (scene.depth) {
    if (high === null) return `この場面の基準はコールが少なめです。広く参加していても、ずれとは言いません。オープンの大きさ・アンテの有無・1つ浅いスタックまで見て、参加が ${pct(low)} より少ないときだけ、降りすぎと言います。`;
    return `GTO の参加は、オープンの大きさ・アンテの有無・1つ浅いスタックで ${pct(low)}〜${pct(high)} の間を動きます。その外に出たときだけ、ずれと言います。`;
  }
  if (gto.high.enter === null) return 'この場面の基準はコールが少なめです。広く参加していても、ずれとは言いません。';
  if (gto.low.enter === null) return 'オープンが大きい卓やレーキの高い卓では、GTO の参加はこれより下がります。どこまで下がるかを計算していないので、降りすぎとは言いません。';
  if (gto.low.enter < gto.enter) return `オープンが 3BB でレーキの高い卓なら、GTO の参加は ${pct(gto.low.enter)} まで下がります。それより少ないときだけ、降りすぎと言います。`;
  return '';
}
