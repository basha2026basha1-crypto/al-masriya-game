import {account,clean,catalog,dayMs,log} from './accounts.js';
const fail=error=>({error});
export async function admin(s,b,t=Date.now()){
 const c=await s.get('settings')||{},op=b.op;
 if(op==='read'){
  const prefix={players:'acc:',tickets:'ticket:',orders:'order:',ledger:'ledger:',audit:'audit:',games:'done:'}[b.page];
  if(typeof prefix!=='string')return fail('قسم غير صحيح');
  const opts={prefix,limit:101,reverse:true};
  if(b.cursor&&String(b.cursor).startsWith(prefix))opts.end=b.cursor;
  const page=[...await s.list(opts)];
  const data=page.slice(0,100).map(([k,a])=>{
   if(b.page==='players'){
    const {id,name,seen,gold=1000,diamonds=0,wins,games=0,banned,paid=0,created,vip}=a;
    return {id,name,seen,gold,diamonds,wins,games,banned,paid,created,vip,days:a.activeDays||[]};
   }
   return a;
  });
  return {data,next:page.length>100?page[99][0]:null,settings:c,items:catalog(c)};
 }
 const note=clean(b.note,400);
 if(op==='config'){
  c.payment=clean(b.payment,400);c.news=clean(b.news,300);c.help=clean(b.help,120);
  await s.put('settings',c);
 }else if(op==='price'){
  if(!catalog(c).some(x=>x.id===b.item)||!Number.isInteger(b.price)||b.price<1||b.price>100000)return fail('سعر غير صالح');
  (c.prices??={})[b.item]=b.price;(c.hidden??={})[b.item]=!!b.hidden;
  await s.put('settings',c);
 }else if(op==='event'){
  if(!note||![1,3,7,14,30].includes(b.days)||!Number.isInteger(b.goal)||b.goal<1||b.goal>100)return fail('راجع اسم البطولة وعدد الانتصارات');
  c.event={id:crypto.randomUUID(),title:note,start:t,end:t+b.days*dayMs,goal:b.goal};
  await s.put('settings',c);
 }else if(['resolve','approve','reject','refund'].includes(op)){
  const k=(op==='resolve'?'ticket:':'order:')+b.at+':'+b.ref;
  const r=await s.get(k);
  if(!r||r.status!==(op==='refund'?'paid':'pending'))return fail('الطلب غير متاح أو تمّت معالجته');
  if(!note)return fail('اكتب رد أو سبب');
  if(op==='approve'||op==='refund'){
   const a=await account(s,r.id,t);
   if(!a)return fail('الحساب غير موجود');
   if(op==='approve'){
    const reference=clean(b.reference,100).toUpperCase().replace(/\s/g,'');
    if(!/^[A-Z0-9._-]{4,100}$/.test(reference)||b.price!==r.price)return fail('راجع المبلغ ورقم العملية المؤكد');
    if(await s.get('receipt:'+reference))return fail('رقم العملية مستخدم مسبقاً');
    await s.put('receipt:'+reference,r.ref);r.reference=reference;
    a.paid=(a.paid||0)+r.price;
    await log(s,a,'diamonds',r.amount,'تأكيد شحن '+r.ref,t);
   }else{
    if(a.diamonds<r.amount)return fail('الماس مستخدم. راجع الحساب قبل التسوية اليدوية.');
    a.paid-=r.price;
    await log(s,a,'diamonds',-r.amount,'عكس شحن '+r.ref,t);
   }
   await s.put('acc:'+r.id,a);
  }
  r.status={resolve:'closed',approve:'paid',reject:'rejected',refund:'refunded'}[op];r.reply=note;r.updated=t;
  await s.put(k,r);await s.put('mine:'+r.id+':'+r.at+':'+r.ref,r);
 }else if(op==='ban'||op==='adjust'){
  const a=await account(s,b.id,t);
  if(!a||!note)return fail('اذكر السبب وتأكد من الحساب');
  if(op==='ban')a.banned=!!b.banned;
  else{
   if(!['gold','diamonds'].includes(b.currency)||!Number.isInteger(b.delta)||!b.delta||Math.abs(b.delta)>100000||a[b.currency]+b.delta<0)return fail('قيمة غير صالحة');
   await log(s,a,b.currency,b.delta,'الإدارة • '+note,t);
  }
  await s.put('acc:'+a.id,a);
 }else return fail('غير معروف');
 await s.put('audit:'+t+':'+crypto.randomUUID(),{...b,at:t,sourceAt:b.at??null});
 return {ok:true};
}
