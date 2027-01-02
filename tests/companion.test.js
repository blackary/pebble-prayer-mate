const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const C = require('../src/pkjs/core');
function phone(store={}) {
  const events={}, messages=[], urls=[], timers=[];
  const context={require:p=>require('../src/pkjs/'+p.replace('./','')), localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v;}},
    Pebble:{addEventListener:(k,f)=>events[k]=f,sendAppMessage:(m,ok)=>{messages.push(m);if(ok)ok();},openURL:url=>urls.push(url)},setTimeout:f=>timers.push(f),Date,JSON,encodeURIComponent,decodeURIComponent};
  vm.runInNewContext(fs.readFileSync('src/pkjs/index.js','utf8'),context);
  return {events,messages,urls,store};
}
function importLibrary(p) { p.events.webviewclosed({response:encodeURIComponent(JSON.stringify({library:C.normalize(require('../fixtures/example.json')),settings:{mode:'all'}}))}); }
test('phone imports, sends pages, persists progress, resumes, and clears',()=>{
  const p=phone();p.events.ready(); assert.equal(p.messages.at(-1).STATUS,'Welcome');
  importLibrary(p); const first=p.messages.at(-1); assert.match(first.STATUS,/1\/3/);
  p.events.appmessage({payload:{COMMAND:1,TOKEN:first.TOKEN}}); assert.match(p.messages.at(-1).STATUS,/2\/3/);
  p.events.appmessage({payload:{COMMAND:1,TOKEN:first.TOKEN}}); assert.match(p.messages.at(-1).STATUS,/2\/3/);
  const restarted=phone(p.store); restarted.events.ready(); assert.match(restarted.messages.at(-1).STATUS,/2\/3/);
  restarted.events.webviewclosed({response:encodeURIComponent('{"clear":true}')}); assert.equal(restarted.messages.at(-1).STATUS,'Welcome');
});
test('cancelled and invalid configuration keep saved library',()=>{
  const p=phone();importLibrary(p);const stored=p.store['prayer-path-v1'];
  p.events.webviewclosed({response:'CANCELLED'});p.events.webviewclosed({response:'%invalid'});
  assert.equal(p.store['prayer-path-v1'],stored);
});
test('configuration escapes script tags and preserves replacement metacharacters',()=>{
  const p=phone();
  p.events.webviewclosed({response:encodeURIComponent(JSON.stringify({library:C.normalize({Categories:[{subjects:[{name:'$& </script>',cards:[{text:'prayer'}]}]}]}),settings:{}}))});
  p.events.showConfiguration();const html=decodeURIComponent(p.urls[0].split(',').slice(1).join(','));
  assert.ok(html.includes('$& \\u003c/script>'));assert.ok(!html.includes('/*INITIAL_STATE*/null'));
});

const multi = C.normalize({Categories:[{name:'Family',manualSessionLimit:-1,subjects:[
  {name:'Children',cards:[{text:'First child'},{text:'Second child'},{text:'Long prayer '.repeat(180)}]},
  {name:'Other',cards:[{text:'Another prayer'}]}
]}]});
function importMulti(p) {
  p.events.webviewclosed({response:encodeURIComponent(JSON.stringify({library:multi,settings:{mode:'rotation'}}))});
}
function advance(p,command=1) {
  const current=p.messages.at(-1);
  p.events.appmessage({payload:{COMMAND:command,TOKEN:current.TOKEN}});
  return p.messages.at(-1);
}
test('watch receives all cards stacked, scrolls long subjects, and SELECT advances by subject',()=>{
  const p=phone();importMulti(p);
  if (p.messages.at(-1).TITLE==='Other') advance(p);
  const first=p.messages.at(-1);
  assert.equal(first.TITLE,'Children');
  assert.match(first.BODY,/First child/);assert.match(first.BODY,/Second child/);assert.match(first.BODY,/Long prayer/);
  assert.match(first.STATUS,/Page 1\/3/);assert.equal(first.PAGE_FLAGS,1);assert.equal(first.FOOTER,'DOWN: more');
  const second=advance(p,3);assert.equal(second.TITLE,'Children');assert.match(second.STATUS,/Page 2\/3/);assert.equal(second.PAGE_FLAGS,3);
  // A retried scroll request must not accidentally skip a chunk.
  p.events.appmessage({payload:{COMMAND:3,TOKEN:first.TOKEN}});
  assert.equal(p.messages.at(-1).TOKEN,second.TOKEN);
  const third=advance(p,3);assert.match(third.STATUS,/Page 3\/3/);assert.equal(third.PAGE_FLAGS,2);
  assert.equal(third.FOOTER,'SELECT: next subject');
  assert.equal(advance(p,3).TOKEN,third.TOKEN);
  assert.equal(advance(p,4).TOKEN,second.TOKEN);
  const restarted=phone(p.store);restarted.events.ready();
  assert.equal(restarted.messages.at(-1).TOKEN,second.TOKEN);
  const next=advance(restarted,1);
  assert.notEqual(next.TITLE,'Children');assert.equal(next.PAGE_FLAGS,0);
  assert.equal(advance(restarted,2).TITLE,'Children');
});
test('short multi-card subject fits in one payload and does not require separate SELECT presses',()=>{
  const p=phone();
  const library=C.normalize({Categories:[{name:'Family',subjects:[{name:'Children',cards:[{text:'First'},{text:'Second'},{text:'Third'}]}]}]});
  p.events.webviewclosed({response:encodeURIComponent(JSON.stringify({library,settings:{}}))});
  const first=p.messages.at(-1);assert.equal(first.BODY,'First\n\n-----\n\nSecond\n\n-----\n\nThird');assert.equal(first.PAGE_FLAGS,0);
  assert.equal(advance(p).TITLE,'A moment of peace');
});
test('upgrades old saved rotation session and ignores cached pre-upgrade token',()=>{
  const today=new Date(), revision=123, selected=C.list(multi)[2];
  const old={version:2,date:C.dateKey(today),revision,cards:[C.list(multi)[3],selected],index:1,page:1};
  const p=phone({'prayer-path-v1':JSON.stringify({library:multi,settings:{mode:'rotation'},revision,session:old})});
  p.events.ready();
  const first=p.messages.at(-1);assert.equal(first.TITLE,'Children');assert.match(first.BODY,/First child/);assert.match(first.BODY,/Second child/);
  p.events.appmessage({payload:{COMMAND:1,TOKEN:C.token(old)}});assert.equal(p.messages.at(-1).TOKEN,first.TOKEN);
  assert.equal(advance(p).TITLE,'A moment of peace');
  assert.equal(JSON.parse(p.store['prayer-path-v1']).session.version,4);
});
test('phone sends only the scheduled scripture plus permanent text in one scrollable subject',()=>{
  const today=new Date(), library=C.normalize({Categories:[{subjects:[{name:'Children',cards:[
    {text:'Always after',ordering:2,stackGroup:'fixed',stackOrder:1},
    {text:'Verse B',ordering:1,stackGroup:'verses',stackOrder:2},
    {text:'Verse A',ordering:1,stackGroup:'verses',stackOrder:1}
  ]}]}]},today);
  const p=phone();
  p.events.webviewclosed({response:encodeURIComponent(JSON.stringify({library,settings:{mode:'rotation'}}))});
  const first=p.messages.at(-1);
  assert.equal(first.TITLE,'Children');assert.equal(first.BODY,'Verse A\n\n-----\n\nAlways after');
  assert.equal(first.PAGE_FLAGS,0); assert.equal(advance(p).TITLE,'A moment of peace');
});
test('updating from v1.0.5 preserves current page and warns in settings that metadata was discarded',()=>{
  const now=new Date(), library={...multi,version:1}; delete library.importDay;
  const old=C.makeSession(library,{mode:'all'},now,333); old.version=3; old.page=1;
  const p=phone({'prayer-path-v1':JSON.stringify({library,settings:{mode:'all'},revision:333,session:old})});
  p.events.ready();
  assert.match(p.messages.at(-1).STATUS,/Page 2\/3/);
  assert.equal(JSON.parse(p.store['prayer-path-v1']).session.page,1);
  p.events.showConfiguration();const html=decodeURIComponent(p.urls[0].split(',').slice(1).join(','));
  assert.match(html,/Reimport your original PrayerMate JSON/);
});
