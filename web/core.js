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
  function subjectKey(c) { return c.id.split(':').slice(0, 2).join(':'); }
  function groupSubjects(cards) {
    var groups = [], byId = {};
    cards.forEach(function (c) {
      var id = subjectKey(c);
      if (!byId[id]) {
        byId[id] = {id: id, title: c.title, category: c.category, cards: []};
        groups.push(byId[id]);
      }
      byId[id].cards.push(c);
    });
    return groups;
  }
  function subjectPages(subject) {
    // Keep the subject together, with clear separators between individual cards.
    // AppMessage and the watch's offline cache limit each transmitted chunk.
    return pages(subject.cards.map(function (c) { return c.text; }).join('\n\n-----\n\n'));
  }
  function makeSession(library, settings, date, revision) {
    return {version: 3, date: dateKey(date), revision: revision, subjects: groupSubjects(daily(library, settings, date)), index: 0, page: 0};
  }
  function upgradeSession(old, library, settings, date) {
    var fresh = makeSession(library, settings, date, old.revision), completed = {}, done = [], remaining = [];
    // Prior versions tracked cards individually. A subject is complete only if
    // every selected card was completed. Resume unfinished subjects from the top.
    array(old.cards).slice(0, old.index).forEach(function (c) { completed[c.id] = true; });
    fresh.subjects.forEach(function (subject) {
      if (subject.cards.every(function (c) { return completed[c.id]; })) done.push(subject);
      else remaining.push(subject);
    });
    fresh.subjects = done.concat(remaining); fresh.index = done.length;
    return fresh;
  }
  function token(s) { return 'v' + (s.version || 1) + '/' + s.date + '/' + s.revision + '/' + s.index + '/' + s.page; }
  function move(s, command, expected) {
    if (expected !== token(s)) return false;
    if (command === 1 && s.index < s.subjects.length) {
      s.index++; s.page = 0;
    } else if (command === 2 && s.index > 0) {
      s.index--; s.page = 0;
    } else if (command === 3 && s.index < s.subjects.length && s.page + 1 < subjectPages(s.subjects[s.index]).length) {
      s.page++;
    } else if (command === 4 && s.page > 0) {
      s.page--;
    }
    return true;
  }
  return {normalize: normalize, dateKey: dateKey, pages: pages, cut: cut, bytes: bytes, list: list, daily: daily, makeSession: makeSession, upgradeSession: upgradeSession, groupSubjects: groupSubjects, subjectPages: subjectPages, subjectKey: subjectKey, token: token, move: move};
}));
