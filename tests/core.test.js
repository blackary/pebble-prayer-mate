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
test('long subject scrolls across message pages without moving subjects, and SELECT advances', () => {
  const lib=C.normalize({Categories:[{manualSessionLimit:-1,subjects:[
    {name:'Long',cards:[{text:'x'.repeat(2200)}]},
    {name:'Next',cards:[{text:'another'}]}
  ]}]});
  const s=C.makeSession(lib,{mode:'all'},date,1);
  C.move(s,3,C.token(s)); assert.equal(s.index,0); assert.equal(s.page,1);
  C.move(s,3,C.token(s)); assert.equal(s.page,2);
  C.move(s,3,C.token(s)); assert.equal(s.page,2);
  C.move(s,4,C.token(s)); assert.equal(s.index,0); assert.equal(s.page,1);
  C.move(s,1,C.token(s)); assert.equal(s.index,1); assert.equal(s.page,0);
  C.move(s,2,C.token(s)); assert.equal(s.index,0); assert.equal(s.page,0);
});
test('rotate selects subjects, then includes every active card in its original order', () => {
  const lib = C.normalize({Categories:[{manualSessionLimit:2,subjects:
    Array.from({length:4}, (_, si) => ({name:'Subject '+si,cards:
      Array.from({length:3}, (_, ci) => ({text:'Card '+si+':'+ci,archived:ci===2}))}))
  }]});
  const seen = new Set();
  for (let offset = 0; offset < 4; offset++) {
    const date = new Date(2027, 0, 1+offset, 12);
    const cards = C.daily(lib,{},date);
    assert.equal(cards.length,4);
    assert.equal(new Set(cards.map(c=>c.title)).size,2);
    assert.deepEqual(cards,C.daily(lib,{},new Date(2027,0,1+offset,23)));
    for (let start=0; start<cards.length; start+=2) {
      const subject = C.subjectKey(cards[start]);
      assert.deepEqual(cards.slice(start,start+2).map(c=>c.id),[subject+':0',subject+':1']);
    }
    cards.forEach(c=>seen.add(c.id));
  }
  assert.equal(seen.size,8);
});
test('every quota counts distinct subjects rather than cards, including all subjects', () => {
  for (let subjects = 1; subjects <= 8; subjects++) {
    const lib = C.normalize({Categories:[{manualSessionLimit:-1,subjects:
      Array.from({length:subjects}, (_, si) => ({name:'Subject '+si,cards:
        Array.from({length:si%4+1}, (_, ci) => ({text:'Card '+si+':'+ci}))}))
    }]});
    assert.equal(C.daily(lib,{},date).length,lib.count);
    for (let quota=1; quota<=subjects; quota++) {
      const seen=new Set();
      for (let offset=0; offset<subjects*2; offset++) {
        const cards=C.daily(lib,{quotas:{0:quota}},new Date(2027,0,1+offset,12));
        const ids=[...new Set(cards.map(C.subjectKey))];
        assert.equal(ids.length,quota);
        const expected=ids.flatMap(key=>lib.groups[0].subjects[Number(key.split(':')[1])].cards.map((_,ci)=>key+':'+ci));
        assert.deepEqual(cards.map(c=>c.id),expected);
        ids.forEach(id=>seen.add(id));
      }
      assert.equal(seen.size,subjects);
    }
  }
});
test('manual still selects just the individual cards; all mode includes all cards', () => {
  const lib=C.normalize({Categories:[{subjects:[{name:'Children',cards:[{text:'First'},{text:'Second'},{text:'Third'}]}]}]});
  assert.deepEqual(C.daily(lib,{manualDate:C.dateKey(date),selected:['0:0:1']},date).map(c=>c.text),['Second']);
  assert.deepEqual(C.daily(lib,{mode:'all'},date).map(c=>c.text),['First','Second','Third']);
});
test('grouped session stacks selected cards with separators and preserves card order', () => {
  const lib=C.normalize({Categories:[{manualSessionLimit:-1,subjects:[
    {name:'Children',cards:[{text:'First'},{text:'Second'},{text:'Third'}]},
    {name:'Children',cards:[{text:'Other subject'}]}
  ]}]});
  const session=C.makeSession(lib,{mode:'all'},date,1);
  assert.equal(session.subjects.length,2);
  assert.equal(C.subjectPages(session.subjects[0]).join(''),'First\n\n-----\n\nSecond\n\n-----\n\nThird');
  assert.equal(C.subjectPages(session.subjects[1]).join(''),'Other subject');
  const selection=C.makeSession(lib,{manualDate:C.dateKey(date),selected:['0:0:0','0:0:2']},date,1);
  assert.deepEqual(selection.subjects[0].cards.map(c=>c.text),['First','Third']);
});
test('upgrades legacy sessions without marking a partially read subject complete', () => {
  const lib=C.normalize({Categories:[{manualSessionLimit:-1,subjects:[
    {name:'Done',cards:[{text:'Done card'}]},
    {name:'Children',cards:[{text:'First'},{text:'Second'},{text:'Third'}]}
  ]}]});
  const old={version:2,date:C.dateKey(date),revision:1,cards:[C.list(lib)[0],C.list(lib)[2]],index:2,page:0};
  const s=C.upgradeSession(old,lib,{mode:'all'},date);
  assert.equal(s.index,1);
  assert.deepEqual(s.subjects[s.index].cards.map(c=>c.text),['First','Second','Third']);
  assert.equal(C.move(s,1,old.date+'/1/1/0'),false);
  assert.equal(C.move(s,1,C.token(old)),false);
  C.move(s,1,C.token(s)); assert.equal(s.index,2);
});
test('actual export fields: display-order slots, two rotating stacks, permanent cards and archived cards', () => {
  const raw={Categories:[{name:'Later category',ordering:20,subjects:[{name:'Other',ordering:0,cards:[{text:'Other card',ordering:0,stackGroup:'single'}]}]},
    {name:'Family',ordering:10,manualSessionLimit:-1,subjects:[
      {name:'Later subject',ordering:2,cards:[{text:'Later',ordering:0,stackGroup:'unique'}]},
      {name:'Children',ordering:1,cards:[
        {text:'Verse B',ordering:20,stackGroup:'scripture',stackOrder:2},
        {text:'Persistent after',ordering:30,stackGroup:'permanent-after',stackOrder:1},
        {text:'Verse A',ordering:20,stackGroup:'scripture',stackOrder:1},
        {text:'Persistent before',ordering:10,stackGroup:'permanent-before',stackOrder:1},
        {text:'Prayer Y',ordering:40,stackGroup:'second-stack',stackOrder:2},
        {text:'Prayer X',ordering:40,stackGroup:'second-stack',stackOrder:1},
        {text:'Archived verse',ordering:20,stackGroup:'scripture',stackOrder:0,archived:true},
        {text:'No stack id',ordering:50,stackGroup:''}
      ]}
    ]}
  ]};
  const lib=C.normalize(raw,date);
  assert.equal(lib.version,2);assert.equal(lib.stacks,2);
  assert.deepEqual(lib.groups.map(g=>g.name),['Family','Later category']);
  assert.deepEqual(lib.groups[0].subjects.map(s=>s.title),['Children','Later subject']);
  const get=(d,settings={})=>C.daily(lib,settings,d).filter(c=>c.title==='Children').map(c=>c.text);
  assert.deepEqual(get(date),['Persistent before','Verse A','Persistent after','Prayer X','No stack id']);
  assert.deepEqual(get(new Date(2027,0,1)),['Persistent before','Verse B','Persistent after','Prayer Y','No stack id']);
  assert.deepEqual(get(new Date(2027,0,2),{mode:'all'}),get(date));
  assert.deepEqual(get(new Date(2027,0,1,23)),get(new Date(2027,0,1,0)));
  assert.deepEqual(C.daily(lib,{},date).map(c=>c.category).filter((x,i,a)=>i===0||x!==a[i-1]),['Family','Later category']);
});
test('today’s recorded scripture is shown today and next rotating card follows tomorrow',()=>{
  const raw={Categories:[{subjects:[{name:'Children',cards:[
    {text:'Verse 1',stackOrder:1,stackGroup:'scripture',lastPrayed:'2026-12-29T10:00:00',seenCount:5},
    {text:'Verse 2',stackOrder:2,stackGroup:'scripture',lastPrayed:'2026-12-31T08:00:00',seenCount:5},
    {text:'Verse 3',stackOrder:3,stackGroup:'scripture',lastPrayed:'2026-12-31T12:00:00',seenCount:0},
    {text:'Typed request',stackGroup:'unique'}
  ]}]}]};
  const lib=C.normalize(raw,date), get=(library,d)=>C.daily(library,{},d).map(c=>c.text);
  assert.deepEqual(get(lib,date),['Verse 2','Typed request']);
  assert.deepEqual(get(lib,new Date(2027,0,1)),['Verse 3','Typed request']);
  assert.deepEqual(get(lib,new Date(2027,0,2)),['Verse 1','Typed request']);
  const importedAfter=C.normalize(raw,new Date(2027,0,1));
  assert.deepEqual(get(importedAfter,new Date(2027,0,1)),['Verse 3','Typed request']);
});
test('rotating stacks advance on each selected subject visit, including shared factors',()=>{
  const raw={Categories:[{manualSessionLimit:2,subjects:Array.from({length:4},(_,si)=>({name:'Subject '+si,cards:[
    {text:'Verse 1',stackGroup:'stack',stackOrder:1},
    {text:'Verse 2',stackGroup:'stack',stackOrder:2},
    {text:'Typed '+si,stackGroup:'permanent'}
  ]}))}]};
  const lib=C.normalize(raw,date), seen={};
  for(let day=0;day<8;day++){
    const selected=C.groupSubjects(C.daily(lib,{},new Date(2026,11,31+day,12)));
    assert.equal(selected.length,2);
    for(const s of selected){
      assert.equal(s.cards.length,2);
      assert.match(s.cards[1].text,/Typed/);
      if(seen[s.id]) assert.notEqual(s.cards[0].text,seen[s.id]);
      seen[s.id]=s.cards[0].text;
    }
    assert.deepEqual(selected.map(s=>s.title),selected.map(s=>s.title).slice().sort());
  }
  assert.equal(Object.keys(seen).length,4);
});
test('manual selection may explicitly choose a stack variant without altering the rotation',()=>{
  const lib=C.normalize({Categories:[{subjects:[{cards:[
    {text:'A',stackGroup:'s',stackOrder:1},{text:'B',stackGroup:'s',stackOrder:2},{text:'Always',stackGroup:'p'}
  ]}]}]},date);
  const manual={manualDate:C.dateKey(date),selected:['0:0:1','0:0:2']};
  assert.deepEqual(C.daily(lib,manual,date).map(c=>c.text),['B','Always']);
  assert.deepEqual(C.daily(lib,{},date).map(c=>c.text),['A','Always']);
});
test('explicit zero subject quota in an export remains zero',()=>{
  const lib=C.normalize({Categories:[{manualSessionLimit:0,subjects:[{cards:[{text:'Not scheduled'}]}]}]},date);
  assert.equal(lib.groups[0].perDay,0);assert.equal(C.daily(lib,{},date).length,0);
  assert.equal(C.daily(lib,{mode:'all'},date).length,1);
});
