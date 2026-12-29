import test from 'node:test';
import assert from 'node:assert/strict';
import {hub,settle,verify,dayMs} from '../src/accounts.js';
import {admin} from '../src/admin.js';
const t=1800000000000;
function setup(){
 const m=new Map(),s={get:async k=>structuredClone(m.get(k)),put:async(k,v)=>m.set(k,structuredClone(v)),list:async({prefix})=>new Map([...m].filter(([k])=>k.startsWith(prefix)))};
 return {s,call:(path,data,dt=0)=>hub(s,path,data,t+dt),manage:(op,data={})=>admin(s,{op,...data},t)}
}
test('server controls gifts, ownership, balances, account secrets and legacy migration',async()=>{
 const {s,call,manage}=setup(),a=await call('account',{name:'علي'});
 assert.equal(a.gold,1000);assert.equal(a.diamonds,0);assert.equal(a.coins,undefined);
 assert((await call('gift',{id:a.id,key:'wrong'})).error);
 await call('gift',a);assert((await call('gift',a)).error);
 assert((await call('buy',{...a,item:'frame',price:100,diamonds:1000})).error);
 await call('buy',{...a,item:'blue',price:300});await call('buy',{...a,item:'blue',price:300});
 assert.equal((await call('account',a)).gold,900);
 assert.equal((await call('top',a))[0].key,undefined);
 assert.equal((await manage('read',{page:'players'})).data[0].key,undefined);
 await s.put('acc:'+a.id,{id:a.id,key:a.key,name:a.name,wins:3,coins:99999});
 const next=await call('account',a);assert.equal(next.gold,1000);assert.equal(next.diamonds,0);assert.equal(next.coins,undefined);
});
test('closed by default, manual order, unique receipt and idempotent approval/refund',async()=>{
 const {call,manage}=setup(),a=await call('account',{}),order={...a,amount:100,text:'12345'};
 assert((await call('order',order)).error);
 await manage('config',{payment:'test'});
 const {ref}=await call('order',order);
 assert.equal((await call('account',a)).diamonds,0);
 const data={ref,at:t,price:1500,note:'yes',reference:'ABC1234'};
 assert((await manage('approve',{...data,price:20})).error);
 assert((await manage('approve',data)).ok);
 assert((await manage('approve',data)).error);
 assert.equal((await call('account',a)).diamonds,100);
 assert.equal((await call('mine',a))[0].status,'paid');
 const second=await call('order',order,20000);
 assert((await manage('approve',{...data,ref:second.ref,at:t+20000})).error);
 assert((await manage('refund',data)).ok);assert((await manage('refund',data)).error);
 assert.equal((await call('account',a)).diamonds,0);
 assert.equal((await manage('read',{page:'players'})).data[0].paid,0);
});
test('support replies, ban and friends',async()=>{
 const {call,manage,s}=setup(),a=await call('account',{}),b=await call('account',{});
 const {ref}=await call('report',{...a,target:b.id,text:'test'});
 await manage('resolve',{ref,at:t,note:'done'});
 assert.equal((await call('mine',a))[0].reply,'done');assert.equal((await call('mine',b)).length,0);
 await call('friend',{...a,target:b.id});await call('accept',{...b,target:a.id});
 assert.equal((await call('social',a)).friends[0].id,b.id);
 await call('block',{...b,target:a.id});assert((await call('friend',{...a,target:b.id})).error);
 await manage('ban',{id:b.id,banned:true,note:'test'});assert.equal(await verify(s,b.id,b.key),null);
});
test('team awards once, daily resets and season progress',async()=>{
 const {call,manage,s}=setup(),players=[];
 await manage('event',{note:'cup',days:3,goal:1});
 for(let i=0;i<4;i++){const {id,key}=await call('account',{});players.push({id,key,won:i%2===0,slaps:12,active:true})}
 const game={players,ref:'first',size:4,code:'ABCDEFGH'};
 await settle(s,game,t);await settle(s,game,t);
 for(const p of players){
  const a=await call('account',p);assert.equal(a.games,1);assert.equal(a.wins,+p.won);
  assert.equal(a.gold,p.won?1100:1025);assert.equal(a.owned.includes('crown'),p.won);
  assert((await call('task',{...p,task:'slaps'})).ok);assert((await call('task',{...p,task:'slaps'})).error);
  assert.equal((await call('account',p,dayMs)).today.slaps,undefined)
 }
});
import {identity} from '../src/login.js';
test('external identity maps only to its owner and cannot overwrite a link',async()=>{
 const {call,s}=setup(),a=await call('account',{}),b=await call('account',{});
 assert((await identity(s,'one','link',a.id,'wrong')).error);
 assert((await identity(s,'one','link',a.id,a.key)).ok);
 assert((await identity(s,'one','link',b.id,b.key)).error);
 assert.deepEqual(await identity(s,'one','restore'),{id:a.id,key:a.key});
});
