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
