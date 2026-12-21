(function(){
  document.body.className='js';
  var tabs=[].slice.call(document.querySelectorAll('[role=tab]'));
  var panels=tabs.map(function(a){return document.getElementById(a.getAttribute('aria-controls'))});
  var memoOn=location.hash==='#memo';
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
    e.preventDefault();if(!memoOn)history.replaceState(null,'','#'+id);show(id,true);
  });
  document.querySelector('.tabs').addEventListener('keydown',function(e){
    var k=tabs.indexOf(document.activeElement);if(k<0)return;
    var d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!d)return;
    e.preventDefault();var n=tabs[(k+d+tabs.length)%tabs.length];n.focus();n.click();
  });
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
  addEventListener('hashchange',function(){if(location.hash==='#memo'){memoOn=true;buildMemo();return}show(location.hash.slice(1),true)});
  document.querySelectorAll('video').forEach(function(v){
    var s=v.parentNode.querySelector('[data-dur]');if(!s)return;
    v.addEventListener('loadedmetadata',function(){if(isFinite(v.duration)&&v.duration>0)s.textContent=Math.floor(v.duration)+'秒'});
  });
  function ls(f){try{return f()}catch(x){return null}}
  function buildMemo(){
    if(!memoOn||document.querySelector('.memo'))return;
    panels.forEach(function(p,i){
      var name=tabs[i].firstChild.textContent.trim(),key='aiworks-memo-'+p.id;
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
  buildMemo();
  show(memoOn?'':location.hash.slice(1),!!location.hash&&!memoOn);
})();
