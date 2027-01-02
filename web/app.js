(function () {
  'use strict';
  var C = window.PrayerCore, seed = window.INITIAL_STATE, library = seed && seed.library, settings = seed && seed.settings || {}, manual = {}, selectionRows = [], embedded = !!seed;
  function el(id) { return document.getElementById(id); }
  function message(s, error) { el('message').textContent = s; el('message').className = error ? 'error' : ''; }
  function selection() { return Object.keys(manual).filter(function (id) { return manual[id]; }); }
  function currentSettings() {
    var mode = el('mode').value, out = {mode: mode === 'manual' ? 'rotation' : mode, quotas: settings.quotas || {}};
    if (mode === 'manual') { out.manualDate = C.dateKey(new Date()); out.selected = selection(); }
    return out;
  }
  function count() {
    var cards = C.daily(library, currentSettings(), new Date()), n = cards.length, subjects = C.groupSubjects(cards).length;
    el('count').textContent = subjects + ' subject' + (subjects === 1 ? '' : 's') + ' · ' + n + ' card' + (n === 1 ? '' : 's') + ' for today';
    el('save').disabled = n === 0;
    var selected = {}; cards.forEach(function (card) { selected[card.id] = true; });
    selectionRows.forEach(function (entry) { entry.badge.textContent = selected[entry.id] ? ' · Today' : ''; });
  }
  function render() {
    el('library').classList.remove('hidden'); el('library-title').textContent = library.count + ' prayers, ready for your wrist';
    el('warnings').textContent = (library.version < 2 ? 'Reimport your original PrayerMate JSON to restore rotating stack information. Your older imported library did not retain it. ' : '') + (library.warnings || []).join(' ');
    var mode = el('mode').value;
    el('mode-help').textContent = mode === 'manual' ? 'Choose the cards in your PrayerMate session today. Tomorrow, the daily rotation resumes. Saving starts a new session.' : mode === 'all' ? 'Read every subject each day, with every permanent card and one card from each rotating stack. Saving starts a new session.' : 'Choose subjects per list, per day. All permanent cards and one card from each rotating stack appear together in their original order. The stack advances on each scheduled visit. SELECT advances to the next subject. Subject scheduling is independent of PrayerMate.';
    var parent = el('groups'); parent.textContent = ''; selectionRows = [];
    library.groups.forEach(function (g, gi) {
      var group = document.createElement('div'); group.className = 'group';
      var heading = document.createElement('h3'); heading.textContent = g.name; group.appendChild(heading);
      if (mode === 'rotation') {
        var label = document.createElement('label'); label.className = 'small'; label.textContent = 'Subjects per day (0–' + g.subjects.length + ')';
        var quota = document.createElement('input'); quota.type = 'number'; quota.min = 0; quota.max = g.subjects.length; quota.className = 'quota';
        quota.value = settings.quotas && settings.quotas[gi] !== undefined ? settings.quotas[gi] : g.perDay;
        quota.onchange = function () { settings.quotas = settings.quotas || {}; settings.quotas[gi] = Math.max(0, Math.min(g.subjects.length, Math.floor(Number(quota.value) || 0))); quota.value = settings.quotas[gi]; count(); };
        label.appendChild(quota); group.appendChild(label);
      }
      g.subjects.forEach(function (s, si) { s.cards.forEach(function (card, ci) {
        var id = gi + ':' + si + ':' + ci, row = document.createElement('label'); row.className = 'prayer';
        if (mode === 'manual') { var check = document.createElement('input'); check.type = 'checkbox'; check.checked = !!manual[id]; check.onchange = function () { manual[id] = check.checked; count(); }; row.appendChild(check); }
        var body = document.createElement('span'); body.textContent = s.title + (card.stack !== undefined ? ' · rotating stack ' + (card.stack + 1) : '');
        var badge = document.createElement('strong'); badge.className = 'today-badge'; body.appendChild(badge); selectionRows.push({id: id, badge: badge});
        var preview = document.createElement('small'); preview.textContent = card.text.slice(0, 160) + (card.text.length > 160 ? '…' : ''); body.appendChild(preview); row.appendChild(body); group.appendChild(row);
      }); });
      parent.appendChild(group);
    }); count();
  }
  function importText(value) {
    try {
      var raw = JSON.parse(value.replace(/^\uFEFF/, ''));
      var imported = C.normalize(raw);
      // Keep the bridge URL comfortably below mobile WebView limits (only applies on the phone).
      if (embedded && encodeURIComponent(JSON.stringify(imported)).length > 220000) throw new Error('This export is too large for the phone import bridge. Export fewer lists from PrayerMate, or use the web preview at https://blackary.com/pebble-prayer-mate/ to download a snapshot of just today’s cards (which will not retain future stack rotation).');
      library = imported; settings = {}; manual = {}; el('mode').value = 'rotation';
      C.daily(library, settings, new Date()).forEach(function (c) { manual[c.id] = true; });
      render(); message('Imported ' + library.count + ' active prayer cards and ' + library.stacks + ' rotating stacks. Review and save below.');
    } catch (error) { message(error instanceof SyntaxError ? 'This is not valid JSON. Choose the original .json export file.' : error.message, true); }
  }
  el('file').onchange = function () {
    var file = this.files[0]; if (!file) return;
    if (file.size > 8 * 1024 * 1024) { message('Choose an export under 8 MB. Export fewer lists from PrayerMate.', true); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try { var b = new Uint8Array(reader.result); var encoding = b[0] === 255 && b[1] === 254 ? 'utf-16le' : b[0] === 254 && b[1] === 255 ? 'utf-16be' : 'utf-8';
        if (typeof TextDecoder !== 'undefined') importText(new TextDecoder(encoding, {fatal: true}).decode(b));
        else { var fallback = new FileReader(); fallback.onload = function () { importText(fallback.result); }; fallback.readAsText(file, encoding); }
      } catch (error) { message('Could not decode the export. Use the original UTF-8 or UTF-16 JSON file.', true); }
    };
    reader.onerror = function () { message('Could not read that file. Try saving it to your phone first.', true); }; reader.readAsArrayBuffer(file);
  };
  el('parse').onclick = function () { importText(el('json').value); };
  el('demo').onclick = function () { importText(JSON.stringify({Categories: [{name: 'Family & friends', subjects: [{name: 'My family', cards: [{text: 'Give us patience with one another.', stackGroup: 'example-stack', stackOrder: 1}, {text: 'Give us wisdom in the choices we make.', stackGroup: 'example-stack', stackOrder: 2}, {text: 'Help us encourage each other and grow in kindness.', stackGroup: 'example-permanent'}]}, {name: 'A friend in need', cards: [{text: 'Please bring comfort, practical help, and good company to my friend today.'}]}]}, {name: 'Community', subjects: [{name: 'Our neighbourhood', cards: [{text: 'Help us welcome new neighbours and care for people who feel alone.'}]}]}]})); };
  el('mode').onchange = render;
  el('save').onclick = function () {
    if (!embedded) { el('preview-note').classList.remove('hidden'); message('Preview only. Download your selection below, then import it in the Pebble app.'); return; }
    var payload = encodeURIComponent(JSON.stringify({library: library, settings: currentSettings()}));
    if (payload.length > 220000) { message('The selection is too large for the phone bridge. Export fewer lists from PrayerMate to retain full stack rotation.', true); return; }
    window.location.href = 'pebblejs://close#' + payload;
  };
  el('download').onclick = function () {
    var cards = C.daily(library, currentSettings(), new Date());
    var subjects = [], bySubject = {};
    cards.forEach(function (c) {
      var key = C.subjectKey(c);
      if (!bySubject[key]) { bySubject[key] = {name: c.title, cards: []}; subjects.push(bySubject[key]); }
      bySubject[key].cards.push({text: c.text});
    });
    var raw = {Categories: [{name: 'Selected prayers', itemsPerSession: subjects.length, subjects: subjects}]};
    var url = URL.createObjectURL(new Blob([JSON.stringify(raw, null, 2)], {type: 'application/json'}));
    var link = document.createElement('a'); link.href = url; link.download = 'prayers-' + C.dateKey(new Date()) + '.json'; link.click(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  };
  el('clear').onclick = function () {
    if (!window.confirm('Clear Prayer Path’s saved library and progress? PrayerMate is unaffected.')) return;
    if (embedded) window.location.href = 'pebblejs://close#' + encodeURIComponent('{"clear":true}');
    else { library = null; settings = {}; el('library').classList.add('hidden'); message('Preview cleared.'); }
  };
  if (library) {
    el('mode').value = settings.manualDate === C.dateKey(new Date()) ? 'manual' : (settings.mode || 'rotation');
    C.daily(library, settings, new Date()).forEach(function (c) { manual[c.id] = true; }); render();
  }
}());
