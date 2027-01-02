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
test('watch receives each subject card, page before next card, and can go back',()=>{
  const p=phone();importMulti(p);
  if (p.messages.at(-1).TITLE==='Other') advance(p);
  const first=p.messages.at(-1);assert.equal(first.BODY,'First child');assert.match(first.STATUS,/Card 1\/3/);assert.equal(first.FOOTER,'SELECT: next card');
  const second=advance(p);assert.equal(second.BODY,'Second child');assert.match(second.STATUS,/Card 2\/3/);
  const third=advance(p);assert.match(third.STATUS,/Card 3\/3/);assert.match(third.FOOTER,/SELECT: more/);
  const nextPage=advance(p);assert.match(nextPage.STATUS,/Card 3\/3/);assert.notEqual(nextPage.TOKEN,third.TOKEN);
  assert.equal(advance(p,2).TOKEN,third.TOKEN);assert.equal(advance(p,2).BODY,'Second child');
  const restarted=phone(p.store);restarted.events.ready();
  assert.equal(restarted.messages.at(-1).BODY,'Second child');
});
test('upgrades old saved current page, adds skipped cards, and ignores cached pre-upgrade token',()=>{
  const today=new Date(), revision=123, selected=C.list(multi)[2];
  const old={date:C.dateKey(today),revision,cards:[selected,C.list(multi)[3]],index:0,page:1};
  const p=phone({'prayer-path-v1':JSON.stringify({library:multi,settings:{mode:'rotation'},revision,session:old})});
  p.events.ready();
  const first=p.messages.at(-1);assert.equal(first.BODY,C.pages(selected.text)[1]);assert.match(first.STATUS,/Card 1\/3/);
  p.events.appmessage({payload:{COMMAND:1,TOKEN:old.date+'/123/0/1'}});assert.equal(p.messages.at(-1).TOKEN,first.TOKEN);
  const seen=new Set();
  while(p.messages.at(-1).TITLE!=='A moment of peace') {
    const m=p.messages.at(-1);seen.add(m.BODY);advance(p);
  }
  assert.ok(seen.has('First child'));assert.ok(seen.has('Second child'));assert.ok(seen.has('Another prayer'));
  assert.equal(JSON.parse(p.store['prayer-path-v1']).session.version,2);
});
