import test from 'node:test';
import assert from 'node:assert/strict';
import {startMatch,startDeal,chooseBotMove,applyMove,settleSlap} from '../src/engine.js';
function verify(g){
 const cards=[...g.stock,...g.table,...g.hands.flat(),...g.piles.flat(),...(g.pending?.cards||[])];
 assert.equal(cards.length,106,'Every dealt card accounted for');
 assert.equal(new Set(cards.map(c=>c.id)).size,106,'Every physical card is unique');
}
test('60 simulated full deals (2, 3, and 4 players) preserve all 106 cards and finish',()=>{
 for(const size of [2,3,4])for(let n=0;n<20;n++){
  let now=1000;
  const g=startMatch(size,{now});let step=0;
  while(g.phase==='playing'&&step++<1800){
   verify(g);
   if(g.pending){
    for(let seat=0;seat<size;seat++){
     const m=chooseBotMove(g,seat);
     if(m){const result=applyMove(g,seat,m,now+=300);assert(result.ok,result.error);verify(g);}
    }
    settleSlap(g,now+=10100);
   }else{
    const seat=g.current;
    const m=chooseBotMove(g,seat);
    assert(m,`No legal move on turn (size=${size}, step=${step}, seat=${seat}, stock=${g.stock.length}, hand=${g.hands[seat].length})`);
    const result=applyMove(g,seat,m,now+=300);
    assert(result.ok,result.error);
   }
  }
  assert(step<1800,`Simulation got stuck with size=${size}`);
  verify(g);
  assert.notEqual(g.phase,'playing');
 }
});
