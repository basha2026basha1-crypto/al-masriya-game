// All balances and purchases are server-side. Hub calls run in storage transactions.
export const dayMs=86400000;
export const clean=(v,n=20)=>String(v??'').trim().replace(/[<>\u0000-\u001f]/g,' ').slice(0,n);
const uid=()=>crypto.randomUUID(), err=error=>({error});
const date=t=>new Date(t+10800000).toISOString().slice(0,10);
const week=t=>Math.floor((t+10800000+3*dayMs)/(7*dayMs));
const season=t=>date(t).slice(0,7);
const items=[
 ['blue','بساط دجلة','gold',300,'felt'],['red','بساط عنابي','gold',500,'felt'],
 ['night','بساط منتصف الليل','diamonds',200,'felt'],['crown','تاج ملكي','diamonds',300,'crown'],
 ['frame','إطار ذهبي','diamonds',100,'frame'],['back','ظهر ورق ملكي','diamonds',150,'back'],
 ['fire','طگ ناري','diamonds',150,'fire'],['color','اسم ذهبي','diamonds',50,'color'],
 ['cafe','تفاعلات المقهى','diamonds',80,'cafe'],['pass','تذكرة الموسم الحالي','diamonds',250,'pass'],
 ['vip','VIP لمدة 30 يوم','diamonds',350,'vip']
].map(([id,title,currency,price,slot])=>({id,title,currency,price,slot}));
export const packs=[[100,1500],[350,4000],[800,8000],[1800,16000],[5000,40000]].map(([amount,price])=>({amount,price}));
export const tasks=[['played',3,'كمّل ٣ مباريات',150],['won',2,'فوز بمباراتين',200],['slaps',10,'طگ ١٠ مرات',100],['social',1,'العب ويا صديق',100],['team',1,'فوز بالشراكة',150],['joker',1,'طگ بجوكر',75]];
const key=id=>'acc:'+id;
export async function rows(s,prefix,limit=500,reverse=false){
 return [...(await s.list({prefix,limit,reverse})).values()];
}
function normalize(a,t){
 if(!a)return null;
 // Old experimental balances are retired, never converted to premium currency.
 if(a.gold===undefined){a.gold=1000;a.diamonds=0;delete a.coins;delete a.gift}
 a.owned??=[];a.wear??={};a.created??=t;a.games??=0;a.streak??=0;a.best??=0;
 a.friends??=[];a.requests??=[];a.blocks??=[];a.recent??=[];a.history??=[];
 if(a.today?.day!==date(t))a.today={day:date(t),claimed:[]};
 if(a.month!==season(t)){a.month=season(t);a.monthWins=0;a.monthGames=0;a.tiers=[];a.pass=false}
 if(a.week!==week(t)){a.week=week(t);a.weekWins=0}
 if(a.invite?.at<t-600000)delete a.invite;
 return a;
}
export const publicPlayer=(a,t)=>({id:a.id,name:a.name,wins:a.wins,games:a.games,weekWins:a.weekWins,monthWins:a.monthWins,online:a.seen>t-95000,vip:a.vip>t,wear:a.wear});
export async function verify(s,id,k,t=Date.now()){
 const a=normalize(await s.get(key(id)),t);
 return a&&a.key===k&&!a.banned?{...publicPlayer(a,t),photo:a.photo,blocks:a.blocks,friends:a.friends}:null;
}
export async function log(s,a,currency,delta,reason,t){
 a[currency]+=delta;
 const entry={id:a.id,at:t,currency,delta,balance:a[currency],reason};
 a.history.unshift(entry);a.history.length=Math.min(30,a.history.length);
 await s.put('ledger:'+t+':'+uid(),entry);
}
const cfg=async s=>await s.get('settings')||{};
export const catalog=c=>items.map(x=>({...x,price:c.prices?.[x.id]??x.price,hidden:c.hidden?.[x.id]||false}));
export const account=async(s,id,t)=>normalize(await s.get(key(id)),t);
export async function hub(s,path,b={},t=Date.now()){
 const c=await cfg(s);
 let a=await account(s,b.id,t);
 if(path==='account'&&!b.id){
  let id;do{id=String(10000000+crypto.getRandomValues(new Uint32Array(1))[0]%90000000)}while(await s.get(key(id)));
  a=normalize({id,key:uid(),name:clean(b.name)||'لاعب',photo:'',wins:0},t);
  if(/^\d{8}$/.test(b.referrer)&&await s.get(key(b.referrer)))a.referrer=b.referrer;
  a.gold=0;await log(s,a,'gold',1000,'هدية البداية',t);
 }else if(!a||a.key!==b.key)return err('تأكد من كود الاسترجاع');
 if(a.banned)return err('الحساب موقوف. راجع الدعم.');
 const id=a.id;
 const save=()=>s.put(key(id),a);
 if(path==='account'){
  if(clean(b.name))a.name=clean(b.name);
  if(typeof b.photo==='string'&&b.photo.length<40000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.photo))a.photo=b.photo;
  a.activeDays=[...new Set([...(a.activeDays||[]),date(t)])].slice(-32);
  if(t-(a.seen||0)>45000||b.name||b.photo||!b.id){a.seen=t;await save()}
  let presence=await s.get('presence')||{};
  if(!presence[a.id]||t-presence[a.id]>40000){
   presence=Object.fromEntries(Object.entries(presence).filter(([,last])=>t-last<95000));
   presence[a.id]=t;await s.put('presence',presence);
  }
  return {...a,linked:!!a.linked,onlineCount:Object.values(presence).filter(last=>t-last<95000).length,news:c.news,help:c.help,payment:c.payment,season:season(t),event:c.event,items:catalog(c).filter(i=>!i.hidden||a.owned.includes(i.id)),packs,tasks};
 }
 if(path==='tables')return (await rows(s,'pub:')).filter(r=>t-r.at<600000&&r.n<r.size).map(({code,size,n})=>({code,size,n}));
 if(path==='top'){
  const field=['monthWins','weekWins','wins','cup'].includes(b.field)?b.field:'wins';
  const list=(await rows(s,'acc:',1000)).filter(p=>!p.banned&&(!b.friends||a.friends.includes(p.id)||p.id===id)).map(p=>{
   const x=normalize(p,t);return {...publicPlayer(x,t),score:field==='cup'?(c.event&&x.eventId===c.event.id?x.cup:0):x[field]};
  });
  return list.sort((x,y)=>y.score-x.score).slice(0,30);
 }
 if(path==='gift'){
  if(a.lastGift===date(t))return err('استلمت هدية اليوم');
  a.giftDay=a.lastGift===date(t-dayMs)?(a.giftDay%7)+1:1;a.lastGift=date(t);
  await log(s,a,'gold',[200,300,500,600,800,1000,1200][a.giftDay-1],'هدية اليوم '+a.giftDay,t);
  if(a.giftDay===7&&!a.owned.includes('back'))a.owned.push('back');
 }else if(path==='task'){
  const task=tasks.find(x=>x[0]===b.task);
  if(!task||!(a.today[b.task]>=task[1])||a.today.claimed.includes(b.task))return err('المهمة غير متاحة');
  a.today.claimed.push(b.task);await log(s,a,'gold',task[3],task[2],t);
 }else if(path==='tier'){
  const n=b.tier,k=n+(b.premium?'p':'f');
  if(![3,10,20,40].includes(n)||a.monthGames<n||a.tiers.includes(k)||(b.premium&&!a.pass))return err('الجائزة غير متاحة');
  a.tiers.push(k);await log(s,a,'gold',n*(b.premium?60:20),'الموسم '+a.month,t);
  if(b.premium&&n===20&&!a.owned.includes('frame'))a.owned.push('frame');
 }else if(path==='buy'){
  const item=catalog(c).find(x=>x.id===b.item);
  if(!item)return err('المنتج غير موجود');
  const {slot,currency,price,title}=item;
  if(slot==='vip'&&a.vip>t||slot==='pass'&&a.pass)return err('مفعّل حالياً');
  if(!a.owned.includes(item.id)){
   if(item.hidden||price!==b.price)return err('تغير العرض، حدّث المتجر');
   if(a[currency]<price)return err('رصيدك ما يكفي');
   await log(s,a,currency,-price,title,t);
   if(slot==='vip'){a.vip=t+30*dayMs;await log(s,a,'gold',1000,'هدية VIP',t)}
   else if(slot==='pass')a.pass=true;
   else a.owned.push(item.id);
  }
  if(!['pass','vip'].includes(slot))a.wear[slot]=item.id;
 }else if(path==='reset'){a.wear={}}
 else if(path==='social'){
  const group=async ids=>Promise.all(ids.map(async v=>{const p=await account(s,v,t);return p&&!p.banned?publicPlayer(p,t):{id:v,name:'غير متاح'}}));
  return {friends:await group(a.friends),requests:await group(a.requests),recent:await group(a.recent),blocks:await group(a.blocks)};
 }else if(['friend','accept','remove','block','unblock','invite'].includes(path)){
  const other=await account(s,b.target,t);
  if(!other||other.id===id||other.banned)return err('تأكد من رقم اللاعب');
  const oid=other.id;
  if(path==='unblock')a.blocks=a.blocks.filter(x=>x!==oid);
  else if(path==='remove'||path==='block'){
   for(const f of ['friends','requests']){a[f]=a[f].filter(x=>x!==oid);other[f]=other[f].filter(x=>x!==id)}
   if(path==='block'&&!a.blocks.includes(oid))a.blocks.push(oid);
   if(a.invite?.id===oid)delete a.invite;if(other.invite?.id===id)delete other.invite;
  }else{
   if(other.blocks.includes(id)||a.blocks.includes(oid))return err('التواصل غير متاح');
   if(path==='invite'){
    if(!a.friends.includes(oid)||!/^([A-HJ-NP-Z2-9]){8}$/.test(b.code))return err('دعوة غير صالحة');
    other.invite={id,name:a.name,code:b.code,at:t};
   }else if(path==='accept'&&a.requests.includes(oid)){
    a.requests=a.requests.filter(x=>x!==oid);other.requests=other.requests.filter(x=>x!==id);
    a.friends.push(oid);other.friends.push(id);
   }else if(path==='friend'&&!other.requests.includes(id)&&!a.friends.includes(oid)&&other.requests.length<60)other.requests.push(id);
   else return err('تأكد من الطلبات والأصدقاء');
  }
  await s.put(key(oid),other);
 }else if(path==='report'||path==='order'){
  const order=path==='order',text=clean(b.text,600),ref=uid(),prefix=order?'order:':'ticket:';
  if(t-(a[path+'At']||0)<15000)return err('انتظر ١٥ ثانية قبل الإرسال مرة ثانية');
  const entry={ref,id,name:a.name,at:t,status:'pending',text};
  if(order){
   const pack=packs.find(p=>p.amount===b.amount);
   if(!pack||!c.payment||text.length<4)return err('تأكد من فتح الشحن ومرجع الدفع');
   Object.assign(entry,pack);
  }else{
   if(text.length<3)return err('اكتب تفاصيل أكثر');
   entry.target=clean(b.target,8);entry.room=clean(b.room,8);
  }
  a[path+'At']=t;await s.put(prefix+t+':'+ref,entry);await s.put('mine:'+id+':'+t+':'+ref,entry);
  await save();return {ref};
 }else if(path==='mine')return rows(s,'mine:'+id+':',50,true);
 else return err('الطلب غير معروف');
 await save();return {ok:true};
}

export async function settle(s,match,t=Date.now()){
 const {ref,players}=match;
 if(await s.get('done:'+ref))return;
 const {event}=await cfg(s);
 for(const p of players){
  const a=await account(s,p.id,t);if(!a||a.banned)continue;
  a.games++;a.monthGames++;a.today.played=(a.today.played||0)+1;
  for(const f of ['slaps','joker']){a[f]=(a[f]||0)+(p[f]||0);a.today[f]=(a.today[f]||0)+(p[f]||0)}
  a.biggest=Math.max(a.biggest||0,p.biggest||0);
  const others=players.map(x=>x.id).filter(id=>id!==p.id);
  a.recent=[...new Set([...others,...a.recent])].slice(0,12);
  if(others.some(id=>a.friends.includes(id)))a.today.social=1;
  if(p.won){
   a.wins++;a.streak++;a.best=Math.max(a.best,a.streak);a.weekWins++;a.monthWins++;
   a.today.won=(a.today.won||0)+1;if(match.size===4)a.today.team=1;
   if(event&&t>=event.start&&t<event.end&&players.length===match.size&&players.every(x=>x.active)){
    a.cup=a.eventId===event.id?a.cup+1:1;a.eventId=event.id;
    if(a.cup===event.goal&&!a.owned.includes('crown'))a.owned.push('crown');
   }
  }else a.streak=0;
  await log(s,a,'gold',p.won?100:25,(p.won?'فوز ':'مشاركة ')+match.code,t);
  if(a.referrer&&others.includes(a.referrer)&&!a.referralDone){
   const friend=await account(s,a.referrer,t);
   if(friend&&!friend.banned){
    a.referralDone=true;
    if(!friend.owned.includes('color'))friend.owned.push('color');
    if(!a.owned.includes('color'))a.owned.push('color');
    await s.put(key(friend.id),friend);
   }
  }
  await s.put(key(a.id),a);
 }
 await s.put('done:'+ref,{at:t,code:match.code,size:match.size,players:players.length});
}
