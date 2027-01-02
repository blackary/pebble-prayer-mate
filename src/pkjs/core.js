/* Shared by PebbleKit JS, the import screen, and tests. ES5 for older phones. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PrayerCore = factory();
}(this, function () {
  'use strict';
  function text(v) { return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : ''; }
  function array(v) { return Array.isArray(v) ? v : []; }
  function active(o) { return o && o.archived !== true && o.archived !== 1 && o.visible !== false; }
  function bytes(s) { return unescape(encodeURIComponent(s)).length; }
  function cut(s, limit) {
    var out = '', i = 0, c;
    while (i < s.length) {
      c = s.charAt(i++);
      if (/[\uD800-\uDBFF]/.test(c) && i < s.length) c += s.charAt(i++);
      if (bytes(out + c) > limit) break;
      out += c;
    }
    return out;
  }
  function pages(s, limit) {
    var result = [], part;
    s = s || 'No written prayer point.';
    while (s.length) {
      part = cut(s, limit || 900);
      if (part.length < s.length) {
        var space = part.lastIndexOf(' '), line = part.lastIndexOf('\n');
        var boundary = Math.max(space, line);
        if (boundary > part.length / 2) part = part.slice(0, boundary + 1);
      }
      result.push(part); s = s.slice(part.length);
    }
    return result;
  }
  function normalize(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Choose a PrayerMate JSON export.');
    var cats = raw.Categories || raw.categories || raw.lists;
    if (!Array.isArray(cats)) throw new Error('Unsupported export: expected a Categories array. Your existing library has not been changed.');
    var warnings = [], groups = [], count = 0, scheduled = 0;
    cats.forEach(function (cat, ci) {
      if (!active(cat)) return;
      var subjects = [];
      array(cat.subjects).forEach(function (subject, si) {
        if (!active(subject)) return;
        var cards = [];
        array(subject.cards).forEach(function (card, pi) {
          if (!active(card)) return;
          var body = text(card.text);
          if (!body) return;
          if (card.schedulingMode || card.dayOfTheWeekMask || card.scheduledDate) scheduled++;
          cards.push({id: String(card.syncID || ci + ':' + si + ':' + pi), text: body});
        });
        if (!cards.length && text(subject.text)) cards.push({id: ci + ':' + si + ':text', text: text(subject.text)});
        if (!cards.length) return;
        subjects.push({id: String(subject.syncID || ci + ':' + si), title: text(subject.name) || 'Prayer', cards: cards});
        count += cards.length;
      });
      if (subjects.length) groups.push({id: String(cat.syncID || 'category:' + ci), name: text(cat.name) || 'Prayers', perDay: (function(){var limit=cat.manualSessionLimit;if(limit===undefined||limit===null)limit=cat.itemsPerSession;if(limit===undefined||limit===null)limit=1;if(Number(limit)<0)return subjects.length;return Math.max(1,Math.min(subjects.length,Math.floor(Number(limit))||1));})(), subjects: subjects});
    });
    if (!count) throw new Error('No active text cards found. Export a list containing written prayer points.');
    warnings.push('Photos, PDFs, feeds, and PrayerMate scheduling rules are not imported. Review your selection below.');
    if (scheduled) warnings.push(scheduled + ' cards have scheduling fields. Use today’s handpicked list to match PrayerMate’s session.');
    return {version: 1, groups: groups, count: count, warnings: warnings};
  }
  function dateKey(date) {
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }
  function dayNumber(date) { return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000); }
  function list(library) {
    var out = [];
    library.groups.forEach(function (g, gi) { g.subjects.forEach(function (s, si) { s.cards.forEach(function (c, ci) {
      out.push({id: gi + ':' + si + ':' + ci, title: s.title, category: g.name, text: c.text});
    }); }); });
    return out;
  }
  function daily(library, settings, date) {
    settings = settings || {};
    var all = list(library);
    if (settings.manualDate === dateKey(date) && Array.isArray(settings.selected)) {
      return all.filter(function (c) { return settings.selected.indexOf(c.id) >= 0; });
    }
    if (settings.mode === 'all') return all;
    var out = [], day = dayNumber(date);
    library.groups.forEach(function (g, gi) {
      var quota = settings.quotas && settings.quotas[gi] !== undefined ? Number(settings.quotas[gi]) : g.perDay;
      quota = Math.max(0, Math.min(g.subjects.length, isFinite(quota) ? Math.floor(quota) : g.perDay));
      for (var n = 0; n < quota; n++) {
        var slot = day * quota + n;
        var si = slot % g.subjects.length, s = g.subjects[si];
        // Quotas count subjects, not cards. Read each selected subject's entire set.
        s.cards.forEach(function (c, ci) {
          out.push({id: gi + ':' + si + ':' + ci, title: s.title, category: g.name, text: c.text});
        });
      }
    });
    return out;
  }
  function makeSession(library, settings, date, revision) {
    return {version: 2, date: dateKey(date), revision: revision, cards: daily(library, settings, date), index: 0, page: 0};
  }
  function upgradeSession(old, library, settings, date) {
    var fresh = makeSession(library, settings, date, old.revision), byId = {}, done = [], remaining = [];
    fresh.cards.forEach(function (c) { byId[c.id] = c; });
    // Preserve completed cards, not whole subjects: old sessions contained only one
    // card from each selected subject, and the missing cards still need to be read.
    old.cards.slice(0, old.index).forEach(function (c) {
      if (byId[c.id]) { done.push(byId[c.id]); delete byId[c.id]; }
    });
    var current = old.cards[old.index];
    if (current && byId[current.id]) {
      remaining.push(byId[current.id]); delete byId[current.id];
      fresh.page = Math.min(old.page || 0, pages(current.text).length - 1);
    }
    fresh.cards.forEach(function (c) { if (byId[c.id]) remaining.push(c); });
    fresh.cards = done.concat(remaining); fresh.index = done.length;
    return fresh;
  }
  function subjectKey(c) { return c.id.split(':').slice(0, 2).join(':'); }
  function cardPosition(s) {
    var key = subjectKey(s.cards[s.index]), number = 0, total = 0;
    s.cards.forEach(function (c, i) {
      if (subjectKey(c) === key) { total++; if (i <= s.index) number++; }
    });
    return {number: number, total: total};
  }
  function token(s) { return 'v' + (s.version || 1) + '/' + s.date + '/' + s.revision + '/' + s.index + '/' + s.page; }
  function move(s, command, expected) {
    if (expected !== token(s)) return false;
    if (command === 1 && s.index < s.cards.length) {
      if (s.page + 1 < pages(s.cards[s.index].text).length) s.page++;
      else { s.index++; s.page = 0; }
    } else if (command === 2) {
      if (s.page > 0) s.page--;
      else if (s.index > 0) { s.index--; s.page = pages(s.cards[s.index].text).length - 1; }
    }
    return true;
  }
  return {normalize: normalize, dateKey: dateKey, pages: pages, cut: cut, bytes: bytes, list: list, daily: daily, makeSession: makeSession, upgradeSession: upgradeSession, cardPosition: cardPosition, subjectKey: subjectKey, token: token, move: move};
}));
