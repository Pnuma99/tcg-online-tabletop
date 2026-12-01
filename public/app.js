const $=id=>document.getElementById(id);let autoMode=false;let ws,seat,code,state,selected=null,openedHero=null;
function toast(s){$('toast').textContent=s;$('toast').style.display='block';setTimeout(()=>$('toast').style.display='none',3500)}
function send(o){if(ws?.readyState===1)ws.send(JSON.stringify(o))}function act(action,extra={}){send({type:'action',action,...extra})}
let reconnectTimer=null,manualCode=null;
function connect(requested){
  manualCode=requested;zoneKeys.clear();
  if(ws&&ws.readyState<=1)ws.close();
  ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host);
  ws.onopen=()=>send({type:'join',auto:autoMode,code:requested,token:requested?localStorage.getItem('tcg-token-'+requested):null});
  ws.onmessage=e=>{const m=JSON.parse(e.data);
    if(m.type==='deckView'&&m.spell){const pick=(ids)=>{if(ids.length>=Math.min(m.count,m.cards.length))return act('play',{cardId:m.spell,ids});showDialog('Letzter Wille',null,m.cards.filter(c=>!ids.includes(c.id)).map(c=>[c.name,()=>pick([...ids,c.id])]))};pick([]);return}if(m.type==='deckView'){showDialog('Eigenes Deck',null,m.cards.map(c=>[c.name,()=>showDialog(c.name,c.image,[['Auf Hand nehmen und mischen',()=>act('takeDeck',{cardId:c.id})]])]));return}
    if(m.type==='combatEffects'){for(const e of m.events){const energy=['energy','tempEnergy'].includes(e.kind);const slot=energy?$(e.player===seat?e.kind:e.kind==='energy'?'enemyEnergy':'enemyTempEnergy'):document.querySelector(`[data-player="${e.player}"][data-slot="${e.slot}"]`);if(!slot)continue;const hero=slot.querySelector('.field-hero');if(hero&&['attack','counter','impact','heal'].includes(e.kind)){const dir=e.player===seat?-1:1;const frames=e.kind==='impact'?[{transform:'translateX(0)'},{transform:'translateX(5px)'},{transform:'translateX(-5px)'},{transform:'translateX(0)'}]:e.kind==='heal'?[{filter:'brightness(1)'},{filter:'drop-shadow(0 0 12px #40e078)'},{filter:'brightness(1)'}]:[{transform:'translateY(0)'},{transform:`translateY(${dir*12}px)`},{transform:'translateY(0)'}];if(!matchMedia('(prefers-reduced-motion: reduce)').matches)hero.animate(frames,{duration:450});}if(!e.text)continue;const d=document.createElement('span');d.className='combat-float '+e.kind;d.textContent=e.text;if(e.kind==='mark')d.style.color=tokenColors.find(x=>x[0]===e.color)?.[1]||'#fff';slot.append(d);setTimeout(()=>d.remove(),3000)}return}if(m.type==='error'){toast(m.message);return}
    if(m.type==='joined'){seat=m.seat;code=m.code;manualCode=code;localStorage.setItem('tcg-token-'+code,m.token);localStorage.setItem('tcg-last-room',code);$('room').textContent='Lobby '+code+' · Spieler '+(seat+1);$('home').hidden=true;$('deckbuilder').hidden=true;$('lobby').hidden=true;$('game').hidden=false;$('status').textContent='Online';if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null}}
    if(m.type==='state'){state=m;render();renderApproval();refreshOpenedHero();if(m.choice){const pick=(i,ids)=>{if(i===m.choice.cards.length)return act('berusChoice',{ids});const c=m.choice.cards[i];showDialog(c.name,c.image,[['Behalten',()=>pick(i+1,ids)],['Ablegen',()=>pick(i+1,[...ids,c.id])]])};pick(0,[])}}
    if(m.type==='notice')toast(m.message)
  };
  ws.onclose=()=>{$('status').textContent='Verbindung getrennt';if(manualCode){reconnectTimer=setTimeout(()=>connect(manualCode),3000)}};
}
$('join').onclick=()=>connect($('code').value.trim().toUpperCase());
// Reconnect is offered when opening Kampf, not automatically on the main menu.
const lastRoom=localStorage.getItem('tcg-last-room');
const tokenColors=[['Lila','#9333ea'],['Rot','#dc2626'],['Blau','#2563eb'],['Grün','#16a34a'],['Schwarz','#111827'],['Gelb','#eab308'],['Orange','#f97316'],['Weiß','#ffffff']];
function tokenDot(color,n){const d=document.createElement('span');d.style.cssText='display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;border-radius:50%;border:1px solid #aaa;background:'+color+';color:'+(color==='#ffffff'||color==='#eab308'?'#111':'#fff')+';font:bold 12px Arial;margin:2px';d.textContent=n;return d;}
function cardEl(c,fn){const el=document.createElement('div');el.className='card'+(c.exhausted?' exhausted':'');const img=document.createElement('img');img.decoding='async';img.src=c.image;img.alt=c.name;el.append(img);el.title=c.name;el.onclick=fn;return el}
function battlefieldHero(h,fn){const wrap=document.createElement('div');wrap.className='field-hero';const card=cardEl(h,fn);wrap.append(card);const values=document.createElement('div');values.className='field-values';for(const [kind,value,label] of [['attack',h.effectiveAttack??h.attack,'Angriff'],['hp',h.hp,'Leben']]){const circle=document.createElement('span');circle.className='field-value '+kind;circle.textContent=value??0;circle.title=label;values.append(circle)}wrap.append(values);for(let side=0;side<2;side++){const rail=document.createElement('div');rail.className='field-tokens side-'+side;for(const [name,color] of tokenColors.slice(side*4,side*4+4)){const n=h.counters?.['Token:'+name]||0;if(n>0){const d=tokenDot(color,n);d.title=name;rail.append(d)}}wrap.append(rail)}if(h.armor>0){const armor=document.createElement('span');armor.className='field-armor';armor.textContent='🛡 '+h.armor;wrap.append(armor)}wrap.onclick=fn;card.onclick=null;return wrap}
function renderBoard(player,id){
 const target=$(id);target.replaceChildren();const p=state.players[player];
 const title=document.createElement('div');title.className='board-title';title.textContent=(player===seat?'DEINE CHARAKTERE':'GEGNERISCHE CHARAKTERE')+' · '+(p.connected?'● Online':'○ Offline');target.append(title);
 const spell=document.createElement('div');spell.className='spell-zone';spell.append(document.createTextNode('✦ MAGIEFELD'));
 if(p.activeSpell)spell.append(cardEl(p.activeSpell,()=>showDialog(p.activeSpell.name,p.activeSpell.image,player===seat?[['Auf Ablage legen',()=>act('discardSpell')]]:[])));
 else spell.append(document.createTextNode('— leer —'));
 if(player!==seat)target.append(spell);
 // Enemy order reversed to keep back row farther from the center.
 for(const line of (player===seat?[0,1]:[1,0])){const row=document.createElement('div');row.className='line';
  for(let col=0;col<3;col++){const slot=line*3+col,div=document.createElement('div');div.className='slot';div.dataset.player=player;div.dataset.slot=slot;const h=p.heroes[slot];
   if(h?.hidden){div.textContent="◆ Verdeckt";div.classList.add("back")}else if(h)div.append(battlefieldHero(h,()=>openHero(player,slot,h)));
   else{div.classList.add('empty');div.textContent=(line===0?'Front':'Rück')+' '+(col+1);div.onclick=()=>{if(player===seat&&selected){act('place',{player,slot,cardId:selected});selected=null}}}
   row.append(div)}target.append(row)}
 if(player===seat)target.append(spell);
}
const zoneKeys=new Map();
function changedZone(id,value){const key=JSON.stringify(value);if(zoneKeys.get(id)===key)return false;zoneKeys.set(id,key);return true;}
function render(){
 const p=state.players[seat],enemy=state.players[1-seat];
 for(const [player,id] of [[1-seat,'enemy'],[seat,'self']]){const q=state.players[player];if(changedZone(id,[q.connected,q.heroes,q.activeSpell]))renderBoard(player,id);}
 $('turn').textContent=`Runde ${state.round} · ${state.turn===seat?'Du bist am Zug':'Gegner am Zug'}`;
 if(state.phase==='finished')$('turn').textContent=state.winner===null?'Unentschieden':state.winner===seat?'Sieg!':'Niederlage';
 $('end').disabled=state.turn!==seat||(state.auto&&state.phase!=='battle');$('readySetup').hidden=state.phase!=='setup';$('readySetup').disabled=p.ready;$('startRoll').hidden=state.phase!=='roll';$('startRoll').disabled=p.roll!==null;if(state.phase==='setup')$('turn').textContent='Verdeckte Aufstellung · '+p.heroes.filter(Boolean).length+'/3';if(state.phase==='roll')$('turn').textContent='Startwurf · '+(p.roll??'–')+' : '+(enemy.roll??'–');
 $('enemyHandCount').textContent=enemy.hand.length+' Karten';
 if(changedZone('enemyHand',enemy.hand.length))$('enemyHand').replaceChildren(...enemy.hand.map(()=>{let el=document.createElement('div');el.className='back';return el}));
 $('enemyDeck').textContent=enemy.deckCount;$('enemyEnergy').textContent=`${enemy.energy}/${enemy.maxEnergy}`;
 $('enemyDiscardCount').textContent=enemy.discard.length;
 $('energy').textContent=`${p.energy} / ${p.maxEnergy}`;
 $('tempEnergy').textContent=p.tempEnergy??0;$('enemyTempEnergy').textContent=enemy.tempEnergy??0;
 $('deckCount').textContent=p.deckCount+' Karten';$('handCount').textContent=p.hand.length+' Karten';
 $('heroCount').textContent=p.heroPool.length+' Karten';$('discardCount').textContent=p.discard.length+' Karten';
 if(changedZone('heroPool',[selected,p.heroPool])){$('heroPool').replaceChildren();for(const c of p.heroPool){const el=cardEl(c,()=>showDialog(c.name,c.image,[['Aufstellung wählen',()=>{selected=c.id;render();toast('Freies Charakterfeld auswählen')}],['Karte löschen',()=>{if(confirm('Karte wirklich löschen?'))act('deleteCard',{cardId:c.id,zone:'heroPool'})}] ]));if(selected===c.id)el.style.outline='3px solid #e9c665';$('heroPool').append(el)}}
 if(changedZone('hand',p.hand)){$('hand').replaceChildren();for(const c of p.hand)$('hand').append(cardEl(c,()=>openHand(c)));}
 if(changedZone('discardPreview',p.discard.slice(-5))){$('discardPreview').replaceChildren();for(const c of p.discard.slice(-5).reverse())$('discardPreview').append(cardEl(c,()=>showDialog(c.name,c.image,[])));}
 if(changedZone('log',state.log))$('log').replaceChildren(...state.log.map(s=>{const el=document.createElement('p');el.textContent=s;return el}));
}
function renderApproval(){const combat=state.combatPending;if(combat){const dialog=$('confirmDialog');$('confirmTitle').textContent=combat.who===seat?'Leons Beschützer der Schwachen':'Warte auf Leons Entscheidung';$('confirmText').textContent=combat.source+' greift '+combat.target+' an. '+combat.leon+' kann für '+combat.cost+' Energie übernehmen.';$('approve').hidden=$('deny').hidden=combat.who!==seat;$('approve').textContent='Umleiten';$('deny').textContent='Nicht umleiten';if(!dialog.open)dialog.showModal();return}$('approve').hidden=$('deny').hidden=false;$('approve').textContent='Genehmigen';$('deny').textContent='Ablehnen';const pending=state.pending;if(!pending||pending.requester===seat){if($('confirmDialog').open)$('confirmDialog').close();return}const dialog=$('confirmDialog');$('confirmTitle').textContent='Gegner bittet um Genehmigung';$('confirmText').textContent=pending.kind==='cleanup'?'Gesamtes Spielfeld, beide Hände und Ablagestapel zurücksetzen?':`Charakter ${pending.name||''} zurück in den Charakterstapel legen?`;if(!dialog.open)dialog.showModal()}
function showDialog(title,image,buttons){openedHero=null;if($('cardDialog').open)$('cardDialog').close();const details=$('details');details.replaceChildren();const h=document.createElement('h3');h.textContent=title;details.append(h);if(image){const im=document.createElement('img');im.src=image;im.alt=title;im.onclick=()=>im.classList.toggle('zoomed');details.append(im)}$('actions').replaceChildren();for(const [label,fn] of buttons){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{$('cardDialog').close();fn()};$('actions').append(b)}$('cardDialog').showModal()}
function openHand(c){showDialog(c.name,c.image,[['Auf Magiefeld ausspielen',()=>playEffect(c)],['Ins Deck mischen',()=>act('returnHand',{cardId:c.id})],['Abwerfen für +1 temporäre Energie',()=>act('offer',{cardId:c.id})]] )}
function refreshOpenedHero(){
 if(!openedHero||!$('cardDialog').open)return;
 const {player,slot,id}=openedHero;
 const current=state?.players?.[player]?.heroes?.[slot];
 if(!current||current.id!==id){openedHero=null;$('cardDialog').close();return}
 drawHeroMenu(player,slot,current);
}
function openHero(player,slot,h){
 openedHero={player,slot,id:h.id};
 drawHeroMenu(player,slot,h);
 if(!$('cardDialog').open)$('cardDialog').showModal();
}
function drawHeroMenu(player,slot,h){
 const x={player,slot},mine=player===seat,details=$('details');
 details.replaceChildren();
 const heading=document.createElement('h3');heading.textContent=h.name;details.append(heading);
 const img=document.createElement('img');img.src=h.image;img.alt=h.name;
 img.onclick=()=>img.classList.toggle('zoomed');details.append(img);
 for(const [label,stat] of [['Angriff','attack'],['KP','hp'],['Rüstung','armor']]){
  const row=document.createElement('div');row.className='stat-row';
  const minus=document.createElement('button');minus.textContent='−';
  const text=document.createElement('strong');
  const current=Number(h[stat]||0);
  text.textContent=label+' '+(stat==='attack'?`${h.effectiveAttack??current}/${h.baseAttack??current}`:stat==='hp'?`${h.hp}/${h.maxHp}`:current);
  const plus=document.createElement('button');plus.textContent='+';
  // Read the latest server value, not the stale value captured when the menu opened.
  for(const [btn,delta] of [[minus,-1],[plus,1]])btn.onclick=()=>{
   const latest=state?.players?.[player]?.heroes?.[slot];
   if(!latest||latest.id!==h.id)return toast('Charakter nicht mehr auf diesem Feld');
   const next=Math.max(0,Number(latest[stat]||0)+delta);
   act('setStat',{...x,stat,value:next});
   // Optimistic update prevents rapid taps from repeatedly sending the same value.
   latest[stat]=next;
   if(stat==='attack')latest.effectiveAttack=next+(latest.statuses||[]).filter(e=>e.stat==='attack').reduce((a,e)=>a+e.amount,0);
   drawHeroMenu(player,slot,latest);
  };
  row.append(minus,text,plus);details.append(row);
 }
 const tokenHeading=document.createElement('h4');tokenHeading.textContent='Farbige Token';details.append(tokenHeading);
 for(const [name,color] of tokenColors){const row=document.createElement('div');row.className='stat-row';const key='Token:'+name;const n=h.counters?.[key]||0;const minus=makeButton('−',()=>change(-1)),plus=makeButton('+',()=>change(1));minus.disabled=n<=0;plus.disabled=n>=99;const label=document.createElement('span');label.append(tokenDot(color,n),document.createTextNode(' '+name));function change(delta){const latest=state?.players?.[player]?.heroes?.[slot];if(!latest||latest.id!==h.id)return;const value=Math.max(0,Math.min(99,(latest.counters?.[key]||0)+delta));act('counter',{...x,scope:'hero',name:key,value,remove:value===0});latest.counters??={};if(value)latest.counters[key]=value;else delete latest.counters[key];drawHeroMenu(player,slot,latest)}row.append(minus,label,plus);details.append(row);}
 const condition=document.createElement('div');condition.className='effect-chip';
 condition.textContent=h.exhausted?'Status: Erschöpft':'Status: Aktiv';details.append(condition);
 const buttons=[['Aktiv / Erschöpft',()=>act('exhaust',x)]];
 if(mine&&state.auto&&state.phase==='battle'&&state.turn===seat&&!h.exhausted)buttons.push(['Aktive Fähigkeit',()=>chooseAbility(h,slot)]);
 if(mine)buttons.push(['Taktischer Wechsel',()=>{const options=[];for(let to=0;to<6;to++)if(Math.abs(Math.floor(to/3)-Math.floor(slot/3))+Math.abs(to%3-slot%3)===1)options.push([(to<3?'Front ':'Rück ')+(to%3+1)+(state.players[player].heroes[to]?' (tauschen)':''),()=>act('move',{...x,to})]);showDialog('Zielposition',null,options)}],state.phase==='setup'?['Zurück zur Auswahl',()=>act('unplace',x)]:['In Heldenablage',()=>act('fall',x)]);
 else if(state.auto){if(state.phase==='battle'&&state.turn===seat){const own=state.players[seat];for(let from=0;from<6;from++){const a=own.heroes[from];if(a&&own.legalTargets?.[from]?.includes(slot)){const cost=['Magie','Magier','magic'].includes(a.attackType)?2:1;if(own.energy+own.tempEnergy>=cost)buttons.push([a.name+' angreifen lassen ('+cost+' E)',()=>a.name.startsWith('Rinaya -')?showDialog('Fokus-Entladung',null,[0,1,2].filter(k=>own.energy+own.tempEnergy>=cost+k).map(k=>[k+' zusätzliche Energie',()=>act('attack',{...x,from,extra:k})])):act('attack',{...x,from})])}}}}else buttons.push(['Angreifen',()=>{const from=prompt('Eigener Angreifer: 1–3 Front, 4–6 Rück');if(from)act('attack',{...x,from:Number(from)-1})}]);
 $('actions').replaceChildren();
 for(const [label,fn] of buttons){const btn=document.createElement('button');btn.textContent=label;btn.onclick=()=>{openedHero=null;$('cardDialog').close();fn()};$('actions').append(btn)}
}
function showDiscard(player){const cards=state.players[player].discard;showDialog((player===seat?'Deine':'Gegnerische')+' Ablage ('+cards.length+')',null,cards.map(c=>[c.name,()=>showDialog(c.name,c.image,player===seat?[['Karte löschen',()=>{if(confirm('Karte löschen?'))act('deleteCard',{cardId:c.id,zone:'discard'})}]]:[])]))}
$('browseDiscard').onclick=()=>showDiscard(seat);$('enemyDiscard').onclick=()=>showDiscard(1-seat);
$('recycle').onclick=()=>act('recycle');$('cleanup').onclick=()=>{if(confirm('Anfrage an den Gegner senden: gesamtes Spielfeld für beide Spieler zurücksetzen?'))act('requestCleanup')};
$('approve').onclick=()=>act(state?.combatPending?'leonDecision':'respondApproval',{approve:true});$('deny').onclick=()=>act(state?.combatPending?'leonDecision':'respondApproval',{approve:false});
$('close').onclick=()=>$('cardDialog').close();$('end').onclick=()=>act('endTurn');$('draw').onclick=()=>act('draw');$('shuffle').onclick=()=>act('shuffle');$('tempMinus').onclick=()=>act('tempEnergy',{player:seat,amount:-1});$('tempPlus').onclick=()=>act('tempEnergy',{player:seat,amount:1});$('energyMinus').onclick=()=>act('energy',{player:seat,amount:-1});$('energyPlus').onclick=()=>act('energy',{player:seat,amount:1});$('maxMinus').onclick=()=>act('maxEnergy',{player:seat,amount:-1});$('maxPlus').onclick=()=>act('maxEnergy',{player:seat,amount:1});$('roll20').onclick=()=>act('roll',{sides:20});
// Convert large iPhone photos to compact WebP/JPEG before sending them to the room.
// Server currently limits each data URL to 650,000 characters; keep well below that.
async function compressCard(file,compact=false){
  if(!file.type.startsWith('image/'))throw Error('Keine Bilddatei');
  let source,objectUrl;
  if(typeof createImageBitmap==='function'){try{source=await createImageBitmap(file)}catch{}}
  if(!source){objectUrl=URL.createObjectURL(file);source=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('Bild nicht lesbar'));im.src=objectUrl})}
  try{
    for(const height of (compact?[800,650,500]:[1100,950,800,650,500])){
      const ratio=Math.min(1,height/source.height,850/source.width);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(source.width*ratio));
      canvas.height=Math.max(1,Math.round(source.height*ratio));
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw Error('Bildverarbeitung nicht verfügbar');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      ctx.drawImage(source,0,0,canvas.width,canvas.height);
      for(const quality of [.85,.73,.60,.48,.35]){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
        const output=blob?.type==='image/webp'?blob:await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(!output)throw Error('Komprimierung fehlgeschlagen');
        if(output.size<=(compact?90000:380000)){
          return await new Promise((resolve,reject)=>{
            const reader=new FileReader();reader.onload=()=>resolve(reader.result);
            reader.onerror=()=>reject(Error('Bild konnte nicht gelesen werden'));
            reader.readAsDataURL(output);
          });
        }
      }
    }
    throw Error('Bild ist nach Komprimierung noch zu groß');
  }finally{source.close?.();if(objectUrl)URL.revokeObjectURL(objectUrl)}
}
// Browser-local library: survives refreshes, not device changes or clearing site data.
function dbOpen(){return new Promise((resolve,reject)=>{const req=indexedDB.open('tcg-card-library',2);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('cards'))db.createObjectStore('cards',{keyPath:'id',autoIncrement:true});if(!db.objectStoreNames.contains('decks'))db.createObjectStore('decks',{keyPath:'id'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function saveCard(card){try{const db=await dbOpen();await new Promise((resolve,reject)=>{const tx=db.transaction('cards','readwrite');tx.objectStore('cards').add(card);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()}catch(e){toast('Karte im Spiel, lokale Speicherung fehlgeschlagen')}}
async function getSaved(){const db=await dbOpen();const rows=await new Promise((resolve,reject)=>{const tx=db.transaction('cards','readonly');const req=tx.objectStore('cards').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});db.close();return rows}
async function deleteSaved(id){const db=await dbOpen();await new Promise((resolve,reject)=>{const tx=db.transaction('cards','readwrite');tx.objectStore('cards').delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()}
window.addEventListener('error',e=>{console.error('TCG Fehler:',e.message);toast('App-Fehler: '+e.message)});

// ---- Main menu and local deckbuilder ----
let builderDeck=null,builderStage='heroes',builderCards=[];
function showPage(page){for(const id of ['home','lobby','deckbuilder','game'])$(id).hidden=id!==page;window.scrollTo(0,0)}
$('goAuto').onclick=()=>{autoMode=true;showPage('lobby');$('code').value=''};
$('goBattle').onclick=()=>{autoMode=false;showPage('lobby');$('code').value=''};
$('goBuilder').onclick=()=>{showPage('deckbuilder');showDeckList()};
$('battleBack').onclick=()=>showPage('home');
$('builderBack').onclick=()=>{if(!$('deckEditor').hidden){$('deckEditor').hidden=true;$('deckList').hidden=false}else showPage('home')};
$('gameHome').onclick=()=>showPage('home');
function dbRequest(store,mode,work){return dbOpen().then(db=>new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);let result;try{result=work(tx.objectStore(store))}catch(e){db.close();reject(e);return}tx.oncomplete=()=>{db.close();resolve(result?.result)};tx.onerror=()=>{db.close();reject(tx.error)}}))}
const localDecksGet=()=>dbRequest('decks','readonly',store=>store.getAll());
const localDecksPut=d=>dbRequest('decks','readwrite',store=>store.put(d));
const localDecksRemove=id=>dbRequest('decks','readwrite',store=>store.delete(id));
function makeButton(label,fn){const b=document.createElement('button');b.textContent=label;b.onclick=fn;return b}
const getDecks=()=>window.playerDecks?window.playerDecks.get():localDecksGet();
const putDeck=d=>window.playerDecks?window.playerDecks.put(d):localDecksPut(d);
const removeDeck=id=>window.playerDecks?window.playerDecks.remove(id):localDecksRemove(id);
async function showDeckList(){
 $('deckEditor').hidden=true;$('deckList').hidden=false;const target=$('deckList');target.replaceChildren();
 target.append(makeButton('＋ Neues Deck erstellen',()=>editDeck(null)));
 try{const decks=await getDecks();if(!decks.length){const p=document.createElement('p');p.className='hint';p.textContent='Noch keine Decks angelegt.';target.append(p)}
 for(const d of decks){const row=document.createElement('div');row.className='deck-row';const name=document.createElement('strong');name.textContent=d.name;const count=document.createElement('span');count.textContent=`${d.heroes.length}/10 Charaktere · ${d.effects.length}/50 Effektkarten`;row.append(name,count,makeButton('Bearbeiten',()=>editDeck(d)),makeButton('Löschen',async()=>{if(confirm(`Deck „${d.name}“ löschen?`)){await removeDeck(d.id);showDeckList()}}));target.append(row)}}catch(e){toast('Decks konnten nicht geladen werden: '+e.message)}
}
async function editDeck(existing){
 try{builderCards=await catalogCards();resetBuilderFilters();builderDeck=existing?structuredClone(existing):{id:(crypto.randomUUID?.()||String(Date.now())+'-'+Math.random()),name:'Neues Deck',heroes:[],effects:[]};const valid=new Map(builderCards.map(c=>[c.id,c.type]));const oldCount=builderDeck.heroes.length+builderDeck.effects.length;builderDeck.heroes=builderDeck.heroes.filter(id=>valid.get(id)==='hero');builderDeck.effects=builderDeck.effects.filter(id=>valid.get(id)==='action');if(oldCount!==builderDeck.heroes.length+builderDeck.effects.length)toast('Alte oder nicht verfügbare Karten bitte neu auswählen.');builderStage='heroes';$('deckName').value=builderDeck.name;$('deckList').hidden=true;$('deckEditor').hidden=false;renderBuilder()}catch(e){toast('Kartenbibliothek nicht verfügbar: '+e.message)}
}
function countEffects(id){return builderDeck.effects.filter(x=>x===id).length}
function renderBuilder(){
 const heroStage=builderStage==='heroes';$('tabHeroes').disabled=heroStage;$('tabEffects').disabled=!heroStage;$('builderStep').textContent=heroStage?'1 / 2 · CHARAKTERE AUSWÄHLEN':'2 / 2 · EFFEKTKARTEN AUSWÄHLEN';
 $('builderHint').textContent=heroStage?'Bis zu 10 verschiedene Charaktere auswählen.':'Bis zu 50 Effektkarten auswählen, maximal 2 Kopien je Karte.';
 $('builderSelected').textContent=heroStage?`${builderDeck.heroes.length} / 10 Charaktere`:`${builderDeck.effects.length} / 50 Effektkarten`;
 $('builderPrevious').hidden=heroStage;$('builderNext').hidden=!heroStage;$('builderSave').hidden=heroStage;
 const grid=$('builderGrid');grid.replaceChildren();const all=builderCards.filter(c=>c.type===(heroStage?'hero':'action'));
 for(const [id,field,label] of [['builderFaction','faction','Herkunft'],['builderRole','role','Klasse'],['builderAttack','attackLabel','Angriffsart'],['builderEnergy','energy','Energiekosten']]){const el=$(id),old=el.value;el.replaceChildren(new Option(label+' · Alle',''));for(const v of [...new Set(all.map(c=>c[field]).filter(v=>v!==null&&v!==undefined&&v!==''))].sort())el.add(new Option(String(v),String(v)));el.value=[...el.options].some(o=>o.value===old)?old:'';el.hidden=id==='builderEnergy'?heroStage:(!heroStage&&id!=='builderFaction');}
 const query=$('builderSearch').value.trim().toLocaleLowerCase('de');const cards=all.filter(c=>c.name.toLocaleLowerCase('de').includes(query)&&[['builderFaction','faction'],['builderRole','role'],['builderAttack','attackLabel'],['builderEnergy','energy']].every(([id,f])=>$(id).hidden||!$(id).value||String(c[f])===$(id).value));
 const pages=Math.max(1,Math.ceil(cards.length/25));builderPage=Math.min(builderPage,pages-1);$('builderPageInfo').textContent=`Seite ${builderPage+1} / ${pages} · ${cards.length} Karten`;$('builderPagePrev').disabled=builderPage===0;$('builderPageNext').disabled=builderPage>=pages-1;
 if(!cards.length){const msg=document.createElement('p');msg.className='hint';msg.textContent='Keine passenden Karten. Prüfe Filter oder veröffentliche Karten im Editor.';grid.append(msg)}
 for(const c of cards.slice(builderPage*25,builderPage*25+25)){const n=heroStage?Number(builderDeck.heroes.includes(c.id)):countEffects(c.id);const item=document.createElement('button');item.className='builder-card'+(n?' selected':'');item.type='button';const img=document.createElement('img');img.src=variantImage(c,builderDeck);img.alt=c.name;img.loading='lazy';img.decoding='async';item.append(img);const counter=document.createElement('b');counter.textContent=heroStage?(n?'✓':'＋'):`${n}/2`;item.append(counter);const updateItem=()=>{const n=heroStage?Number(builderDeck.heroes.includes(c.id)):countEffects(c.id);item.classList.toggle('selected',!!n);counter.textContent=heroStage?(n?'✓':'＋'):`${n}/2`;$('builderSelected').textContent=heroStage?`${builderDeck.heroes.length} / 10 Charaktere`:`${builderDeck.effects.length} / 50 Effektkarten`;const url=variantImage(c,builderDeck);if(img.getAttribute('src')!==url)img.src=url;};item.onclick=()=>{const n=heroStage?Number(builderDeck.heroes.includes(c.id)):countEffects(c.id);const arr=heroStage?builderDeck.heroes:builderDeck.effects;const buttons=[];if(n<(heroStage?1:2))buttons.push(['Hinzufügen',()=>{if(arr.length>=(heroStage?10:50))return toast('Decklimit erreicht');arr.push(c.id);updateItem()}]);if(!heroStage&&n===0&&arr.length<=48)buttons.push(['2 Exemplare hinzufügen',()=>{if(countEffects(c.id)!==0||arr.length>48)return toast('Decklimit erreicht');arr.push(c.id,c.id);updateItem()}]);if(n)buttons.push(['Entfernen',()=>{arr.splice(arr.indexOf(c.id),1);updateItem()}]);if(c.variants?.length){for(const v of [{id:'',name:'Standard'},...c.variants])buttons.push(['Artwork: '+v.name,()=>{builderDeck.artworks??={};builderDeck.artworks[c.id]=v.id;updateItem()}]);}showDialog(c.name,variantImage(c,builderDeck),buttons)};grid.append(item)}
}
$('tabHeroes').onclick=()=>{builderStage='heroes';resetBuilderFilters();renderBuilder()};$('tabEffects').onclick=()=>{builderStage='effects';resetBuilderFilters();renderBuilder()};$('builderNext').onclick=()=>{builderStage='effects';resetBuilderFilters();renderBuilder()};$('builderPrevious').onclick=()=>{builderStage='heroes';resetBuilderFilters();renderBuilder()};$('builderCancel').onclick=showDeckList;
$('builderSave').onclick=async()=>{const name=$('deckName').value.trim();if(!name)return toast('Bitte einen Decknamen eingeben');if(builderDeck.heroes.length>10||builderDeck.effects.length>50)return toast('Decklimit überschritten');builderDeck.name=name;try{await putDeck(builderDeck)}catch(e){return toast(e.message)};toast('Deck gespeichert: '+name);showDeckList()};
async function chooseDeck(){
 if(!state||seat===undefined)return toast('Bitte zuerst einer Lobby beitreten');
 const decks=await getDecks();if(!decks.length)return toast('Erstelle zuerst ein Deck im Deckbuilder');
 const buttons=decks.map(d=>[`${d.name} (${d.heroes.length} Charaktere / ${d.effects.length} Effekte)`,()=>loadSavedDeck(d)]);
 showDialog('Fertiges Deck laden',null,buttons);
}
$('loadDeck').onclick=()=>chooseDeck().catch(e=>toast(e.message));
function waitForState(sendAction){return new Promise((resolve,reject)=>{
 if(ws?.readyState!==WebSocket.OPEN)return reject(Error('Keine Serververbindung'));
 const timeout=setTimeout(()=>{ws.removeEventListener('message',handler);reject(Error('Server antwortet nicht'))},20000);
 function handler(e){let m;try{m=JSON.parse(e.data)}catch{return}if(m.type!=='state'&&m.type!=='error')return;clearTimeout(timeout);ws.removeEventListener('message',handler);m.type==='error'?reject(Error(m.message)):resolve()}
 ws.addEventListener('message',handler);sendAction();
})}
async function loadSavedDeck(deck){
 const cards=await catalogCards();const byId=new Map(cards.map(c=>[c.id,c]));const selected=[...deck.heroes,...deck.effects].map(id=>byId.get(id));
 if(selected.some(c=>!c))return toast('Einige Karten fehlen in der Bibliothek. Bitte Deck bearbeiten.');
 if(!confirm(`„${deck.name}“ laden? Deine bisherigen Karten im aktuellen Raum werden ersetzt.`))return;
 $('loadDeck').disabled=true;
 try{
  const prepared=new Map();for(const c of selected)if(c.online&&!prepared.has(c.id)){const r=await fetch(variantImage(c,deck));if(!r.ok)throw Error('Kartenbild nicht verfügbar: '+c.name);prepared.set(c.id,await compressCard(await r.blob(),true));}
  await waitForState(()=>act('clearMyCards'));
  let i=0;for(const c of selected){await waitForState(()=>act('import',{cards:[{name:c.name,image:prepared.get(c.id)||c.image,type:c.type,role:c.role,attackType:c.attackLabel,energy:c.energy,attack:c.attack,hp:c.hp}]}));i++;if(i%5===0||i===selected.length)toast(`Deck wird geladen: ${i}/${selected.length}`)}
  await waitForState(()=>act('shuffle'));
  toast(`Deck „${deck.name}“ geladen und gemischt`);
 }catch(e){toast('Laden unterbrochen: '+e.message+' (erneut laden)')}finally{$('loadDeck').disabled=false}
}



let builderPage=0;
function resetBuilderFilters(){builderPage=0;for(const id of ['builderSearch','builderFaction','builderRole','builderAttack','builderEnergy'])$(id).value='';}
for(const id of ['builderSearch','builderFaction','builderRole','builderAttack','builderEnergy'])$(id).addEventListener(id==='builderSearch'?'input':'change',()=>{builderPage=0;renderBuilder()});
$('builderPagePrev').onclick=()=>{builderPage--;renderBuilder()};$('builderPageNext').onclick=()=>{builderPage++;renderBuilder()};
$('builderReload').onclick=async()=>{try{builderCards=await catalogCards();const valid=new Map(builderCards.map(c=>[c.id,c.type]));builderDeck.heroes=builderDeck.heroes.filter(id=>valid.get(id)==='hero');builderDeck.effects=builderDeck.effects.filter(id=>valid.get(id)==='action');renderBuilder()}catch(e){toast(e.message)}};
async function catalogCards(){const base='https://bwekdstpefjaqzhzlzbg.supabase.co',key='sb_publishable__Y3QqMw-zlKc1lj5PSwC-Q_9CrE8h9T';const headers={apikey:key,'Content-Type':'application/json'};const factions={vrakthar:'Vrak’Thar',lichtreich:'Lichtreich',mondreich:'Mondreich',handwerkerland:'Handwerkerland',hafenstadt:'Hafenstadt',nordkontinent:'Nordkontinent'};try{let rows=[];for(let offset=0;;offset+=100){const r=await fetch(base+'/rest/v1/cards?published=eq.true&archived=eq.false&select=id,name,kind,role,attack_type,attack,health,energy_cost,image_path,editor_data,factions(name)&order=id&limit=100&offset='+offset,{headers});if(!r.ok)throw Error('Katalog nicht erreichbar');const batch=await r.json();rows.push(...batch);if(batch.length<100)break;}const vr=await fetch(base+'/rest/v1/card_variants?select=id,card_id,name,rarity,image_path&order=name',{headers});if(!vr.ok)throw Error('Varianten nicht erreichbar');const variants=await vr.json();const paths=[...new Set([...rows,...variants].map(c=>c.image_path).filter(Boolean))];const urls=new Map();for(let i=0;i<paths.length;i+=100){const r=await fetch(base+'/storage/v1/object/sign/card-images',{method:'POST',headers,body:JSON.stringify({paths:paths.slice(i,i+100),expiresIn:3600})});if(!r.ok)throw Error('Bildlinks nicht verfügbar');for(const j of await r.json()){if(j.signedURL)urls.set(j.path,base+'/storage/v1'+j.signedURL);}}const online=rows.filter(c=>urls.has(c.image_path)).map(c=>({id:c.id,name:c.name,type:c.kind==='hero'?'hero':'action',attack:c.attack||0,hp:c.health||1,role:c.role,faction:c.factions?.name||factions[c.editor_data?.settings?.palette]||'',attackLabel:({melee:'Nahkampf',ranged:'Fernkampf',magic:'Magie'})[c.attack_type],energy:c.energy_cost,image:urls.get(c.image_path),online:true,variants:variants.filter(v=>v.card_id===c.id&&urls.has(v.image_path)).map(v=>({...v,image:urls.get(v.image_path)}))})); $('builderOnlineStatus').textContent=`${online.length} veröffentlichte Datenbankkarten`+(online.length<rows.length?' · Einige Bilder fehlen.':'');return online;}catch(e){$('builderOnlineStatus').textContent='Online-Katalog nicht erreichbar. Bitte erneut versuchen.';throw e;}}

function variantImage(c,deck){return c.variants?.find(v=>v.id===deck.artworks?.[c.id])?.image||c.image;}

$('readySetup').onclick=()=>act('ready');$('startRoll').onclick=()=>act('rollStart');$('refill').onclick=()=>act('refill');$('activateAll').onclick=()=>act('activateAll');$('browseDeck').onclick=()=>act('browseDeck');function fallenView(i){showDialog('Heldenablage',null,state.players[i].fallen.map(c=>[c.name,()=>showDialog(c.name,c.image,[])]))}$('fallen').onclick=()=>fallenView(seat);$('enemyFallen').onclick=()=>fallenView(1-seat);

function playEffect(c){if(state.auto){const p=state.players[seat],op=state.players[1-seat];if(c.name==='Letzter Wille')return act('browseDeck',{spell:c.id});if(c.name==='Doppelschuss'){return showDialog('Fernkämpfer',null,p.heroes.flatMap((h,i)=>h&&!h.exhausted&&['ranged','Fernkampf'].includes(h.attackType)?[[h.name,()=>{const choose=(ids)=>{if(ids.length===2)return act('play',{cardId:c.id,from:i,targets:ids});showDialog('Ziel '+(ids.length+1),null,(p.legalTargets[i]||[]).map(j=>[op.heroes[j].name,()=>choose([...ids,j])]))};choose([])}]]:[]))}if(c.name==='Strategem'){const slots=p.heroes.slice(0,3).flatMap((h,i)=>h&&!h.exhausted?[i]:[]);return showDialog('Gemeinsames Ziel',null,op.heroes.flatMap((h,j)=>h&&slots.length&&slots.every(i=>p.legalTargets[i]?.includes(j))?[[h.name,()=>showDialog('Aktiv bleibender Held',null,slots.map(i=>[p.heroes[i].name,()=>act('play',{cardId:c.id,targetSlot:j,from:i})]))]]:[]))}}const own=['Plattenrüstung','Erholung','Gezielter Angriff','Adrenalinrausch','Vergeltung'].includes(c.name),enemy=['Hinrichtung','Verwirrung'].includes(c.name);if(!state.auto||(!own&&!enemy))return act('play',{cardId:c.id});const player=own?seat:1-seat;showDialog('Ziel wählen',null,state.players[player].heroes.flatMap((h,i)=>h?[[h.name,()=>act('play',{cardId:c.id,targetSlot:i})]]:[]))}

function chooseAbility(h,from){const n=h.name.split(' -')[0], own=state.players[seat].heroes, enemy=state.players[1-seat].heroes;const sendAbility=(m={})=>act('ability',{from,...m});const choose=(title,arr,fn)=>showDialog(title,null,arr.flatMap((a,i)=>a?[[a.name,()=>fn(i)]]:[]));const amount=(max,fn)=>showDialog('Anzahl wählen',null,Array.from({length:max+1},(_,i)=>[String(i),()=>fn(i)]));if(['Seraphin','Valeria'].includes(n))return sendAbility();if(n==='Hinata')return choose('Verbündeten wählen',own,i=>sendAbility({allySlot:i}));if(n==='Akira')return showDialog('Spielfeld wählen',null,[['Eigenes',()=>side('ally',own)],['Gegnerisches',()=>side('enemy',enemy)]]);function side(side,arr){choose('Helden wählen',arr,i=>showDialog('Zielposition',null,Array.from({length:6},(_,j)=>j).filter(j=>Math.abs(i%3-j%3)+Math.abs(Math.floor(i/3)-Math.floor(j/3))===1).map(j=>['Position '+(j+1),()=>sendAbility({side,targetSlot:i,to:j})])))}choose('Gegner wählen',enemy,i=>{if(n==='Lythia')return choose('Verbündeten wählen',own,j=>showDialog('Mondopfer',null,[['Heilen',()=>sendAbility({targetSlot:i,allySlot:j})],['Negativen Effekt entfernen',()=>showDialog('Negativen Effekt wählen',null,[['Blutung',()=>sendAbility({targetSlot:i,allySlot:j,cleanse:'Rot'})],['Schattenmarken',()=>sendAbility({targetSlot:i,allySlot:j,cleanse:'Lila'})],['Bewegungsblockade',()=>sendAbility({targetSlot:i,allySlot:j,cleanse:'move'})]])]]));if(n==='Rinaya'||n==='Zetha')return amount(n==='Rinaya'?2:h.counters?.['Token:Gelb']||0,k=>sendAbility({targetSlot:i,extra:k}));if(n==='Dante')return showDialog('Freie Frontposition',null,enemy.slice(0,3).flatMap((a,j)=>a?[]:[['Position '+(j+1),()=>sendAbility({targetSlot:i,to:j})]]));sendAbility({targetSlot:i})})}

$('confirmDialog').addEventListener('cancel',e=>{if(state?.combatPending)e.preventDefault()});
