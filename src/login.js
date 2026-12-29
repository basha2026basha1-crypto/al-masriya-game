// Optional Firebase Authentication. Trust the UID only after verification by
// Identity Toolkit for the project configured by the owner.
export async function firebaseLogin(body,config,hub){
 if(!config?.apiKey||!body.token)return {error:'تسجيل الدخول الخارجي غير مفعّل'};
 const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(config.apiKey),{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({idToken:body.token})
 });
 const u=(await r.json()).users?.[0];
 if(!r.ok||!u?.localId||u.disabled||!u.emailVerified)return {error:'تأكد من توثيق البريد أو حساب تسجيل الدخول'};
 return hub.identity(u.localId,body.mode,body.id,body.key);
}
export async function identity(s,uid,mode,id,key){
 const link='login:'+uid,existing=await s.get(link);
 if(mode==='restore'){
  const a=existing&&await s.get('acc:'+existing);
  if(!a||a.banned)return {error:'ماكو حساب مرتبط ومتاح'};
  return {id:a.id,key:a.key};
 }
 const a=await s.get('acc:'+id);
 if(mode!=='link'||!a||!a.key||a.key!==key||a.banned)return {error:'حساب غير متاح'};
 if(existing&&existing!==id||a.linked&&a.linked!==uid)return {error:'هذا الحساب مرتبط مسبقاً'};
 a.linked=uid;
 await s.put(link,id);await s.put('acc:'+id,a);
 return {ok:true};
}
