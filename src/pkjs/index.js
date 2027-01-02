var Core = require('./core');
var configHTML = require('./config-html');
var STORE = 'prayer-path-v1', state;
try { state = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { state = {}; }
var sending = false, pending = false;
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }
function session() {
  var now = new Date();
  if (!state.library) return null;
  if (!state.session || state.session.date !== Core.dateKey(now) || state.session.revision !== state.revision) {
    state.session = Core.makeSession(state.library, state.settings, now, state.revision); save();
  } else if (state.session.version !== 2) {
    state.session = Core.upgradeSession(state.session, state.library, state.settings, now); save();
  }
  return state.session;
}
function display() {
  var s = session();
  if (!s) return {TOKEN: '', TITLE: 'Prayer Path', BODY: 'Open Prayer Path settings in the Pebble phone app to import your PrayerMate JSON export.', STATUS: 'Welcome', FOOTER: 'Hold SELECT: reconnect'};
  if (s.index >= s.cards.length) return {TOKEN: Core.token(s), TITLE: 'A moment of peace', BODY: s.cards.length ? 'Your daily list is complete.\n\nCome back tomorrow for your next list. Hold UP to revisit the last prayer.' : 'No prayers selected for today. Open settings on your phone to choose your list.', STATUS: s.cards.length + ' prayers complete', FOOTER: 'Hold UP: previous'};
  var c = s.cards[s.index], p = Core.pages(c.text), position = Core.cardPosition(s);
  var next = s.cards[s.index + 1], sameSubject = next && Core.subjectKey(c) === Core.subjectKey(next);
  return {TOKEN: Core.token(s), TITLE: Core.cut(c.title, 100), BODY: p[s.page], STATUS: (s.index + 1) + '/' + s.cards.length + '  ' + (position.total > 1 ? 'Card ' + position.number + '/' + position.total : Core.cut(c.category, 45)), FOOTER: s.page + 1 < p.length ? 'SELECT: more (' + (s.page + 1) + '/' + p.length + ')' : sameSubject ? 'SELECT: next card' : 'SELECT: prayed / next'};
}
function send() {
  if (sending) { pending = true; return; }
  sending = true;
  var payload = display(), attempts = 0;
  function attempt() {
    Pebble.sendAppMessage(payload, function () {
      sending = false;
      if (pending) { pending = false; send(); }
    }, function () {
      if (++attempts < 3) setTimeout(attempt, 500 * attempts);
      else { sending = false; if (pending) { pending = false; send(); } }
    });
  }
  attempt();
}
Pebble.addEventListener('ready', send);
Pebble.addEventListener('appmessage', function (event) {
  var s = session(), p = event.payload;
  if (s && (p.COMMAND === 1 || p.COMMAND === 2)) { Core.move(s, p.COMMAND, p.TOKEN); save(); }
  send();
});
Pebble.addEventListener('showConfiguration', function () {
  var seed = JSON.stringify({library: state.library || null, settings: state.settings || {}}).replace(/</g, '\\u003c');
  Pebble.openURL('data:text/html;charset=utf-8,' + encodeURIComponent(configHTML.replace('/*INITIAL_STATE*/null', function () { return seed; })));
});
Pebble.addEventListener('webviewclosed', function (event) {
  if (!event.response || event.response === 'CANCELLED') return;
  try {
    var next = JSON.parse(decodeURIComponent(event.response));
    if (next.clear) { state = {}; save(); send(); return; }
    if (!next.library || next.library.version !== 1 || !Array.isArray(next.library.groups)) return;
    // Save atomically: a storage quota error leaves the previously stored library intact.
    var replacement = {library: next.library, settings: next.settings || {}, revision: Date.now()};
    localStorage.setItem(STORE, JSON.stringify(replacement)); state = replacement; send();
  } catch (e) {
    Pebble.sendAppMessage({TOKEN: '', TITLE: 'Import not saved', BODY: 'The import could not be saved. Your previous saved library is unchanged. Try a smaller export in settings.', STATUS: 'Import error', FOOTER: 'Hold SELECT: return'});
  }
});
