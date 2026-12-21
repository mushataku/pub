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
  // タブ名の正本は帯（nav）だけ。本文の札・案内・表は data-tn と .nx でここから読む
  function tn(id){var a=document.getElementById('t-'+id);return a?tabName(a):''}
  document.querySelectorAll('[data-tn]').forEach(function(e){var id=e.getAttribute('data-tn')||(e.closest('a')||e).getAttribute('href').slice(1);e.textContent=tn(id)});
  document.querySelectorAll('a.nx').forEach(function(a){a.textContent=(a.getAttribute('data-pre')||'次：')+tn(a.getAttribute('href').slice(1))+' →'});
  function ls(f){try{return f()}catch(x){return null}}
  function tabName(a){var s=a.querySelector('span'),r=a.querySelector('.rec');return a.textContent.replace(s?s.textContent:'','').replace(r?r.textContent:'','').trim()}
  // メモの受け口（Apps Script の Web アプリ・ソースは infra/aiworks_memo_relay/）。開いたときの GET が ready のときだけ送るボタンを出す
  var RELAY='https://script.google.com/macros/s/AKfycbzzILETpg84jsjhmtnaOrir4CqvNuBK2m-MG2yQXRTRMVS9O6ADwfrRPeomSD86Tbg/exec';
  function buildMemo(){
    if(document.querySelector('.memo'))return;
    panels.forEach(function(p,i){
      var name=tabName(tabs[i]),key='aiworks-memo-'+p.id;
      var d=document.createElement('div');d.className='memo';
      d.innerHTML='<h3>💬 拓也に聞く・メモ</h3><p class="mh">ここどうなの？という質問やアイデアを書いて、コピーして拓也に送ってください。</p><p class="mh on">ここに書いてボタンを押すと、拓也の Slack に通知が届きます。</p><textarea aria-label="質問・メモ（'+name+'）"></textarea><div class="row"><button type="button" class="send on" data-a="send">Slackで拓也に送る</button><button type="button" data-a="copy">コピー</button><button type="button" data-a="clear">消す</button></div><p class="st" role="status"></p>';
      var t=d.querySelector('textarea'),st=d.querySelector('.st');
      function save(){ls(function(){localStorage.setItem(key,t.value)})}
      t.value=ls(function(){return localStorage.getItem(key)})||'';
      t.addEventListener('input',function(){save();st.textContent=''});
      d.addEventListener('click',function(e){
        var b=e.target.closest('button');if(!b)return;
        var act=b.getAttribute('data-a');
        if(act==='clear'){t.value='';save();st.textContent='';return}
        if(act==='send'){
          if(!t.value.trim()){st.textContent='書いてから送ってください。';t.focus();return}
          if(b.disabled)return;b.disabled=true;st.textContent='送っています…';
          fetch(RELAY,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({tab:name,text:t.value})})
            .then(function(r){return r.json()}).then(function(j){if(!j||!j.ok)throw 0;t.value='';save();st.textContent='送りました。'})
            .catch(function(){st.textContent='送れませんでした。コピーして送ってください。'})
            .then(function(){b.disabled=false});
          return;
        }
        var m='[紹介ページ／'+name+'] '+t.value;
        if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(m).then(function(){b.textContent='コピーしました'},function(){t.select()})}else{t.select();try{document.execCommand('copy');b.textContent='コピーしました'}catch(x){}}
      });
      p.appendChild(d);
    });
    if(window.fetch)fetch(RELAY).then(function(r){return r.json()}).then(function(j){if(j&&j.ready)document.documentElement.classList.add('relay-on')}).catch(function(){});
  }

  // 世の中の呼び名・代表的なツール・うちの強み（キー＝タブの id、crm は全体）。各タブの帯と全体像のまとめの表がここだけを読む。
  // tools の3つ目（月額）は公式の料金ページで確かめられた物だけ書く（確かめた日は SVC_ASOF）。e は経営者版にも出してよい事実だけ
  var SF='https://www.salesforce.com/jp/small-business/pricing/',LS='https://linestep.jp/lp/01/plan.html',MS='https://www.microsoft.com/ja-jp/microsoft-365/business/microsoft-365-plans-and-pricing',NT='https://notta.ai/pricing',HS='https://www.hubspot.com/pricing/sales';
  var SVC_ASOF='2026年12月21日';
  var SVC={
    crm:{part:'お客さん1人ずつの記録がすべて残る（全体の土台）',kind:'CRM（顧客管理）',tools:[['Salesforce',SF,'Starter Suite 1人 月3,000円'],['HubSpot',HS]],e:['問い合わせから売上まで、同じ1人の記録としてつながる']},
    s1:{kind:'MA（マーケティング自動化）・SMS 配信',tools:[['HubSpot',HS],['空電プッシュ'],['メディアSMS']],e:['送った記録と返信が、そのまま LINE・電話・数字の画面へつながる','今のフォームはそのまま使える']},
    s7:{kind:'LINE 拡張ツール（ステップ配信）',tools:[['Lステップ',LS],['エルメ']],e:['フォームに書いた中身が、LINE の相手に自動で結びつく','照らし合わせの手作業が要らない']},
    s2:{kind:'CTI（電話と顧客情報の連携）・予約管理',tools:[['MiiTel'],['BIZTEL'],['STORES 予約']],e:['電話・空き時間・予約・メモが1つの画面にまとまる','うちの電話担当が毎日使い、4か月かけて直してきた']},
    s3:{kind:'AI 議事録',tools:[['Notta',NT],['tl;dv'],['Zoom AI Companion']],e:['決まったこと・まだ決まっていないこと・次にやることを分けて出す','いつものフォルダに、資料と一緒に入る']},
    s5:{kind:'生成 AI での書類作成',tools:[['Microsoft 365 Copilot',MS],['ChatGPT Business']],e:['聞き取りの記録から作るので、打ち直しが要らない','会社の書式に合わせて出す']},
    s4:{kind:'社内向け AI チャット（社内資料の検索）',tools:[['ChatGPT Business'],['Microsoft 365 Copilot',MS]],e:['社内の資料だけを元に、元のページつきで答える','つなぐ資料を会社ごとに選べる']},
    s6:{kind:'BI（ダッシュボード）・定時レポート',tools:[['Looker Studio'],['Tableau'],['Power BI']],e:['開かなくても、毎晩 LINE に届く','入力済みの記録から集めるので、集計の手間が無い']},
    s8:{kind:'ファネル分析',tools:[['Mixpanel'],['Amplitude']],e:['問い合わせから成約まで、1人ずつの記録がつながっている','電話・面談・成約など、Web の外の段まで数えられる']},
    s9:{kind:'広告効果の測定',tools:[['AD EBiS（アドエビス）'],['Google アナリティクス']],e:['広告から成約・売上まで、お客さん1人ずつ追える','成約まで含めた費用対効果と、1件あたりの費用が出る']}
  };
  function toolList(v,withPrice){return v.tools.map(function(t){var n=t[1]?A(t[1],t[0]):t[0];return '<span class="tl">'+(withPrice&&t[2]?n+'<small>（'+t[2]+'）</small>':n)+'</span>'}).join('')}
  function buildSvc(){
    Object.keys(SVC).forEach(function(k){
      var p=document.getElementById(k),hd=p&&p.querySelector('.hd');if(!hd)return;
      var v=SVC[k],d=document.createElement('div');d.className='svc';
      d.innerHTML='<dl><div><dt>世の中では</dt><dd>'+v.kind+'</dd></div><div><dt>代表的な製品</dt><dd>'+toolList(v)+'</dd></div><div class="ed"><dt>うちの強み</dt><dd><ul>'+v.e.map(function(x){return '<li>'+x+'</li>'}).join('')+'</ul></dd></div></dl>';
      hd.parentNode.insertBefore(d,hd.nextSibling);
    });
    var m=document.getElementById('map');if(!m)return;
    var rows=Object.keys(SVC).map(function(k){var v=SVC[k];return '<tr><th scope="row">'+(v.part||'<a href="#'+k+'">'+tn(k)+'</a>')+'</th><td>'+v.kind+'</td><td>'+toolList(v,1)+'</td><td>'+v.e[0]+'</td></tr>'}).join('');
    m.innerHTML='<h2 class="sub" id="map-h">世の中の製品に<wbr>当てはめると</h2><p>仕組みごとに、世の中の呼び名と代表的な製品を並べました。</p>'+
      '<div class="box" role="region" tabindex="0" aria-labelledby="map-h"><table class="map"><thead><tr><th scope="col">このページの仕組み</th><th scope="col">世の中の呼び名</th><th scope="col">代表的な製品</th><th scope="col">うちの強み</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
      '<p class="basis">月額は製品の利用料だけで、各社の公式ページで確かめられた物だけ書いています（'+SVC_ASOF+'）。</p>'+
      '<p class="mapsum">ひと言でいうと、<strong>その会社の業務に合わせて作る、小さな CRM</strong> です。</p>'+
      '<p>ふつうはこれを5〜6個の製品として別々に契約し、記録も製品ごとに分かれます。このページの仕組みは1つにつながっているので、問い合わせから売上まで1人のお客さんを追えます。だから「どこで離れたか」「どの広告で元が取れたか」まで言えます。</p>'+
      (keiei?'':'<div class="say"><p class="sk">宇宙さんが経営者に一言で言うなら</p><p class="sv">「Salesforce みたいな顧客管理を、うちの業務に合わせて数日で作ってくれる。別々に契約する5〜6個の製品が、1つにつながる」</p><p class="sn">業界の呼び名では「受託開発（カスタム CRM）＋運用代行」、または中小企業向けの DX 支援です。</p></div>');
  }

  // 「作る日数と原価」の表（キー＝タブの id）。帯・収支の試算タブ・全体像の対比はここだけを読む。金額は万円・税抜。
  // price:true の6つが料金の表の行。record は日数の記録（git の最初の版の日付）、build・cost は売るときの仮の値。
  var A=function(u,t){return '<a href="'+u+'" target="_blank" rel="noopener">'+t+'</a>'};
  var MARKET={
    sys:{text:'最初に50万〜300万円・1〜3か月',src:'https://ai-revolution.co.jp/media/business-system-cost/',what:'小さな業務システム'},
    ai:{text:'最初に100万〜500万円・毎月20万〜80万円',src:'https://www.aquallc.jp/ai-chatbot-cost/',what:'社内資料に答えるAI（製造業の例）'},
    care:{text:'保守だけで、1年に開発費の10〜20%',src:'https://ai-revolution.co.jp/media/business-system-cost/',what:'保守だけの相場'},
    out:{text:'月60万〜80万円＝1日3万〜4万円',src:'https://www.issoh.co.jp/column/details/13121/',what:'開発会社が外注に払う単価（設計と実装の担当者）'}
  };
  var COST={
    s1:{price:true,n:1,build:1,init:10,mon:3,cost:1.9,care:0.1,first:1,record:'2026年8月26日に中心部分を作り、同じ日に本番で開始',run:'月300人に3通分の長さの SMS を1回。SMS 約12,300円（'+A('https://www.twilio.com/ja-jp/sms/pricing/jp','1通分0.089ドル')+'）＋LINE 5,000円（'+A('https://www.lycbiz.com/jp/service/line-official-account/plan','LINE公式アカウントの料金')+'）＋サーバー2,000円',mk:'sys'},
    s7:{n:1,build:1,cost:0.2,first:1,record:'2026年7月27日の昼に紐づけと登録フォームの最初の版を作り、同じ日に本番へ',run:'サーバー2,000円（LINE の月額は自動連絡と共通）',mk:'sys'},
    s2:{price:true,n:1,build:3,init:30,mon:3,cost:0.5,care:0.25,first:3,record:'2026年8月21日に1人用の版、8月23日に最初の版を全員へ配布。その後も約4か月直し続けている',run:'電話回線は相手のものを使う。サーバー5,000円',mk:'sys'},
    s3:{price:true,n:1,build:1,init:5,mon:1,cost:0.3,care:0.1,first:1,record:'2026年7月30日の0時台に土台を作り、同じ日の昼前に議事録まで追加',run:'月40回。文字起こしは相手の Zoom を使う。AI 約600円＋サーバー2,000円',mk:'sys'},
    s5:{price:true,n:1,build:2,init:10,mon:1,cost:0.3,care:0.1,first:4,record:'2026年6月14日に最初の版、6月17日までに入力画面を追加',run:'月50件。AI 約1,000円＋サーバー2,000円',mk:'sys'},
    s4:{price:true,n:1,build:2,init:20,mon:3,cost:1.6,care:0.25,first:2,record:'2026年8月30日の夜に最初の版、翌日に安全面の手直し。11月に大きく作り足した',run:'月3,000問。AI 約11,000円（'+A('https://ai-revolution.co.jp/media/custom-ai-chatbot-cost/','AIチャットの費用の目安')+'）＋サーバー5,000円',mk:'ai'},
    s6:{price:true,n:1,build:1,init:5,mon:1.5,cost:0.7,care:0.1,first:1,record:'2026年6月12日の16時台から19時台に、最初の版と手直し',run:'平日に10人のグループへ。LINE 5,000円（自動連絡と同じ LINE 公式アカウントで送るなら共通）＋サーバー2,000円',mk:'sys'},
    s8:{n:1,build:2,cost:0.2,first:2,record:'2026年10月30日の夜に最初の版、翌朝に手直し',run:'サーバー2,000円（数は今ある記録から集める）',mk:'sys'},
    s9:{n:1,build:2,cost:0.2,first:1,record:'2026年10月20日の15時台から17時台に、最初の版と画面',run:'サーバー2,000円（広告費は相手の管理画面から取り込む）',mk:'sys'}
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
    var cs=ks.map(function(k){return COST[k].cost}),ce=document.querySelector('[data-cost=cost-range]');if(ce)ce.textContent='約'+man(Math.min.apply(null,cs)).replace('万円','万')+'〜'+man(Math.max.apply(null,cs))+'／月';
  }
  function buildBands(){
    Object.keys(COST).forEach(function(k){
      var p=document.getElementById(k),hd=p&&p.querySelector('.hd');if(!hd)return;
      var c=COST[k],d=document.createElement('div');d.className='cost';d.setAttribute('data-k',k);
      d.innerHTML='<dl><div><dt>うちで最初に作った日数<small>初版が動くまで・記録</small></dt><dd data-v="first"></dd></div><div><dt>2社目に入れる日数<small>仮</small></dt><dd data-v="build"></dd></div><div><dt>毎月の実費<small>仮</small></dt><dd data-v="cost"></dd></div><div class="mk"><dt>世の中で一から頼むと<small>開発費</small></dt><dd>'+mkLink(c.mk)+'</dd></div></dl><p class="cl"><a href="#s10">'+(c.price?tn('s10')+'を見る':'日数と実費の根拠を見る')+' →</a></p>';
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
      ks.map(function(k){var c=COST[k];return '<tr data-k="'+k+'"><th scope="row">'+tn(k)+'</th>'+FIELDS.map(function(f){return '<td><input type="number" inputmode="decimal" min="0" step="any" data-f="'+f[0]+'" aria-label="'+tn(k)+'の'+f[1]+'" value="'+c[f[0]]+'"></td>'}).join('')+'<td class="out" data-o="mgross"></td><td class="out" data-o="gross"></td><td class="out" data-o="perday"></td></tr>'}).join('')+'</tbody></table></div>'+
      '<label class="cmp"><span>比べる線：拓也の給料の目安（1日あたり・書き換えてください）</span><input type="number" inputmode="decimal" min="0" step="any" id="cmp" value="'+CMP+'"><i>万円</i></label><p class="basis">比べる線の初期値は仮に、開発会社が外注に払う単価の下の端にしています（'+mkLink('out')+'）。</p>';
    document.getElementById('rec').innerHTML=Object.keys(COST).map(function(k){var c=COST[k];return '<tr><th scope="row">'+tn(k)+'</th><td>'+c.record+(c.price?'':'（料金の表には入れていない）')+'</td><td class="n">記録 '+day(c.first)+'・売るとき <em data-k="'+k+'" data-v="build"></em></td></tr>'}).join('');
    document.getElementById('run').innerHTML=Object.keys(COST).map(function(k){var c=COST[k];return '<tr><th scope="row">'+tn(k)+'</th><td>'+c.run+'</td><td class="n">約<em data-k="'+k+'" data-v="cost"></em>／月</td></tr>'}).join('');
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
  // 流れ図の縦の帯（3つの役の列×2周）は全部同じ並びで、違うのは下端の行 data-re だけ
  document.querySelectorAll('.vs[data-re]').forEach(function(v){var re=v.getAttribute('data-re'),h='';[1,2,3,5,6,7].forEach(function(c,i){h+='<div class="band '+['lc','ls','lp'][i%3]+'" style="--c:'+c+';--re:'+re+'"></div>'});v.insertAdjacentHTML('afterbegin',h)});
  buildSvc();
  if(!keiei){buildBands();buildPrice();recalc();buildMemo()}
  var h=location.hash.slice(1);
  if(h&&h!=='memo'&&!document.getElementById(h))history.replaceState(null,'',location.pathname+location.search);
  show(h==='memo'?'':h,!!h&&h!=='memo');
})();
