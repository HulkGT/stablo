/* Rodoslov — zajedničko obiteljsko stablo.
   Svatko tko ima poveznicu može dopuniti svoju granu; promjene vide svi. */
(function(){
'use strict';

var LS='korijeni.doc', LQ='rodoslov.queue', LW='rodoslov.welcome', LM='korijeni.me', LF='korijeni.filter';
var ME=null, FILTER=null, HIDE=null, LH='korijeni.hide', LA='korijeni.admin';
var CFG=window.CFG||{}, LABEL=60, VER='3.0', WINDOW=14;
var state={people:[],couples:[]}, L=null, z=1, sel=null, stamp=null, busy=false, empty=false, fresh={};

var $=function(id){return document.getElementById(id)};
var stage=$('stage'), wires=$('wires');

/* ---------- pohrana na uređaju ---------- */
function jget(k,f){ try{ var s=localStorage.getItem(k); return s?JSON.parse(s):f }catch(e){ return f } }
function jset(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)) }catch(e){} }
function saveLocal(){ jset(LS,{doc:state,stamp:stamp}) }

/* ---------- promjene ---------- */
function uid(){ return 'x'+Date.now().toString(36)+Math.random().toString(36).slice(2,6) }
function applyOp(doc,op){
  if(op.t==='p'){
    var i=doc.people.findIndex(function(x){return x.id===op.p.id});
    if(i<0) doc.people.push(op.p); else doc.people[i]=Object.assign({},doc.people[i],op.p);
  } else if(op.t==='c'){
    var j=doc.couples.findIndex(function(x){return x.id===op.c.id});
    if(j<0) doc.couples.push(op.c); else doc.couples[j]=Object.assign({},doc.couples[j],op.c);
  } else if(op.t==='m'){                       // uspomena
    doc.mem=doc.mem||[];
    var k=doc.mem.findIndex(function(x){return x.id===op.m.id});
    if(k<0) doc.mem.push(op.m); else doc.mem[k]=Object.assign({},doc.mem[k],op.m);
  } else if(op.t==='dm'){
    doc.mem=(doc.mem||[]).filter(function(x){return x.id!==op.id});
  } else if(op.t==='d'){
    doc.people=doc.people.filter(function(x){return x.id!==op.id});
    var gone=doc.couples.filter(function(c){return c.a===op.id||c.b===op.id}).map(function(c){return c.id});
    doc.couples=doc.couples.filter(function(c){return c.a!==op.id&&c.b!==op.id});
    doc.people.forEach(function(p){ if(gone.indexOf(p.pc)>=0) delete p.pc });
  }
  return doc;
}
function doOp(op,msg){
  if(op.t==='p'&&ME){ op.p=Object.assign({},op.p); if(!op.p.by) op.p.by=ME; }
  applyOp(state,op); saveLocal();
  var q=jget(LQ,[]); q.push(op); jset(LQ,q);
  if(op.t==='p') fresh[op.p.id]=Date.now();
  render(); if(msg) toast(msg); push();
}

/* ---------- zajednički spremnik (poslužitelj s prijavom) ---------- */
var LAU='korijeni.auth', AUTH=jget(LAU,null);
function on(){ return !!(CFG.server && AUTH && AUTH.token) }
function isAdmin(){ return !!(AUTH&&AUTH.user&&AUTH.user.admin) }
function adminKey(){ return isAdmin() }
async function srv(path,opt){
  opt=opt||{};
  var h={'Content-Type':'application/json'}; if(AUTH&&AUTH.token) h.Authorization='Bearer '+AUTH.token;
  var r=await fetch(CFG.server+path,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined});
  var j=null; try{ j=await r.json() }catch(e){}
  if(r.status===401 && AUTH){ logout(true); throw new Error('NO_SESSION') }
  return {ok:r.ok,status:r.status,j:j||{}};
}
function setSync(txt,ok){
  var el=$('sync');
  if(!txt){ el.hidden=true; return }
  el.hidden=false; el.textContent=txt; el.className='sync'+(ok?' ok':'');
  if(ok) setTimeout(function(){ el.hidden=true },2500);
}
async function pull(force){
  if(!on()) return;
  try{
    var r=await srv('/tree/doc'+(!force&&stamp?'?since='+stamp:''));
    if(!r.ok||r.j.same) return;
    stamp=r.j.updated||null;
    var d=r.j.data;
    if(!d||!d.people||!d.people.length){ empty=true; return }
    empty=false;
    var q=jget(LQ,[]);
    state=d; if(!state.couples) state.couples=[];
    q.forEach(function(op){ applyOp(state,op) });      // vlastite neposlane promjene zadrži
    saveLocal(); render(); setSync('',true);
  }catch(e){ /* bez mreže radimo dalje */ }
}
async function upPhotos(q){                     // nove slike najprije na poslužitelj, u stablu ostaje samo kratka oznaka
  for(var i=0;i<q.length;i++){
    var op=q[i]; if(op.t!=='p') continue;
    var L2=[op.p.ph].concat(op.p.px||[]), ch=false;
    for(var k=0;k<L2.length;k++){
      if(L2[k] && String(L2[k]).indexOf('data:')===0){
        var r=await srv('/tree/img',{method:'POST',body:{data:L2[k]}});
        if(!r.ok) throw new Error('IMG');
        L2[k]='w:'+r.j.id; ch=true;
      }
    }
    if(ch){ if('ph' in op.p) op.p.ph=L2[0]||null; if(op.p.px) op.p.px=L2.slice(1); }
  }
  return q;
}
async function push(){
  if(!on() || busy) return;
  var q=jget(LQ,[]); if(!q.length) return;
  var sending=q.length;                       // sve što stigne u međuvremenu ostaje u redu
  busy=true;
  try{
    q=await upPhotos(q); var all=jget(LQ,[]); jset(LQ,q.concat(all.slice(sending)));
    var r=await srv('/tree/doc');
    var rem=r.j.data;
    var cur=(rem&&rem.people&&rem.people.length)?rem:{people:state.people.slice(),couples:(state.couples||[]).slice()};
    if(!cur.couples) cur.couples=[];
    q.forEach(function(op){ applyOp(cur,op) });
    var u=await srv('/tree/doc',{method:'PUT',body:{data:cur,base:r.j.updated||0}});
    if(u.status===409){ busy=false; return setTimeout(push,1200); }       // netko je bio brži
    if(!u.ok){
      jset(LQ,jget(LQ,[]).slice(sending)); busy=false;
      toast(u.j.error==='DELETE_ADMIN_ONLY'?'Brisati može samo administrator.':'Promjena nije spremljena.');
      return pull(true);
    }
    var rest=jget(LQ,[]).slice(sending);
    state=u.j.data; stamp=u.j.updated;
    rest.forEach(function(op){ applyOp(state,op) });
    jset(LQ,rest); saveLocal(); render();
    setSync('Spremljeno za sve',true);
    if(rest.length){ busy=false; return push() }
  }catch(e){
    if(on()) setSync('Nema veze — spremljeno na mobitelu, poslat ću kasnije');
  }
  busy=false;
}
async function seedUp(){ return }                  // početno stablo dolazi prijenosom iz starog spremnika (administrator)

/* ---------- prijava ---------- */
async function kdf(email,pass){
  var te=new TextEncoder(), base=await crypto.subtle.importKey('raw',te.encode(pass),'PBKDF2',false,['deriveBits']);
  var bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:te.encode('korijeni|'+email.trim().toLowerCase()),iterations:310000},base,256);
  return btoa(String.fromCharCode.apply(null,new Uint8Array(bits)));
}
function invParam(){ try{ return new URLSearchParams(location.search).get('pozivnica')||'' }catch(e){ return '' } }
var authView=null;
function drawAuth(view,msg){
  authView=view||authView||(invParam()?'reg':'login');
  var inv=invParam(), v=authView, h='<div class="welin authin"><img class="wellogo" src="icon-192.png" alt=""><h2>Korijeni</h2>';
  if(v==='login') h+='<p>Naše obiteljsko stablo. Prijavi se svojim e-mailom i lozinkom.</p>'+
    '<label>E-mail<input type="email" id="a_e" autocomplete="username"></label><label>Lozinka<input type="password" id="a_p" autocomplete="current-password"></label>'+
    '<button class="welbig" data-u="login">Prijava</button>'+
    '<button class="welghost" data-u="v_reg">Imam pozivnicu</button><button class="welghost" data-u="v_reset">Zaboravio/la sam lozinku</button>';
  if(v==='reg') h+='<p>Pozivnica od obitelji. Jednom upiši ime, e-mail i lozinku. Poslije se samo prijavljuješ.</p>'+
    (inv?'':'<label>Kod pozivnice<input type="text" id="a_c" autocomplete="off"></label>')+
    '<label>Ime i prezime<input type="text" id="a_n" autocomplete="name"></label><label>E-mail<input type="email" id="a_e" autocomplete="username"></label>'+
    '<label>Lozinka (najmanje 8 znakova)<input type="password" id="a_p" autocomplete="new-password"></label>'+
    '<button class="welbig" data-u="reg">Pridruži se</button><button class="welghost" data-u="v_login">Već imam račun</button>';
  if(v==='reset') h+='<p>Administrator obitelji ti daje kod. S njim postaviš novu lozinku.</p>'+
    '<label>E-mail<input type="email" id="a_e" autocomplete="username"></label><label>Kod od administratora<input type="text" id="a_c" autocomplete="off"></label>'+
    '<label>Nova lozinka<input type="password" id="a_p" autocomplete="new-password"></label>'+
    '<button class="welbig" data-u="reset">Spremi novu lozinku</button><button class="welghost" data-u="v_login">Natrag na prijavu</button>';
  if(msg) h+='<p class="autherr">'+esc(msg)+'</p>';
  h+='<p class="hint">Stablo vide samo prijavljeni članovi obitelji.</p></div>';
  var w=$('auth'); w.innerHTML=h; w.hidden=false;
}
var AERR={WRONG_LOGIN:'E-mail ili lozinka nisu točni.',TOO_MANY:'Previše pokušaja. Pokušaj za 15 minuta.',BAD_INVITE:'Pozivnica ne vrijedi ili je istekla.',EXISTS:'Taj e-mail već ima račun. Prijavi se.',BLOCKED:'Pristup je zaključan. Javi se administratoru.',WRONG_CODE:'Kod nije točan ili je istekao.',BAD_REQUEST:'Provjeri upisane podatke.'};
async function authGo(kind){
  var e=(($('a_e')||{}).value||'').trim().toLowerCase(), pw=($('a_p')||{}).value||'';
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return drawAuth(null,'Upiši ispravan e-mail.');
  if(pw.length<(kind==='login'?1:8)) return drawAuth(null,kind==='login'?'Upiši lozinku.':'Lozinka treba najmanje 8 znakova.');
  var body={email:e,auth:await kdf(e,pw)}, path='/tree/login';
  if(kind==='reg'){ body.name=(($('a_n')||{}).value||'').trim(); body.invite=invParam()||(($('a_c')||{}).value||'').trim(); if(!body.name) return drawAuth(null,'Upiši svoje ime.'); path='/tree/register' }
  if(kind==='reset'){ body.code=(($('a_c')||{}).value||'').trim(); path='/tree/reset' }
  var r; try{ r=await srv(path,{method:'POST',body:body}) }catch(x){ return drawAuth(null,'Nema veze s poslužiteljem.') }
  if(!r.ok) return drawAuth(null,AERR[r.j.error]||'Nije uspjelo.');
  AUTH={token:r.j.token,user:r.j.user}; jset(LAU,AUTH);
  ME=AUTH.user.name; try{ localStorage.setItem(LM,ME) }catch(x){}
  if(invParam()) try{ history.replaceState(null,'',location.pathname+location.hash) }catch(x){}
  $('auth').hidden=true; startSync();
}
function logout(expired){
  if(AUTH&&!expired) srv('/tree/logout',{method:'POST'}).catch(function(){});
  AUTH=null; try{ [LAU,LS,LQ].forEach(function(k){ localStorage.removeItem(k) }) }catch(e){}
  state={people:[],couples:[]}; stamp=null; render();
  drawAuth('login',expired?'Prijava je istekla. Prijavi se ponovno.':null);
}
$('auth').addEventListener('click',function(e){
  var b=e.target.closest('[data-u]'); if(!b) return; var u=b.dataset.u;
  if(u.indexOf('v_')===0) return drawAuth(u.slice(2));
  b.disabled=true; b.textContent='…'; authGo(u);
});
$('auth').addEventListener('keydown',function(e){ if(e.key==='Enter'){ var b=$('auth').querySelector('.welbig'); if(b) b.click() } });

/* ---------- administracija ---------- */
async function adminPanel(){
  var m=$('modal');
  m.innerHTML='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div><h4>Administracija</h4><p class="hint">Učitavam…</p>';
  m.hidden=false; syncOverlay(); m._save=null; syncHist();
  var iv=await srv('/tree/admin/invites'), us=await srv('/tree/admin/users');
  var nowT=Date.now(), base=location.origin+location.pathname;
  var inv=(iv.j.invites||[]).filter(function(x){ return !x.revoked && x.expires>nowT });
  var h='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div><h4>Administracija</h4>'+
    '<div class="sec">Pozivnice</div><p class="hint">Pošalji poveznicu obitelji (npr. u WhatsApp grupu). Tko je otvori, može se jednom registrirati.</p>'+
    inv.map(function(x){ var link=base+'?pozivnica='+encodeURIComponent(x.code);
      return '<div class="invrow"><input readonly value="'+esc(link)+'"><small>vrijedi do '+new Date(x.expires).toLocaleDateString('hr-HR')+' · korištena '+x.uses+'×</small>'+
        '<button class="btn" data-a="invcopy" data-s="'+esc(link)+'">Kopiraj</button><button class="btn quiet" data-a="invdel" data-s="'+esc(x.code)+'">Poništi</button></div>' }).join('')+
    '<button class="btn full" data-a="invnew">Nova pozivnica (14 dana)</button>'+
    '<div class="sec">Članovi</div>'+(us.j.users||[]).map(function(u){
      return '<div class="invrow"><b>'+esc(u.name)+'</b><small>'+esc(u.email)+(u.admin?' · administrator':'')+(u.blocked?' · zaključan':'')+'</small>'+
        (u.admin?'':'<button class="btn quiet" data-a="ublock" data-s="'+esc(u.id)+'" data-v="'+(u.blocked?'unblock':'block')+'">'+(u.blocked?'Otključaj':'Zaključaj')+'</button>')+
        '<button class="btn quiet" data-a="ureset" data-s="'+esc(u.id)+'">Kod za lozinku</button></div>' }).join('')+
    '<div class="sec">Prijenos</div><p class="hint">Jednom: preuzmi stablo i fotografije iz starog otvorenog spremnika na zaštićeni poslužitelj.</p>'+
    '<button class="btn full" data-a="migrate">Prenesi iz starog spremnika</button>'+
    '<div class="acts"><button class="btn primary full" data-a="cancel">Gotovo</button></div>';
  m.innerHTML=h;
}
async function migrate(){
  var O=CFG.old||{}; if(!O.url||!O.key) return toast('Stari spremnik nije postavljen.');
  var m=$('modal'), say=function(t){ var x=m.querySelector('.migst'); if(!x){ x=document.createElement('p'); x.className='hint migst'; m.appendChild(x) } x.textContent=t };
  try{
    say('Čitam staro stablo…');
    var r=await fetch(O.url+'/rest/v1/'+(O.table||'tree')+'?id=eq.1&select=data',{headers:{apikey:O.key}});
    var j=await r.json(); var d=j&&j[0]&&j[0].data; if(!d||!d.people||!d.people.length) return say('Staro stablo je prazno ili nedostupno.');
    d=JSON.parse(JSON.stringify(d)); if(!d.couples) d.couples=[]; delete d.mem;
    var refs=[]; d.people.forEach(function(p){ [p.ph].concat(p.px||[]).forEach(function(v){ if(v) refs.push(v) }) });
    var map={}, n=0, fail=0;
    for(var i=0;i<refs.length;i++){
      var v=refs[i]; if(map[v]) continue; say('Fotografije: '+(++n)+' / '+refs.length);
      try{
        var data, id;
        if(String(v).indexOf('data:')===0){ data=v; var u=await srv('/tree/img',{method:'POST',body:{data:v}}); if(!u.ok) throw 0; map[v]='w:'+u.j.id; continue }
        var key=String(v).replace(/^photos\//,'').replace(/\.jpg$/,''); if(/^w:/.test(key)){ map[v]=key; continue }
        var url=String(v).indexOf('http')===0?v:O.url+'/storage/v1/object/public/foto/seed/'+key+'.jpg';
        var bl=await (await fetch(url)).blob();
        data=await new Promise(function(res){ var fr=new FileReader(); fr.onload=function(){ res(fr.result) }; fr.readAsDataURL(bl) });
        id='s_'+key.replace(/[^\w-]/g,'').slice(0,50);
        var u2=await srv('/tree/admin/img',{method:'POST',body:{id:id,data:String(data).replace(/^data:[^,]*,/,'')}}); if(!u2.ok) throw 0;
        map[v]='w:'+id;
      }catch(x){ fail++; map[v]=null }
    }
    d.people.forEach(function(p){ var a=[p.ph].concat(p.px||[]).map(function(v){ return v?map[v]:null }).filter(Boolean); p.ph=a[0]||null; p.px=a.slice(1) });
    say('Spremam stablo…');
    var cur=await srv('/tree/doc'); var w=await srv('/tree/doc',{method:'PUT',body:{data:d,base:cur.j.updated||0}});
    if(!w.ok) return say('Spremanje nije uspjelo ('+(w.j.error||w.status)+').');
    jset(LQ,[]); state=w.j.data; stamp=w.j.updated; saveLocal(); render();
    say('Gotovo: '+d.people.length+' osoba, '+(n-fail)+' fotografija'+(fail?', '+fail+' nije uspjelo':'')+'.');
  }catch(e){ say('Prijenos nije uspio: '+(e&&e.message||e)) }
}
function startSync(){
  pull(true).then(push);
  if(!startSync.t) startSync.t=setInterval(function(){ if(!document.hidden) pull() },20000);
}

/* ---------- crtanje ---------- */
var FOTO=(CFG.server||'')+'/tree/img/';
function photoUrl(v){                 // 'w:id' -> slika s poslužitelja (samo uz prijavu)
  if(!v) return null;
  v=String(v);
  if(v.indexOf('data:')===0) return v;
  if(v.indexOf('w:')===0) return FOTO+encodeURIComponent(v.slice(2))+'?t='+encodeURIComponent((AUTH&&AUTH.token)||'');
  return null;
}
function photoSrc(p){ return photoUrl(p&&p.ph) }
function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]}) }
function initials(n){ return String(n||'?').trim().split(/\s+/).map(function(w){return w[0]}).slice(0,2).join('') }
function life(p){ return Home.life(p) }
function nameOf(p){ return Home.display(p) }
function photos(p){ var a=[]; if(p.ph) a.push(photoSrc(p)); (p.px||[]).forEach(function(x){ a.push(photoUrl(x)) }); return a }

function card(p,x,y){
  var b=document.createElement('button');
  b.className='p'+(p.d?' dead':'')+((Date.now()-(fresh[p.id]||0)<90000)?' new':'');
  b.type='button'; b.dataset.id=p.id;
  var C=Math.round(Tree.CARD*z);
  b.style.left=Math.round(x*z)+'px'; b.style.top=Math.round(y*z)+'px';
  b.style.width=C+'px';
  var src=photoSrc(p);
  var fs=Math.max(6,Math.round(11.5*z*10)/10), fy=Math.max(5.5,Math.round(10*z*10)/10);
  var lw=Math.round((Tree.CARD+Tree.GAPIN-4)*z);           // ime nikad šire od svoje kartice
  b.innerHTML='<span class="fr" style="width:'+C+'px;height:'+C+'px">'+
    (src?'<img src="'+esc(src)+'" alt="">':'<span class="mono" style="font-size:'+Math.round(C*0.26)+'px">'+esc(initials(p.n))+'</span>')+'</span>'+
    '<span class="nm" style="font-size:'+fs+'px;width:'+lw+'px">'+esc(p.n)+'</span>'+
    (p.md?'<span class="md" style="font-size:'+fy+'px;width:'+lw+'px">r. '+esc(p.md)+'</span>':'')+
    '<span class="yr" style="font-size:'+fy+'px">'+esc(life(p))+'</span>';
  return b;
}
var FAMTONES=['#A68A5B','#6E8790','#8E8A55'];
function wire(d,red,tone){
  var e=document.createElementNS('http://www.w3.org/2000/svg','path');
  e.setAttribute('d',d); e.setAttribute('fill','none');
  e.setAttribute('stroke',red?'#993720':(tone||'#B09B74'));
  e.setAttribute('stroke-width',Math.max(1,(red?1.8:1.2)*z));
  wires.appendChild(e); return e;
}
function knot(x,y,r,red){
  var e=document.createElementNS('http://www.w3.org/2000/svg','path');
  e.setAttribute('d','M'+x+' '+(y-r)+'L'+(x+r)+' '+y+'L'+x+' '+(y+r)+'L'+(x-r)+' '+y+'Z');
  e.setAttribute('fill',red?'#993720':'#B09B74'); wires.appendChild(e);
}
function render(){
  L=Tree.build(visible());
  var C=L.CARD, Z=function(v){ return v*z };
  stage.querySelectorAll('.p').forEach(function(e){ e.remove() });
  wires.innerHTML='';
  var W=Math.round((L.width+2)*z), H=Math.round((L.height+LABEL+10)*z);
  stage.style.width=W+'px'; stage.style.height=H+'px';
  stage.style.margin = (W > vw()-32) ? '0' : '0 auto';
  wires.setAttribute('viewBox','0 0 '+W+' '+H);
  wires.setAttribute('width',W); wires.setAttribute('height',H);

  var famIx={};
  L.rows.forEach(function(r){ var n=0; r.forEach(function(u){ if(u.kids.length) famIx[u.id]=n++ }) });
  L.units.forEach(function(u){
    u.m.forEach(function(id){ stage.appendChild(card(L.P[id],u.pos[id],u.y)) });
    if(u.m.length===2){
      var x1=u.pos[u.m[0]]+C, x2=u.pos[u.m[1]], y=u.y+C/2;
      wire('M'+Z(x1+4)+' '+Z(y)+'H'+Z(x2-4)); knot(Z((x1+x2)/2),Z(y),Math.max(2,4.5*z));
    }
    if(u.kids.length){
      var fi=famIx[u.id]||0;                       // svaka obitelj svoju visinu i nijansu crte
      var tone=FAMTONES[fi%FAMTONES.length];
      var ox=u.x+u.w/2, oy=u.y+C+LABEL-6;
      var top=Math.min.apply(null,u.kids.map(function(k){return k.y}));
      var bus=top-20-(fi%3)*14;
      var xs=[ox];
      u.kids.forEach(function(k){
        var kx=k.x+k.w/2;
        k.m.forEach(function(id){ if(L.P[id].pc && L.C[L.P[id].pc]===L.C[u.cid]) kx=k.pos[id]+C/2 });
        xs.push(kx);
        wire('M'+Z(kx)+' '+Z(bus)+'V'+Z(k.y-5), false, tone);
      });
      wire('M'+Z(ox)+' '+Z(oy)+'V'+Z(bus), false, tone);
      wire('M'+Z(Math.min.apply(null,xs))+' '+Z(bus)+'H'+Z(Math.max.apply(null,xs)), false, tone);
      knot(Z(ox),Z(oy),Math.max(2,3.5*z));
    }
  });
  $('count').textContent=state.people.length+' osoba · '+L.gens+' koljena';
  if(typeof renderHome==='function') renderHome();
}

/* ---------- zum ---------- */
var zoomByUser=false;
function apply(){ render() }
function setZ(v){ z=Math.min(1.8,Math.max(.22,v)); try{ if(zoomByUser) localStorage.setItem('korijeni.zoom',z) }catch(e){} render() }
function vw(){                                   // širina prozora za stablo
  var tv=$('treeview'); if(tv && !tv.hidden && tv.clientWidth>200) return tv.clientWidth-32;
  var a=[window.innerWidth, document.documentElement.clientWidth];
  if(window.visualViewport) a.push(window.visualViewport.width);
  if(window.screen&&screen.width) a.push(screen.width);
  a=a.filter(function(x){ return x>200 });
  return a.length?Math.round(Math.min.apply(null,a)):360;
}
function vhh(){
  var tv=$('treeview'); if(tv && !tv.hidden && tv.clientHeight>200) return tv.clientHeight;
  var a=[window.innerHeight, document.documentElement.clientHeight];
  if(window.visualViewport) a.push(window.visualViewport.height);
  a=a.filter(function(x){ return x>200 });
  return a.length?Math.round(Math.min.apply(null,a)):640;
}
function fit(){                                   // cijelo stablo stane na zaslon
  setZ(Math.min(1.1,(vw()-24)/(L.width+40), (vhh()-150)/(L.height+90)));
}
function startZoom(){                             // čitljivo, ali ne šire nego što treba
  var f=Math.min(1.1,(vw()-24)/(L.width+40), (vhh()-150)/(L.height+90));
  return Math.max(.55, f);
}
function meCard(){                                  // kartica osobe koja koristi mobitel
  if(!ME||!L) return null;
  var first=String(ME).trim().split(/\s+/)[0].toLowerCase();
  var cand=state.people.filter(function(p){ return !p.d && String(p.n).toLowerCase().split(/\s+/)[0]===first });
  if(!cand.length) return null;
  var full=state.people.filter(function(p){ return String(p.n).toLowerCase()===String(ME).trim().toLowerCase() });
  var p=(full[0]||cand[0]);
  return stage.querySelector('.p[data-id="'+p.id+'"]');
}
function start(){                                              // čitljiv početak
  var saved=null; try{ saved=parseFloat(localStorage.getItem('korijeni.zoom'))||null }catch(e){}
  if(saved) setZ(saved); else setZ(startZoom());
  setTimeout(function(){
    var el=$('treeview');
    var me=meCard();
    if(me){                                          // počni od sebe
      var r=me.getBoundingClientRect();
      var cr=el.getBoundingClientRect();
      el.scrollLeft=Math.max(0, el.scrollLeft + (r.left-cr.left) + r.width/2 - el.clientWidth/2);
      el.scrollTop=Math.max(0, el.scrollTop + (r.top-cr.top) - el.clientHeight*0.3);
      me.classList.add('me'); setTimeout(function(){ me.classList.remove('me') },2600);
    } else {
      el.scrollLeft=Math.max(0,(stage.offsetWidth-el.clientWidth)/2);
      el.scrollTop=0;
    }
  },0);
}

/* Listić/obrazac prate vidljivi dio zaslona, i kad je stranica raširena prstima */
function syncOverlay(){                       // prozori su preko cijelog zaslona, ništa se ne pomiče
  ['sheet','modal','toast'].forEach(function(id){
    var el=$(id); if(el&&id!=='toast'){ el.style.transform=''; el.style.width='' }
  });
  if(true) return;
  var v=window.visualViewport; if(!v) return;
  var ch=document.documentElement.clientHeight||window.innerHeight;
  var cw=document.documentElement.clientWidth||window.innerWidth;
  var dx=Math.round(Math.max(0,v.offsetLeft));
  var dy=Math.min(0, Math.round(v.offsetTop+v.height-ch));   // samo prema gore (tipkovnica), nikad dolje
  ['sheet','modal','toast'].forEach(function(id){
    var el=$(id); if(!el||el.hidden) return;
    el.style.transform='translate('+dx+'px,'+dy+'px)'+(id==='toast'?' translateX(-50%)':'');
    if(id!=='toast') el.style.width=Math.round(Math.min(v.width,cw))+'px';
  });
}
if(window.visualViewport){
  window.visualViewport.addEventListener('resize',syncOverlay);
  window.visualViewport.addEventListener('scroll',syncOverlay);
}

/* ---------- listić o osobi ---------- */
function rel(id){
  var p=L.P[id], rows=[];
  var cs=state.couples.filter(function(c){return c.a===id||c.b===id});
  var par=[];
  cs.forEach(function(c){ var o=c.a===id?c.b:c.a; if(o&&L.P[o]) par.push(nameOf(L.P[o])) });
  if(par.length) rows.push(['Partner', par.join(', ')]);
  if(p.pc&&L.C[p.pc]){
    var c=L.C[p.pc];
    var rod=[c.a,c.b].filter(Boolean).map(function(x){ return L.P[x]?nameOf(L.P[x]):'' }).filter(Boolean);
    if(rod.length) rows.push([rod.length>1?'Roditelji':'Roditelj', rod.join(' i ')]);
  }
  var kids=[];
  cs.forEach(function(c){ (L.kids[c.id]||[]).forEach(function(k){ kids.push(nameOf(L.P[k])) }) });
  if(kids.length) rows.push([kids.length>1?'Djeca':'Dijete', kids.join(', ')]);
  if(p.pc){
    var sib=state.people.filter(function(x){ return x.pc===p.pc && x.id!==id }).map(nameOf);
    if(sib.length) rows.push([sib.length>1?'Braća i sestre':'Brat / sestra', sib.join(', ')]);
  }
  if(!rows.length) return '';
  return '<dl class="rel">'+rows.map(function(r){
    return '<dt>'+esc(r[0])+'</dt><dd>'+esc(r[1])+'</dd>';
  }).join('')+'</dl>';
}
function openSheet(id){
  if($('treeview').hidden) go('stablo');
  sel=id; var p=L.P[id], s=$('sheet');
  var ph=photos(p), main=ph[0];
  var yb=Home.year(p.b), yd=Home.year(p.d);
  var age=(yb&&yd)?('  ·  '+(yd-yb)+' g.'):'';
  var datum=Home.fmt(p.b)+(p.d?' – '+Home.fmt(p.d):(p.b?' –':''));
  s.innerHTML='<div class="grip"><button class="close" data-a="close" aria-label="Zatvori">&times;</button></div><div class="sh">'+
    '<span class="fr">'+(main?'<img src="'+esc(main)+'" alt="" data-zoom="'+esc(main)+'">':'<span class="mono">'+esc(initials(p.n))+'</span>')+'</span>'+
    '<div><h3>'+esc(nameOf(p))+'</h3><div class="meta">'+esc(datum||'godine nepoznate')+esc(age)+'</div></div></div>'+
    (ph.length>1?'<div class="gal">'+ph.map(function(x){return '<img src="'+esc(x)+'" alt="" data-zoom="'+esc(x)+'">'}).join('')+'</div>':'')+
    (p.nt?'<p class="note">'+esc(p.nt)+'</p>':'')+
    rel(id)+
    (p.by?'<p class="note soft small">upisao/la '+esc(p.by)+'</p>':'')+
    '<div class="acts">'+
      '<button class="btn" data-a="partner">Dodaj partnera</button>'+
      '<button class="btn" data-a="child">Dodaj dijete</button>'+
      '<button class="btn" data-a="parent">Dodaj roditelja</button>'+
      '<button class="btn" data-a="edit">Uredi</button>'+
      '<button class="btn quiet full" data-a="close">Zatvori</button>'+
    '</div>';
  s.hidden=false; syncOverlay(); syncHist();
}
function closeSheet(){ $('sheet').hidden=true; sel=null }

/* ---------- obrazac ---------- */
var pendingPhotos=[];
function dateFields(pre,label,val){
  var p=Home.parts(val)||{y:'',m:'',d:''};
  return '<label>'+label+'</label><div class="row3">'+
    '<input type="number" id="'+pre+'_d" inputmode="numeric" placeholder="dan" min="1" max="31" value="'+(p.d||'')+'">'+
    '<input type="number" id="'+pre+'_m" inputmode="numeric" placeholder="mjesec" min="1" max="12" value="'+(p.m||'')+'">'+
    '<input type="number" id="'+pre+'_y" inputmode="numeric" placeholder="godina" value="'+(p.y||'')+'"></div>';
}
function readDate(pre){
  var d=($(pre+'_d').value||'').trim(), m=($(pre+'_m').value||'').trim(), y=($(pre+'_y').value||'').trim();
  if(!y) return '';
  var o=String(+y);
  if(m){ o+='-'+(+m<10?'0':'')+(+m); if(d) o+='-'+(+d<10?'0':'')+(+d) }
  return o;
}
function photoStrip(){
  var h='';
  pendingPhotos.forEach(function(src,i){
    h+='<span class="ph'+(i===0?' main':'')+'"><img src="'+esc(src)+'" alt="">'+
       '<button class="x" data-a="rmph" data-i="'+i+'" aria-label="Makni">×</button>'+
       (i===0?'<span class="star">Glavna</span>':'<button class="star set" data-a="mainph" data-i="'+i+'">Postavi glavnu</button>')+'</span>';
  });
  if(pendingPhotos.length<3) h+='<button class="ph add" data-a="pick">+</button>';
  return h;
}
var pendingForm=null;
function form(title,person,hint,onSave,extra){
  if(!ME){ pendingForm=[title,person,hint,onSave,extra]; return askName('need') }
  pendingPhotos=person?photos(person).slice(0,3):[];
  var m=$('modal');
  m.innerHTML='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div><h4>'+esc(title)+'</h4>'+
    (hint?'<p class="hint">'+esc(hint)+'</p>':'')+
    '<label>Ime i prezime<input type="text" id="f_n" value="'+esc(person?person.n:'')+'" autocomplete="off"></label>'+
    '<label>Djevojačko prezime <span class="opt">ako se mijenjalo</span>'+
      '<input type="text" id="f_md" value="'+esc(person&&person.md?person.md:'')+'" autocomplete="off"></label>'+
    dateFields('f_b','Rođenje',person?person.b:'')+
    dateFields('f_x','Smrt <span class="opt">ostavi prazno ako je živ/a</span>',person?person.d:'')+
    '<label>Bilješka<textarea id="f_t">'+esc(person&&person.nt?person.nt:'')+'</textarea></label>'+
    '<label>Fotografije <span class="opt">najviše tri</span></label>'+
    '<div class="phs" id="f_phs">'+photoStrip()+'</div>'+
    '<input type="file" id="f_f" accept="image/*" hidden>'+
    '<div class="acts"><button class="btn primary full" data-a="save">Spremi</button>'+
    (extra||'')+
    '<button class="btn quiet full" data-a="cancel">Odustani</button></div>';
  m.hidden=false; syncOverlay(); syncHist();
  m._save=onSave;
  setTimeout(function(){ var e=$('f_n'); if(e&&!person) e.focus() },120);
}
function closeForm(){ $('modal').hidden=true; pendingPhotos=[] }
function plainPhoto(src){            // adresa slike -> kratka oznaka 'w:id', nove slike ostaju kakve jesu
  var s2=String(src||'');
  if(s2.indexOf(FOTO)===0) return 'w:'+decodeURIComponent(s2.slice(FOTO.length).split('?')[0]);
  return src;
}
function readForm(){
  var ph=pendingPhotos.map(plainPhoto);
  return {n:($('f_n').value||'').trim(), md:($('f_md').value||'').trim(),
          b:readDate('f_b'), d:readDate('f_x'),
          nt:($('f_t').value||'').trim(),
          ph:ph[0]||null, px:ph.slice(1)};
}
function shrink(file,cb){
  var fr=new FileReader();
  fr.onload=function(){
    var im=new Image();
    im.onload=function(){
      var s=Math.min(im.width,im.height), c=document.createElement('canvas'), S=420;
      c.width=S; c.height=S;
      c.getContext('2d').drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,S,S);
      cb(c.toDataURL('image/jpeg',.72));
    };
    im.onerror=function(){ toast('Slika se ne može otvoriti') };
    im.src=fr.result;
  };
  fr.readAsDataURL(file);
}

/* ---------- radnje ---------- */
function addPartner(id){
  form('Novi partner','',  'Osoba se dodaje uz '+L.P[id].n+'.', function(v){
    if(!v.n) return toast('Upiši barem ime');
    var np=Object.assign({id:uid()},v);
    doOp({t:'p',p:np});
    var mine=state.couples.filter(function(c){return (c.a===id&&!c.b)});
    if(mine.length) doOp({t:'c',c:{id:mine[0].id,a:id,b:np.id}},'Dodano');
    else doOp({t:'c',c:{id:'c'+uid(),a:id,b:np.id}},'Dodano');
  });
}
function addChild(id){
  var c=state.couples.filter(function(x){return x.a===id||x.b===id})[0];
  form('Novo dijete','', c? ('Dijete od: '+[c.a,c.b].filter(Boolean).map(function(x){return L.P[x].n}).join(' i ')+'.')
                           : ('Dijete od: '+L.P[id].n+'. Partnera možeš dodati kasnije.'), function(v){
    if(!v.n) return toast('Upiši barem ime');
    var cid;
    if(c) cid=c.id; else { cid='c'+uid(); doOp({t:'c',c:{id:cid,a:id,b:null}}); }
    doOp({t:'p',p:Object.assign({id:uid(),pc:cid},v)},'Dodano');
  });
}
function addParent(id){
  var p=L.P[id], have=p.pc&&L.C[p.pc]?L.C[p.pc]:null;
  if(have&&have.a&&have.b) return toast('Oba roditelja su već upisana');
  form('Novi roditelj','', 'Roditelj od: '+p.n+'.', function(v){
    if(!v.n) return toast('Upiši barem ime');
    var np=Object.assign({id:uid()},v);
    doOp({t:'p',p:np});
    if(have) doOp({t:'c',c:{id:have.id,a:have.a,b:np.id}},'Dodano');
    else{ var cid='c'+uid(); doOp({t:'c',c:{id:cid,a:np.id,b:null}}); doOp({t:'p',p:{id:id,pc:cid}},'Dodano'); }
  });
}
var editing=null;
function editPerson(id){
  editing=id;
  var p=L.P[id];
  form('Uredi osobu',p,'',function(v){
    if(!v.n) return toast('Ime ne smije biti prazno');
    doOp({t:'p',p:Object.assign({id:id},v)},'Spremljeno');
  }, adminKey()?'<button class="btn full" data-a="del">Obriši osobu</button>':'');
}

/* ---------- navigacija: tipka natrag ide korak po korak ---------- */
function uiDepth(){
  var d=$('treeview').hidden?0:1;
  if(!$('sheet').hidden || !$('modal').hidden) d++;
  if(!$('lb').hidden) d++;
  return d;
}
var pushed=0, skipPop=0;
function syncHist(){
  var n=uiDepth(), guard=0;
  while(pushed<n && guard++<4){
    try{ history.pushState({kor:pushed+1},''); pushed++ }catch(e){ pushed=n; break }
  }
}
function closeTopNow(){
  if(!$('lb').hidden){ $('lb').hidden=true; return }
  if(!$('modal').hidden){ closeForm(); renderHome(); return }
  if(!$('sheet').hidden){ closeSheet(); return }
  if(!$('treeview').hidden){ go('home',true); return }
}
function closeTop(){
  closeTopNow();
  if(pushed>0){ skipPop++; pushed--; try{ history.back() }catch(e){} }
}
window.addEventListener('popstate',function(){
  if(skipPop>0){ skipPop--; return }
  closeTopNow();
  pushed=uiDepth();
});

/* ---------- početni zaslon ---------- */
function go(view,silent){
  var tree = view==='stablo';
  $('home').hidden=tree; $('treeview').hidden=!tree;
  $('back').hidden=!tree; $('treetools').hidden=!tree; $('count').hidden=!tree;
  var want = tree ? '#stablo' : location.pathname+location.search;
  if(tree && L) start();
  if(!tree){ closeSheet(); closeForm(); renderHome(); }
  if(!silent){ syncHist(); }
  try{ if(tree ? location.hash!=='#stablo' : location.hash) history.replaceState(history.state,'',want) }catch(e){}
  window.scrollTo(0,0);
}
function hideSet(){ if(HIDE===null) HIDE=jget(LH,[])||[]; return HIDE }
function visible(){                     // obitelji koje je korisnik sakrio na ovom mobitelu
  var H=hideSet(); if(!H.length) return state;
  var gone={};
  state.people.forEach(function(p){ if(H.indexOf(Home.surname(p.n))>=0) gone[p.id]=1 });
  // tko se samo priženio/udao u skrivenu obitelj, nestaje s njom
  state.people.forEach(function(p){
    if(gone[p.id] || p.pc) return;
    var cs=state.couples.filter(function(c){ return c.a===p.id||c.b===p.id });
    if(cs.length && cs.every(function(c){ var o=c.a===p.id?c.b:c.a; return !o||gone[o] })) gone[p.id]=1;
  });
  return {people:state.people.filter(function(p){ return !gone[p.id] }), couples:state.couples};
}
function filterSet(){ if(FILTER===null) FILTER=jget(LF,null); return FILTER }
function renderHome(){
  if(!L) return;
  var el=$('home'); if(!el) return;
  var B=Home.birthdays(visible().people, filterSet(), new Date(), WINDOW);
  var ed=Home.editors(state.people);
  var h='';
  if(B.length){
    var n=B[0], src=photos(n.p)[0];
    h+='<button class="big" data-h="osoba" data-id="'+n.p.id+'">'+
      '<span class="fr">'+(src?'<img src="'+esc(src)+'" alt="">':'<span class="mono">'+esc(initials(n.p.n))+'</span>')+'</span>'+
      '<div><span class="s">'+esc(Home.inDays(n.days))+'</span>'+
      '<div class="n">'+esc(nameOf(n.p))+'</div>'+
      '<div class="d">puni '+n.turns+' · '+esc(Home.fmt(n.p.b))+'</div></div></button>';
  } else {
    var anyDate=state.people.some(function(p){ var q=Home.parts(p.b); return !p.d && q && q.m && q.d });
    h+='<div class="big empty"><div>'+
       (anyDate
         ? '<div class="n">Nema rođendana u sljedeća dva tjedna</div>'+
           '<div class="d">Javit će se ovdje dva tjedna prije.</div>'
         : '<div class="n">Još nema rođendana</div>'+
           '<div class="d">Upiši dan i mjesec kod osoba i ovdje će se pojaviti.</div>')+
       '</div></div>';
  }
  h+='<button class="cta" data-h="stablo">Otvori stablo</button>'+
     '<div class="statline">'+state.people.length+' osoba · '+L.gens+' koljena</div>';
  if(B.length>1){
    h+='<div class="sec">Uskoro<button class="lnk" data-h="filter">Postavke</button></div><div class="rowlist">';
    B.slice(1,8).forEach(function(b){
      var s2=photos(b.p)[0];
      h+='<button class="row" data-h="osoba" data-id="'+b.p.id+'">'+
        (s2?'<img src="'+esc(s2)+'" alt="">':'<span class="rmono">'+esc(initials(b.p.n))+'</span>')+
        '<span class="nm">'+esc(nameOf(b.p))+'</span>'+
        '<span class="dt">'+esc(Home.short(b.p.b))+' · '+b.turns+'</span></button>';
    });
    h+='</div>';
  } else {
    h+='<div class="sec">Rođendani<button class="lnk" data-h="filter">Postavke</button></div>'+
       '<p class="soft small">Prikazuju se dva tjedna unaprijed, samo za žive.</p>';
  }
  h+='<div class="sec">Tko upisuje</div><div class="who">';
  if(ed.length) ed.forEach(function(e){ h+='<span class="chip'+(e.name===ME?' me':'')+'">'+esc(e.name)+'</span>' });
  else h+='<span class="chip">još nitko</span>';
  if(ME) h+='<button class="chip add" data-h="ime">to si ti: '+esc(ME)+'</button>';
  else h+='<button class="chip add" data-h="ime">upiši svoje ime</button>';
  h+='</div>';
  el.innerHTML=h;
}
function askName(first){
  var m=$('modal');
  m.innerHTML='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div><h4>Kako se zoveš?</h4>'+
    '<p class="hint">'+(first==='need'?'Prije upisa treba tvoje ime, da ostali vide tko je što dodao. Bez lozinke.':'Samo ime, bez lozinke. Tako ostali vide tko je koga upisao. Možeš i preskočiti.')+'</p>'+
    '<label>Tvoje ime<input type="text" id="f_me" value="'+esc(ME||'')+'" autocomplete="given-name"></label>'+
    '<div class="acts"><button class="btn primary full" data-a="saveme">Spremi</button>'+
    '<button class="btn quiet full" data-a="cancel">'+(first===true?'Preskoči':'Odustani')+'</button></div>';
  m.hidden=false; syncOverlay(); m._save=null; syncHist();
  setTimeout(function(){ var e=$('f_me'); if(e) e.focus() },150);
}
function askFilter(){
  var all=Home.surnames(state.people), cur=filterSet(), hid=hideSet();
  var m=$('modal');
  m.innerHTML='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div><h4>Postavke</h4>'+
    '<p class="hint">Vrijedi samo za ovaj mobitel. Drugi i dalje vide sve.</p>'+
    '<div class="sec">Obitelji u stablu</div>'+
    '<p class="hint">Isključi obitelji koje ne želiš vidjeti u stablu.</p>'+
    '<div class="who pick">'+all.map(function(x){
      var off=hid.indexOf(x)>=0;
      return '<button class="chip'+(off?' off':' on')+'" data-a="hid" data-s="'+esc(x)+'">'+(off?'':'✓ ')+esc(x)+'</button>';
    }).join('')+'</div>'+
    '<div class="sec">Rođendani</div>'+
    '<p class="hint">Bez odabira vidiš sve. Odaberi prezimena čije rođendane želiš.</p>'+
    '<div class="who pick">'+all.map(function(x){
      var on=cur&&cur.indexOf(x)>=0;
      return '<button class="chip'+(on?' on':'')+'" data-a="tog" data-s="'+esc(x)+'">'+esc(x)+'</button>';
    }).join('')+'</div>'+
    '<div class="sec">Podsjetnik</div>'+
    '<p class="hint">Rođendani iz popisa idu u kalendar na mobitelu, s podsjetnikom dan prije. Nove osobe dođu kad ovo ponoviš.</p>'+
    '<button class="btn full" data-a="ics">Rođendani u moj kalendar</button>'+
    '<div class="acts"><button class="btn full" data-a="allf">Pokaži sve</button>'+
    '<button class="btn primary full" data-a="cancel">Gotovo</button></div>'+
    '<div class="sec">Račun</div><p class="hint">Prijavljen/a kao <b>'+esc(AUTH&&AUTH.user?AUTH.user.name:'')+'</b>'+(isAdmin()?' · administrator':'')+'</p>'+
    (isAdmin()?'<button class="btn full" data-a="admin">Administracija: pozivnice i članovi</button>':'')+
    '<button class="btn quiet full" data-a="logout">Odjava</button>';
  m.hidden=false; syncOverlay(); m._save=null; syncHist();
}

/* ---------- rođendani u kalendar ---------- */
function icsBirthdays(){
  var L2=[], now=new Date(), stamp=now.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  visible().people.forEach(function(p){
    var b=Home.parts(p.b); if(p.d||!b||!b.m||!b.d) return;
    var f=filterSet(); if(f&&f.length&&f.indexOf(Home.surname(p.n))<0) return;
    var d=String(b.y)+(b.m<10?'0':'')+b.m+(b.d<10?'0':'')+b.d;
    L2.push('BEGIN:VEVENT','UID:korijeni-'+p.id+'@hulkgt.github.io','DTSTAMP:'+stamp,
      'DTSTART;VALUE=DATE:'+d,'RRULE:FREQ=YEARLY','SUMMARY:🎂 Rođendan: '+p.n,
      'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Sutra je rođendan: '+p.n,'TRIGGER:-PT15H','END:VALARM',
      'END:VEVENT');
  });
  if(!L2.length){ toast('Još nema rođendana s punim datumom.'); return }
  var txt=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Korijeni//HR','CALSCALE:GREGORIAN','X-WR-CALNAME:Korijeni rođendani'].concat(L2,['END:VCALENDAR']).join('\r\n');
  var a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([txt],{type:'text/calendar'}));
  a.download='korijeni-rodjendani.ics'; document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove() },2000);
  toast('Otvori datoteku i dodaj u kalendar.');
}

/* ---------- pomoć ---------- */
function help(){
  var m=$('modal');
  m.innerHTML='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div><h4>Kako dopuniti stablo</h4>'+
    '<p class="hint"><b>Verzija '+VER+'</b> · širina zaslona '+vw()+' px · zum '+Math.round(z*100)+'%</p>'+
    '<p class="hint">Dodirni bilo koju osobu. Otvori se njezin listić s gumbima: <b>Dodaj partnera</b>, <b>Dodaj dijete</b>, <b>Dodaj roditelja</b> i <b>Uredi</b>.</p>'+
    '<p class="hint">Dovoljno je ime. Godine, bilješka i fotografija mogu doći kasnije — fotografiju slikaš mobitelom ili biraš iz galerije.</p>'+
    '<p class="hint">Sve što upišeš vide i svi ostali. Ako nemaš internet, sprema se na mobitel i šalje se samo kad se vratiš na mrežu.</p>'+
    '<div class="acts"><button class="btn primary full" data-a="cancel">Jasno</button></div>';
  m.hidden=false; m._save=null;
}

/* ---------- poruke ---------- */
var tt;
function toast(msg){ var t=$('toast'); t.textContent=msg; t.hidden=false; syncOverlay(); clearTimeout(tt); tt=setTimeout(function(){t.hidden=true},2600) }

/* ---------- instalacija ---------- */
var INSTALL=null;
window.addEventListener('beforeinstallprompt',function(e){ e.preventDefault(); INSTALL=e; if(!$('wel').hidden) drawWel() });
window.addEventListener('appinstalled',function(){ try{localStorage.setItem(LW,'done')}catch(e){} });
var UA=navigator.userAgent||'';
var IOS=/iphone|ipad|ipod/i.test(UA)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
var AND=/android/i.test(UA);
var INAPP=/FBAN|FBAV|FB_IAB|Instagram|LinkedIn|Line\/|MicroMessenger|TikTok|Snapchat/i.test(UA)||(AND&&/;\s*wv\)/.test(UA));
var SAFARI=IOS&&!INAPP&&!/CriOS|FxiOS|EdgiOS|OPiOS/i.test(UA);
var EDGE=/EdgA\//i.test(UA), SAM=/SamsungBrowser/i.test(UA), OPERA=/OPR\//i.test(UA), FFOX=/Firefox\//i.test(UA);
var CHROME=AND && /Chrome\//i.test(UA) && !EDGE && !SAM && !OPERA && !FFOX && !INAPP;
function otherName(){
  if(INAPP) return 'preglednik WhatsAppa ili Facebooka';
  if(EDGE) return 'Edge';
  if(SAM) return 'Samsung Internet';
  if(OPERA) return 'Opera';
  if(FFOX) return 'Firefox';
  return 'ovaj preglednik';
}
var standalone=function(){ try{ return matchMedia('(display-mode: standalone)').matches||navigator.standalone===true }catch(e){ return false } };
function drawWel(){
  var h='<button class="welx" data-w="later" aria-label="Zatvori">&times;</button>'+
        '<img class="wellogo" src="icon-192.png" alt="">';

  if(AND && !CHROME){                       // Edge, Samsung Internet, WhatsApp … → u Chrome
    h+='<h2>Otvori u Chromeu</h2>'+
       '<p>Sad si u '+esc(otherName())+'. Stablo se najbolje instalira iz Chromea — jedan dodir i prebacit ću te.</p>'+
       '<button class="welbig" data-w="chrome">Otvori u Chromeu</button>'+
       '<button class="welghost" data-w="copy">Ne otvara se? Kopiraj adresu</button>'+
       (INSTALL?'<button class="welghost" data-w="prompt">Ipak instaliraj ovdje</button>':'');
  } else if(INSTALL){                       // pravi Chrome s gumbom
    h+='<h2>Dodaj stablo na ekran</h2>'+
       '<p>Jedan dodir i rodoslov stoji na ekranu kao svaka druga aplikacija.</p>'+
       '<button class="welbig" data-w="prompt">Instaliraj</button>';
  } else if(IOS&&SAFARI){
    h+='<h2>Dva koraka do ekrana</h2>'+
       '<ol class="welsteps"><li>Dolje dodirni <b>Podijeli</b> (kvadratić sa strelicom).</li>'+
       '<li>Odaberi <b>Dodaj na početni zaslon</b>, pa gore desno <b>Dodaj</b>.</li></ol>'+
       '<svg class="welar" viewBox="0 0 24 44"><path d="M12 2v34M4 28l8 9 8-9"/></svg>';
  } else if(IOS){
    h+='<h2>Otvori u Safariju</h2><p>Na iPhoneu samo Safari može staviti stablo na ekran.</p>'+
       '<button class="welbig" data-w="safari">Otvori u Safariju</button>'+
       '<p class="hint">Ne otvara se? Dodirni <b>⋯</b> pa <b>Otvori u Safariju</b>.</p>';
  } else if(AND){                           // Chrome, ali gumb još nije stigao
    h+='<h2>Dva koraka do ekrana</h2>'+
       '<ol class="welsteps"><li>Gore desno dodirni <b>⋮</b>.</li>'+
       '<li>Odaberi <b>Dodaj na početni zaslon</b> pa <b>Instaliraj</b>.</li></ol>';
  } else {
    h+='<h2>Dobrodošli</h2><p>Ovo je naše obiteljsko stablo. Dodirni osobu i dopuni svoju granu.</p>'+
       '<button class="welbig" data-w="later">Uđi</button>';
  }
  $('wel').innerHTML='<div class="welin">'+h+'</div>';
}
function maybeWel(){
  if(standalone()) return;
  if(!IOS&&!AND&&!INSTALL) return;
  try{ if(sessionStorage.getItem(LW)) return }catch(e){}
  drawWel(); $('wel').hidden=false;
}
function hereUrl(){ return location.host+location.pathname }

/* ---------- događaji ---------- */
stage.addEventListener('click',function(e){
  var c=e.target.closest('.p'); if(c) openSheet(c.dataset.id);
});
$('sheet').addEventListener('click',function(e){
  var b=e.target.closest('[data-a]'); if(!b) return;
  var a=b.dataset.a, id=sel;
  if(a==='close') return closeTop();
  closeSheet();
  if(a==='partner') addPartner(id);
  if(a==='child') addChild(id);
  if(a==='parent') addParent(id);
  if(a==='edit') editPerson(id);
});
$('modal').addEventListener('click',function(e){
  var b=e.target.closest('[data-a]'); if(!b) return;
  var a=b.dataset.a, m=$('modal');
  if(a==='cancel'){ closeTop(); return }
  if(a==='saveme'){
    var v=($('f_me').value||'').trim();
    if(!v){ toast('Upiši svoje ime'); return }
    ME=v; try{ localStorage.setItem(LM,v) }catch(x){}
    var pf=pendingForm; pendingForm=null;
    if(pf){ form.apply(null,pf); return }
    closeTop(); return;
  }
  if(a==='tog'){
    var sn=b.dataset.s, cur=(filterSet()||[]).slice(), i=cur.indexOf(sn);
    if(i<0) cur.push(sn); else cur.splice(i,1);
    FILTER=cur.length?cur:null; jset(LF,FILTER); askFilter(); renderHome(); return;
  }
  if(a==='hid'){
    var hs=b.dataset.s, hh=hideSet().slice(), j=hh.indexOf(hs);
    if(j<0) hh.push(hs); else hh.splice(j,1);
    HIDE=hh; jset(LH,HIDE); render(); askFilter(); return;
  }
  if(a==='allf'){ FILTER=null; jset(LF,null); HIDE=[]; jset(LH,[]); render(); askFilter(); return }
  if(a==='pick') return $('f_f').click();
  if(a==='ics') return icsBirthdays();
  if(a==='admin') return adminPanel();
  if(a==='logout'){ closeTop(); return logout(false) }
  if(a==='invnew'){ srv('/tree/admin/invites',{method:'POST',body:{days:14,note:'Pozivnica '+new Date().toLocaleDateString('hr-HR')}}).then(adminPanel); return }
  if(a==='invdel'){ srv('/tree/admin/invite/'+encodeURIComponent(b.dataset.s),{method:'DELETE'}).then(adminPanel); return }
  if(a==='invcopy'){ var lk=b.dataset.s; (navigator.clipboard?navigator.clipboard.writeText(lk):Promise.reject()).then(function(){ toast('Poveznica kopirana') },function(){ toast(lk) }); return }
  if(a==='ublock'){ srv('/tree/admin/user/'+encodeURIComponent(b.dataset.s)+'/'+b.dataset.v,{method:'POST'}).then(adminPanel); return }
  if(a==='ureset'){ srv('/tree/admin/user/'+encodeURIComponent(b.dataset.s)+'/reset',{method:'POST'}).then(function(r){ var x=document.createElement('p'); x.className='hint'; x.innerHTML='Kod za novu lozinku (vrijedi 7 dana): <b>'+esc(r.j.code||'?')+'</b>'; b.parentNode.appendChild(x) }); return }
  if(a==='migrate'){ b.disabled=true; migrate(); return }
  if(a==='mainph'){ var mi=+b.dataset.i, mp=pendingPhotos.splice(mi,1)[0]; pendingPhotos.unshift(mp); $('f_phs').innerHTML=photoStrip(); return }
  if(a==='rmph'){ pendingPhotos.splice(+b.dataset.i,1); $('f_phs').innerHTML=photoStrip(); return }
  if(a==='save'){ var v=readForm(), f=m._save; if(f){ var r=f(v); if(r!==false) closeTop(); } return }
  if(a==='del'){
    var who=editing||sel; if(!who) return;
    var nm=L.P[who]?nameOf(L.P[who]):'';
    m.innerHTML='<div class="grip"><button class="close" data-a="cancel" aria-label="Zatvori">&times;</button></div>'+
      '<h4>Obrisati '+esc(nm)+'?</h4>'+
      '<p class="hint">Osoba nestaje iz stabla kod svih. Veze prema djeci ostaju prazne.</p>'+
      '<div class="acts"><button class="btn primary full" data-a="delyes">Da, obriši</button>'+
      '<button class="btn quiet full" data-a="cancel">Ne</button></div>';
    return;
  }
  if(a==='delyes'){
    var w2=editing||sel; editing=null;
    if(w2) doOp({t:'d',id:w2},'Obrisano');
    closeTop(); return;
  }
});
document.addEventListener('change',function(e){
  if(e.target.id!=='f_f'||!e.target.files||!e.target.files[0]) return;
  shrink(e.target.files[0],function(d){
    if(pendingPhotos.length<3) pendingPhotos.push(d);
    $('f_phs').innerHTML=photoStrip();
  });
  e.target.value='';
});
$('wel').addEventListener('click',function(e){
  var b=e.target.closest('[data-w]'); if(!b) return;
  var w=b.dataset.w;
  if(w==='later'){ try{sessionStorage.setItem(LW,'1')}catch(x){} return $('wel').hidden=true }
  if(w==='prompt'){
    var ev=INSTALL; INSTALL=null;
    if(!ev) return;
    ev.prompt(); ev.userChoice.then(function(r){ if(r&&r.outcome==='accepted') $('wel').hidden=true; else { INSTALL=ev; drawWel() } });
    return;
  }
  if(w==='chrome') location.href='intent://'+hereUrl()+'#Intent;scheme=https;package=com.android.chrome;end';
  if(w==='safari') location.href='x-safari-https://'+hereUrl();
});
$('home').addEventListener('click',function(e){
  var b=e.target.closest('[data-h]'); if(!b) return;
  var h=b.dataset.h;
  if(h==='stablo') return go('stablo');
  if(h==='ime') return askName(false);
  if(h==='filter') return askFilter();
  if(h==='osoba'){ go('stablo'); openSheet(b.dataset.id) }
});
$('back').onclick=function(){ closeTop() };
$('zin').onclick=function(){ zoomByUser=true; setZ(z*1.25) };
$('zout').onclick=function(){ zoomByUser=true; setZ(z/1.25) };
$('zfit').onclick=function(){ zoomByUser=true; fit() };
$('help').onclick=help;
$('set').onclick=askFilter;
$('sheet').addEventListener('click',function(e){
  var im=e.target.closest('[data-zoom]'); if(!im) return;
  e.stopPropagation();
  $('lb').innerHTML='<img src="'+esc(im.dataset.zoom)+'" alt="">';
  $('lb').hidden=false; syncHist();
},true);
$('lb').addEventListener('click',function(e){
  closeTop();
});
window.addEventListener('online',push);
document.addEventListener('visibilitychange',function(){ if(!document.hidden){ pull(); push() } });

function barH(){ try{ document.documentElement.style.setProperty('--barh', document.querySelector('.bar').offsetHeight+'px') }catch(e){} }
window.addEventListener('resize',barH);

/* ---------- start ---------- */
(function init(){
  barH();
  try{ localStorage.removeItem('rodoslov.doc'); localStorage.removeItem('korijeni.admin') }catch(e){}
  var saved=jget(LS,null);
  if(saved&&saved.doc&&saved.doc.people&&saved.doc.people.length){ state=saved.doc; stamp=saved.stamp||null }
  else { state=JSON.parse(JSON.stringify(window.SEED||{v:1,people:[]})); }
  try{ ME=localStorage.getItem(LM)||null }catch(e){}
  render();
  go(location.hash==='#stablo'?'stablo':'home');
  if(AUTH&&AUTH.user) ME=AUTH.user.name;
  setTimeout(function(){ if(!$('wel').hidden||$('treeview').hidden) return; toast('Povuci prstom za pomicanje · dodirni osobu za upis') },1400);
  if(!on()) drawAuth(invParam()?'reg':'login'); else startSync();
  setTimeout(maybeWel,500);
})();
})();
