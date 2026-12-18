(function(){
'use strict';
var $=function(id){return document.getElementById(id)};
var sb=null, me=null, myName='', S={people:[],items:[]};
var filter='all', lastCat=null;
var CATS=['Love','Filhos','Afilhados','Pais e Irmãos','Pais+ e Irmãos+','Sobrinhos','Sobrinhos+','Sobrinhos netos','Tios','Amigos','Love+','Casas do Sal'];
function canonCat(c){ if(!c) return null; var k=String(c).trim().toLowerCase(); for(var i=0;i<CATS.length;i++){ if(CATS[i].toLowerCase()===k) return CATS[i]; } return null; }
function catOf(p){ return canonCat(p.category); }
function famOf(cat){ return !(cat==='Amigos'||cat==='Casas do Sal'); }
var editingId=null, editingPid=null, pendingImport=null, openSheet=null;
var authMode='in', recovering=false, chan=null, loadedOnce=false;
var ordering=false, order=[], orderTimer=null, orderDirty=false;

/* ---------- helpers ---------- */
var fmt=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
function money(n){return fmt.format(n||0)}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function tidy(s){return String(s==null?'':s).trim().replace(/\s+/g,' ')}
function key(name){return tidy(name).toLocaleLowerCase('pt-PT').normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function low(s){return String(s||'').trim().toLowerCase()}
function sum(list){return Math.round(list.reduce(function(a,i){return a+(i.price||0)},0)*100)/100}
function plural(n,one,many){return n+' '+(n===1?one:many)}
function parsePrice(s){
  s=String(s||'').trim().replace(/[\s€]/g,'');
  if(!s) return null;
  if(s.indexOf(',')>-1) s=s.replace(/\./g,'').replace(',','.');
  else if(/^\d{1,3}(\.\d{3})+$/.test(s)) s=s.replace(/\./g,'');
  if(!/^\d+(\.\d+)?$/.test(s)) return NaN;
  var n=Number(s); return isFinite(n)? Math.round(n*100)/100 : NaN;
}
function priceInput(n){return n===null||n===undefined? '' : n.toFixed(2).replace('.',',').replace(/,00$/,'')}
function byName(a,b){return a.name.localeCompare(b.name,'pt-PT',{sensitivity:'base'})}
/* ordem escolhida por cada pessoa (guardada na sua conta); quem não tem lugar fica no fim, por nome */
function byOrder(a,b){
  var ia=order.indexOf(a.id), ib=order.indexOf(b.id);
  if(ia>-1&&ib>-1) return ia-ib;
  if(ia>-1) return -1; if(ib>-1) return 1;
  return byName(a,b);
}
function metaOrder(u){ var o=u&&u.user_metadata&&u.user_metadata.order; return Array.isArray(o)? o.filter(function(x){return typeof x==='string'}) : null; }
function isSelf(p){return !!(me&&p.email&&low(p.email)===low(me.email))}
function people(){return S.people.filter(function(p){return !isSelf(p)})}
function person(id){return S.people.find(function(p){return p.id===id})||null}
function personByName(name){var k=key(name); return k? (people().find(function(p){return key(p.name)===k})||null) : null}
function giftsOf(pid){return S.items.filter(function(i){return i.pid===pid})}
function visibleItems(){var ids={}; people().forEach(function(p){ids[p.id]=1}); return S.items.filter(function(i){return ids[i.pid]})}
var tt;
function toast(msg){var t=$('toast'); t.textContent=msg; t.classList.add('on'); clearTimeout(tt); tt=setTimeout(function(){t.classList.remove('on')},2800)}
function pref(k,v){try{localStorage.setItem('presentes.'+k,v)}catch(e){}}
function getPref(k){try{return localStorage.getItem('presentes.'+k)}catch(e){return null}}
function yearLabel(){var d=new Date(); return 'Natal '+(d.getMonth()<2? d.getFullYear()-1 : d.getFullYear())}
function validEmail(s){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)}

/* ---------- data ---------- */
function mapP(r){return {id:r.id,name:r.name,family:r.family!==false,category:r.category||null,email:r.email||''}}
function mapG(r){return {id:r.id,pid:r.person_id,gift:r.gift,price:r.price===null||r.price===undefined?null:Number(r.price),bought:!!r.bought,mine:!!(me&&r.created_by===me.id),by:r.added_by||'',created:r.created_at}}
function run(q){return Promise.resolve(q).then(function(r){ if(r&&r.error) throw r.error; return r? r.data : null; })}
/* a fetch that started before a change finished is thrown away and repeated */
var gen=0;
function mut(q){ gen++; return run(q).then(function(d){ gen++; return d; },function(e){ gen++; throw e; }); }
function cacheKey(){return 'presentes.cache.'+(me?me.id:'')}
function saveCache(){try{localStorage.setItem(cacheKey(),JSON.stringify({people:S.people,items:S.items,name:myName,order:order}))}catch(e){}}
function loadCache(){try{var c=JSON.parse(localStorage.getItem(cacheKey())||'null'); if(c&&Array.isArray(c.people)&&Array.isArray(c.items)){S={people:c.people,items:c.items}; if(c.name) myName=c.name; if(Array.isArray(c.order)&&!order.length) order=c.order; return true;}}catch(e){} return false}
function fetchAll(){
  var g=gen;
  return Promise.all([
    run(sb.from('people').select('id,name,family,category,email,created_at').order('created_at')),
    run(sb.from('gifts').select('id,person_id,gift,price,bought,added_by,created_by,created_at').order('created_at'))
  ]).then(function(r){
    if(g!==gen){ refetchSoon(); return; }
    S={people:r[0].map(mapP),items:r[1].map(mapG)}; loadedOnce=true;
    saveCache(); setOffline(false); render();
  });
}
var rt=null;
function refetchSoon(){ clearTimeout(rt); rt=setTimeout(function(){ if(sb&&me) fetchAll().catch(function(e){ if(isNet(e)) setOffline(true); }); },350); }
function isNet(e){ return navigator.onLine===false || /fetch|network|load failed/i.test(String(e&&(e.message||e))); }
function setOffline(on){ $('offline').hidden=!on; }
function fail(e){
  if(e&&e.code==='23505') toast('Já existe uma pessoa com esse nome.');
  else if(isNet(e)){ setOffline(true); toast('Sem rede. Não foi guardado. Tenta outra vez quando tiveres ligação.'); }
  else toast('Não foi possível guardar. Tenta outra vez.');
  try{console.warn(e)}catch(x){}
  refetchSoon();
}
function busy(btn,on){ if(btn) btn.disabled=!!on; }

/* ---------- render ---------- */
var CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
var PLUS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

function render(){
  $('year').textContent=yearLabel();
  var ppl=people(), all=visibleItems(), done=all.filter(function(i){return i.bought});
  var total=sum(all), bought=sum(done);
  var noGift=ppl.filter(function(p){return !giftsOf(p.id).length});
  $('sTotal').textContent=money(total);
  $('sBought').textContent=money(bought);
  $('sLeft').textContent=money(Math.round((total-bought)*100)/100);
  $('sBar').style.width=(all.length? done.length/all.length*100 : 0)+'%';
  $('sCount').textContent=(all.length? done.length+' de '+plural(all.length,'presente','presentes')+' comprados' : 'Ainda sem presentes')
    +(ppl.length? ' · '+plural(ppl.length,'pessoa','pessoas') : '');

  var ng=$('noGift');
  if(!ppl.length){ ng.hidden=true; }
  else if(noGift.length){
    ng.hidden=false; ng.classList.remove('ok');
    $('noGiftTxt').textContent=noGift.length===1? '1 pessoa ainda sem presente' : noGift.length+' pessoas ainda sem presente';
    ng.querySelector('.chev').hidden=false;
  }else{
    ng.hidden=false; ng.classList.add('ok');
    $('noGiftTxt').textContent='Toda a gente já tem presente';
    ng.querySelector('.chev').hidden=true;
  }
  $('cAll').textContent=all.length;
  $('cTodo').textContent=all.length-done.length;
  $('cDone').textContent=done.length;
  $('cNone').textContent=noGift.length;
  $('fNone').classList.toggle('warn',noGift.length>0);
  document.querySelectorAll('.seg button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.f===filter))});
  document.body.classList.toggle('ordering',ordering); $('orderBar').hidden=!ordering;

  var html='';
  [null].concat(CATS).forEach(function(cat){
    var sec={label:cat||'Sem categoria'};
    var list=ppl.filter(function(p){return catOf(p)===cat}).sort(byOrder);
    var cards='', nShown=0;
    list.forEach(function(p){
      var g=giftsOf(p.id), shown;
      if(ordering){ cards+=ordCard(p,g,nShown,list.length); nShown++; return; }
      if(filter==='none'){ if(g.length) return; shown=[]; }
      else if(filter==='todo'){ shown=g.filter(function(i){return !i.bought}); if(!shown.length) return; }
      else if(filter==='done'){ shown=g.filter(function(i){return i.bought}); if(!shown.length) return; }
      else shown=g;
      cards+=card(p,g,shown); nShown++;
    });
    if(cards&&cat===null&&!ordering) cards='<p class="sechint">Toca numa categoria para arrumar cada pessoa.</p>'+cards;
    if(cards){
      var secGifts=[]; list.forEach(function(p){secGifts=secGifts.concat(giftsOf(p.id))});
      var meta=(filter==='none'&&!ordering)? plural(nShown,'pessoa','pessoas')+' sem presente' : plural(list.length,'pessoa','pessoas')+' · '+money(sum(secGifts));
      html+='<div class="sec"><b>'+sec.label+'</b><span class="num">'+meta+'</span></div>'+cards;
    }
  });
  if(!ppl.length){
    html=loadedOnce||S.people.length
      ? '<div class="empty"><div class="big serif">A lista está vazia</div>Toca em <b>+</b> para juntar uma pessoa e o presente que lhe vais dar.</div>'
      : '<div class="empty">A carregar a lista…</div>';
  }else if(!html){
    html='<div class="empty">'+({none:'Toda a gente já tem presente.',todo:'Já está tudo comprado.',done:'Ainda não compraram nenhum presente.'}[filter]||'')+'</div>';
  }
  $('list').innerHTML=html;
  $('people').innerHTML=ppl.slice().sort(byName).map(function(p){return '<option value="'+esc(p.name)+'">'}).join('');
}
var UP='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
var DOWN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function ordCard(p,g,i,n){
  var meta=g.length? plural(g.length,'presente','presentes')+' · '+money(sum(g)) : 'Ainda sem presente';
  return '<section class="person ord"><div class="ph"><div class="pinfo"><span class="pn serif">'+esc(p.name)+'</span><span class="pm num">'+meta+'</span></div>'
    +'<div class="arrows"><button class="mv" data-up="'+esc(p.id)+'" aria-label="Subir '+esc(p.name)+'"'+(i===0?' disabled':'')+'>'+UP+'</button>'
    +'<button class="mv" data-down="'+esc(p.id)+'" aria-label="Descer '+esc(p.name)+'"'+(i===n-1?' disabled':'')+'>'+DOWN+'</button></div></div></section>';
}
function card(p,g,shown){
  var gb=g.filter(function(i){return i.bought}).length;
  var meta=g.length? plural(g.length,'presente','presentes')+' · '+gb+' comprado'+(gb===1?'':'s')+' · '+money(sum(g)) : 'Ainda sem presente';
  var h='<section class="person"><div class="ph"><button class="pname" data-person="'+esc(p.id)+'" aria-label="Editar '+esc(p.name)+'"><span class="pn serif">'+esc(p.name)+'</span><span class="pm num">'+meta+'</span></button>'
       +'<button class="padd" data-add="'+esc(p.id)+'" aria-label="Adicionar presente para '+esc(p.name)+'">'+PLUS+'</button></div>';
  if(!catOf(p)){
    h+='<div class="quick" role="group" aria-label="Categoria de '+esc(p.name)+'">'+CATS.map(function(c){return '<button data-cat="'+esc(c)+'" data-pid="'+esc(p.id)+'">'+esc(c)+'</button>'}).join('')+'</div>';
  }
  if(!g.length){
    h+='<button class="nogift" data-add="'+esc(p.id)+'"><span class="ic"><span>'+PLUS+'</span></span><span class="tx">Escolher presente</span></button>';
  }
  shown.forEach(function(i){
    var by=(!i.mine&&i.by)? '<span class="by">por '+esc(i.by)+'</span>' : '';
    h+='<div class="gift'+(i.bought?' bought':'')+'">'
      +'<button class="chk" data-toggle="'+esc(i.id)+'" role="checkbox" aria-checked="'+i.bought+'" aria-label="'+esc(i.gift)+(i.bought?': comprado':': por comprar')+'"><span>'+CHECK+'</span></button>'
      +'<button class="gbody" data-edit="'+esc(i.id)+'" aria-label="Editar '+esc(i.gift)+'"><span class="gt">'+esc(i.gift)+by+'</span>'
      +'<span class="gp num'+(i.price===null?' none':'')+'">'+(i.price===null?'sem preço':money(i.price))+'</span></button></div>';
  });
  return h+'</section>';
}

/* ---------- sheets ---------- */
function show(el){ if(openSheet) hide(); openSheet=el; $('scrim').classList.add('on'); el.classList.add('on'); }
function hide(){
  if(!openSheet) return;
  openSheet.classList.remove('on'); $('scrim').classList.remove('on');
  if(openSheet===$('setSheet')) resetSettings();
  editingId=null; editingPid=null; openSheet=null;
  if(document.activeElement&&document.activeElement.blur) document.activeElement.blur();
}
$('scrim').addEventListener('click',hide);
document.addEventListener('keydown',function(e){ if(e.key==='Escape') hide(); });
function buildPick(el){ el.innerHTML=CATS.map(function(c){return '<button type="button" role="radio" aria-checked="false" data-v="'+esc(c)+'">'+esc(c)+'</button>'}).join(''); }
function setPick(el,cat){ el.querySelectorAll('button').forEach(function(b){ b.setAttribute('aria-checked',String(b.dataset.v===cat)) }) }
function getPick(el){ var b=el.querySelector('[aria-checked="true"]'); return b? b.dataset.v : null; }
['fGroup','pGroup'].forEach(function(id){ buildPick($(id)); $(id).addEventListener('click',function(e){ var b=e.target.closest('button'); if(b){ setPick($(id),b.dataset.v); $(id==='fGroup'?'eCat':'ePCat').classList.remove('on'); } }); });
function arm(btn,label){ btn.dataset.label=btn.dataset.label||btn.textContent; btn.classList.add('arm'); btn.textContent=label; clearTimeout(btn._t); btn._t=setTimeout(function(){disarm(btn)},4000); }
function disarm(btn){ clearTimeout(btn._t); btn.classList.remove('arm'); if(btn.dataset.label) btn.textContent=btn.dataset.label; }
function clearErr(ids){ ids.forEach(function(id){$(id).classList.remove('on')}) }

/* gift sheet */
function openGift(id,pid){
  clearErr(['ePerson','eGift','ePrice','eCat']); disarm($('delGift'));
  var item=id? S.items.find(function(i){return i.id===id}) : null;
  var p=item? person(item.pid) : (pid? person(pid) : null);
  editingId=item? item.id : null;
  $('giftTitle').textContent=item? 'Editar presente' : (p? 'Presente para '+p.name : 'Nova pessoa ou presente');
  $('fPerson').value=p? p.name : '';
  setPick($('fGroup'),p? catOf(p) : lastCat);
  $('fGift').value=item? item.gift : '';
  $('fPrice').value=item? priceInput(item.price) : '';
  $('fBought').checked=item? item.bought : false;
  $('delGift').hidden=!item;
  $('byLine').hidden=!(item&&!item.mine&&item.by); if(item&&item.by) $('byLine').textContent='Acrescentado por '+item.by+'.';
  syncGiftForm();
  show($('giftSheet'));
  if(!item) setTimeout(function(){ (p? $('fGift') : $('fPerson')).focus(); },60);
}
function syncGiftForm(){
  var p=personByName($('fPerson').value);
  var onlyPerson=!editingId && !tidy($('fGift').value);
  $('hGift').hidden=!!editingId || !!p;
  $('saveGift').textContent=onlyPerson && !p && tidy($('fPerson').value)? 'Guardar pessoa' : 'Guardar';
}
$('fPerson').addEventListener('input',function(){ var p=personByName(this.value); if(p) setPick($('fGroup'),catOf(p)); syncGiftForm(); });
$('fGift').addEventListener('input',syncGiftForm);
$('fPerson').addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); $('fGift').focus(); } });
$('fGift').addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); $('fPrice').focus(); } });
$('addBtn').addEventListener('click',function(){ openGift(null,null); });
$('cancelGift').addEventListener('click',hide);
$('giftSheet').addEventListener('submit',function(e){
  e.preventDefault(); clearErr(['ePerson','eGift','ePrice','eCat']);
  var name=tidy($('fPerson').value), gift=tidy($('fGift').value), price=parsePrice($('fPrice').value), cat=getPick($('fGroup')), bought=$('fBought').checked;
  var existing=personByName(name), ok=true;
  if(!name){ $('ePerson').classList.add('on'); ok=false; }
  if(!gift && (editingId || existing)){
    $('eGift').textContent=editingId? 'Escreve qual é o presente.' : name+' já está na lista. Escreve o presente.';
    $('eGift').classList.add('on'); ok=false;
  }
  if(gift && typeof price==='number' && isNaN(price)){ $('ePrice').classList.add('on'); ok=false; }
  if(name && !cat && !existing){ $('eCat').classList.add('on'); ok=false; }
  if(!ok) return;
  if(!gift) price=null;
  var btn=$('saveGift'), eid=editingId; busy(btn,true);
  if(cat){ lastCat=cat; pref('cat',cat); }
  var p=existing;
  var step=p? ((cat&&catOf(p)!==cat)? mut(sb.from('people').update({category:cat,family:famOf(cat)}).eq('id',p.id)).then(function(){p.category=cat;p.family=famOf(cat);return p}) : Promise.resolve(p))
            : mut(sb.from('people').insert({name:name,category:cat,family:famOf(cat)}).select('id,name,family,category,email').single()).then(function(r){var np=mapP(r); S.people.push(np); return np});
  step.then(function(p){
    if(eid){
      return mut(sb.from('gifts').update({person_id:p.id,gift:gift,price:price,bought:bought}).eq('id',eid)).then(function(){
        var it=S.items.find(function(i){return i.id===eid}); if(it){it.pid=p.id;it.gift=gift;it.price=price;it.bought=bought;}
        return 'Alterações guardadas.';
      });
    }
    if(gift){
      return mut(sb.from('gifts').insert({person_id:p.id,gift:gift,price:price,bought:bought,added_by:myName||null}).select('id,person_id,gift,price,bought,added_by,created_by,created_at').single()).then(function(r){
        S.items.push(mapG(r)); return 'Presente para '+p.name+' adicionado.';
      });
    }
    return p.name+' está na lista, ainda sem presente.';
  }).then(function(msg){ saveCache(); hide(); render(); toast(msg); })
    .catch(fail).then(function(){ busy(btn,false); });
});
$('delGift').addEventListener('click',function(){
  var b=$('delGift'); if(!b.classList.contains('arm')){ arm(b,'Toca outra vez para eliminar'); return; }
  disarm(b); var eid=editingId; busy(b,true);
  var it=S.items.find(function(i){return i.id===eid});
  mut(sb.from('gifts').delete().eq('id',eid)).then(function(){
    S.items=S.items.filter(function(i){return i.id!==eid}); saveCache(); hide(); render(); if(it) toast('Presente eliminado: '+it.gift+'.');
  }).catch(fail).then(function(){ busy(b,false); });
});

/* person sheet */
function openPerson(pid){
  var p=person(pid); if(!p) return;
  clearErr(['eName','eEmail','ePCat']); disarm($('delPerson'));
  editingPid=p.id;
  $('personTitle').textContent=p.name;
  $('pName').value=p.name;
  $('pEmail').value=p.email||'';
  setPick($('pGroup'),catOf(p));
  show($('personSheet'));
}
$('cancelPerson').addEventListener('click',hide);
$('personSheet').addEventListener('submit',function(e){
  e.preventDefault(); clearErr(['eName','eEmail','ePCat']);
  var p=person(editingPid); if(!p){ hide(); return; }
  var name=tidy($('pName').value), email=low($('pEmail').value), cat=getPick($('pGroup'));
  if(!name){ $('eName').textContent='Escreve o nome.'; $('eName').classList.add('on'); return; }
  var other=personByName(name);
  if(other&&other.id!==p.id){ $('eName').textContent='Já existe outra pessoa com esse nome.'; $('eName').classList.add('on'); return; }
  if(email&&!validEmail(email)){ $('eEmail').classList.add('on'); return; }
  var btn=$('savePerson'), pid=p.id; busy(btn,true);
  var upd={name:name,email:email||null}; if(cat){ upd.category=cat; upd.family=famOf(cat); }
  mut(sb.from('people').update(upd).eq('id',pid)).then(function(){
    p.name=name; p.email=email; if(cat){ p.category=cat; p.family=famOf(cat); } saveCache(); hide(); render();
    toast(email&&me&&email===low(me.email)? 'Guardado. És tu: deixas de ver esta pessoa na lista.' : 'Alterações guardadas.');
    if(email) refetchSoon();
  }).catch(fail).then(function(){ busy(btn,false); });
});
$('delPerson').addEventListener('click',function(){
  var b=$('delPerson'), p=person(editingPid); if(!p) return;
  var n=giftsOf(p.id).length;
  if(!b.classList.contains('arm')){ arm(b,n? 'Toca outra vez: elimina '+p.name+' e '+plural(n,'presente','presentes') : 'Toca outra vez para eliminar '+p.name); return; }
  disarm(b); busy(b,true); var pid=p.id;
  mut(sb.from('people').delete().eq('id',pid)).then(function(){
    S.items=S.items.filter(function(i){return i.pid!==pid}); S.people=S.people.filter(function(x){return x.id!==pid});
    saveCache(); hide(); render(); toast(p.name+' saiu da lista.');
  }).catch(fail).then(function(){ busy(b,false); });
});

/* list */
$('list').addEventListener('click',function(e){
  var t=e.target.closest('button'); if(!t) return;
  if(t.dataset.toggle){
    var it=S.items.find(function(i){return i.id===t.dataset.toggle}); if(!it) return;
    it.bought=!it.bought; render();
    mut(sb.from('gifts').update({bought:it.bought}).eq('id',it.id)).then(saveCache).catch(function(e){ it.bought=!it.bought; render(); fail(e); });
  }
  else if(t.dataset.edit) openGift(t.dataset.edit);
  else if(t.dataset.add) openGift(null,t.dataset.add);
  else if(t.dataset.person) openPerson(t.dataset.person);
  else if(t.dataset.cat&&t.dataset.pid) quickCat(t.dataset.pid,t.dataset.cat,t);
  else if(t.dataset.up) movePerson(t.dataset.up,-1);
  else if(t.dataset.down) movePerson(t.dataset.down,1);
});
function setFilter(f){ filter=f; pref('filter',f); render(); }
function quickCat(pid,cat,btn){
  var p=person(pid); if(!p) return; busy(btn,true);
  mut(sb.from('people').update({category:cat,family:famOf(cat)}).eq('id',pid)).then(function(){
    p.category=cat; p.family=famOf(cat); saveCache(); render(); toast(p.name+' foi para '+cat+'.');
  }).catch(fail).then(function(){ busy(btn,false); });
}

/* ordenar pessoas */
function startOrdering(){ hide(); ordering=true; render(); window.scrollTo({top:0}); }
function stopOrdering(){ ordering=false; flushOrder(); render(); }
function movePerson(pid,dir){
  var p=person(pid); if(!p) return;
  var list=people().filter(function(x){return catOf(x)===catOf(p)}).sort(byOrder);
  var i=list.indexOf(p), j=i+dir; if(i<0||j<0||j>=list.length) return;
  list.splice(i,1); list.splice(j,0,p);
  var all=[]; [null].concat(CATS).forEach(function(c){ all=all.concat(c===catOf(p)? list : people().filter(function(x){return catOf(x)===c}).sort(byOrder)); });
  order=all.map(function(x){return x.id});
  orderDirty=true; saveCache(); render();
  var btn=document.querySelector('.mv[data-'+(dir<0?'up':'down')+'="'+pid+'"]');
  if(btn&&!btn.disabled) btn.focus(); else { var o=document.querySelector('.mv[data-'+(dir<0?'down':'up')+'="'+pid+'"]'); if(o) o.focus(); }
  if(btn&&btn.scrollIntoView) btn.scrollIntoView({block:'nearest'});
  clearTimeout(orderTimer); orderTimer=setTimeout(flushOrder,900);
}
function flushOrder(){
  clearTimeout(orderTimer); if(!orderDirty||!sb||!me) return;
  orderDirty=false; var keep=order.slice();
  sb.auth.updateUser({data:{order:keep}}).then(function(r){
    if(r&&r.error) throw r.error;
    if(r&&r.data&&r.data.user) me=r.data.user;
  }).catch(function(e){ orderDirty=true; toast(isNet(e)? 'Sem rede. A ordem fica guardada neste aparelho e vai para a conta quando houver ligação.' : 'Não foi possível guardar a ordem. Tenta outra vez.'); });
}
$('orderBtn').addEventListener('click',function(){ if(ordering) stopOrdering(); else startOrdering(); });
$('orderDone').addEventListener('click',stopOrdering);
window.addEventListener('pagehide',flushOrder);
document.addEventListener('visibilitychange',function(){ if(document.hidden) flushOrder(); });
document.querySelectorAll('.seg button').forEach(function(b){ b.addEventListener('click',function(){ setFilter(b.dataset.f); }); });
$('noGift').addEventListener('click',function(){
  if(this.classList.contains('ok')) return;
  setFilter('none');
  var top=document.querySelector('.filters').getBoundingClientRect().top+window.scrollY;
  window.scrollTo({top:Math.max(0,top-10),behavior:'smooth'});
});

/* settings */
function resetSettings(){ pendingImport=null; $('impConfirm').classList.remove('on'); disarm($('outBtn')); }
$('openSettings').addEventListener('click',function(){
  resetSettings();
  $('who').textContent=me? 'Entraste como '+(myName? myName+' ('+me.email+')' : me.email)+'.' : '';
  show($('setSheet'));
});
$('closeSet').addEventListener('click',hide);
function stamp(){var d=new Date(),p=function(n){return String(n).padStart(2,'0')}; return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())}
$('expBtn').addEventListener('click',function(){
  var ppl=people(), ids={}; ppl.forEach(function(p){ids[p.id]=1});
  var data=JSON.stringify({app:'presentes',v:3,exported:new Date().toISOString(),
    people:ppl.map(function(p){return {id:p.id,name:p.name,category:catOf(p),family:p.family}}),
    items:S.items.filter(function(i){return ids[i.pid]}).map(function(i){return {id:i.id,pid:i.pid,gift:i.gift,price:i.price,bought:i.bought}})},null,2);
  var name='presentes-'+stamp()+'.json';
  var blob=new Blob([data],{type:'application/json'});
  var standalone=(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||navigator.standalone;
  try{
    var file=new File([blob],name,{type:'application/json'});
    if(standalone&&navigator.canShare&&navigator.canShare({files:[file]})){
      navigator.share({files:[file],title:'Presentes — cópia'}).then(function(){toast('Cópia exportada.')}).catch(function(){});
      return;
    }
  }catch(e){}
  var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name;
  document.body.appendChild(a); a.click(); setTimeout(function(){URL.revokeObjectURL(a.href); a.remove();},1500);
  toast('Cópia exportada: '+name);
});
function parseImport(d){
  if(!d||typeof d!=='object') return null;
  var src=Array.isArray(d.people)? d.people : [], items=Array.isArray(d.items)? d.items : (Array.isArray(d)? d : []);
  var byId={}, out=[], byKey={};
  function getP(name,cat){ name=tidy(name).slice(0,80); if(!name) return null; var k=key(name); if(!byKey[k]){ byKey[k]={name:name,category:canonCat(cat),gifts:[]}; out.push(byKey[k]); } return byKey[k]; }
  src.forEach(function(p){ if(p&&typeof p==='object'){ var x=getP(p.name,p.category); if(x&&p.id!=null) byId[String(p.id)]=x; } });
  items.forEach(function(i){
    if(!i||typeof i!=='object') return;
    var p=(i.pid!=null&&byId[String(i.pid)]) || (i.person!=null? getP(i.person,i.category) : null); if(!p) return;
    var gift=tidy(i.gift).slice(0,140); if(!gift) return;
    var pr=(i.price===null||i.price===undefined||i.price==='')? null : Number(i.price); if(pr!==null&&!(isFinite(pr)&&pr>=0)) pr=null;
    p.gifts.push({gift:gift,price:pr===null?null:Math.round(pr*100)/100,bought:!!i.bought});
  });
  return out;
}
$('impBtn').addEventListener('click',function(){ $('impFile').value=''; $('impFile').click(); });
$('impFile').addEventListener('change',function(){
  var f=this.files&&this.files[0]; if(!f) return;
  var r=new FileReader();
  r.onload=function(){
    try{
      var list=parseImport(JSON.parse(r.result)); if(!list||!list.length) throw new Error('fmt');
      var ng=list.reduce(function(a,p){return a+p.gifts.length},0);
      pendingImport=list;
      $('impMsg').textContent='O ficheiro tem '+plural(list.length,'pessoa','pessoas')+' e '+plural(ng,'presente','presentes')+'. Vão juntar-se à lista partilhada; quem já lá estiver não fica repetido.';
      $('impConfirm').classList.add('on');
    }catch(e){ toast('Este ficheiro não é uma lista da app Presentes.'); }
  };
  r.onerror=function(){ toast('Não foi possível ler o ficheiro.'); };
  r.readAsText(f);
});
$('impNo').addEventListener('click',function(){ pendingImport=null; $('impConfirm').classList.remove('on'); });
$('impYes').addEventListener('click',function(){
  if(!pendingImport) return;
  var list=pendingImport, btn=$('impYes'), np=0, ngi=0; pendingImport=null; busy(btn,true);
  list.reduce(function(chain,ip){
    return chain.then(function(){
      var ex=personByName(ip.name);
      var step=ex? Promise.resolve(ex) : mut(sb.from('people').insert({name:ip.name,category:ip.category,family:famOf(ip.category)}).select('id,name,family,category,email').single()).then(function(r){ var p=mapP(r); S.people.push(p); np++; return p; });
      return step.then(function(p){
        if(!ip.gifts.length) return;
        return mut(sb.from('gifts').insert(ip.gifts.map(function(g){return {person_id:p.id,gift:g.gift,price:g.price,bought:g.bought,added_by:myName||null}}))).then(function(){ ngi+=ip.gifts.length; });
      });
    });
  },Promise.resolve()).then(function(){
    hide(); toast('Juntei '+plural(np,'pessoa','pessoas')+' e '+plural(ngi,'presente','presentes')+'.'); return fetchAll();
  }).catch(fail).then(function(){ busy(btn,false); });
});
$('outBtn').addEventListener('click',function(){
  var b=$('outBtn'); if(!b.classList.contains('arm')){ arm(b,'Toca outra vez para sair'); return; }
  disarm(b); hide(); signOut();
});

/* ---------- auth ---------- */
function showAuth(mode,msg){
  authMode=mode; $('app').hidden=true; $('auth').hidden=false; $('aYear').textContent=yearLabel();
  var t={in:'Entrar',up:'Criar conta',reset:'Nova palavra-passe',denied:'Sem acesso',setup:'Quase pronta'}[mode];
  $('aTitle').textContent=t;
  $('aEmailF').hidden=mode==='reset'||mode==='denied'||mode==='setup';
  $('aPassF').hidden=mode==='denied'||mode==='setup';
  $('aPassL').textContent=mode==='up'? 'Escolhe uma palavra-passe (6 ou mais caracteres)' : mode==='reset'? 'Nova palavra-passe (6 ou mais caracteres)' : 'Palavra-passe';
  $('aPass').autocomplete=mode==='in'? 'current-password' : 'new-password';
  $('aPass').value='';
  $('aGo').hidden=mode==='denied'||mode==='setup';
  $('aGo').textContent=mode==='up'? 'Criar conta' : mode==='reset'? 'Guardar' : 'Entrar';
  $('aMode').hidden=!(mode==='in'||mode==='up');
  $('aMode').textContent=mode==='up'? 'Já tenho conta. Entrar' : 'Primeira vez? Criar conta';
  $('aForgot').hidden=mode!=='in';
  $('aOut').hidden=mode!=='denied';
  $('aErr').hidden=true;
  info(msg||(mode==='setup'? 'Falta ligar a app à base de dados.' : ''));
}
function info(msg){ $('aInfo').textContent=msg||''; $('aInfo').hidden=!msg; }
function aErr(msg){ $('aErr').textContent=msg; $('aErr').hidden=!msg; }
function authMsg(e){
  var m=String(e&&e.message||'');
  if(/invalid login credentials/i.test(m)) return 'Email ou palavra-passe errados.';
  if(/email not confirmed/i.test(m)) return 'Ainda não confirmaste o email. Abre o link que te enviámos e volta a tentar.';
  if(/already registered|already been registered/i.test(m)) return 'Este email já tem conta. Entra com a tua palavra-passe.';
  if(/password should be at least|weak password|password is too short/i.test(m)) return 'A palavra-passe tem de ter pelo menos 6 caracteres.';
  if(/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Espera um pouco e tenta outra vez.';
  if(isNet(e)) return 'Sem rede. Liga-te à internet para entrar.';
  return 'Não foi possível. Tenta outra vez.';
}
function appUrl(){ return location.origin+location.pathname; }
$('aMode').addEventListener('click',function(){ showAuth(authMode==='up'?'in':'up'); });
$('aOut').addEventListener('click',function(){ signOut(); });
$('aForgot').addEventListener('click',function(){
  var email=low($('aEmail').value);
  if(!validEmail(email)){ aErr('Escreve primeiro o teu email.'); $('aEmail').focus(); return; }
  aErr(''); var b=this; busy(b,true);
  sb.auth.resetPasswordForEmail(email,{redirectTo:appUrl()}).then(function(r){
    if(r.error) throw r.error;
    info('Enviámos um link para '+email+'. Abre-o para escolheres uma palavra-passe nova e depois volta aqui e entra.');
  }).catch(function(e){ aErr(authMsg(e)); }).then(function(){ busy(b,false); });
});
$('authForm').addEventListener('submit',function(e){
  e.preventDefault(); aErr('');
  var email=low($('aEmail').value), pass=$('aPass').value, b=$('aGo');
  if(authMode!=='reset'&&!validEmail(email)){ aErr('Escreve um email válido.'); return; }
  if(pass.length<6){ aErr(authMode==='in'? 'Escreve a tua palavra-passe.' : 'A palavra-passe tem de ter pelo menos 6 caracteres.'); return; }
  busy(b,true);
  var p;
  if(authMode==='in') p=sb.auth.signInWithPassword({email:email,password:pass}).then(function(r){ if(r.error) throw r.error; return enter(r.data.user); });
  else if(authMode==='up') p=sb.auth.signUp({email:email,password:pass,options:{emailRedirectTo:appUrl()}}).then(function(r){
    if(r.error) throw r.error;
    if(r.data.session) return enter(r.data.user);
    showAuth('in','Enviámos um email para '+email+'. Abre o link para confirmar a conta e depois volta aqui e entra.');
    $('aEmail').value=email;
  });
  else p=sb.auth.updateUser({password:pass}).then(function(r){ if(r.error) throw r.error; recovering=false; try{history.replaceState(null,'',appUrl())}catch(x){} toast('Palavra-passe alterada.'); return enter(r.data.user); });
  p.catch(function(err){ aErr(authMsg(err)); }).then(function(){ busy(b,false); });
});
function signOut(){
  if(chan){ try{sb.removeChannel(chan)}catch(e){} chan=null; }
  var id=me&&me.id; me=null; myName=''; S={people:[],items:[]}; loadedOnce=false; order=[]; ordering=false; orderDirty=false;
  try{ if(id) localStorage.removeItem('presentes.cache.'+id); }catch(e){}
  sb.auth.signOut().catch(function(){}).then(function(){ showAuth('in'); });
}
function enter(user){
  if(!user) { showAuth('in'); return; }
  me=user; loadedOnce=false;
  var mo=metaOrder(user); order=mo||[];
  var cached=loadCache();
  /* a ordem mais recente da conta (pode ter sido mudada noutro aparelho) */
  if(sb.auth.getUser) sb.auth.getUser().then(function(r){
    var u=r&&r.data&&r.data.user; if(!u||!me||u.id!==me.id) return;
    me=u; var o=metaOrder(u);
    if(orderDirty){ flushOrder(); return; }
    if(o){ order=o; saveCache(); render(); }
  }).catch(function(){});
  $('auth').hidden=true; $('app').hidden=false; render();
  return run(sb.from('members').select('email,name')).then(function(rows){
    var mine=(rows||[]).find(function(m){return low(m.email)===low(user.email)});
    if(!mine){ showAuth('denied','O email '+user.email+' ainda não tem acesso a esta lista. Pede a quem gere a lista para o juntar.'); return; }
    myName=mine.name||''; 
    return fetchAll().then(subscribe);
  }).catch(function(e){
    if(isNet(e)){ setOffline(true); if(!cached) $('list').innerHTML='<div class="empty">Sem rede. Liga-te à internet para carregar a lista.</div>'; }
    else toast('Não foi possível carregar a lista.');
  });
}
function subscribe(){
  if(chan||!sb.channel) return;
  chan=sb.channel('lista')
    .on('postgres_changes',{event:'*',schema:'public',table:'gifts'},refetchSoon)
    .on('postgres_changes',{event:'*',schema:'public',table:'people'},refetchSoon)
    .subscribe();
}
document.addEventListener('visibilitychange',function(){ if(!document.hidden) refetchSoon(); });
window.addEventListener('online',function(){ refetchSoon(); if(orderDirty) flushOrder(); });
window.addEventListener('offline',function(){ setOffline(true); });

/* ---------- start ---------- */
filter=['all','todo','done','none'].indexOf(getPref('filter'))>-1? getPref('filter') : 'all';
lastCat=canonCat(getPref('cat'));
function boot(){
  if(!window.CFG||CFG.url.indexOf('__')===0||!window.supabase){ showAuth('setup'); return; }
  sb=window.supabase.createClient(CFG.url,CFG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'presentes-auth'}});
  if(/type=recovery/.test(location.hash)) recovering=true;
  sb.auth.onAuthStateChange(function(ev,session){
    if(ev==='PASSWORD_RECOVERY'){ recovering=true; setTimeout(function(){ showAuth('reset','Escolhe uma palavra-passe nova para '+(session&&session.user? session.user.email : 'a tua conta')+'.'); },0); }
  });
  sb.auth.getSession().then(function(r){
    var s=r&&r.data&&r.data.session;
    if(recovering){ showAuth('reset', s&&s.user? 'Escolhe uma palavra-passe nova para '+s.user.email+'.' : ''); return; }
    if(s&&s.user) enter(s.user); else showAuth('in');
    if(/access_token|type=signup/.test(location.hash)){ try{history.replaceState(null,'',appUrl())}catch(x){} }
  }).catch(function(){ showAuth('in'); });
}
boot();
if(navigator.storage&&navigator.storage.persist){ try{navigator.storage.persist()}catch(e){} }
if('serviceWorker' in navigator){ window.addEventListener('load',function(){ navigator.serviceWorker.register('sw.js').catch(function(){}); }); }
})();
