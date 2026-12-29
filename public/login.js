export async function login(provider,mode,auth,config){
 const [{initializeApp,getApps},sdk]=await Promise.all([
  import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
  import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')
 ]);
 const session=sdk.getAuth(getApps()[0]||initializeApp(config));
 await sdk.setPersistence(session,sdk.inMemoryPersistence);
 try{
  if(provider==='email'){
   const form=document.createElement('dialog');
   form.innerHTML='<form method="dialog"><label>البريد<input type="email" autocomplete="email" required></label><label>كلمة مرور الحساب<input type="password" minlength="8" required></label><button value="login">دخول</button><button value="register">إنشاء وإرسال رابط التوثيق</button><button value="reset" formnovalidate>نسيت كلمة المرور</button><button value="cancel" formnovalidate>إلغاء</button></form>';
   document.body.append(form);form.showModal();await new Promise(r=>form.onclose=r);
   const [email,pw]=Array.from(form.querySelectorAll('input'),e=>e.value);form.remove();
   if(form.returnValue==='reset'){await sdk.sendPasswordResetEmail(session,email);return {note:'راجع بريدك لتغيير كلمة السر'}}
   if(form.returnValue==='register'){
    const u=await sdk.createUserWithEmailAndPassword(session,email,pw);
    await sdk.sendEmailVerification(u.user);return {note:'فعّل البريد من الرسالة وبعدها ارجع واربط حسابك'}
   }
   if(form.returnValue!=='login')return;
   await sdk.signInWithEmailAndPassword(session,email,pw);
  }else await sdk.signInWithPopup(session,provider==='google'?new sdk.GoogleAuthProvider():new sdk.OAuthProvider('apple.com'));
  const token=await session.currentUser.getIdToken(true);
  const r=await fetch('/api/login',{method:'POST',body:JSON.stringify({...auth,mode,token})});
  const data=await r.json();if(data.error)throw Error(data.error);return data;
 }finally{await sdk.signOut(session)}
}
