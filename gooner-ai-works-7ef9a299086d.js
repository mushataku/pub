(function(){
  document.body.className='js';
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
    e.preventDefault();history.replaceState(null,'','#'+id);show(id,true);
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
  addEventListener('hashchange',function(){show(location.hash.slice(1),true)});
  document.querySelectorAll('video').forEach(function(v){
    var s=v.parentNode.querySelector('[data-dur]');if(!s)return;
    v.addEventListener('loadedmetadata',function(){if(isFinite(v.duration)&&v.duration>0)s.textContent=Math.floor(v.duration)+'秒'});
  });
  show(location.hash.slice(1),!!location.hash);
})();
