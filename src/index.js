import {firebaseLogin,identity} from './login.js';
import { DurableObject } from 'cloudflare:workers';
import {startMatch,startDeal,applyMove,settleSlap,chooseBotMove,privateView} from './engine.js';
import {hub,verify,settle} from './accounts.js';
import {admin} from './admin.js';
/** Authoritative online rooms and card actions. Cards never trust the client. */
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
const CHARS='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codeOK=id=>/^[A-HJ-NP-Z2-9]{8}$/.test(id);
const makeCode=()=>{const bytes=crypto.getRandomValues(new Uint8Array(8));return Array.from(bytes,x=>CHARS[x%CHARS.length]).join('');};
const clean=s=>String(s??'').trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,20);
const token=()=>crypto.randomUUID()+'-'+crypto.randomUUID();
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
  if(url.pathname==='/api/health')return reply({ok:true,stage:'web-2.0'});
  try{
   if(request.headers.has('Origin')&&request.headers.get('Origin')!==url.origin)return reply({error:'مصدر غير صالح'},403);
   if(request.method==='POST'&&+request.headers.get('content-length')>50000)return reply({error:'حجم كبير'},413);
   if(url.pathname==='/api/login'){
    const {FIREBASE_API_KEY:apiKey,FIREBASE_AUTH_DOMAIN:authDomain,FIREBASE_PROJECT_ID:projectId,FIREBASE_APP_ID:appId}=env;
    const config=apiKey&&authDomain&&projectId&&appId?{apiKey,authDomain,projectId,appId}:null;
    if(request.method==='GET')return reply({config});
    if(request.method==='POST')return reply(await firebaseLogin(await request.json(),config,env.HUB.getByName('main')));
   }
   if(url.pathname==='/api/admin'&&request.method==='POST'){
    if(!env.ADMIN_KEY||env.ADMIN_KEY.length<24||request.headers.get('Authorization')!=='Bearer '+env.ADMIN_KEY)return reply({error:'تأكد من مفتاح الإدارة (24 حرف على الأقل)'},403);
    return reply(await env.HUB.getByName('main').manage(await request.json()));
   }
   const h=url.pathname.match(/^\/api\/hub\/([a-z]+)$/);
   if(h&&request.method==='POST')return reply(await env.HUB.getByName('main').call(h[1],await request.json()));
   if(['/api/room/create','/api/room/join','/api/room/watch'].includes(url.pathname)&&request.method==='POST'){
    const body=await request.json(),profile=await env.HUB.getByName('main').check(body.id,body.key);
    if(!profile)return reply({error:'الحساب غير متاح، راجع الملف أو الدعم'},403);
    const name=profile.name,size=Number(body.size),code=String(body.code??'').toUpperCase();
    if(url.pathname.endsWith('/watch')){
     if(!codeOK(code))return reply({error:'كود غير صحيح'},400);
     return reply(await env.ROOMS.getByName(code).watch(profile));
    }
    if(url.pathname.endsWith('/join')){
     if(!codeOK(code))return reply({error:'كود غير صحيح'},400);
     return env.ROOMS.getByName(code).fetch(new Request('https://internal/join',{method:'POST',body:JSON.stringify({name,profile})}));
    }
    if(![2,3,4].includes(size))return reply({error:'اختر العدد'},400);
    for(let i=0;i<7;i++){
     const code=makeCode(),room=env.ROOMS.getByName(code);
     const result=await room.fetch(new Request('https://internal/create?code='+code,{method:'POST',body:JSON.stringify({name,size,profile})}));
     if(result.status!==409)return result;
    }
    return reply({error:'حاول تنشئ غرفة ثانية.'},503);
   }
   const match=url.pathname.match(/^\/api\/room\/([A-HJ-NP-Z2-9]{8})\/socket$/);
   if(match&&request.headers.get('upgrade')?.toLowerCase()==='websocket')return env.ROOMS.getByName(match[1]).fetch(request);
   return reply({error:'المسار غير موجود.'},404);
  }catch(e){console.error('API failure',e);return reply({error:'تعذر إكمال الطلب، جرّب مرة ثانية.'},500);}
 }
};
export class Hub extends DurableObject {
 // One instance serialises every account change.
 run(job){const next=(this.queue||Promise.resolve()).then(job);this.queue=next.catch(()=>{});return next;}
 call(path,body){return this.run(()=>this.ctx.storage.transaction(s=>hub(s,path,body)))}
 identity(...args){return this.run(()=>this.ctx.storage.transaction(s=>identity(s,...args)))}
 manage(body){return this.run(()=>this.ctx.storage.transaction(s=>admin(s,body)))}
 check(id,key){return this.run(()=>verify(this.ctx.storage,id,key))}
 allowed(id){return this.run(async()=>!(await this.ctx.storage.get('acc:'+id))?.banned)}
 pay(match){return this.run(()=>this.ctx.storage.transaction(s=>settle(s,match)))}
 list(code,t){return this.run(()=>t?this.ctx.storage.put('pub:'+code,t):this.ctx.storage.delete?.('pub:'+code));}
}
export class GameRoom extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.cached=undefined;}
 async load(){if(this.cached===undefined)this.cached=await this.ctx.storage.get('room')||null;return this.cached;}
 async watch(profile){
  const r=await this.load();
  if(!r||r.members.some(m=>m.blocks?.includes(profile.id)||profile.blocks.includes(m.acc))||
    !r.members.some(m=>profile.friends.includes(m.acc)))return {error:'لازم يكون عندك صديق بالغرفة'};
  const view=r.views?.find(v=>v.at<=Date.now()-30000);
  return view||{waiting:true};
 }
 async save(room){
  if(room.game){
   room.views??=[];
   const at=Date.now();
   if(at-(room.views[0]?.at||0)>=3000||room.phase!==room.views[0]?.phase){
    const g=privateView(room.game,-1);
    room.views.unshift({at,phase:room.phase,players:room.seats.map(p=>p.name),scores:[...g.scores],deal:g.deal,
     notice:g.notice,current:g.current,piles:g.piles,table:[...g.table],pending:g.pending?.cards||[]});
    room.views.length=Math.min(20,room.views.length);
   }
  }
  this.cached=room;await this.ctx.storage.put('room',room);}
 sockets(){return this.ctx.getWebSockets().filter(w=>w.readyState===1);}
 activeIds(){return new Set(this.sockets().map(w=>w.deserializeAttachment()?.id).filter(Boolean));}
 connected(id){return this.activeIds().has(id);}
 send(ws,data){try{ws.send(JSON.stringify(data));}catch{}}
 publicState(room,selfId){
  const active=this.activeIds(),seat=room.seats.findIndex(p=>p?.id===selfId);
  return {type:'state',code:room.code,size:room.size,phase:room.phase,hostId:room.hostId,partnerId:room.partnerId,settings:room.settings,
   yourself:selfId,ownSeat:seat, members:room.members.map(p=>({id:p.id,name:p.name,acc:p.acc,online:active.has(p.id),seat:p.seat,returns:p.returns||0})),
   seats:room.seats.map(p=>p?{id:p.id,name:p.name,...room.members.find(m=>m.id===p.id)?.style,acc:room.members.find(m=>m.id===p.id)?.acc,bot:p.bot,seat:p.seat,online:p.bot||active.has(p.id),ai:p.bot||(!active.has(p.id)&&room.started&&p.botActive)}:null),
   humanCount:room.members.filter(p=>!p.blocked).length,game:room.game?privateView(room.game,seat):null};
 }
 broadcast(room){for(const ws of this.sockets())this.send(ws,this.publicState(room,ws.deserializeAttachment()?.id));}
 pickHost(room){
  const active=this.activeIds();if(active.has(room.hostId))return;
  const present=room.members.filter(p=>active.has(p.id)&&!p.blocked).sort((a,b)=>a.joinOrder-b.joinOrder);
  if(present.length)room.hostId=present[0].id;
 }
 newMatch(room){
  room.views=[];room.matchId=crypto.randomUUID();room.paid=false;
  for(const m of room.members)m.stats={slaps:0,joker:0,biggest:0};
  const s=room.settings,g=startMatch(room.size,{turnSeconds:s.turnSeconds,slapSeconds:s.slapSeconds});
  g.turnSeconds=s.turnSeconds;g.clock.deadline=Date.now()+s.turnSeconds*1000;return g;
 }
 arrangeSeats(room){
  const host=room.members.find(p=>p.id===room.hostId)||room.members[0];
  const others=room.members.filter(p=>p.id!==host.id);const seats=Array(room.size).fill(null);
  const put=(p,i)=>{if(p){p.seat=i;seats[i]={id:p.id,name:p.name,bot:false,seat:i};}};
  put(host,0);
  if(room.size===4){
   const partner=others.find(p=>p.id===room.partnerId)??others[2],rivals=others.filter(p=>p.id!==partner?.id);
   put(partner,2);put(rivals[0],1);put(rivals[1],3);
  } else others.forEach((p,i)=>put(p,i+1));
  for(let i=0;i<room.size;i++)if(!seats[i])seats[i]={id:`bot_${i}`,name:`كمبيوتر ${i+1}`,bot:true,seat:i};
  return seats;
 }
 isBot(room,seat,now=Date.now()){
  const spot=room.seats[seat];if(!spot)return false;
  if(spot.bot)return true;
  const owner=room.members.find(p=>p.id===spot.id);
  if(!owner||owner.blocked)return true;
  return !this.connected(owner.id)&&owner.disconnectedAt!=null&&now-owner.disconnectedAt>=20000;
 }
 async schedule(room){
  if(room.phase!=='playing'||room.game?.phase!=='playing'){
   if(this.ctx.storage.deleteAlarm)await this.ctx.storage.deleteAlarm();return;
  }
  const g=room.game,now=Date.now();let at=g.clock?.deadline||now+20000;
  if(g.pending){
   if(g.pending.botCheckAt)at=Math.min(at,g.pending.botCheckAt);
  } else {
   const owner=room.seats[g.current];
   if(owner?.bot)at=Math.min(at,now+1400);
   else if(!this.connected(owner?.id)){
    const member=room.members.find(p=>p.id===owner?.id);
    const ready=(member?.disconnectedAt??now)+20000;
    at=Math.min(at,ready<=now?now+1400:ready);
   }
  }
  await this.ctx.storage.setAlarm(Math.max(now+50,at));
 }
 async payRound(room){
  const g=room.game;if(!g||room.paid)return;
  const high=Math.max(...g.scores);
  if(g.phase==='between'&&high>=(room.settings.cap||1000)&&g.scores.filter(x=>x===high).length===1){
   g.phase=room.phase='finished';g.winner=[g.scores.indexOf(high)];
  }
  if(g.phase!=='finished'||!room.matchId)return;
  const players=room.seats.flatMap((seat,i)=>{
   const p=room.members.find(m=>m.id===seat.id);
   return p?.acc?[{id:p.acc,...p.stats,active:this.connected(p.id),won:g.scores[room.size===4?i%2:i]===high}]:[];
  });
  if(players.length)await this.env.HUB.getByName('main').pay({ref:room.matchId,code:room.code,size:room.size,players});
  room.paid=true;
 }
 async persistAndBroadcast(room){await this.payRound(room);await this.save(room);this.broadcast(room);await this.schedule(room);
  if(room.settings.open!==undefined)await this.env.HUB.getByName('main').list(room.code,room.phase==='lobby'&&room.settings.open?{code:room.code,size:room.size,n:room.members.length,at:Date.now()}:null);
 }
 async fetch(request){
  const url=new URL(request.url);
  if(url.pathname==='/create'&&request.method==='POST'){
   if(await this.load())return reply({error:'الكود مستخدم.'},409);
   const {name,size,profile}=await request.json(),id=crypto.randomUUID(),secret=token(),code=url.searchParams.get('code');
   const room={code,size,phase:'lobby',hostId:id,partnerId:null,settings:{turnSeconds:10,slapSeconds:10},started:false,game:null,
    members:[{id,name,acc:profile?.id,blocks:profile?.blocks,style:profile?{wear:profile.wear,vip:profile.vip,photo:profile.photo}:null,auth:secret,joinOrder:0,seat:null,returns:0,wasConnected:false,disconnectedAt:null,blocked:false}],seats:[],createdAt:Date.now()};
   await this.save(room);return reply({code,playerId:id,token:secret});
  }
  if(url.pathname==='/join'&&request.method==='POST'){
   const room=await this.load();if(!room)return reply({error:'الغرفة غير موجودة.'},404);
   const {profile,name}=await request.json();
   if(profile&&room.members.some(m=>m.acc===profile.id||profile.blocks.includes(m.acc)||m.blocks?.includes(profile.id)))return reply({error:'الحساب مكرر أو التواصل محظور'},409);
   if(!name)return reply({error:'الاسم مطلوب.'},400);
   if(room.phase==='lobby'&&room.members.length>=room.size)return reply({error:'الغرفة ممتلئة.'},409);
   const free=room.phase==='lobby'?-1:room.seats.findIndex(p=>p?.bot);
   if(room.phase!=='lobby'&&free<0)return reply({error:'ماكو مقعد كمبيوتر فارغ حالياً.'},409);
   const id=crypto.randomUUID(),secret=token(),joinOrder=Math.max(-1,...room.members.map(p=>p.joinOrder))+1;
   const p={id,name,stats:{slaps:0,joker:0,biggest:0},acc:profile?.id,blocks:profile?.blocks,style:profile?{wear:profile.wear,vip:profile.vip,photo:profile.photo}:null,auth:secret,joinOrder,seat:null,returns:0,wasConnected:false,disconnectedAt:null,blocked:false};
   if(free>=0){
    p.seat=free;room.seats[free]={id,name,bot:false,seat:free};
    // New human takes over the former bot seat immediately; give a full turn if it was the bot's turn.
    if(room.game?.phase==='playing'&&!room.game.pending&&room.game.current===free){
     room.game.clock={kind:'turn',deadline:Date.now()+room.settings.turnSeconds*1000};
    }
   }
   room.members.push(p);
   await this.persistAndBroadcast(room);
   return reply({code:room.code,playerId:id,token:secret});
  }
  if(request.headers.get('upgrade')?.toLowerCase()==='websocket'){
   const room=await this.load();if(!room)return reply({error:'الغرفة غير موجودة.'},404);
   const id=url.searchParams.get('playerId'),key=url.searchParams.get('token');
   const p=room.members.find(p=>p.id===id&&p.auth===key);
   if(!p||p.blocked||p.acc&&!await this.env.HUB.getByName('main').allowed(p.acc))return reply({error:'ما مسموح إلك ترجع للمباراة الحالية.'},403);
   const hadConnection=p.wasConnected,wasGone=p.disconnectedAt!==null&&Date.now()-p.disconnectedAt>=20000;
   if(room.started&&hadConnection&&wasGone){
    if(p.returns>=3){p.blocked=true;await this.save(room);return reply({error:'استنفدت فرص الرجوع الثلاث لهالمباراة.'},403);}
    p.returns++;
   }
   // An old socket for this identity must not duplicate actions.
   for(const existing of this.sockets())if(existing.deserializeAttachment()?.id===id){try{existing.close(4000,'replaced connection');}catch{}}
   const [client,server]=Object.values(new WebSocketPair());
   this.ctx.acceptWebSocket(server);server.serializeAttachment({id});
   p.wasConnected=true;p.disconnectedAt=null;p.botActive=false;
   this.pickHost(room);
   await this.save(room);this.broadcast(room);await this.schedule(room);
   return new Response(null,{status:101,webSocket:client});
  }
  return reply({error:'طلب غير معروف.'},404);
 }
 async webSocketMessage(ws,message){
  const room=await this.load();if(!room)return;
  const senderId=ws.deserializeAttachment()?.id,p=room.members.find(p=>p.id===senderId);
  if(p?.acc&&Date.now()-(p.checkAt||0)>30000){
   p.checkAt=Date.now();
   if(!await this.env.HUB.getByName('main').allowed(p.acc)){p.blocked=true;ws.close(4003,'blocked');return}
  }
  if(!p||p.blocked)return this.send(ws,{type:'error',message:'غير مصرح لك.'});
  let cmd;try{cmd=JSON.parse(String(message));}catch{return;}
  const error=s=>this.send(ws,{type:'error',message:s});
  const host=room.hostId===senderId;
  if(cmd.type==='voice'){
   if(room.settings.open||message.length>12000||!['hello','bye','offer','answer','ice'].includes(cmd.kind))return;
   for(const peer of this.sockets()){
    const id=peer.deserializeAttachment()?.id;
    if(id!==senderId&&(cmd.to===id||['hello','bye'].includes(cmd.kind)))this.send(peer,{type:'voice',from:senderId,kind:cmd.kind,value:cmd.value});
   }
   return;
  }
  if(cmd.type==='choose_partner'){
   if(!host||room.phase!=='lobby'||room.size!==4)return error('اختيار الشريك لمدير غرفة الأربعة قبل البدء فقط.');
   if(cmd.partnerId!==null&&!room.members.some(m=>m.id===cmd.partnerId&&m.id!==senderId))return error('اختار لاعب موجود.');
   room.partnerId=cmd.partnerId;
  }else if(cmd.type==='set_turn'){
   if(!host||room.phase!=='lobby')return error('إعدادات الدور لمدير الغرفة قبل البدء.');
   if(![5,10,15,20,25,30].includes(Number(cmd.seconds)))return error('اختار وقت من القائمة.');
   room.settings.turnSeconds=Number(cmd.seconds);
  }else if(cmd.type==='set_slap'){
   if(!host||room.phase!=='lobby'||![5,10,15,20].includes(Number(cmd.seconds)))return error('مدير الغرفة يختار قبل البدء.');
   room.settings.slapSeconds=Number(cmd.seconds);
  }else if(cmd.type==='say'){
   const seat=room.seats.findIndex(s=>s?.id===senderId);
   if(seat<0||!Number.isInteger(cmd.i)||cmd.i<0||cmd.i>18||Date.now()-(p.lastSay||0)<1200)return;
   if(cmd.i>=16&&!p.style?.wear?.cafe&&!p.style?.vip)return;
   p.lastSay=Date.now();
   for(const w of this.sockets())this.send(w,{type:'say',seat,i:Number(cmd.i),to:Number(cmd.to)});return;
  }else if(cmd.type==='set_opts'){
   const cap=Number(cmd.cap);
   if(!host||room.phase!=='lobby'||![250,500,1000].includes(cap))return error('إعدادات غير صحيحة.');
   Object.assign(room.settings,{cap,open:!!cmd.open,bots:!!cmd.bots});
  }else if(cmd.type==='start'){
   if(!host||room.phase!=='lobby')return error('فقط مدير الغرفة يكدر يبدأ.');
   if(room.settings.bots===false&&room.members.length<room.size)return error('الكمبيوتر مطفي، انتظر يكتمل العدد.');
   room.seats=this.arrangeSeats(room);room.game=this.newMatch(room);
   room.started=true;room.phase='playing';
  }else if(cmd.type==='move'){
   if(room.phase!=='playing'||!room.game)return error('المباراة ما بَدَت.');
   const seat=room.seats.findIndex(s=>s?.id===senderId);
   if(seat<0||!this.connected(senderId))return error('المقعد مو متاح.');
   const now=Date.now();
   if(room.game.clock&&now>room.game.clock.deadline)return error('خلص الوقت، انتظر الحركة الجاية.');
   const played=room.game.hands[seat]?.find(c=>c.id===cmd.move?.cardId);
   const result=applyMove(room.game,seat,cmd.move,now);if(!result.ok)return error(result.error);
   if(room.game.pending&&p.stats){p.stats.slaps++;if(played?.rank==='JOKER')p.stats.joker++}
   room.phase=room.game.phase;
  }else if(cmd.type==='next_deal'){
   if(room.phase!=='between'||!host)return error('مدير الغرفة يبدأ الجولة التالية.');
   startDeal(room.game,Date.now());room.phase='playing';
  }else if(cmd.type==='restart'){
   if(!host||room.phase!=='finished')return error('إعادة المباراة لمدير الغرفة بعد النهاية.');
   room.members.forEach(m=>{m.returns=0;m.blocked=false;});
   room.game=this.newMatch(room);room.phase='playing';
  }else if(cmd.type==='leave'){
   if(room.phase==='lobby'){
    room.members=room.members.filter(m=>m.id!==senderId);
    if(room.partnerId===senderId)room.partnerId=null;
   }
   p.disconnectedAt=Date.now();try{ws.close(1000,'left');}catch{}
   this.pickHost(room);
  }else return;
  await this.persistAndBroadcast(room);
 }
 async webSocketClose(ws){
  const room=await this.load();if(!room)return;
  const id=ws.deserializeAttachment()?.id;
  const p=room.members.find(m=>m.id===id);
  if(p&&!this.connected(id)){p.disconnectedAt=Date.now();p.botActive=false;}
  this.pickHost(room);
  await this.persistAndBroadcast(room);
 }
 async webSocketError(ws){try{ws.close(1011,'connection error');}catch{}}
 async alarm(){
  const room=await this.load();if(!room||room.phase!=='playing'||!room.game||room.game.phase!=='playing')return;
  const game=room.game,now=Date.now();let changed=false;
  if(game.pending){
   if(game.pending.botCheckAt&&now>=game.pending.botCheckAt){
    // Each bot may intervene at most once per slap chain. No hidden human cards exposed to bots.
    let acted=false;
    for(let i=0;i<room.size;i++){
     if(!this.isBot(room,i,now))continue;
     const move=chooseBotMove(game,i);
     if(move&&move.type==='slap'){
      const res=applyMove(game,i,move,now);
      if(res.ok){acted=true;changed=true;break;}
     }
    }
    if(!acted)game.pending.botCheckAt=null;
   }
   if(game.pending&&now>=game.pending.deadline){const winner=room.members.find(p=>p.id===room.seats[game.pending.lastSeat]?.id);
   if(winner?.stats)winner.stats.biggest=Math.max(winner.stats.biggest,game.pending.cards.length);
   settleSlap(game,now);changed=true;}
  } else if(now>=game.clock.deadline||this.isBot(room,game.current,now)){
   // One AI move per alarm to keep Durable Object work bounded.
   const move=chooseBotMove(game,game.current);
   if(move){const res=applyMove(game,game.current,move,now);changed=res.ok;}
   else {
    // Failsafe: a player who is down to their protected final card is skipped.
    if(game.stock.length===0){
     const next=(game.current+1)%game.size;
     game.current=next;game.clock.deadline=now+game.turnSeconds*1000;
     changed=true;
    }
   }
  }
  room.phase=game.phase;
  if(changed){await this.payRound(room);await this.save(room);}
  if(changed)this.broadcast(room);
  await this.schedule(room);
 }
}
