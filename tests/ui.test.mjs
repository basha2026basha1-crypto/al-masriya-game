import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('remaining ground cards stay visible during slap contest',()=>{
 assert(app.includes("$('groundCards').hidden=false"));
 assert(!app.includes("$('groundCards').hidden=!!g.pending"));
});
