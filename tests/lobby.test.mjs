import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

// Replace only the Cloudflare DurableObject base class for a small Node integration test.
const source=new URL('../src/index.js',import.meta.url);
const testable=new URL('../src/__testable.mjs',import.meta.url);
const original=await fs.readFile(source,'utf8');
await fs.writeFile(testable,original.replace("import { DurableObject } from 'cloudflare:workers';","const DurableObject = globalThis.__TestDurableObject;"));
globalThis.__TestDurableObject=class {constructor(ctx,env){this.ctx=ctx;this.env=env;}};
const {GameRoom}=await import(testable.href);
await fs.unlink(testable);

const req=(route,data)=>new Request('https://internal'+route,{method:'POST',body:JSON.stringify(data)});
function makeRoom(){
 const store=new Map(), sockets=[];
 const ctx={storage:{get:async key=>store.get(key),put:async (key,v)=>store.set(key,structuredClone(v)),setAlarm:async()=>{},deleteAlarm:async()=>{}},getWebSockets:()=>sockets};
 return new GameRoom(ctx,{});
}
test('server creates 4-seat room, chooses partner, starts game, late player replaces bot keeping same hand',async()=>{
 const instance=makeRoom();
 const created=await instance.fetch(req('/create?code=ABCDEFGH',{name:'محمد',size:4}));
 assert.equal(created.status,200);const host=await created.json();
 const joined=await instance.fetch(req('/join',{name:'علي'}));assert.equal(joined.status,200);const p2=await joined.json();
 const fakeWS=(id)=>({deserializeAttachment:()=>({id}),send:()=>{}});
 await instance.webSocketMessage(fakeWS(host.playerId),JSON.stringify({type:'choose_partner',partnerId:p2.playerId}));
 await instance.webSocketMessage(fakeWS(host.playerId),JSON.stringify({type:'start'}));
 let room=await instance.load();assert.equal(room.phase,'playing');assert.equal(room.seats.length,4);
 assert.equal(room.seats[0].id,host.playerId);assert.equal(room.seats[2].id,p2.playerId);
 assert(room.seats[1].bot&&room.seats[3].bot);assert.equal(room.game.hands.length,4);
 const oldHand=room.game.hands[1].map(c=>c.id);
 const late=await instance.fetch(req('/join',{name:'حسين'}));assert.equal(late.status,200);
 const latePlayer=await late.json();room=await instance.load();assert.equal(room.seats[1].id,latePlayer.playerId);
 assert.equal(room.seats.filter(s=>s.bot).length,1);
 assert.deepEqual(room.game.hands[1].map(c=>c.id),oldHand);
});

test('30 second turn is applied without changing the engine',async()=>{
 const room=makeRoom(),host=await (await room.fetch(req('/create?code=ABCDEFGH',{name:'a',size:2}))).json();
 const ws={deserializeAttachment:()=>({id:host.playerId}),send:()=>{}};
 await room.webSocketMessage(ws,JSON.stringify({type:'set_turn',seconds:30}));
 await room.webSocketMessage(ws,JSON.stringify({type:'start'}));
 const {game}=await room.load();
 assert.equal(game.turnSeconds,30);assert(game.clock.deadline-Date.now()>28000);
});

test('four humans keep all seats even if the host did not select a partner',()=>{
 const members=[1,2,3,4].map(id=>({id,name:String(id)}));
 const seats=makeRoom().arrangeSeats({members,size:4,hostId:1});
 assert.deepEqual(seats.map(s=>s.id).sort(),[1,2,3,4]);
});
test('spectator requires friendship, sees no hidden cards and must wait 30s',async()=>{
 const instance=makeRoom(),r={members:[{acc:'42'}],game:null,views:[{at:Date.now(),table:[]}]};
 await instance.save(r);
 const viewer={id:'5',friends:['42'],blocks:[]};
 assert((await instance.watch(viewer)).waiting);
 r.views[0].at-=31000;
 assert.equal((await instance.watch(viewer)).hand,undefined);
 assert((await instance.watch({...viewer,friends:[]})).error);
});
