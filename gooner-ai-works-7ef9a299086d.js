(function(){
  document.body.className='js';
  // ?for=keiei は経営者に渡す版: 料金・日数と原価・爆速の対比・メモ欄（.uchu と JS が作る物）を出さない。.uchu は CSS で既定は隠し、宇宙さん用のときだけ出す（JS 無しでも経営者版は漏れない）
  var keiei=/[?&]for=keiei(&|$)/.test(location.search);
  if(keiei)[].slice.call(document.querySelectorAll('.uchu')).forEach(function(e){e.remove()});else document.documentElement.classList.add('uchu-on');
  var tabs=[].slice.call(document.querySelectorAll('[role=tab]'));
  var panels=tabs.map(function(a){return document.getElementById(a.getAttribute('aria-controls'))});
  function show(id,scroll){
    var el=id&&document.getElementById(id);
    var panel=el&&el.closest('[role=tabpanel]');
    var k=Math.max(0,panels.indexOf(panel));
    tabs.forEach(function(a,i){a.setAttribute('aria-selected',i===k?'true':'false');a.tabIndex=i===k?0:-1});
    panels.forEach(function(p,i){p.hidden=i!==k;if(i!==k)p.querySelectorAll('video').forEach(function(v){v.pause()})});
    if(!scroll)return;
    if(el&&el!==panel){el.scrollIntoView({block:'start'})}else{scrollTo(0,0)}
    panels[k].focus({preventScroll:true});
  }
  document.addEventListener('click',function(e){
    var a=e.target.closest('a[href^="#"]');if(!a)return;
    var id=a.getAttribute('href').slice(1);if(!document.getElementById(id))return;
    e.preventDefault();history.replaceState(null,'',location.search+'#'+id);show(id,true);
  });
  document.querySelector('.tabs').addEventListener('keydown',function(e){
    var k=tabs.indexOf(document.activeElement);if(k<0)return;
    var d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!d)return;
    e.preventDefault();var n=tabs[(k+d+tabs.length)%tabs.length];n.focus();n.click();
  });
  // 流れ図の切替と列の見出しは全タブ同じ型＝ここ1か所で付ける（正本 docs/aiworks_intro_page.md §2）
  var TOG='<div class="tog" role="group" aria-label="見る流れ"><button type="button" data-show="n" aria-pressed="true">これなら</button><button type="button" data-show="o" aria-pressed="false">従来</button><button type="button" data-show="b" aria-pressed="false">両方</button></div>',HEAD='<div class="h o" style="--r:1;--c:1/4">従来</div><div class="h n" style="--r:1;--c:5/8">これなら</div><div class="lh lc" style="--r:2;--c:1">お客さん</div><div class="lh ls" style="--r:2;--c:2">仕組み（AI）</div><div class="lh lp" style="--r:2;--c:3">担当者</div><div class="lh lc" style="--r:2;--c:5">お客さん</div><div class="lh ls" style="--r:2;--c:6">仕組み（AI）</div><div class="lh lp" style="--r:2;--c:7">担当者</div>';
  document.querySelectorAll('.flowwrap>.vs').forEach(function(v){v.insertAdjacentHTML('afterbegin',HEAD);v.insertAdjacentHTML('beforebegin',TOG)});
  document.addEventListener('click',function(e){
    var b=e.target.closest('.tog button');
    if(b){var w=b.closest('.flowwrap');w.querySelector('.vs').setAttribute('data-show',b.getAttribute('data-show'));
      w.querySelectorAll('.tog button').forEach(function(x){x.setAttribute('aria-pressed',x===b?'true':'false')});return}
    var a=e.target.closest('a.shot');if(!a)return;
    var v=a.closest('section').querySelector('video');if(!v)return;
    e.preventDefault();
    var t=parseFloat(a.getAttribute('data-t'))||0;
    function go(){v.currentTime=t;var p=v.play();if(p&&p.catch)p.catch(function(){})}
    if(v.readyState>=1)go();else v.addEventListener('loadedmetadata',go,{once:true});
    v.scrollIntoView({block:'center',behavior:'smooth'});
  },true);
  addEventListener('hashchange',function(){if(location.hash!=='#memo')show(location.hash.slice(1),true)});
  document.querySelectorAll('video').forEach(function(v){
    var s=v.parentNode.querySelector('[data-dur]');if(!s)return;
    v.addEventListener('loadedmetadata',function(){if(isFinite(v.duration)&&v.duration>0)s.textContent=Math.floor(v.duration)+'秒'});
  });
  function ls(f){try{return f()}catch(x){return null}}
  function tabName(a){var s=a.querySelector('span'),r=a.querySelector('.rec');return a.textContent.replace(s?s.textContent:'','').replace(r?r.textContent:'','').trim()}
  function buildMemo(){
    if(document.querySelector('.memo'))return;
    panels.forEach(function(p,i){
      var name=tabName(tabs[i]),key='aiworks-memo-'+p.id;
      var d=document.createElement('div');d.className='memo';
      d.innerHTML='<h3>💬 拓也に聞く・メモ</h3><p>ここどうなの？という質問やアイデアを書いて、LINEで送れます。</p><textarea aria-label="質問・メモ（'+name+'）"></textarea><div class="row"><a class="send" target="_blank" rel="noopener">LINEで拓也に送る</a><button type="button" data-a="copy">コピー</button><button type="button" data-a="clear">消す</button></div>';
      var t=d.querySelector('textarea'),a=d.querySelector('.send');
      function msg(){return '[紹介ページ／'+name+'] '+t.value}
      function sync(){a.href='https://line.me/R/share?text='+encodeURIComponent(msg());ls(function(){localStorage.setItem(key,t.value)})}
      t.value=ls(function(){return localStorage.getItem(key)})||'';sync();
      t.addEventListener('input',sync);
      d.addEventListener('click',function(e){
        var b=e.target.closest('button');if(!b)return;
        if(b.getAttribute('data-a')==='clear'){t.value='';sync();return}
        var m=msg();
        if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(m).then(function(){b.textContent='コピーしました'},function(){t.select()})}else{t.select();try{document.execCommand('copy');b.textContent='コピーしました'}catch(x){}}
      });
      p.appendChild(d);
    });
  }

  // 「作る日数と原価」の表（キー＝タブの id）。帯・料金タブ・はじめにの対比はここだけを読む。金額は万円・税抜。
  // price:true の6つが料金の表の行。record は日数の記録（git の最初の版の日付）、build・cost は売るときの仮の値。
  var A=function(u,t){return '<a href="'+u+'" target="_blank" rel="noopener">'+t+'</a>'};
  var MARKET={
    sys:{text:'最初に50万〜300万円・1〜3か月',src:'https://ai-revolution.co.jp/media/business-system-cost/',what:'小さな業務システム'},
    ai:{text:'最初に100万〜500万円・毎月20万〜80万円',src:'https://www.aquallc.jp/ai-chatbot-cost/',what:'社内資料に答えるAI（製造業の例）'},
    care:{text:'保守だけで、1年に開発費の10〜20%',src:'https://ai-revolution.co.jp/media/business-system-cost/',what:'保守だけの相場'},
    out:{text:'月60万〜80万円＝1日3万〜4万円',src:'https://www.issoh.co.jp/column/details/13121/',what:'開発会社が外注に払う単価（設計と実装の担当者）'}
  };
  var COST={
    s1:{name:'すぐ届く自動連絡',price:true,n:1,build:1,init:10,mon:3,cost:1.9,care:0.1,first:1,record:'2026年8月26日に中心部分を作り、同じ日に本番で開始',run:'月300人に3通分の長さの SMS を1回。SMS 約12,300円（'+A('https://www.twilio.com/ja-jp/sms/pricing/jp','1通分0.089ドル')+'）＋LINE 5,000円（'+A('https://www.lycbiz.com/jp/service/line-official-account/plan','LINE公式アカウントの料金')+'）＋サーバー2,000円',mk:'sys'},
    s7:{name:'フォームとLINEの紐づけ',n:1,build:1,cost:0.2,first:1,record:'2026年7月27日の昼に紐づけと登録フォームの最初の版を作り、同じ日に本番へ',run:'サーバー2,000円（LINE の月額は自動連絡と共通）',mk:'sys'},
    s2:{name:'電話と予約の画面',price:true,n:1,build:3,init:30,mon:3,cost:0.5,care:0.25,first:3,record:'2026年8月21日に1人用の版、8月23日に最初の版を全員へ配布。その後も約4か月直し続けている',run:'電話回線は相手のものを使う。サーバー5,000円',mk:'sys'},
    s3:{name:'自動の議事録',price:true,n:1,build:1,init:5,mon:1,cost:0.3,care:0.1,first:1,record:'2026年7月30日の0時台に土台を作り、同じ日の昼前に議事録まで追加',run:'月40回。文字起こしは相手の Zoom を使う。AI 約600円＋サーバー2,000円',mk:'sys'},
    s5:{name:'書類の下書き',price:true,n:1,build:2,init:10,mon:1,cost:0.3,care:0.1,first:4,record:'2026年6月14日に最初の版、6月17日までに入力画面を追加',run:'月50件。AI 約1,000円＋サーバー2,000円',mk:'sys'},
    s4:{name:'社内のことに答えるAI',price:true,n:1,build:2,init:20,mon:3,cost:1.6,care:0.25,first:2,record:'2026年8月30日の夜に最初の版、翌日に安全面の手直し。11月に大きく作り足した',run:'月3,000問。AI 約11,000円（'+A('https://ai-revolution.co.jp/media/custom-ai-chatbot-cost/','AIチャットの費用の目安')+'）＋サーバー5,000円',mk:'ai'},
    s6:{name:'毎晩届く数字',price:true,n:1,build:1,init:5,mon:1.5,cost:0.7,care:0.1,first:1,record:'2026年6月12日の16時台から19時台に、最初の版と手直し',run:'平日に10人のグループへ。LINE 5,000円（自動連絡と同じ LINE 公式アカウントで送るなら共通）＋サーバー2,000円',mk:'sys'},
    s8:{name:'どの段で落ちたかの画面',n:1,build:2,cost:0.2,first:2,record:'2026年10月30日の夜に最初の版、翌朝に手直し',run:'サーバー2,000円（数は今ある記録から集める）',mk:'sys'},
    s9:{name:'広告ごとの費用対効果',n:1,build:2,cost:0.2,first:1,record:'2026年10月20日の15時台から17時台に、最初の版と画面',run:'サーバー2,000円（広告費は相手の管理画面から取り込む）',mk:'sys'}
  };
  var CMP=3; // 比べる線（給料の目安・1日あたり万円）の初期値＝MARKET.out の下の端
  function man(v){var r=Math.round(v*10)/10;return (r%1?r.toFixed(1):String(r))+'万円'}
  function num(v){var r=Math.round(v*10)/10;return r%1?r.toFixed(1):String(r)}
  function day(v){var r=Math.round(v*10)/10;return (r%1?r.toFixed(1):String(r))+'日'}
  function calc(c){var g=c.n*(c.init+12*(c.mon-c.cost)),d=c.n*(c.build+12*c.care);return {sales:c.n*(c.init+12*c.mon),gross:g,days:d,perday:d?g/d:0}}
  function mkLink(k){var m=MARKET[k];return A(m.src,m.text)}
  function fillBands(){
    document.querySelectorAll('.cost').forEach(function(b){
      var c=COST[b.getAttribute('data-k')];
      b.querySelector('[data-v=first]').textContent=c.first?day(c.first):'記録なし';
      b.querySelector('[data-v=build]').textContent=day(c.build);
      b.querySelector('[data-v=cost]').textContent='約'+man(c.cost)+'／月';
    });
    var ks=Object.keys(COST);
    function range(f){var v=ks.map(function(k){return COST[k][f]}),lo=Math.min.apply(null,v),hi=Math.max.apply(null,v);return (lo===hi?lo:lo+'〜'+hi)+'日'}
    [['build-range','build'],['first-range','first']].forEach(function(x){var e=document.querySelector('[data-cost='+x[0]+']');if(e)e.textContent=range(x[1])});
  }
  function buildBands(){
    Object.keys(COST).forEach(function(k){
      var p=document.getElementById(k),hd=p&&p.querySelector('.hd');if(!hd)return;
      var c=COST[k],d=document.createElement('div');d.className='cost';d.setAttribute('data-k',k);
      d.innerHTML='<dl><div><dt>うちで最初に作った日数<small>初版が動くまで・記録</small></dt><dd data-v="first"></dd></div><div><dt>2社目に入れる日数<small>仮</small></dt><dd data-v="build"></dd></div><div><dt>毎月の実費<small>仮</small></dt><dd data-v="cost"></dd></div><div class="mk"><dt>世の中だと</dt><dd>'+mkLink(c.mk)+'</dd></div></dl><p class="cl"><a href="#s10">料金の計算を見る →</a></p>';
      hd.parentNode.insertBefore(d,hd.nextSibling);
    });
    var m=document.querySelector('[data-cost=market-sys]');if(m)m.innerHTML=mkLink('sys');
  }
  var FIELDS=[['n','件数（件）'],['build','作る日数（日）'],['init','最初の売値（万円）'],['mon','毎月の売値（万円）'],['cost','毎月の実費（万円）'],['care','毎月の手間（日）']];
  var INIT={};Object.keys(COST).forEach(function(k){INIT[k]=JSON.parse(JSON.stringify(COST[k]))});
  function listBox(k,th){var e=document.querySelector('[data-list='+k+']');if(!e)return;e.previousElementSibling.id=k+'-h';e.className='box';e.setAttribute('role','region');e.tabIndex=0;e.setAttribute('aria-labelledby',k+'-h');e.innerHTML='<table class="list"><thead><tr>'+th.map(function(t){return '<th scope="col">'+t+'</th>'}).join('')+'</tr></thead><tbody id="'+k+'"></tbody></table>'}
  function buildPrice(){
    listBox('rec',['仕組み','うちの記録','売るときの仮の日数']);listBox('run',['仕組み','使う量の仮定と内訳','毎月の実費（仮）']);
    var box=document.getElementById('price');if(!box)return;box.previousElementSibling.id='pt-h';
    var ks=Object.keys(COST).filter(function(k){return COST[k].price});
    var heads=['仕組み','件数<small>（件）</small>','作る日数<small>（日）</small>','最初の売値<small>（万円）</small>','毎月の売値<small>（万円）</small>','毎月の実費<small>（万円）</small>','毎月の手間<small>（日）</small>','毎月の粗利<small>（1件・万円）</small>','1年の粗利<small>（全件・万円）</small>','1日あたりの粗利<small>（万円）</small>'];
    box.innerHTML='<p class="tools"><button type="button" id="reset">最初の値に戻す</button></p><div class="box" role="region" tabindex="0" aria-labelledby="pt-h"><table class="pt"><thead><tr>'+heads.map(function(h){return '<th scope="col">'+h+'</th>'}).join('')+'</tr></thead><tbody>'+
      ks.map(function(k){var c=COST[k];return '<tr data-k="'+k+'"><th scope="row">'+c.name+'</th>'+FIELDS.map(function(f){return '<td><input type="number" inputmode="decimal" min="0" step="any" data-f="'+f[0]+'" aria-label="'+c.name+'の'+f[1]+'" value="'+c[f[0]]+'"></td>'}).join('')+'<td class="out" data-o="mgross"></td><td class="out" data-o="gross"></td><td class="out" data-o="perday"></td></tr>'}).join('')+'</tbody></table></div>'+
      '<label class="cmp"><span>比べる線：拓也の給料の目安（1日あたり・書き換えてください）</span><input type="number" inputmode="decimal" min="0" step="any" id="cmp" value="'+CMP+'"><i>万円</i></label><p class="basis">比べる線の初期値は仮に、開発会社が外注に払う単価の下の端にしています（'+mkLink('out')+'）。</p>';
    document.getElementById('rec').innerHTML=Object.keys(COST).map(function(k){var c=COST[k];return '<tr><th scope="row">'+c.name+'</th><td>'+c.record+(c.price?'':'（料金の表には入れていない）')+'</td><td class="n">記録 '+day(c.first)+'・売るとき <em data-k="'+k+'" data-v="build"></em></td></tr>'}).join('');
    document.getElementById('run').innerHTML=Object.keys(COST).map(function(k){var c=COST[k];return '<tr><th scope="row">'+c.name+'</th><td>'+c.run+'</td><td class="n">約<em data-k="'+k+'" data-v="cost"></em>／月</td></tr>'}).join('');
    document.getElementById('mkt').innerHTML=Object.keys(MARKET).map(function(k){var m=MARKET[k];return '<li><b>'+m.what+'</b><span>'+mkLink(k)+'</span></li>'}).join('');
    box.addEventListener('input',function(e){
      var i=e.target;if(i.id==='cmp'){CMP=Math.max(0,parseFloat(i.value)||0)}else{var c=COST[i.closest('tr').getAttribute('data-k')],v=parseFloat(i.value),ok=isFinite(v)&&v>=0;c[i.getAttribute('data-f')]=ok?v:0;if(!ok&&i.value!=='')i.value=0}
      recalc();
    });
    document.getElementById('reset').addEventListener('click',function(){
      Object.keys(INIT).forEach(function(k){Object.keys(INIT[k]).forEach(function(f){COST[k][f]=INIT[k][f]})});CMP=3;
      box.querySelectorAll('tr[data-k] input').forEach(function(i){i.value=COST[i.closest('tr').getAttribute('data-k')][i.getAttribute('data-f')]});document.getElementById('cmp').value=CMP;recalc();
    });
  }
  function recalc(){
    var t={sales:0,gross:0,days:0};
    document.querySelectorAll('#price tr[data-k]').forEach(function(f){
      var c=COST[f.getAttribute('data-k')],r=calc(c),m=c.mon-c.cost;t.sales+=r.sales;t.gross+=r.gross;t.days+=r.days;
      [['mgross',m],['gross',r.gross],['perday',r.days?r.perday:null]].forEach(function(x){var e=f.querySelector('[data-o='+x[0]+']');e.textContent=x[1]===null?'—':num(x[1]);e.classList.toggle('minus',x[1]!==null&&x[1]<0)});
    });
    var pd=t.days?t.gross/t.days:0,set=function(k,v){var e=document.querySelector('[data-tot='+k+']');if(e)e.textContent=v};
    set('sales',man(t.sales));set('gross',man(t.gross));set('days',day(t.days));set('perday',t.days?man(pd):'—');
    var vl=document.getElementById('vsline');
    if(vl)vl.textContent='比べる線（1日 '+man(CMP)+'）より '+(pd>=CMP?man(pd-CMP)+' 上＝会社が得をする':man(CMP-pd)+' 下＝会社が損をする');
    document.querySelectorAll('#rec em,#run em').forEach(function(e){var c=COST[e.getAttribute('data-k')],v=e.getAttribute('data-v');e.textContent=v==='build'?day(c.build):man(c.cost)});
    fillBands();
  }
  if(!keiei){buildBands();buildPrice();recalc();buildMemo()}
  var h=location.hash.slice(1);
  if(h&&h!=='memo'&&!document.getElementById(h))history.replaceState(null,'',location.pathname+location.search);
  show(h==='memo'?'':h,!!h&&h!=='memo');
})();
