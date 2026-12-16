/* Baum-Layout: rechnet aus Personen und Paaren die Koljena (Generationen),
   die Reihenfolge und die Positionen aus. Reine Rechnung, keine Anzeige. */
(function(root){
'use strict';

var CARD = 104, GAPIN = 14, GAPSIB = 30, GAPFAM = 110, ROWGAP = 156;

function build(data){
  var people = data.people || [], couples = data.couples || [];
  var P = {}, C = {};
  function bkey(id){                       // datum rođenja kao broj za redoslijed
    var m=/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(String((P[id]&&P[id].b)||''));
    if(!m) return 99999999;
    return (+m[1])*10000 + (m[2]?+m[2]:99)*100 + (m[3]?+m[3]:99);
  }
  people.forEach(function(p){ P[p.id] = p; });
  couples.forEach(function(c){ if(P[c.a] || P[c.b]) C[c.id] = c; });   // dopušten je i par bez druge osobe

  // Kinder je Paar
  var kids = {};
  people.forEach(function(p){
    if(p.pc && C[p.pc]) (kids[p.pc] = kids[p.pc] || []).push(p.id);
  });
  Object.keys(kids).forEach(function(cid){
    kids[cid].sort(function(x,y){ return bkey(x) - bkey(y); });
  });

  // Einheiten: ein Paar oder eine einzelne Person. Jede Person nur einmal.
  var unitOf = {}, units = [];
  Object.keys(C).forEach(function(cid){
    var c = C[cid];
    var mem = [c.a, c.b].filter(function(x){ return x && P[x] });
    if(!mem.length) return;
    if(mem.some(function(x){ return unitOf[x] })) return;   // Mehrfachehe: nur die erste im Bild
    var u = {id:'u_'+cid, cid:cid, m:mem};
    units.push(u); mem.forEach(function(x){ unitOf[x] = u });
  });
  people.forEach(function(p){
    if(unitOf[p.id]) return;
    var u = {id:'u_'+p.id, cid:null, m:[p.id]};
    units.push(u); unitOf[p.id] = u;
  });
  units.forEach(function(u){ u.w = u.m.length*CARD + (u.m.length-1)*GAPIN; });

  // Eltern-Einheit einer Einheit (ueber die Mitglieder)
  units.forEach(function(u){
    u.par = [];
    u.m.forEach(function(pid){
      var pc = P[pid].pc;
      if(pc && C[pc]){
        var pu = unitOf[C[pc].a] || unitOf[C[pc].b];
        if(pu && u.par.indexOf(pu)<0) u.par.push(pu);
      }
    });
    u.kids = [];
  });
  units.forEach(function(u){
    if(!u.cid) return;
    (kids[u.cid]||[]).forEach(function(kid){
      var ku = unitOf[kid];
      if(ku && u.kids.indexOf(ku)<0) u.kids.push(ku);
    });
  });

  // Koljeno: ohne Eltern oben, Kinder eins tiefer, Partner gleichziehen
  var gen = {};
  people.forEach(function(p){ gen[p.id] = 0; });
  for(var it=0; it<60; it++){
    var moved = false;
    people.forEach(function(p){
      if(p.pc && C[p.pc]){
        var pa=C[p.pc], ga=[];
        if(pa.a && gen[pa.a]!=null) ga.push(gen[pa.a]);
        if(pa.b && gen[pa.b]!=null) ga.push(gen[pa.b]);
        if(!ga.length) return;
        var g = Math.max.apply(null, ga) + 1;
        if(g > gen[p.id]){ gen[p.id] = g; moved = true; }
      }
    });
    units.forEach(function(u){
      var g = Math.max.apply(null, u.m.map(function(x){ return gen[x]; }));
      u.m.forEach(function(x){ if(gen[x] < g){ gen[x] = g; moved = true; } });
    });
    if(!moved) break;
  }
  units.forEach(function(u){ u.g = gen[u.m[0]]; });

  // Partnerlose Vorfahren nach unten ziehen, damit sie direkt ueber den Kindern stehen
  for(var it2=0; it2<20; it2++){
    var ch = false;
    units.forEach(function(u){
      if(u.par.length || !u.kids.length) return;
      var g = Math.min.apply(null, u.kids.map(function(k){ return k.g; })) - 1;
      if(g > u.g){ u.g = g; u.m.forEach(function(x){ gen[x] = g; }); ch = true; }
    });
    if(!ch) break;
  }

  // Reihen
  var rows = [], maxG = 0;
  units.forEach(function(u){ maxG = Math.max(maxG, u.g); });
  for(var g=0; g<=maxG; g++) rows.push(units.filter(function(u){ return u.g===g; }));

  // ---------- Reihenfolge: Geschwister als Block, Familien als Gruppen ----------
  function bloodIn(u, pu){                 // welches Mitglied von u ist Kind von pu
    for(var i=0;i<u.m.length;i++){
      var p=P[u.m[i]];
      if(p.pc && C[p.pc]){
        var c=C[p.pc];
        if((c.a && unitOf[c.a]===pu) || (c.b && unitOf[c.b]===pu)) return u.m[i];
      }
    }
    return null;
  }
  function setIx(r){ r.forEach(function(u,i){ u.ix=i }) }
  rows.forEach(setIx);
  function kidsBary(u){
    var ks=u.kids.filter(function(k){ return k.g===u.g+1 });
    if(!ks.length) return null;
    var s=0; ks.forEach(function(k){ s+=k.ix }); return s/ks.length;
  }
  function placeRoots(g){                  // Einheiten ohne Eltern neben ihre Kinder
    var r=rows[g];
    var roots=r.filter(function(u){ return !u.par.length });
    if(!roots.length) return;
    var rest=r.filter(function(u){ return u.par.length });
    var withKids=roots.filter(function(u){ return kidsBary(u)!==null });
    var lonely=roots.filter(function(u){ return kidsBary(u)===null });
    withKids.sort(function(a,b){ return kidsBary(a)-kidsBary(b) });
    var out=rest.slice();
    withKids.forEach(function(u){
      var b=kidsBary(u), at=0;
      for(var i=0;i<out.length;i++){ var kb=kidsBary(out[i]); if(kb!==null && kb<=b) at=i+1; }
      if(!rest.length) at=out.length;
      out.splice(at,0,u);
    });
    rows[g]=out.concat(lonely); setIx(rows[g]);
  }
  function topDown(){
    for(var g=1; g<=maxG; g++){
      var placed={}, nr=[];
      rows[g-1].forEach(function(pu){
        var grp=pu.kids.filter(function(k){ return k.g===g && !placed[k.id] });
        if(!grp.length) return;
        grp.sort(function(a,b){ return bkey(bloodIn(a,pu)||a.m[0]) - bkey(bloodIn(b,pu)||b.m[0]) });
        var head=[], mid=[], tail=[];
        grp.forEach(function(k){
          var bp=bloodIn(k,pu);
          var other=k.par.filter(function(x){ return x!==pu && x.g===g-1 })[0];
          if(other && k.m.length===2){             // Bruecke zwischen zwei Familien
            var ob=bloodIn(k,other);
            if(other.ix>pu.ix){ tail.push(k); if(bp&&ob) k.m=[bp,ob]; }
            else { head.push(k); if(bp&&ob) k.m=[ob,bp]; }
          } else mid.push(k);
        });
        mid.forEach(function(k,i){                 // Ehepartner nach aussen, Geschwister in die Mitte
          var bp=bloodIn(k,pu); if(!bp || k.m.length!==2) return;
          var sp=k.m[0]===bp?k.m[1]:k.m[0];
          k.m = (i < mid.length/2) ? [sp,bp] : [bp,sp];
          if(head.length===0 && tail.length===0 && mid.length===1) k.m=[bp,sp];
        });
        head.concat(mid,tail).forEach(function(k){ placed[k.id]=1; k.grp=pu; nr.push(k) });
      });
      rows[g].forEach(function(u){ if(!placed[u.id]){ u.grp=null; nr.push(u) } });
      rows[g]=nr; setIx(nr);
      placeRoots(g);
    }
  }
  var base=rows.map(function(r){ return r.slice() });
  var baseM={}; units.forEach(function(u){ baseM[u.id]=u.m.slice() });

  // ---------- Positionen ----------
  function gapOf(a,b){
    var share=a.par.some(function(p){ return b.par.indexOf(p)>=0 });
    return share ? GAPSIB : GAPFAM;
  }
  function cardC(u,id){ return u.x + u.m.indexOf(id)*(CARD+GAPIN) + CARD/2 }
  function center(u){ return u.x + u.w/2 }
  function resolve(r, wish){               // kleinste Verschiebung, Reihenfolge und Abstaende bleiben
    var B=[];
    r.forEach(function(u,i){
      var b={s:i, e:i, off:[0], sum:wish[i], n:1}; b.pos=b.sum;
      B.push(b);
      while(B.length>1){
        var A=B[B.length-2], C2=B[B.length-1];
        var la=r[A.e], need=A.off[A.off.length-1]+la.w+gapOf(la,r[C2.s]);
        if(C2.pos >= A.pos+need) break;
        C2.off.forEach(function(o){ A.off.push(o+need) });
        A.sum += C2.sum - need*C2.n; A.n += C2.n; A.e=C2.e; A.pos=A.sum/A.n;
        B.pop();
      }
    });
    B.forEach(function(b){ for(var i=b.s;i<=b.e;i++) r[i].x = b.pos + b.off[i-b.s] });
  }
  function position(rounds){
  rows.forEach(function(r){
    var x=0; r.forEach(function(u,i){ if(i) x+=gapOf(r[i-1],u); u.x=x; x+=u.w });
  });
  for(var it3=0; it3<rounds; it3++){
    for(var g5=maxG-1; g5>=0; g5--){         // Eltern ueber die Kinder
      var r5=rows[g5];
      resolve(r5, r5.map(function(u){
        var ks=u.kids.filter(function(k){ return k.g===u.g+1 });
        if(!ks.length) return u.x;
        var cs=ks.map(function(k){ var b=bloodIn(k,u); return b?cardC(k,b):center(k) });
        var mid=(Math.min.apply(null,cs)+Math.max.apply(null,cs))/2;
        return mid - u.w/2;
      }));
    }
    for(var g6=1; g6<=maxG; g6++){            // Geschwisterblock unter die Eltern
      var r6=rows[g6], w6=r6.map(function(u){ return u.x });
      var i6=0;
      while(i6<r6.length){
        var pu=r6[i6].grp, j6=i6;
        while(j6+1<r6.length && r6[j6+1].grp===pu && pu) j6++;
        if(pu){
          var cs6=[];
          for(var k6=i6;k6<=j6;k6++){ var bb=bloodIn(r6[k6],pu); cs6.push(bb?cardC(r6[k6],bb):center(r6[k6])) }
          var d6=center(pu) - (Math.min.apply(null,cs6)+Math.max.apply(null,cs6))/2;
          for(var k7=i6;k7<=j6;k7++) w6[k7]=r6[k7].x+d6;
        }
        i6=j6+1;
      }
      resolve(r6, w6);
    }
  }
  }
  function cost(){                          // wie weit Kinder von ihren Eltern stehen
    var c=0;
    units.forEach(function(k){
      k.par.forEach(function(pu){
        var b=bloodIn(k,pu);
        c+=Math.abs((b?cardC(k,b):center(k)) - center(pu));
      });
    });
    return c;
  }
  function arrange(order0, rounds){
    rows=base.map(function(r){ return r.slice() });
    units.forEach(function(u){ u.m=baseM[u.id].slice() });
    rows[0]=order0.slice(); setIx(rows[0]);
    for(var pass=0; pass<4; pass++){ topDown(); }
    position(rounds);
    return cost();
  }

  // erste Reihenfolge nach Schwerpunkt, dann die mit den kuerzesten Linien suchen
  for(var pass0=0; pass0<4; pass0++){ placeRoots(0); topDown(); }
  var best=rows[0].slice(), bestC=arrange(best, 6), tries=0;
  var movable=best.filter(function(u){ return u.kids.length });
  var lonelyTail=best.filter(function(u){ return !u.kids.length });
  best=movable.concat(lonelyTail); bestC=arrange(best, 6);
  var improved=true;
  while(improved && tries<240){
    improved=false;
    for(var i9=0; i9<movable.length && !improved; i9++){
      for(var j9=0; j9<movable.length && !improved; j9++){
        if(i9===j9) continue;
        var cand=movable.slice(); var mv=cand.splice(i9,1)[0]; cand.splice(j9,0,mv);
        var full=cand.concat(lonelyTail), c9=arrange(full, 6); tries++;
        if(c9 < bestC-1){ bestC=c9; best=full; movable=cand; improved=true; }
        if(tries>=240) break;
      }
    }
  }
  arrange(best, 14);

  // Nullpunkt und Groesse
  var minX = 1e9, maxX = -1e9;
  units.forEach(function(u){ minX = Math.min(minX, u.x); maxX = Math.max(maxX, u.x + u.w); });
  units.forEach(function(u){
    u.x -= minX;
    u.y = u.g * (CARD + ROWGAP);
    u.pos = {};
    u.m.forEach(function(pid, i){ u.pos[pid] = u.x + i*(CARD+GAPIN); });
  });

  return {
    units: units, rows: rows, unitOf: unitOf, P: P, C: C, kids: kids, gen: gen,
    width: maxX - minX, height: (maxG+1)*CARD + maxG*ROWGAP,
    gens: maxG+1, CARD: CARD, GAPIN: GAPIN, ROWGAP: ROWGAP
  };
}

root.Tree = {build: build, CARD: CARD, GAPIN: GAPIN, ROWGAP: ROWGAP};
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined') module.exports = (typeof window!=='undefined'?window:globalThis).Tree;
