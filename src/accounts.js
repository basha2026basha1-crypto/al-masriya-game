// Account and coin logic. `store` is Durable Object storage (get/put/list).
const clean=s=>String(s??'').trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,20);
const pub=a=>a&&{id:a.id,name:a.name,photo:a.photo,coins:a.coins,wins:a.wins,gift:a.gift};
const newId=()=>String(10000000+crypto.getRandomValues(new Uint32Array(1))[0]%90000000);
export async function hub(store,path,b={},now=Date.now()){
 if(path==='profile')return pub(await store.get('acc:'+b.id))||{error:'الحساب غير موجود.'};
 if(path==='top')return [...(await store.list({prefix:'acc:'})).values()].sort((x,y)=>y.wins-x.wins||y.coins-x.coins).slice(0,20).map(pub);
 let a=b.id?await store.get('acc:'+b.id):null;
 if(a&&a.key!==b.key)return {error:'الحساب مو إلك.'};
 if(path==='account'){
  if(!a){if(b.id)return {error:'الحساب غير موجود.'};let id=newId();while(await store.get('acc:'+id))id=newId();a={id,key:crypto.randomUUID(),name:'لاعب',photo:'',coins:1000,wins:0,gift:''};}
  if(clean(b.name))a.name=clean(b.name);
  if(typeof b.photo==='string'&&b.photo.length<40000&&/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(b.photo))a.photo=b.photo;
  await store.put('acc:'+a.id,a);return {...pub(a),key:a.key};
 }
 if(!a)return {error:'سجّل حساب أول.'};
 const day=new Date(now).toISOString().slice(0,10);
 if(path==='gift'){if(a.gift===day)return {error:'استلمت هدية اليوم.'};a.gift=day;a.coins+=500;}
 else if(path==='report'){await store.put(`report:${now}:${a.id}`,{by:a.id,target:String(b.target).slice(0,12),text:String(b.text??'').slice(0,200)});return {ok:true};}
 else if(path==='match'){
  if(![2,3,4].includes(b.size))return {error:'عدد غير صحيح.'};
  if(a.coins<100)return {error:'رصيدك ما يكفي (100).'};
  const open=await store.get('open:'+b.size);
  if(open&&now-open.at<15000&&open.left>0){a.coins-=100;open.left--;await store.put('acc:'+a.id,a);await store.put('open:'+b.size,open);return {code:open.code};}
  return {create:true};
 }else if(path==='open'){
  if(![2,3,4].includes(b.size)||a.coins<100)return {error:'ما يصير.'};
  a.coins-=100;await store.put('open:'+b.size,{code:String(b.code).slice(0,8),left:b.size-1,at:now});
 }else return {error:'طلب غير معروف.'};
 await store.put('acc:'+a.id,a);return pub(a);
}
export async function verify(store,id,key){const a=await store.get('acc:'+id);return !!a&&a.key===key;}
export async function award(store,ids){for(const id of ids){const a=await store.get('acc:'+id);if(a){a.wins++;a.coins+=100;await store.put('acc:'+id,a);}}}
