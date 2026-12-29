const $=k=>document.getElementById(k),v=$('view');
let secret='',page='players',cache={},settings,items,filter='',query='',busy=false;
const names={players:'اللاعبون',orders:'طلبات الشحن',tickets:'الشكاوى',ledger:'حركة الرصيد',games:'المباريات',analytics:'الإحصائيات',settings:'إعدادات وبطولة',shop:'المتجر',audit:'سجل الإدارة'};
const status={pending:'قيد المراجعة',paid:'مدفوع',refunded:'معكوس',rejected:'مرفوض',closed:'مغلق'};
const time=t=>t?new Date(t).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}):'—';
const msg=t=>$('message').textContent=t;
function make(p,type,t,cls){const e=document.createElement(type);e.textContent=t||'';if(cls)e.className=cls;p.append(e);return e}
function btn(p,t,f,c){const e=make(p,'button',t,c);e.onclick=()=>run(f);return e}
function row(p,t){const r=make(p,'div','','row');make(r,'span',t);return r}
function input(p,label,value='',type='text'){const e=make(p,'input');e.type=type;e.value=value;e.placeholder=label;e.ariaLabel=label;return e}
async function run(f){if(busy)return;busy=true;msg('');try{await f()}catch(e){msg(e.message)}finally{busy=false}}
async function api(b){
 const r=await fetch('/api/admin',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(b)});
 const d=await r.json();if(!r.ok||d.error)throw Error(d.error||'فشل الطلب');return d;
}
async function read(k){
 let cursor=null,data=[];
 do{const d=await api({op:'read',page:k,cursor});data.push(...d.data);cursor=d.next;settings=d.settings;items=d.items}while(cursor);
 cache[k]=data;
}
async function reload(){
 await read('players');await read('orders');await read('tickets');await read('games');
 if(['ledger','audit'].includes(page))await read(page);
 $('login').hidden=true;$('exit').hidden=false;
 const stats=$('stats');stats.replaceChildren();
 const metric=(n,t)=>make(make(stats,'div',t,'metric'),'strong',n.toLocaleString('en-US'));
 const ps=cache.players,os=cache.orders;
 metric(ps.length,'حساب');metric(ps.filter(p=>p.seen>Date.now()-95000).length,'نشط مؤخراً');
 metric(ps.filter(p=>p.paid>0).length,'مشترٍ');metric(os.filter(r=>r.status==='paid').reduce((n,r)=>n+r.price,0),'مبيعات د.ع');
 metric(os.filter(r=>r.status==='pending').length,'طلب معلّق');metric(cache.tickets.filter(r=>r.status==='pending').length,'شكوى جديدة');
 metric(cache.games.length,'مباراة منتهية');
 const nav=$('nav');nav.replaceChildren();
 for(const [k,n] of Object.entries(names))btn(nav,n,async()=>{page=k;filter=query='';await reload()},k===page?'selected':'');
 btn(nav,'↻ تحديث',reload);draw();
}
async function change(data){await api(data);await reload();msg('تم حفظ التغيير')}
function draw(){
 v.replaceChildren();make(v,'h2',names[page]);
 if(page==='analytics'){
  const date=t=>new Date(t+10800000).toISOString().slice(0,10),today=date(Date.now()),ps=cache.players;
  const metric=(label,n)=>row(v,label+' • '+n);
  metric('حسابات جديدة اليوم',ps.filter(p=>p.created&&date(p.created)===today).length);
  metric('لعبوا مباراة كاملة',ps.filter(p=>p.games>0).length);
  metric('نشطون آخر ٧ أيام',ps.filter(p=>p.seen>Date.now()-604800000).length);
  metric('نسبة المشترين من كل الحسابات',(100*ps.filter(p=>p.paid>0).length/(ps.length||1)).toFixed(1)+'٪');
  for(const days of [1,7]){
   const cohort=ps.filter(p=>p.created&&date(p.created+days*86400000)===today);
   metric('رجعوا اليوم من المسجلين قبل '+days+' يوم',cohort.filter(p=>p.days.includes(today)).length+' من '+cohort.length);
  }
  metric('مبيعات مؤكدة اليوم بالدينار',cache.orders.filter(r=>r.status==='paid'&&date(r.updated)===today).reduce((n,r)=>n+r.price,0));
  metric('مباريات انتهت اليوم',cache.games.filter(g=>date(g.at)===today).length);
  make(v,'small','بتوقيت بغداد، الأرقام حسب الحسابات ومنها الضيوف. حدّث الصفحة حتى تظهر البيانات الجديدة.');
  return;
 }
 if(page==='settings')return config();
 if(page==='shop')return shop();
 const box=make(v,'div','','filters'),q=input(box,'بحث بالاسم أو الرقم أو المرجع',query);
 const options=page==='players'?{paid:'اشتروا',free:'ما اشتروا',banned:'محظور'}:page==='orders'?{...status,closed:undefined}:page==='tickets'?{pending:status.pending,closed:status.closed}:{};
 if(Object.keys(options).length)for(const [id,n] of Object.entries({'':'الكل',...options}))if(n)btn(box,n,()=>{filter=id;draw()},filter===id?'selected':'');
 const list=make(v,'section');
 function results(){
  list.replaceChildren();const rows=cache[page].filter(r=>(!query||JSON.stringify(r).toLowerCase().includes(query.toLowerCase()))&&(!filter||(page!=='players'?r.status===filter:filter==='paid'?r.paid>0:filter==='free'?!r.paid:r.banned)));
  make(list,'small',rows.length+' نتيجة');
  let index=0;
  function batch(){
   for(const r of rows.slice(index,index+50)){
    if(page==='players')player(list,r);
    if(['tickets','orders'].includes(page))request(list,r);
    if(page==='games')row(list,time(r.at)+' • '+r.code+' • '+r.players+' لاعبين حقيقيين من '+r.size);
    if(page==='ledger')row(list,time(r.at)+' • '+r.id+' • '+r.reason+' • '+(r.currency==='gold'?'🪙':'💎')+' '+r.delta+' • الباقي '+r.balance);
    if(page==='audit')make(list,'pre',time(r.at)+' '+JSON.stringify(r),'row');
   }
   index+=50;if(index<rows.length){const more=btn(list,'عرض المزيد',()=>{more.remove();batch()})}
  }
  batch();
 }
 q.oninput=()=>{query=q.value;results()};results();
}
function player(l,p){
 const r=row(l,p.name+' • '+p.id+' • '+(p.banned?'محظور • ':'')+(p.paid?'اشترى '+p.paid+' د.ع':'ما اشترى')+' • 🪙 '+p.gold+' • 💎 '+p.diamonds+' • فوز '+p.wins+' من '+p.games+' • آخر ظهور '+time(p.seen));
 btn(r,p.banned?'فك الحظر':'حظر',()=>{const note=prompt('اذكر السبب');if(note)return change({op:'ban',id:p.id,banned:!p.banned,note})});
 for(const currency of ['gold','diamonds'])btn(r,currency==='gold'?'تعديل ذهب':'تعديل ماس',()=>{
  const delta=Number(prompt('كم تضيف؟ استخدم إشارة السالب للخصم. هذا التعديل ما ينحسب بيع.'));if(!delta)return;
  const note=prompt('اذكر سبب تعديل رصيد '+p.name+' بمقدار '+delta);if(note)return change({op:'adjust',id:p.id,currency,delta,note})});
 btn(r,'طلباته',async()=>{page='orders';query=p.id;filter='';await reload()});
}
function request(l,x){
 const r=row(l,[time(x.at),x.name,x.id,status[x.status],x.amount?x.amount+' 💎 مقابل '+x.price+' د.ع':x.target?'ضد '+x.target:'دعم عام',x.room,x.text,x.ref,x.reference,x.reply].filter(Boolean).join(' • '));
 const act=(op,n)=>btn(r,n,()=>{
  const b={op,ref:x.ref,at:x.at};
  if(op==='approve'){
   if(!confirm('تأكد من حساب التاجر أن المبلغ وصل فعلاً وأن التحويل يخص اللاعب '+x.id+'. لا تعتمد على ادعاء اللاعب.'))return;
   b.reference=prompt('رقم العملية الفريد من سجل التاجر');if(!b.reference)return;
   b.price=Number(prompt('المبلغ المستلم بالدينار'));if(!b.price)return;
  }
  if(op==='refund'&&!confirm('هذا يعكس الماس والسجل فقط. هل رددت المال خارج اللعبة وتحققت من الرصيد؟'))return;
  b.note=prompt('اكتب رد يشوفه اللاعب',op==='approve'?'تم التحقق وشحن الماس':'');if(b.note)return change(b)
 });
 if(x.status==='pending'){if(x.amount){act('approve','تأكيد وصول المبلغ');act('reject','رفض')}else act('resolve','رد وإغلاق')}
 if(x.status==='paid')act('refund','تسجيل استرجاع');
}
function config(){
 make(v,'small','تعليمات الشحن تظهر للكل. اتركها فارغة لغلق استقبال الطلبات. لا تكتب أي مفتاح سري هنا.');
 const news=input(v,'إعلان الرئيسية',settings.news),help=input(v,'بريد أو وسيلة الدعم',settings.help),payment=input(v,'تعليمات التحويل اليدوي',settings.payment);
 btn(v,'حفظ الإعدادات',()=>change({op:'config',news:news.value,help:help.value,payment:payment.value}));
 make(v,'h3','بطولة مجانية • '+(settings.event?.title||'لا توجد بطولة'));
 const title=input(v,'اسم البطولة'),days=input(row(v,'المدة 1، 3، 7، 14 أو 30 يوم'),'الأيام',7,'number'),goal=input(row(v,'عدد الانتصارات للفوز بالتاج'),'الهدف',3,'number');
 btn(v,'ابدأ بطولة جديدة',()=>confirm('تبدأ الآن وتستبدل البطولة الحالية؟')&&change({op:'event',note:title.value,days:+days.value,goal:+goal.value}));
}
function shop(){
 for(const x of items){
  const r=row(v,x.title+' '+(x.currency==='gold'?'🪙':'💎')),price=input(r,'السعر',x.price,'number'),hidden=input(make(r,'label','إخفاء'),'','','checkbox');hidden.checked=x.hidden;
  btn(r,'حفظ',()=>change({op:'price',item:x.id,price:+price.value,hidden:hidden.checked}))
 }
}
$('login').onsubmit=e=>{e.preventDefault();secret=$('key').value.trim();$('key').value='';run(reload)};
$('exit').onclick=()=>location.reload();
