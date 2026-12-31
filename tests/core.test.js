const {test} = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/pkjs/core');
const example = require('../fixtures/example.json');
const date = new Date(2026, 11, 31, 12);
test('actual PrayerMate hierarchy normalizes and filters archived records', () => {
  const raw = structuredClone(example);
  raw.Categories[0].subjects[0].cards.push({text:'Archived',archived:true});
  raw.Categories.push({name:'Hidden',visible:false,subjects:[{name:'Secret',cards:[{text:'Hidden'}]}]});
  const library = C.normalize(raw);
  assert.equal(library.count, 3); assert.equal(library.groups.length, 2);
});
test('invalid or empty data fails rather than replacing the library', () => {
  for (const raw of [null, {}, {Categories:[]}, {Categories:[{subjects:[{cards:[{text:'',archived:true}]}]}]}]) assert.throws(() => C.normalize(raw));
});
test('rotation is stable within a day, rotates subjects, and respects zero quotas', () => {
  const lib = C.normalize(example);
  assert.deepEqual(C.daily(lib,{},date), C.daily(lib,{},new Date(2026,11,31,23)));
  assert.notEqual(C.daily(lib,{},date)[0].id, C.daily(lib,{},new Date(2027,0,1))[0].id);
  assert.equal(C.daily(lib,{quotas:{0:0,1:0}},date).length,0);
  assert.equal(C.daily(lib,{mode:'all'},date).length,3);
});
test('manual selection applies only to its local calendar day', () => {
  const lib=C.normalize(example), opts={manualDate:C.dateKey(date),selected:['0:1:0']};
  assert.equal(C.daily(lib,opts,date).length,1);
  assert.equal(C.daily(lib,opts,date)[0].title,'A friend in need');
  assert.equal(C.daily(lib,opts,new Date(2027,0,1)).length,2);
});
test('UTF-8 pagination preserves all text and bounds message byte size', () => {
  const text=('Pray 🙏 café 世界\n').repeat(700), pages=C.pages(text);
  assert.equal(pages.join(''),text);
  assert.ok(pages.every(p=>C.bytes(p)<=900));
});
test('retrying a next command cannot skip a card; previous works from completion', () => {
  const s=C.makeSession(C.normalize(example),{mode:'all'},date,123);
  const original=C.token(s);
  C.move(s,1,original); C.move(s,1,original); assert.equal(s.index,1);
  C.move(s,1,C.token(s)); C.move(s,1,C.token(s)); assert.equal(s.index,3);
  C.move(s,2,C.token(s)); assert.equal(s.index,2);
});
test('long cards advance page before prayer, and go backwards through pages', () => {
  const lib=C.normalize({Categories:[{subjects:[{name:'Long',cards:[{text:'x'.repeat(2200)}]}]}]});
  const s=C.makeSession(lib,{},date,1);
  C.move(s,1,C.token(s)); assert.equal(s.index,0); assert.equal(s.page,1);
  C.move(s,1,C.token(s)); C.move(s,1,C.token(s)); assert.equal(s.index,1);
  C.move(s,2,C.token(s)); assert.equal(s.index,0); assert.equal(s.page,2);
});
