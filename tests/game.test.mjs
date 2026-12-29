import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDeck,pointValue,startMatch,startDeal,applyMove,settleSlap,possibleCaptures,chooseBotMove,settleScoring,privateView} from '../src/engine.js';
const card=(rank,suit='♠',id=`${rank}-${suit}`)=>({id,rank,suit});
const base=(size=2)=>startMatch(size,{now:1000});
const fixed=()=>{const g=base();g.stock=[card('3','♥','stock-3')];g.hands=[[card('7','♠','own7'),card('4','♣','own4')],[card('A','♣','oppA'),card('5','♣','opp5')]];g.piles=[[],[]];g.table=[card('7','♥','table7'),card('7','♦','table7other')];g.current=0;g.pending=null;g.phase='playing';g.starter=0;return g;};
test('deck is 106 with exactly two jokers and 2 copies of every normal card',()=>{
 const cards=makeDeck();assert.equal(cards.length,106);assert.equal(cards.filter(x=>x.rank==='JOKER').length,2);assert.equal(new Set(cards.map(x=>x.id)).size,106);
 assert.equal(pointValue(card('10')),10);assert.equal(pointValue(card('J')),10);assert.equal(pointValue(card('K')),10);assert.equal(pointValue(card('9')),0);assert.equal(pointValue(card('JOKER','')),50);
});
test('starter has five, others have four, with 4 valid ground cards',()=>{
 for(const size of [2,3,4]){const g=base(size);assert.equal(g.hands[g.starter].length,5);g.hands.forEach((x,i)=>{if(i!==g.starter)assert.equal(x.length,4);});
 assert.equal(g.table.length,4);assert(!g.table.some(x=>x.rank==='JOKER'));assert(!g.table.some(c=>g.table.filter(x=>x.rank===c.rank).length>=3));
 assert.equal(g.stock.length,106-4-5-(size-1)*4);}
});
test('table capture chooses exactly one matching card; last slap gets the pile',()=>{
 const g=fixed();assert.equal(applyMove(g,0,{type:'capture',cardId:'own7',source:'table',targetId:'table7'},1000).ok,true);
 assert.equal(g.table.length,1);assert.equal(g.table[0].id,'table7other');assert.equal(g.pending.cards.length,2);
 assert.equal(g.pending.deadline,11000);
 assert.equal(settleSlap(g,12000),true);assert.equal(g.piles[0].length,2);assert.equal(g.piles[0].at(-1).id,'own7');
 assert.equal(g.current,0);assert.equal(g.hands[0].length,2);
});
test('pile takes consecutive same-rank cards and exposes next card',()=>{
 const g=fixed();g.piles[1]=[card('K','♣','bottom'),card('7','♣','p7a'),card('7','♥','p7b'),card('7','♠','p7c')];
 const action={type:'capture',source:'pile',targetSeat:1,cardId:'own7'};
 assert.equal(applyMove(g,0,action,1000).ok,true);assert.equal(g.piles[1].length,1);assert.equal(g.piles[1][0].id,'bottom');
 assert.equal(g.pending.cards.length,4);settleSlap(g,12000);assert.equal(g.piles[0].length,4);
});
test('joker can be counter-slapped with matching rank and second joker',()=>{
 const g=fixed();g.hands[0]=[card('JOKER','','joker1'),card('5','♦','filler')];g.hands[1]=[card('7','♣','seven'),card('JOKER','','joker2'),card('5','♣','filler2')];
 g.piles[1]=Array.from({length:7},(_,i)=>card('A','♠',`a${i}`));
 // Joker takes A run; another player uses an A to steal it, then joker #2 counter-slaps.
 g.hands[1].unshift(card('A','♥','counterAce'));
 assert.equal(applyMove(g,0,{type:'capture',cardId:'joker1',source:'pile',targetSeat:1},1000).ok,true);
 assert.equal(applyMove(g,1,{type:'slap',cardId:'counterAce'},1500).ok,true);
 // Third slap modeled with separate seat (four-player mode).
 const h=base(4);h.stock=[card('6','♣','dummy')];h.hands=[[card('JOKER','','j1'),card('4','♣','a')],[card('A','♥','ace'),card('5','♣','b')],[card('JOKER','','j2'),card('6','♣','c')],[card('2','♣','d'),card('3','♣','e')]];
 h.piles=[[],Array.from({length:7},(_,i)=>card('A','♣',`ace${i}`)),[],[]];h.table=[card('4','♦','t')];h.current=0;
 assert.equal(applyMove(h,0,{type:'capture',cardId:'j1',source:'pile',targetSeat:1},1000).ok,true);
 assert.equal(applyMove(h,1,{type:'slap',cardId:'ace'},2000).ok,true);
 assert.equal(applyMove(h,2,{type:'slap',cardId:'j2'},3000).ok,true);
 assert.equal(h.pending.cards.length,10);assert.equal(h.pending.lastSeat,2);settleSlap(h,14000);
 assert.equal(h.piles[2].length,10);assert.equal(h.current,2);
});
test('last card is untouchable after draw runs out even if it matches',()=>{
 const g=fixed();g.stock=[];g.hands[0]=[card('7','♠','final7')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'final7',source:'table',targetId:'table7'},1000).ok,false);
 assert.equal(applyMove(g,0,{type:'discard',cardId:'final7'},1000).ok,false);
 g.pending={rank:'7',cards:[card('7','♥','p')],lastSeat:1,touched:[1],deadline:11000};
 assert.equal(applyMove(g,0,{type:'slap',cardId:'final7'},2000).ok,false);
});
test('three-way leader tie awards both leaders, three-way total tie replays',()=>{
 const g=base(3);g.hands=[[card('10','♠','a')],[card('10','♥','b')],[card('2','♥','c')]];
 g.piles=[[card('J','♠','d')],[card('K','♠','e')],[]];g.table=[];g.stock=[];g.current=0;
 g.lastVisit=[3,8,4];settleScoring(g);assert.deepEqual(g.scores,[20,20,0]);assert.equal(g.starter,1);assert.equal(g.phase,'between');
 const h=base(3);h.hands=[[card('10','♠','a')],[card('10','♥','b')],[card('10','♣','c')]];h.piles=[[],[],[]];h.lastTurn=2;settleScoring(h);
 assert.deepEqual(h.scores,[0,0,0]);assert.equal(h.starter,2);assert.equal(h.lastResult.replay,true);
});
test('four player groups score only winner and choose stronger individual starter',()=>{
 const g=base(4);g.hands=[[card('10','♠','a')],[card('2','♥','b')],[card('J','♣','c')],[card('K','♣','d')]];
 g.piles=[[card('J','♥','e')],[],[card('10','♦','f')],[]];g.lastVisit=[5,3,2,7];
 settleScoring(g);assert.deepEqual(g.scores,[40,0]);assert.equal(g.starter,0);
});
test('public view hides every other players hand and stock identities',()=>{
 const g=base(4),view=privateView(g,0);assert.deepEqual(view.hand,g.hands[0]);assert.deepEqual(view.handCounts,g.hands.map(h=>h.length));
 assert(!('hands' in view));assert(!('stock' in view));assert(!('cards' in view.piles[1]));
});
test('bot returns a legal move when it is its turn',()=>{const g=fixed();const m=chooseBotMove(g,0);assert(m);assert.equal(applyMove(g,0,m,1000).ok,true);});


test('Joker capture of Jack leaves the Jack visible on top, and opponent can slap it',()=>{
 const g=fixed();g.hands[0]=[card('JOKER','','jok-1'),card('3','♠','stay0')];
 g.hands[1]=[card('J','♣','next-jack'),card('4','♦','stay1')];
 g.table=[card('J','♥','jack-on-ground')];
 const capture=applyMove(g,0,{type:'capture',cardId:'jok-1',source:'table',targetId:'jack-on-ground'},1000);
 assert.equal(capture.ok,true);assert.equal(settleSlap(g,12000),true);
 assert.equal(g.piles[0].at(-1).rank,'J');
 assert.equal(g.piles[0].at(-2).rank,'JOKER');
 assert.equal(privateView(g,1).piles[0].top.rank,'J');
 // Opponent's next turn can capture that pile using another Jack.
 g.current=1;
 assert(possibleCaptures(g,1).some(m=>m.cardId==='next-jack'&&m.source==='pile'&&m.targetSeat===0));
});

test('Joker on three matching cards places all matches above Joker',()=>{
 const g=fixed();g.hands[0]=[card('JOKER','','joker'),card('A','♠','filler')];
 g.table=[card('2','♦','table-only')];
 g.piles[1]=[card('K','♥','base'),card('J','♠','j1'),card('J','♥','j2'),card('J','♣','j3')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'joker',source:'pile',targetSeat:1},1000).ok,true);
 settleSlap(g,12000);
 assert.deepEqual(g.piles[0].map(c=>c.rank),['JOKER','J','J','J']);
 assert.equal(privateView(g,1).piles[0].run,3);
 assert.equal(g.piles[1].at(-1).rank,'K');
});

test('counter-slap chain ending with second Joker still exposes captured rank',()=>{
 const g=startMatch(4,{now:1000});
 g.stock=[card('2','♠','draw')];g.current=0;g.pending=null;g.phase='playing';
 g.hands=[[card('JOKER','','joker1'),card('3','♠','f0')],
          [card('A','♣','counterAce'),card('4','♥','f1')],
          [card('JOKER','','joker2'),card('5','♥','f2')],
          [card('8','♣','f3'),card('9','♣','f4')]];
 g.piles=[[],Array.from({length:7},(_,i)=>card('A','♠',`ace${i}`)),[],[]];
 g.table=[card('10','♠','t')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'joker1',source:'pile',targetSeat:1},1000).ok,true);
 assert.equal(applyMove(g,1,{type:'slap',cardId:'counterAce'},1100).ok,true);
 assert.equal(applyMove(g,2,{type:'slap',cardId:'joker2'},1200).ok,true);
 settleSlap(g,13000);
 assert.equal(g.piles[2].length,10);
 assert.deepEqual(g.piles[2].map(c=>c.rank),['JOKER','JOKER',...Array(8).fill('A')]);
 assert.equal(privateView(g,0).piles[2].run,8);
});

test('empty hand after discard immediately draws four cards, not one',()=>{
 const g=fixed();
 g.stock=Array.from({length:10},(_,i)=>card('3','♦',`stock-${i}`));
 g.hands[0]=[card('9','♥','only')];
 assert.equal(applyMove(g,0,{type:'discard',cardId:'only'},1000).ok,true);
 assert.equal(g.hands[0].length,4);
 // Other player draws one at their ordinary turn, independently of the refill.
 assert.equal(g.hands[1].length,3);
 assert.equal(g.stock.length,5);
});

test('empty hand on successful capture draws FOUR total, never five',()=>{
 const g=fixed();
 g.stock=Array.from({length:10},(_,i)=>card('3','♦',`stock-${i}`));
 g.hands[0]=[card('7','♠','last')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'last',source:'table',targetId:'table7'},1000).ok,true);
 assert.equal(g.hands[0].length,0);
 assert.equal(g.stock.length,10);
 settleSlap(g,12000);
 assert.equal(g.hands[0].length,4);
 assert.equal(g.stock.length,6);
});

test('player with remaining cards after successful capture still draws just one',()=>{
 const g=fixed();g.stock=Array.from({length:10},(_,i)=>card('3','♦',`stock-${i}`));
 assert.equal(applyMove(g,0,{type:'capture',cardId:'own7',source:'table',targetId:'table7'},1000).ok,true);
 assert.equal(g.hands[0].length,1);
 settleSlap(g,12000);
 assert.equal(g.hands[0].length,2);
 assert.equal(g.stock.length,9);
});

test('four-card refill also applies to last-card counter-slap, without extra draw',()=>{
 const g=fixed();g.stock=Array.from({length:9},(_,i)=>card('5','♦',`stock-${i}`));
 g.hands[0]=[card('7','♠','own7'),card('4','♠','own4')];
 g.hands[1]=[card('7','♣','onlyOpp')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'own7',source:'table',targetId:'table7'},1000).ok,true);
 assert.equal(applyMove(g,1,{type:'slap',cardId:'onlyOpp'},1100).ok,true);
 assert.equal(g.hands[1].length,0);
 settleSlap(g,12000);
 assert.equal(g.current,1);
 assert.equal(g.hands[1].length,4);
 assert.equal(g.stock.length,5);
});

test('if stock has fewer than four cards, refill takes only the remainder',()=>{
 const g=fixed();g.stock=[card('A','♠','s1'),card('6','♥','s2')];
 g.hands[0]=[card('9','♥','only')];
 assert.equal(applyMove(g,0,{type:'discard',cardId:'only'},1000).ok,true);
 assert.equal(g.hands[0].length,2);
 assert.equal(g.stock.length,0);
});

test('stock exhausted protects final card, and cannot refill it',()=>{
 const g=fixed();g.stock=[];g.hands[0]=[card('7','♠','last')];
 assert.equal(applyMove(g,0,{type:'discard',cardId:'last'},1000).ok,false);
 assert.equal(g.hands[0].length,1);
});

test('player can counter-slap again with a second Jack after another player intervenes',()=>{
 const g=fixed();
 g.hands[0]=[card('J','♠','jack-one'),card('J','♥','jack-two'),card('9','♠','keep')];
 g.hands[1]=[card('J','♦','jack-opponent'),card('4','♦','keep-opponent')];
 g.table=[card('J','♣','jack-table')];g.stock=[card('3','♥','stock3')];g.current=0;
 assert.equal(applyMove(g,0,{type:'capture',cardId:'jack-one',source:'table',targetId:'jack-table'},1000).ok,true);
 assert.equal(g.pending.lastSeat,0);
 assert.equal(applyMove(g,1,{type:'slap',cardId:'jack-opponent'},2000).ok,true);
 assert.equal(g.pending.lastSeat,1);
 assert.equal(applyMove(g,0,{type:'slap',cardId:'jack-two'},3000).ok,true);
 assert.equal(g.pending.lastSeat,0);
 assert.equal(g.pending.deadline,13000);
 assert.equal(g.pending.cards.length,4);
 assert.equal(applyMove(g,0,{type:'slap',cardId:'keep'},3100).ok,false);
 settleSlap(g,14000);
 assert.equal(g.piles[0].length,4);
 assert.equal(g.piles[0].at(-1).rank,'J');
});

test("cannot slap twice in a row without another player intervening",()=>{
 const g=fixed();g.hands[0]=[card('J','♠','jack1'),card('J','♥','jack2'),card('4','♦','keep')];
 g.table=[card('J','♣','jtable')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'jack1',source:'table',targetId:'jtable'},1000).ok,true);
 assert.equal(applyMove(g,0,{type:'slap',cardId:'jack2'},2000).ok,false);
});

test('joker stays with its jacks when the pile is taken again',()=>{
 const g=fixed();g.hands[0]=[card('J','♦','jd'),card('A','♠','filler')];
 g.table=[card('2','♦','t2')];
 g.piles[1]=[card('K','♥','base'),card('JOKER','','jk'),card('J','♠','j1'),card('J','♥','j2')];
 assert.equal(applyMove(g,0,{type:'capture',cardId:'jd',source:'pile',targetSeat:1},1000).ok,true);
 settleSlap(g,40000);
 assert(g.piles[0].some(c=>c.id==='jk'));
 assert.deepEqual(g.piles[1].map(c=>c.id),['base']);
});
