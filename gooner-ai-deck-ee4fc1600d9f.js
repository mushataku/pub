// 送り: ←→・PageUp/Down・Space・Home/End、左右スワイプ、下のボタン。今の枚は #番号 に残す（再読み込み・URL を渡しても同じ枚から）
(function(){
  var d=document,slides=[].slice.call(d.querySelectorAll('.slide'));
  if(!slides.length)return;
  d.documentElement.classList.add('js');
  var nav=d.createElement('nav');nav.className='nav';nav.setAttribute('aria-label','スライドの送り');
  nav.innerHTML='<span class="bar"></span><button type="button" data-d="-1" aria-label="前のスライド">←</button><output aria-live="polite"></output><button type="button" data-d="1" aria-label="次のスライド">→</button>';
  d.body.appendChild(nav);
  var out=nav.querySelector('output'),bar=nav.querySelector('.bar'),cur=-1;
  function go(i,push){
    i=Math.max(0,Math.min(slides.length-1,i));if(i===cur)return;
    if(cur>=0)slides[cur].classList.remove('on');
    cur=i;slides[i].classList.add('on');window.scrollTo(0,0);
    out.textContent=(i+1)+' / '+slides.length;bar.style.width=((i+1)/slides.length*100)+'%';
    var h='#'+(i+1);if(location.hash!==h)history[push?'pushState':'replaceState'](null,'',h);
  }
  function from(){var n=parseInt(location.hash.slice(1),10);return n>0?n-1:0}
  nav.addEventListener('click',function(e){var b=e.target.closest('button');if(b)go(cur+parseInt(b.getAttribute('data-d'),10),true)});
  d.addEventListener('keydown',function(e){
    if(e.altKey||e.ctrlKey||e.metaKey||/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName))return;
    var k=e.key,m={ArrowRight:1,ArrowDown:1,PageDown:1,' ':1,ArrowLeft:-1,ArrowUp:-1,PageUp:-1};
    if(k==='Home'){go(0,true);e.preventDefault()}else if(k==='End'){go(slides.length-1,true);e.preventDefault()}
    else if(m[k]){
      // 枚の中に縦の続きがあるときは、↓・Space は先に枚の中を送る
      var el=d.scrollingElement,more=el.scrollTop+innerHeight<el.scrollHeight-4,top=el.scrollTop>4;
      if((k==='ArrowDown'||k===' '||k==='PageDown')&&more)return;
      if((k==='ArrowUp'||k==='PageUp')&&top)return;
      if((k==='ArrowLeft'||k==='ArrowRight')&&e.target.closest&&e.target.closest('.tw'))return;
      go(cur+m[k],true);e.preventDefault();
    }
  });
  var sx=0,sy=0,st=0;
  d.addEventListener('touchstart',function(e){if(e.touches.length>1||e.target.closest('.tw')){st=0;return}var t=e.touches[0];sx=t.clientX;sy=t.clientY;st=Date.now()},{passive:true});
  d.addEventListener('touchend',function(e){
    var t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
    if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5&&st&&Date.now()-st<800)go(cur+(dx<0?1:-1),true);
  },{passive:true});
  // 枚の中の「→ B1-1」のような章-節の参照で、その枚へ跳ぶ
  d.addEventListener('click',function(e){
    var a=e.target.closest('a[data-go]');if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.button)return;e.preventDefault();
    var s=a.getAttribute('data-go');
    for(var i=0;i<slides.length;i++)if(slides[i].getAttribute('data-sec')===s||slides[i].getAttribute('data-role')===s){go(i,true);break}
  });
  addEventListener('popstate',function(){go(from(),false)});
  go(from(),false);
})();
