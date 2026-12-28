// 分析の画面のうち、GTO の基準の出典と前提
import { DEPTHS, isDuel, tableSizeOf } from './core.js';
import { baselineTable } from './range.js';

// el は app.js の部品、baselines は { cash, mtt }（読めなかった物は null）
const COVERS = { 2: '', 6: '（3〜5人の場面も、後ろに残る人数が同じ席で読む。代表の深さで解いて比べ、差は3ポイント以内だった）', 9: '（7・8人の場面も、後ろに残る人数が同じ席で読む）' };

export function baselineView({ el, gameName, baselines }) {
  function renderCredits() {
    const link = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noopener noreferrer' });
    const row = (s, title, more = '') => el('li', {}, link(s.url, title), `（${s.license}）。`, link(s.dataUrl, s.dataTitle), '（', link(s.dataLicenseUrl, s.dataLicense), '）', more);
    // トーナメントの出典は深さと人数ごとに在るが、違うのは題だけ
    const depths = Object.values(baselines.mtt ?? {});
    const rows = [
      ...(baselines.cash?.meta.sources ?? []).map((s) => row(s, s.title)),
      ...depths.slice(0, 1).map(({ meta }) => row(meta.sources[0], 'GTOpen で計算したトーナメントのプリフロップ', `。前提は、賞金の傾斜（ICM）なし・BB アンテ 1BB・全員が同じ深さ（${DEPTHS.join('・')}BB）。`)),
    ];
    document.getElementById('credits').replaceChildren(...(rows.length ? [
      el('h2', { textContent: 'GTO の基準の出典' }),
      el('ul', { className: 'plain' }, ...rows),
      el('p', { className: 'sub', textContent: 'リンクは新しいタブで開きます。' }),
    ] : []));
  }

  function renderPremise(game, n, depth) {
    const title = el('h2', { textContent: 'GTO の基準の前提' });
    const isMtt = game === 'mtt';
    const baseline = isMtt ? baselines.mtt[depth] : baselines.cash;
    const table = baselineTable(baseline, n);
    if (!table) {
      document.getElementById('r-baseline').replaceChildren(title, el('p', { textContent: isMtt ? '基準なし。' : '基準なし。推定の土台には、席の順番から計算した仮の値を使っています。' }));
      return;
    }
    const src = baseline.meta.sources.find((s) => s.id === table.source);
    const { limps } = table;
    const rows = [
      ['比べる表', `${isDuel(n) ? '2人の卓（ヘッズアップ）' : `${tableSizeOf(n)}人卓`}の${isMtt ? gameName.mtt : 'キャッシュゲーム'}${COVERS[tableSizeOf(n)]}`],
      ['スタック', `${baseline.meta.stackBb}BB${isMtt ? '（全員が同じ深さ）' : ''}`],
      ...(isMtt ? [['アンテ', table.ante], ['賞金の傾斜（ICM）', 'なし。入賞の直前と決勝卓には当てはまらない']] : []),
      ['レーキ', table.rake], ['オープンの大きさ', table.openBb],
      ['リンプ', typeof limps === 'string' ? limps : limps ? 'あり' : 'なし'], ['解の誤差', `${table.gapBb}BB`],
      ['作り方', src.how], ['日付', src.date],
    ];
    document.getElementById('r-baseline').replaceChildren(title, el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])));
  }

  return { renderCredits, renderPremise };
}
