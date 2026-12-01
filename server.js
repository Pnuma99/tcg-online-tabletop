import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'public');
const rooms=new Map();
const RECONNECT_MS=30*60*1000;
const now=()=>Date.now();
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=pathname==='/'?'index.html':pathname.slice(1);
 if(!['index.html','app.js','accounts.js','style.css','editor.html',...['attack','hp','combat','passive','active','rage','sword-symbol','heart-symbol'].map(x=>'editor-assets/'+x+'.png'),...['tank','heiler','nahkaempfer'].flatMap(x=>['role-icons/'+x+'.png','editor-assets/Role-Icons/'+x+'.png','editor-assets/role-icons/'+x+'.png'])].includes(file)){res.writeHead(404);return res.end('Not found')}
 if(!fs.existsSync(path.join(root,file))){res.writeHead(404);return res.end('Not found')}
 const mime=file.endsWith('.png')?'image/png':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
 res.writeHead(200,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store'});fs.createReadStream(path.join(root,file)).pipe(res);
});
const wss=new WebSocketServer({server,maxPayload:5*1024*1024});
const makePlayer=()=>({counters:{},token:crypto.randomUUID(),socket:null,energy:5,maxEnergy:5,tempEnergy:0,heroes:Array(6).fill(null),heroPool:[],fallen:[],ready:false,roll:null,offered:false,activeSpell:null,deck:[],hand:[],discard:[]});
const makeRoom=(auto=false)=>({auto,phase:auto?"setup":"manual",players:[makePlayer(),makePlayer()],turn:0,round:1,log:[],pending:null,emptySince:null});
const send=(ws,obj)=>{if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(obj))};
const log=(r,s)=>{r.log.unshift(s);r.log=r.log.slice(0,35)};
const publicCard=(c)=>({id:c.id,name:c.name,image:c.image,type:c.type,role:c.role,attackType:c.attackType,energy:c.energy,attack:c.attack,baseAttack:c.baseAttack??c.attack,hp:c.hp,maxHp:c.maxHp,armor:c.armor,counters:c.counters||{},exhausted:c.exhausted,statuses:c.statuses||[],effectiveAttack:Math.max(0,c.attack+(c.statuses||[]).filter(x=>x.stat==='attack').reduce((n,x)=>n+x.amount,0))});
function snapshot(r,viewer){return {type:'state',auto:r.auto,phase:r.phase,winner:r.winner??null,you:viewer,turn:r.turn,round:r.round,log:r.log,choice:r.choice?.who===viewer?{kind:r.choice.kind,cards:r.players[viewer].deck.filter(c=>r.choice.ids.includes(c.id)).map(publicCard)}:null,combatPending:r.combatPending?{who:r.combatPending.who,source:r.combatPending.source,target:r.combatPending.target,leon:r.combatPending.leon,cost:r.combatPending.cost}:null,pending:r.pending?{kind:r.pending.kind,requester:r.pending.requester,name:r.pending.name||''}:null,players:r.players.map((p,i)=>({connected:!!p.socket&&p.socket.readyState===WebSocket.OPEN,energy:p.energy,maxEnergy:p.maxEnergy,tempEnergy:p.tempEnergy,counters:p.counters,ready:p.ready,roll:p.roll,offered:p.offered,legalTargets:r.auto&&r.phase==='battle'&&r.turn===i&&i===viewer?p.heroes.map((_,j)=>legalTargets(p,r.players[1-i],j)):[],fallen:p.fallen.map(publicCard),heroes:p.heroes.map(h=>h?(r.phase==='setup'&&i!==viewer?{hidden:true}:publicCard(h)):null),heroPool:i===viewer?p.heroPool.map(publicCard):[],activeSpell:p.activeSpell?publicCard(p.activeSpell):null,hand:i===viewer?p.hand.map(publicCard):Array(p.hand.length).fill(null),deckCount:p.deck.length,discard:p.discard.map(publicCard)}))}}
function broadcast(r){r.players.forEach((p,i)=>send(p.socket,snapshot(r,i)))}
const bounded=(v,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(v))?Math.trunc(Number(v)):min));
const getCard=(p,id)=>p.hand.findIndex(c=>c.id===id);
function shuffle(p){for(let i=p.deck.length-1;i>0;i--){const j=crypto.randomInt(i+1);[p.deck[i],p.deck[j]]=[p.deck[j],p.deck[i]]}}
function draw(p,n){while(n--&&p.deck.length)p.hand.push(p.deck.pop())}
function startTurn(r,who,first=false){const p=r.players[who];p.maxEnergy=Math.min(8,p.maxEnergy+1);p.energy=p.maxEnergy;p.offered=false;for(const h of p.heroes)if(h){h.exhausted=false;if(h.role==='Supporter')p.tempEnergy+=named(h,'Hinata')&&h.rage?2:1}for(const h of p.heroes.filter(Boolean)){if(named(h,'Valeria'))h.armor+=h.rage?3:2;if(named(h,'Zetha'))mark(h,'Gelb',1,6);if(named(h,'Rinaya')&&h.rage)p.tempEnergy++;if(named(h,'Lythia')){const allies=p.heroes.filter(Boolean).sort((a,b)=>a.hp-b.hp);for(const a of h.rage?allies:allies.slice(0,1))a.hp=Math.min(a.maxHp,a.hp+2)}const bleed=h.counters['Token:Rot']||0;if(bleed){h.hp=Math.max(0,h.hp-bleed);mark(h,'Rot',-1)}}const b=p.heroes.find(h=>h&&named(h,'Berus'));if(b&&p.deck.length){r.choice={kind:'berus',who,first,ids:p.deck.slice(-(b.rage?2:1)).map(c=>c.id)};}else if(!first)draw(p,1);resolveFalls(r);log(r,'Zugbeginn: Spieler '+(who+1))}
function pay(p,n){if(p.energy+p.tempEnergy<n)throw Error('Nicht genug Energie');const used=Math.min(p.energy,n);p.energy-=used;p.tempEnergy-=n-used}
// Core combat rules; card-specific triggers are added in the next patch.
const named=(h,n)=>h.name.startsWith(n+' -');
function mark(h,color,n,max=99){const k='Token:'+color;h.counters[k]=Math.max(0,Math.min(max,(h.counters[k]||0)+n))}
function effectDamage(h,n,ignore=false){if(h.shield)return;if(h.guard){h.guard=false;return;}const a=ignore?0:Math.min(h.armor,n);h.armor-=a;h.hp=Math.max(0,h.hp-n+a)}
function simpleSpell(r,p,op,c,m){const ally=p.heroes[m.targetSlot],enemy=op.heroes[m.targetSlot];switch(c.name){
case 'Letzter Wille':{if(!p.fallen.length)throw Error('Rache benötigt gefallenen Helden');const ids=m.ids||[];if(ids.length!==Math.min(p.fallen.length,p.deck.length)||new Set(ids).size!==ids.length||ids.some(id=>!p.deck.some(c=>c.id===id)))throw Error('Karten auswählen');for(const id of ids)p.hand.push(...p.deck.splice(p.deck.findIndex(c=>c.id===id),1));shuffle(p);return true;}
case 'Doppelschuss':{const i=m.from,h=p.heroes[i];if(!h||attackType(h)!=='ranged'||h.exhausted||!Array.isArray(m.targets)||m.targets.length!==2||m.targets.some(t=>!legalTargets(p,op,i).includes(t)))throw Error('Fernkämpfer und zwei Ziele wählen');for(const [k,t] of m.targets.entries()){normalAttack(r,p,op,i,t,0,true,k===0)}return true;}
case 'Strategem':{const slots=p.heroes.slice(0,3).flatMap((h,i)=>h&&!h.exhausted?[i]:[]);if(!slots.length||!slots.includes(m.from)||slots.some(i=>!legalTargets(p,op,i).includes(m.targetSlot)))throw Error('Gemeinsames gültiges Ziel und aktiven Helden wählen');for(const i of slots)if(op.heroes[m.targetSlot]?.hp>0)normalAttack(r,p,op,i,m.targetSlot,0,true,i===m.from);return true;}
case 'Arkane Erholung':draw(p,2);return true;
case 'Gedenken an die Gefallenen':if(!p.fallen.length)throw Error('Rache benötigt gefallenen Helden');p.tempEnergy+=p.fallen.length;return true;
case 'Plattenrüstung':if(!ally)throw Error('Verbündeten wählen');ally.armor+=3;return true;
case 'Erholung':if(!ally||!p.heroes.some(h=>h?.role==='Supporter'))throw Error('Supporter und Ziel erforderlich');ally.hp=Math.min(ally.maxHp,ally.hp+4);if(p.heroes.some(h=>h?.role==='Supporter'&&h.exhausted))draw(p,1);return true;
case 'Magische Explosion':if(!p.heroes.slice(3).some(h=>h&&attackType(h)==='magic'))throw Error('Magier in Rücklinie erforderlich');for(const h of op.heroes.filter(Boolean))effectDamage(h,2);return true;
case 'Hinrichtung':if(!enemy?.exhausted||!p.heroes.slice(0,3).some(h=>h&&attackType(h)==='melee'))throw Error('Nahkämpfer vorne und erschöpftes Ziel erforderlich');effectDamage(enemy,4,true);return true;
case 'Kampfformation':p.freeMove=true;return true;
case 'Adrenalinrausch':if(!ally?.exhausted)throw Error('Erschöpften Helden wählen');ally.exhausted=false;ally.noAction=true;return true;
case 'Schildwall':for(const a of p.heroes.slice(0,3).filter(Boolean))a.armor+=2;if(p.heroes.slice(0,3).some(a=>a?.role==='Tank'))for(const a of p.heroes.slice(3).filter(Boolean))a.shield=true;return true;
case 'Vergeltung':if(!p.fallen.length||!ally||ally.exhausted)throw Error('Aktiven Helden und Rache erforderlich');ally.statuses.push({stat:'attack',amount:3,remaining:1});ally.guard=true;return true;
case 'Gezielter Angriff':if(!ally)throw Error('Verbündeten wählen');ally.pierce=true;ally.statuses.push({id:crypto.randomUUID(),name:c.name,stat:'attack',amount:1,remaining:1});return true;
case 'Verwirrung':{const i=Number(m.targetSlot);if(i<3||i>5||!op.heroes[i]||!op.heroes[i-3])throw Error('Besetzte Rücklinie wählen');[op.heroes[i],op.heroes[i-3]]=[op.heroes[i-3],op.heroes[i]];return true;}
default:return false;}}
const activeCosts={Akira:2,Berus:3,Carosin:2,Dante:2,Glen:3,Hinata:2,Leon:2,Lythia:3,Mia:2,Rinaya:1,Seraphin:2,Valeria:2,Zetha:3};
function activeAbility(r,p,op,m){const h=p.heroes[m.from];if(!h||h.exhausted||h.noAction)throw Error('Held nicht aktiv');const n=h.name.split(' -')[0];let cost=activeCosts[n];if(cost===undefined)throw Error('Unbekannte Fähigkeit');if(h.rage&&['Akira','Lythia','Seraphin'].includes(n))cost--;const e=op.heroes[m.targetSlot],a=p.heroes[m.allySlot];const need=x=>{if(!x)throw Error('Ziel fehlt');return x};const extra=n==='Rinaya'?bounded(m.extra,0,2):0;cost+=extra;if(p.energy+p.tempEnergy<cost)throw Error('Nicht genug Energie');const damage=(t,v,ignore=false)=>{const before=t.hp;effectDamage(t,v,ignore);if(t.hp<before){if(named(h,'Seraphin'))mark(t,'Rot',1);if(named(t,'Carosin'))mark(t,'Lila',t.rage?2:1,6)}};const push=(t)=>{const i=op.heroes.indexOf(t);if(i<3&&!op.heroes[i+3]){op.heroes[i+3]=t;op.heroes[i]=null;t.pushed=true}};
switch(n){
case 'Akira':{const q=m.side==='enemy'?op:p;const i=Number(m.targetSlot),j=Number(m.to);if(!q.heroes[i]||j<0||j>5||Math.abs(i%3-j%3)+Math.abs(Math.floor(i/3)-Math.floor(j/3))!==1)throw Error('Benachbarte Position wählen');[q.heroes[i],q.heroes[j]]=[q.heroes[j],q.heroes[i]];break}
case 'Berus':damage(need(e),3);op.delayedDiscard=(op.delayedDiscard||0)+1;break;
case 'Carosin':need(e);if((h.counters['Token:Lila']||0)<2)throw Error('Zwei Schattenmarken benötigt');mark(h,'Lila',-2);mark(e,'Lila',2);break;
case 'Dante':{need(e);if(m.from>=3)throw Error('Frontlinie erforderlich');const j=Number(m.to);if(j<0||j>2||op.heroes[j])throw Error('Freie Frontposition wählen');damage(e,3);op.heroes[m.targetSlot]=null;op.heroes[j]=e;break}
case 'Glen':{need(e);const j=(Number(m.targetSlot)+3)%6;const b=need(op.heroes[j]);damage(e,h.rage?3:2);damage(b,h.rage?3:2);[op.heroes[m.targetSlot],op.heroes[j]]=[b,e];break}
case 'Hinata':need(a).exhausted=false;break;
case 'Leon':damage(need(e),3);push(e);break;
case 'Lythia':need(e);need(a);damage(e,2);if(m.cleanse){if(m.cleanse==='Rot'||m.cleanse==='Lila')mark(a,m.cleanse,-99);else if(m.cleanse==='move')a.moveBlocked=false;else a.statuses=a.statuses.filter(x=>x.id!==m.cleanse)}else a.hp=Math.min(a.maxHp,a.hp+2);break;
case 'Mia':damage(need(e),4,true);push(e);break;
case 'Rinaya':need(e);if(extra)e.armor=0;damage(e,2+extra*(h.rage?2:1),extra>0);break;
case 'Seraphin':for(const t of op.heroes.slice(0,3).filter(Boolean))damage(t,2);break;
case 'Valeria':for(const t of op.heroes.slice(0,3).filter(Boolean)){damage(t,1);h.armor++}break;
case 'Zetha':{need(e);const k=bounded(m.extra,0,h.counters['Token:Gelb']||0);mark(h,'Gelb',-k);damage(e,2+k);break}
}pay(p,cost);h.exhausted=true;emitHero(r,h,'ability',({Akira:'Marionettenfäden',Berus:'Blick des Schicksals',Carosin:'Spöttischer Schatten',Dante:'Ankerwurf',Glen:'Magischer Bolzen',Hinata:'Schlachtruf',Leon:'Wuchtiger Hammerschlag',Lythia:'Mondopfer',Mia:'Geisterfaust',Rinaya:'Überladener Energieschuss',Seraphin:'Rundumschnitt',Valeria:'Eiserner Rundumschlag',Zetha:'Klingensturm'})[n]);log(r,h.name+' setzt Fähigkeit ein');resolveFalls(r)}
function attackType(h){return ({Nahkampf:'melee',Fernkampf:'ranged',Magie:'magic',Magier:'magic'})[h.attackType]||h.attackType}
function legalTargets(p,op,from){const h=p.heroes[from];if(!h||h.exhausted||h.noAction||h.hp<=0)return [];const t=attackType(h);if(h.counters['Token:Lila']&&!named(h,'Carosin')){const forced=op.heroes.findIndex(a=>a&&named(a,'Carosin'));if(forced>=0)return [forced]}const alive=op.heroes.map((v,i)=>v&&v.hp>0?i:-1).filter(i=>i>=0);if(t==='melee'){if(from>=3)return [];const tanks=alive.filter(i=>op.heroes[i].role==='Tank'&&!op.heroes[i].exhausted);return tanks.length?tanks:alive.filter(i=>i<3)}if(t==='magic')return alive.filter(i=>i<3);if(t==='ranged'){const v=alive.filter(i=>named(op.heroes[i],'Valeria')&&op.heroes[i].armor>0&&(!op.heroes[i].exhausted||op.heroes[i].rage));return v.length?v:alive.filter(i=>i%3===from%3||h.pierce)};return []}
function hit(r,source,target,extra=0,counter=false){const sum=(h,k)=>(h.statuses||[]).filter(x=>x.stat===k).reduce((a,x)=>a+x.amount,0);const p=r.players.find(p=>p.heroes.includes(source)),op=r.players.find(p=>p.heroes.includes(target));let raw=source.attack+sum(source,'attack')+sum(source,'damageBonus')-sum(target,'damageReduction')+extra;if(named(source,'Carosin'))raw+=Math.floor((source.counters['Token:Lila']||0)/2);if(named(source,'Mia')&&target.exhausted)raw+=source.rage?4:2;if(named(source,'Glen')&&op&&!op.heroes[op.heroes.indexOf(target)-3])raw+=2;if(counter&&named(source,'Mia')&&source.exhausted)raw=Math.floor(raw/2);if(counter&&named(target,'Dante'))raw--;if(op&&op.heroes.some((h,i)=>h&&h!==target&&named(h,'Hinata')&&i%3===op.heroes.indexOf(target)%3))raw--;emitHero(r,source,counter?'counter':'attack',counter?'Konter':'');emitHero(r,target,'impact','');const before=target.hp;effectDamage(target,Math.max(0,raw),named(source,'Glen')&&source.rage);if(target.hp<before){if(named(source,'Seraphin'))mark(target,'Rot',1);if(named(target,'Carosin'))mark(target,'Lila',target.rage?2:1,6);if(named(target,'Leon'))target.armor++}log(r,source.name+' → '+target.name+': '+(before-target.hp)+' Schaden');return before-target.hp}
function normalAttack(r,p,op,from,slot,extra=0,free=false,keep=false){(r.attackQueue??=[]).push({who:r.players.indexOf(p),from,slot,extra,free,keep});}
function executeAttack(r,p,op,from,slot,extra=0,free=false,keep=false,redirect=-1){const source=p.heroes[from];let h=op.heroes[slot];if(!source||!h||!legalTargets(p,op,from).includes(slot))throw Error('Ungültiger Angriff');if(!free)pay(p,(attackType(source)==='magic'?2:1)+extra);if(redirect>=0){slot=redirect;h=op.heroes[slot];}if(named(source,'Zetha'))mark(source,'Gelb',source.rage?2:1,6);hit(r,source,h,extra*(source.rage?2:1));if(named(source,'Akira'))h.exhausted=true;if(named(source,'Dante')){h.moveBlocked=true;if(source.rage)for(const [i,t] of op.heroes.entries())if(t&&t!==h&&Math.abs(i%3-slot%3)+Math.abs(Math.floor(i/3)-Math.floor(slot/3))===1)effectDamage(t,1)}const old=h.exhausted;if(named(h,'Mia'))h.exhausted=false;const can=legalTargets(op,p,slot).includes(from);h.exhausted=old;if(h.hp>0&&can&&(!old||named(h,'Mia'))&&!(named(source,'Zetha')&&(source.counters['Token:Gelb']||0)>=3)&&!(named(source,'Akira')&&source.rage))hit(r,h,source,0,true);source.exhausted=!keep;}
function emitHero(r,h,kind,text){for(const [player,p] of r.players.entries()){const slot=p.heroes.indexOf(h);if(slot>=0){(r.visuals??=[]).push({player,slot,kind,text});return}}}
function drainAttacks(r){while(r.attackQueue?.length&&!r.combatPending){const a=r.attackQueue.shift(),p=r.players[a.who],op=r.players[1-a.who],source=p.heroes[a.from],target=op.heroes[a.slot];if(!source||!target||!legalTargets(p,op,a.from).includes(a.slot))continue;const cost=(attackType(source)==='magic'?2:1)+a.extra;if(!a.free&&p.energy+p.tempEnergy<cost)throw Error('Nicht genug Energie');const j=op.heroes.findIndex((h,i)=>h&&h!==target&&h.hp>0&&named(h,'Leon')&&Math.abs(i%3-a.slot%3)+Math.abs(Math.floor(i/3)-Math.floor(a.slot/3))===1&&(h.rage||op.energy+op.tempEnergy>=1));if(j>=0){r.combatPending={...a,who:1-a.who,attacker:a.who,source:source.name,target:target.name,leon:op.heroes[j].name,leonSlot:j,cost:op.heroes[j].rage?0:1};return}executeAttack(r,p,op,a.from,a.slot,a.extra,a.free,a.keep); }if(!r.combatPending)resolveFalls(r)}
function resolveFalls(r){for(const p of r.players){for(let i=0;i<6;i++){const h=p.heroes[i];if(h&&h.hp<=0){p.fallen.push(h);p.heroes[i]=null;log(r,h.name+' ist gefallen');if(p.fallen.length===1){for(const a of p.heroes.filter(x=>x&&x.hp>0)){a.rage=true;const bonus=['Akira','Berus','Dante'].some(n=>named(a,n))?1:['Glen','Hinata','Leon','Mia','Seraphin','Zetha'].some(n=>named(a,n))?2:0;a.attack+=bonus;if(named(a,'Lythia')){let total=0;for(const e of r.players.find(q=>q!==p).heroes.filter(Boolean)){const before=e.hp;effectDamage(e,1);total+=before-e.hp}for(const ally of p.heroes.filter(x=>x&&x.hp>0))ally.hp=Math.min(ally.maxHp,ally.hp+total)}if(named(a,'Seraphin'))for(const e of r.players.find(q=>q!==p).heroes.filter(Boolean))mark(e,'Rot',1)}log(r,'Zorn aktiviert')}}}}for(const p of r.players)for(let i=0;i<3;i++)if(!p.heroes[i]&&p.heroes[i+3]&&(!p.heroes[i+3].pushed||!p.heroes.slice(0,3).some(Boolean))){p.heroes[i]=p.heroes[i+3];p.heroes[i+3]=null}const alive=r.players.map(p=>p.heroes.some(Boolean));if(!alive[0]||!alive[1]){r.phase='finished';r.winner=alive[0]?0:alive[1]?1:null;log(r,r.winner===null?'Unentschieden':'Spieler '+(r.winner+1)+' gewinnt')}}
function action(r,who,m){const p=r.players[who],op=r.players[1-who];const target=r.players[bounded(m.player,0,1)];const slot=bounded(m.slot,0,5);let h=target.heroes[slot];
 if(r.auto){
 if(r.combatPending&&m.action!=='leonDecision')throw Error('Leons Entscheidung steht aus');
 if(r.choice&&m.action!=='berusChoice')throw Error('Zuerst Deckvorschau abschließen');
 if(r.phase==='finished')throw Error('Kampf beendet');
 if(r.phase==='setup'&&!['clearMyCards','import','shuffle','place','move','unplace','ready'].includes(m.action))throw Error('Zuerst Aufstellung bestätigen');
 if(r.phase==='setup'&&p.ready)throw Error('Aufstellung bereits bestätigt');
 if(r.phase==='roll'&&m.action!=='rollStart')throw Error('Zuerst W20 würfeln');
 if(r.phase==='battle'&&['place','import','clearMyCards','ready','rollStart','unplace'].includes(m.action))throw Error('Aufstellung abgeschlossen');
 }
 switch(m.action){
 case 'leonDecision':{const a=r.combatPending;if(!a||a.who!==who)throw Error('Keine Entscheidung');if(m.approve===true)pay(p,a.cost);r.combatPending=null;executeAttack(r,op,p,a.from,a.slot,a.extra,a.free,a.keep,m.approve===true?a.leonSlot:-1);drainAttacks(r);break;}
 case 'berusChoice':{const c=r.choice;if(!c||c.who!==who)throw Error('Keine Auswahl');const ids=m.ids||[];if(ids.some(id=>!c.ids.includes(id))||new Set(ids).size!==ids.length)throw Error('Ungültige Auswahl');const h=p.heroes.find(h=>h&&named(h,'Berus'));for(const id of ids)p.discard.push(...p.deck.splice(p.deck.findIndex(c=>c.id===id),1));if(h&&ids.length)h.statuses.push({stat:'damageBonus',amount:ids.length*(h.rage?2:1),remaining:1});r.choice=null;if(!c.first)draw(p,1);break;}
 case 'ready':{if(!r.auto||r.phase!=='setup'||p.heroes.filter(Boolean).length!==3||p.deck.length<4)throw Error('Genau 3 Helden und mindestens 4 Effektkarten erforderlich');p.ready=true;if(op.ready){r.phase='roll';for(const q of r.players){q.energy=q.maxEnergy=q.tempEnergy=0;draw(q,4)}}break}
 case 'rollStart':{if(r.phase!=='roll'||p.roll!==null)throw Error('Wurf nicht möglich');p.roll=crypto.randomInt(1,21);log(r,`Spieler ${who+1}: W20 = ${p.roll}`);if(op.roll!==null){if(p.roll===op.roll){p.roll=op.roll=null;log(r,'Gleichstand – erneut würfeln')}else{r.turn=p.roll>op.roll?who:1-who;r.phase='battle';r.starter=r.turn;startTurn(r,r.turn,true)}}break}
 case 'unplace':{if(m.player!==who||!h||r.phase!=='setup')throw Error('Ungültig');p.heroPool.push(h);p.heroes[slot]=null;break}
 case 'refill':p.energy=p.maxEnergy;break;
 case 'activateAll':for(const hero of p.heroes)if(hero)hero.exhausted=false;break;
 case 'browseDeck':send(p.socket,{type:'deckView',cards:p.deck.map(publicCard),spell:m.spell||null,count:p.fallen.length});break;
 case 'takeDeck':{const i=p.deck.findIndex(c=>c.id===m.cardId);if(i<0)throw Error('Karte fehlt');p.hand.push(...p.deck.splice(i,1));shuffle(p);break}
 case 'returnHand':case 'offer':{const i=getCard(p,m.cardId);if(i<0)throw Error('Karte fehlt');if(m.action==='offer'){if(r.turn!==who||p.offered)throw Error('Nur einmal im eigenen Zug');p.offered=true;p.tempEnergy++;p.discard.push(...p.hand.splice(i,1))}else{p.deck.push(...p.hand.splice(i,1));shuffle(p)}break}
 case 'fall':if(m.player!==who||!h)throw Error('Nur eigene Helden ablegen');p.fallen.push(h);p.heroes[slot]=null;if(r.auto)resolveFalls(r);break;

 case 'requestCleanup':{
  if(r.pending)throw Error('Es wartet bereits eine Bestätigung');
  if(!op.socket||op.socket.readyState!==WebSocket.OPEN)throw Error('Gegner muss online sein');
  r.pending={kind:'cleanup',requester:who};log(r,`Spieler ${who+1} beantragt das vollständige Aufräumen`);break;
 }
 case 'requestReturnHero':{
  if(r.pending)throw Error('Es wartet bereits eine Bestätigung');
  if(m.player!==who||!h)throw Error('Ungültiger Charakter');
  if(!op.socket||op.socket.readyState!==WebSocket.OPEN)throw Error('Gegner muss online sein');
  r.pending={kind:'returnHero',requester:who,slot,cardId:h.id,name:h.name};
  log(r,`Spieler ${who+1} beantragt die Rücknahme von ${h.name}`);break;
 }
 case 'respondApproval':{
  const req=r.pending;if(!req||req.requester===who)throw Error('Keine gegnerische Anfrage');
  r.pending=null;
  if(m.approve!==true){log(r,`Spieler ${who+1} lehnt die Anfrage ab`);break}
  if(req.kind==='returnHero'){
   const owner=r.players[req.requester];const card=owner.heroes[req.slot];
   if(!card||card.id!==req.cardId)throw Error('Charakter wurde inzwischen verändert');
   owner.heroPool.push(card);owner.heroes[req.slot]=null;
   log(r,`Spieler ${who+1} genehmigt die Rücknahme von ${card.name}`);
  }else if(req.kind==='cleanup'){
   for(const pl of r.players){for(const hero of pl.heroes){if(hero){hero.hp=hero.maxHp;hero.armor=0;hero.exhausted=false;hero.statuses=[];hero.counters={};pl.heroPool.push(hero)}}
    pl.heroPool.push(...pl.fallen.splice(0));pl.heroes=Array(6).fill(null);if(pl.activeSpell){pl.discard.push(pl.activeSpell);pl.activeSpell=null}
    pl.deck.push(...pl.hand.splice(0),...pl.discard.splice(0));for(let i=pl.deck.length-1;i>0;i--){const j=crypto.randomInt(i+1);[pl.deck[i],pl.deck[j]]=[pl.deck[j],pl.deck[i]]}
    pl.energy=pl.maxEnergy;pl.tempEnergy=0;
   }
   log(r,`Beide Spieler bestätigen das vollständige Aufräumen`);
  }break;
 }
 case 'deleteCard':{
  const zone=String(m.zone);if(!['heroPool','hand','discard'].includes(zone))throw Error('Ungültiger Kartenbereich');
  const idx=p[zone].findIndex(c=>c.id===m.cardId);if(idx<0)throw Error('Karte nicht gefunden');
  const [deleted]=p[zone].splice(idx,1);log(r,`Spieler ${who+1} löscht ${deleted.name}`);break;
 }

 case 'clearMyCards':{
  if(p.heroes.some(Boolean)||p.activeSpell||p.hand.length||p.discard.length||p.deck.length||p.heroPool.length){
   // Loading a deck resets only the owner's cards; avoid affecting the opponent.
   p.fallen=[];p.heroes=Array(6).fill(null);p.activeSpell=null;p.deck=[];p.hand=[];p.discard=[];p.heroPool=[];
  }
  log(r,`Spieler ${who+1} lädt ein neues Deck`);break;
 }
 case 'import': {if(!Array.isArray(m.cards)||m.cards.length>30)throw Error('Maximal 30 Karten pro Import');for(const c of m.cards){if(typeof c.name!=='string'||c.name.length>80||typeof c.image!=='string'||c.image.length>650000||!/^data:image\/(png|jpeg|webp);base64,/.test(c.image))throw Error('Ungültige Karte oder Bild zu groß');(c.type==='hero'?p.heroPool:p.deck).push({id:crypto.randomUUID(),name:c.name,image:c.image,type:c.type==='hero'?'hero':'action',role:String(c.role||''),attackType:String(c.attackType||''),energy:bounded(c.energy,0,99),attack:bounded(c.attack,0,99),baseAttack:bounded(c.attack,0,99),hp:bounded(c.hp,1,99),maxHp:bounded(c.hp,1,99),armor:0,counters:{},exhausted:false,statuses:[]})}log(r,`Spieler ${who+1} importiert ${m.cards.length} Karten`);break}
 case 'shuffle':for(let i=p.deck.length-1;i>0;i--){let j=crypto.randomInt(i+1);[p.deck[i],p.deck[j]]=[p.deck[j],p.deck[i]]}log(r,`Spieler ${who+1} mischt das Deck`);break;
 case 'draw':{let n=bounded(m.count??1,1,10);while(n--&&p.deck.length)p.hand.push(p.deck.pop());log(r,`Spieler ${who+1} zieht Karten`);break}
 case 'place':{if(r.auto&&p.heroes.filter(Boolean).length>=3)throw Error('Maximal drei Helden');const idx=p.heroPool.findIndex(c=>c.id===m.cardId);if(idx<0)throw Error('Held nicht im Charakterstapel');if(m.player!==who)throw Error('Nur eigene Helden platzieren');if(p.heroes[slot])throw Error('Position belegt');let c=p.heroPool[idx];if(c.type!=='hero')throw Error('Nur Helden auf das Feld');p.heroes[slot]=c;p.heroPool.splice(idx,1);log(r,`Spieler ${who+1} platziert ${r.phase==='setup'?'einen verdeckten Helden':c.name}`);break}
 case 'play':{const idx=getCard(p,m.cardId);if(idx<0)throw Error('Karte nicht auf deiner Hand');if(p.activeSpell)throw Error('Magiefeld belegt: Karte zuerst ablegen');if(r.auto){if(r.turn!==who)throw Error('Nicht dein Zug');const c=p.hand[idx];if(p.energy+p.tempEnergy<c.energy)throw Error('Nicht genug Energie');const done=simpleSpell(r,p,op,c,m);pay(p,c.energy);if(done){p.discard.push(...p.hand.splice(idx,1));log(r,c.name+' ausgeführt');if(r.attackQueue?.length)drainAttacks(r);else resolveFalls(r);break}}const [c]=p.hand.splice(idx,1);if(c.type!=='action')throw Error('Nur Magiekarten hier ausspielen');p.activeSpell=c;log(r,`Spieler ${who+1} spielt ${c.name} offen aus`);break}
 case 'discardSpell':{if(!p.activeSpell)throw Error('Kein Zauber auf dem Feld');p.discard.push(p.activeSpell);log(r,`Spieler ${who+1} legt ${p.activeSpell.name} ab`);p.activeSpell=null;break}
 case 'recycle':{p.deck.push(...p.discard.splice(0));for(let i=p.deck.length-1;i>0;i--){const j=crypto.randomInt(i+1);[p.deck[i],p.deck[j]]=[p.deck[j],p.deck[i]]}log(r,`Spieler ${who+1} mischt die Ablage zurück ins Deck`);break}
 case 'cleanup':{throw Error('Aufräumen erfordert jetzt Zustimmung beider Spieler');if(m.confirm!==true)throw Error('Bestätigung fehlt');for(const hero of p.heroes){if(hero){hero.hp=hero.maxHp;hero.armor=0;hero.exhausted=false;hero.statuses=[];hero.counters={};p.heroPool.push(hero)}}p.heroes=Array(6).fill(null);if(p.activeSpell){p.discard.push(p.activeSpell);p.activeSpell=null}p.deck.push(...p.hand.splice(0),...p.discard.splice(0));for(let i=p.deck.length-1;i>0;i--){const j=crypto.randomInt(i+1);[p.deck[i],p.deck[j]]=[p.deck[j],p.deck[i]]}p.energy=p.maxEnergy;log(r,`Spieler ${who+1} räumt sein Spielfeld auf und mischt Magiekarten`);break}
 case 'condition':{if(!h)throw Error('Kein Held');const kind=String(m.kind);if(!['burn','poison'].includes(kind))throw Error('Unbekannter Zustand');h.counters[kind]=bounded(m.value,0,99);log(r,`${h.name}: ${kind} ${h.counters[kind]}`);break}
 case 'returnHero':{throw Error('Charakter-Rücknahme erfordert Zustimmung');if(m.player!==who)throw Error('Nur eigene Helden zurücknehmen');if(!h)throw Error('Kein Held');p.heroPool.push(h);p.heroes[slot]=null;log(r,`Spieler ${who+1} nimmt ${h.name} zurück`);break}
 case 'move':{if(m.player!==who)throw Error('Nur eigene Helden bewegen');const to=bounded(m.to,0,5);if(!h||to===slot||Math.abs(Math.floor(to/3)-Math.floor(slot/3))+Math.abs(to%3-slot%3)!==1)throw Error('Nur angrenzende Felder');if(r.phase!=='setup'){if(r.auto&&r.turn!==who)throw Error('Nicht dein Zug');if(r.auto&&h.moveBlocked)throw Error('Bewegung blockiert');pay(p,p.freeMove||h.name.startsWith('Hinata -')?0:1)}const other=target.heroes[to];target.heroes[to]=h;target.heroes[slot]=other;log(r,`Spieler ${who+1} bewegt ${r.phase==='setup'?'einen Helden':h.name}`);break}
 case 'exhaust':if(!h)throw Error('Keine Karte');h.exhausted=!h.exhausted;log(r,`${h.name}: ${h.exhausted?'erschöpft':'aktiv'}`);break;
 case 'setStat':{if(!h)throw Error('Kein Held');const stat=String(m.stat);if(!['hp','maxHp','attack','armor'].includes(stat))throw Error('Unbekannter Wert');h[stat]=bounded(m.value,0,9999);log(r,`${h.name}: ${stat} = ${h[stat]}`);break}
 case 'setEnergy':{if(m.player!==who)throw Error('Nur eigene Energie');const stat=m.stat==='maxEnergy'?'maxEnergy':'energy';p[stat]=bounded(m.value,0,9999);log(r,`Spieler ${who+1}: ${stat} = ${p[stat]}`);break}
 case 'counter':{const name=String(m.name||'').trim().slice(0,40);if(!name)throw Error('Counter braucht Namen');const scope=m.scope==='player'?'player':'hero';if(scope==='player'&&m.player!==who)throw Error('Nur eigene Spieler-Counter');if(scope==='hero'&&!h)throw Error('Kein Held');const obj=scope==='player'?target:h;obj.counters??={};const val=bounded(m.value,-9999,9999);if(m.remove)delete obj.counters[name];else obj.counters[name]=val;log(r,`${scope==='hero'?h.name:'Spieler '+(who+1)}: ${name} ${m.remove?'entfernt':'= '+val}`);break}
 case 'roll':{const sides=bounded(m.sides||20,2,1000);const value=crypto.randomInt(1,sides+1);log(r,`🎲 Spieler ${who+1} würfelt W${sides}: ${value}`);break}
 case 'damage':{if(!h)throw Error('Kein Held');const raw=bounded(m.amount,0,99);const absorbed=Math.min(raw,h.armor);h.armor-=absorbed;h.hp=Math.max(0,h.hp-(raw-absorbed));log(r,`${h.name} erhält ${raw-absorbed} Schaden (${absorbed} geblockt)`);break}
 case 'heal':if(!h)throw Error('Kein Held');h.hp=Math.min(h.maxHp,h.hp+bounded(m.amount,0,99));log(r,`${h.name} wird geheilt`);break;
 case 'armor':if(!h)throw Error('Kein Held');h.armor=bounded(h.armor+bounded(m.amount,-99,99),0,99);log(r,`${h.name}: Rüstung ${h.armor}`);break;
 case 'addStatus':{
  if(!h)throw Error('Kein Held');
  const stat=String(m.stat||'');
  if(!['attack','damageBonus','damageReduction'].includes(stat))throw Error('Unbekannter Effekt');
  const amount=bounded(m.amount,-99,99);
  if(!amount)throw Error('Effektwert darf nicht 0 sein');
  const duration=bounded(m.duration??0,0,30); // 0 = permanent, otherwise target owner's turns
  const name=String(m.name||'Magieeffekt').trim().slice(0,60)||'Magieeffekt';
  h.statuses??=[];
  h.statuses.push({id:crypto.randomUUID(),name,stat,amount,remaining:duration});
  log(r,`${h.name}: ${name} (${stat} ${amount>0?'+':''}${amount})${duration?' für '+duration+' eigene Zugenden':''}`);
  break;
 }
 case 'removeStatus':{
  if(!h)throw Error('Kein Held');
  const before=(h.statuses||[]).length;
  h.statuses=(h.statuses||[]).filter(x=>x.id!==m.statusId);
  if(h.statuses.length===before)throw Error('Effekt nicht gefunden');
  log(r,`${h.name}: Effekt entfernt`);break;
 }
 case 'ability':if(!r.auto||r.turn!==who||r.phase!=='battle')throw Error('Nicht verfügbar');activeAbility(r,p,op,m);break;
 case 'attack':{
  if(r.turn!==who)throw Error('Nicht dein Zug');
  const from=bounded(m.from,0,5);const source=p.heroes[from];
  if(!source||source.hp<=0||source.exhausted)throw Error('Angreifer nicht einsatzbereit');
  if(!h||h.hp<=0||m.player===who)throw Error('Ungültiges Ziel');
  if(r.auto){if(m.player!==1-who)throw Error('Ungültiges Ziel');normalAttack(r,p,op,from,slot,named(source,'Rinaya')?bounded(m.extra,0,2):0);drainAttacks(r);break}
  const sum=(hero,stat)=>(hero.statuses||[]).filter(x=>x.stat===stat).reduce((a,x)=>a+x.amount,0);
  const raw=Math.max(0,source.attack+sum(source,'attack')+sum(source,'damageBonus')-sum(h,'damageReduction'));
  const absorbed=Math.min(raw,h.armor);h.armor-=absorbed;h.hp=Math.max(0,h.hp-(raw-absorbed));source.exhausted=true;
  log(r,`${source.name} greift ${h.name} an: ${raw-absorbed} HP-Schaden (${absorbed} Rüstung)`);break;
 }
 case 'tempEnergy':if(m.player!==who)throw Error('Nur eigene Energie');p.tempEnergy=bounded(p.tempEnergy+bounded(m.amount,-99,99),0,9999);break;
 case 'energy':if(m.player!==who)throw Error('Nur eigene Energie');p.energy=bounded(p.energy+bounded(m.amount,-99,99),0,p.maxEnergy);break;
 case 'maxEnergy':if(m.player!==who)throw Error('Nur eigene Energie');p.maxEnergy=bounded(p.maxEnergy+bounded(m.amount,-99,99),0,20);p.energy=Math.min(p.energy,p.maxEnergy);break;
 case 'endTurn':if(r.turn!==who)throw Error('Nicht dein Zug');p.freeMove=false;while(p.delayedDiscard>0){if(p.hand.length)p.discard.push(...p.hand.splice(crypto.randomInt(p.hand.length),1));p.delayedDiscard--;}for(const a of p.heroes.filter(Boolean)){a.noAction=false;a.pierce=false;a.moveBlocked=false;a.pushed=false}for(const a of op.heroes.filter(Boolean))a.shield=false; if(r.auto){for(const h of p.heroes.filter(Boolean))if(named(h,'Lythia')&&!h.exhausted)for(const a of p.heroes.filter(x=>x&&x!==h))a.armor++;for(const h of p.heroes.filter(Boolean))mark(h,'Lila',-1);}for(const hero of p.heroes){if(!hero)continue;hero.statuses=(hero.statuses||[]).filter(e=>{if(e.remaining===0)return true;e.remaining--;if(e.remaining===0){log(r,`${hero.name}: ${e.name} läuft ab`);return false}return true})}r.turn=1-who;if(r.turn===(r.starter??0))r.round++;if(r.auto)startTurn(r,r.turn);log(r,`Spieler ${who+1} beendet den Zug`);break;
 default:throw Error('Unbekannte Aktion');
 }}
wss.on('connection',ws=>{let roomId=null,seat=null;ws.on('message',raw=>{try{const m=JSON.parse(raw.toString());if(!roomId){if(m.type!=='join')throw Error('Bitte Raum betreten');let code=String(m.code||'').toUpperCase().trim();if(!code){do{code=crypto.randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(code));rooms.set(code,makeRoom(m.auto===true))}const r=rooms.get(code);if(!r)throw Error('Raum nicht gefunden oder 30-Minuten-Frist abgelaufen');let i=r.players.findIndex(p=>p.token===m.token&&m.token);if(i<0)i=r.players.findIndex(p=>!p.socket&&!p.reservedUntil);if(i<0)throw Error('Raum voll oder Plätze für Wiederverbindung reserviert');const p=r.players[i];if(p.socket&&p.socket!==ws)p.socket.close();p.socket=ws;p.reservedUntil=null;r.emptySince=null;roomId=code;seat=i;send(ws,{type:'joined',code,token:p.token,seat:i});log(r,`Spieler ${i+1} verbunden`);broadcast(r);return}
 if(m.type!=='action')throw Error('Ungültige Nachricht');const r=rooms.get(roomId);r.visuals=[];const energyBefore=r.players.map(p=>[p.energy,p.tempEnergy]);const before=r.players.flatMap((p,player)=>p.heroes.map((h,slot)=>h?{id:h.id,player,slot,hp:h.hp,armor:h.armor,rage:h.rage,counters:{...h.counters}}:null).filter(Boolean));action(r,seat,m);if(r.auto&&r.phase==='battle'&&['damage','setStat'].includes(m.action))resolveFalls(r);broadcast(r);const events=r.visuals;for(const [player,p] of r.players.entries())for(const [i,k] of ['energy','tempEnergy'].entries()){const d=p[k]-energyBefore[player][i];if(d)events.push({player,kind:k,text:(d>0?'+':'')+d})}for(const b of before){const h=r.players[b.player].heroes.find(x=>x?.id===b.id)||r.players[b.player].fallen.find(x=>x.id===b.id);if(!h)continue;const slot=r.players[b.player].heroes.indexOf(h);if(h.rage&&!b.rage)events.push({player:b.player,slot:slot<0?b.slot:slot,kind:'rage',text:'Zorn'});for(const k of new Set([...Object.keys(b.counters),...Object.keys(h.counters)])){const d=(h.counters[k]||0)-(b.counters[k]||0);if(d)events.push({player:b.player,slot:slot<0?b.slot:slot,kind:'mark',color:k.split(':')[1],text:(d>0?'+':'')+d})}for(const k of ['hp','armor']){const d=h[k]-b[k];if(d)events.push({player:b.player,slot:slot<0?b.slot:slot,kind:k==='armor'?'armor':d<0?'damage':'heal',text:(d>0?'+':'')+d})}}if(events.length)r.players.forEach(p=>send(p.socket,{type:'combatEffects',events}))}catch(e){send(ws,{type:'error',message:e.message})}});ws.on('close',()=>{if(roomId){const r=rooms.get(roomId);if(r?.players[seat]?.socket===ws){r.players[seat].socket=null;r.players[seat].reservedUntil=now()+RECONNECT_MS;if(r.players.every(p=>!p.socket))r.emptySince=now();broadcast(r)}}})});
server.listen(process.env.PORT||3000,()=>console.log('TCG läuft auf http://localhost:'+(process.env.PORT||3000)));

// Keep disconnected seats for 30 minutes, then free them. Delete empty rooms.
setInterval(()=>{for(const [id,r] of rooms){for(const p of r.players){if(p.reservedUntil&&p.reservedUntil<=now()){p.reservedUntil=null}}if(r.emptySince&&now()-r.emptySince>=RECONNECT_MS)rooms.delete(id)}},60*1000).unref();
