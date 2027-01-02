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
  // PrayerMate exports explicit ordering at the list, subject and card levels.
  // Older exports may omit it: keep their original array order instead.
  function ordered(items, field) {
    return array(items).map(function (item, index) { return {item: item, index: index}; })
      .sort(function (a, b) {
        var x = a.item && a.item[field], y = b.item && b.item[field];
        x = typeof x === 'number' && isFinite(x) ? x : a.index;
        y = typeof y === 'number' && isFinite(y) ? y : b.index;
        return x - y || a.index - b.index;
      });
  }
  function normalizeCards(subject, prefix, today) {
    var blocks = [], byGroup = Object.create(null), cards = [], stacks = 0, metadata = false;
    ordered(subject.cards, 'ordering').forEach(function (entry) {
      var card = entry.item, body = active(card) && text(card.text);
      if (!body) return;
      var group = typeof card.stackGroup === 'string' && card.stackGroup.trim();
      if (typeof card.stackGroup === 'string') metadata = true;
      var block = group && byGroup[group];
      if (!block) {
        block = []; blocks.push(block);
        if (group) byGroup[group] = block;
      }
      block.push({raw: card, id: String(card.syncID || prefix + ':' + entry.index), text: body});
    });
    blocks.forEach(function (block) {
      // A unique stackGroup denotes a regular always-on card. Only shared IDs
      // represent a rotating stack. The block stays at its first display slot.
      if (block.length === 1) { cards.push({id: block[0].id, text: block[0].text}); return; }
      var sorted = block.map(function (entry, i) { return {entry: entry, index: i}; })
        .sort(function (a, b) {
          var x = a.entry.raw.stackOrder, y = b.entry.raw.stackOrder;
          x = typeof x === 'number' && isFinite(x) ? x : a.index;
          y = typeof y === 'number' && isFinite(y) ? y : b.index;
          return x - y || a.index - b.index;
        }).map(function (entry) { return entry.entry; });
      var mostRecent = -1, recentTime = -Infinity;
      sorted.forEach(function (entry, i) {
        var raw = entry.raw, timestamp = typeof raw.lastPrayed === 'string' ? Date.parse(raw.lastPrayed) : NaN;
        // Some exports initialize lastPrayed even on a card never seen.
        if (isFinite(timestamp) && (raw.seenCount === undefined || Number(raw.seenCount) > 0) &&
            dayNumber(new Date(timestamp)) <= today && timestamp > recentTime) {
          mostRecent = i; recentTime = timestamp;
        }
      });
      var prayedToday = mostRecent >= 0 && dayNumber(new Date(recentTime)) === today;
      var start = mostRecent < 0 ? 0 : (mostRecent + (prayedToday ? 0 : 1)) % sorted.length;
      var stack = stacks++;
      sorted.forEach(function (entry, i) {
        var c = {id: entry.id, text: entry.text, stack: stack};
        if (i === 0) { if (start) c.start = start; if (prayedToday) c.prayedToday = true; }
        cards.push(c);
      });
    });
    if (!cards.length && text(subject.text)) cards.push({id: prefix + ':text', text: text(subject.text)});
    return {cards: cards, stacks: stacks, metadata: metadata};
  }
  function normalize(raw, date) {
    if (!raw || typeof raw !== 'object') throw new Error('Choose a PrayerMate JSON export.');
    var cats = raw.Categories || raw.categories || raw.lists;
    if (!Array.isArray(cats)) throw new Error('Unsupported export: expected a Categories array. Your existing library has not been changed.');
    var today = dayNumber(date || new Date()), warnings = [], groups = [], count = 0, stacks = 0, metadata = false, scheduled = 0;
    ordered(cats, 'ordering').forEach(function (catEntry) {
      var cat = catEntry.item, ci = catEntry.index;
      if (!active(cat)) return;
      var subjects = [];
      ordered(cat.subjects, 'ordering').forEach(function (subjectEntry) {
        var subject = subjectEntry.item, si = subjectEntry.index;
        if (!active(subject)) return;
        var normalized = normalizeCards(subject, ci + ':' + si, today), cards = normalized.cards;
        if (!cards.length) return;
        if (subject.schedulingMode || subject.dayOfTheWeekMask || subject.scheduledDate) scheduled++;
        subjects.push({id: String(subject.syncID || ci + ':' + si), title: text(subject.name) || 'Prayer', cards: cards});
        count += cards.length; stacks += normalized.stacks; metadata = metadata || normalized.metadata;
      });
      if (subjects.length) groups.push({id: String(cat.syncID || 'category:' + ci), name: text(cat.name) || 'Prayers', perDay: (function(){var limit=cat.manualSessionLimit;if(limit===undefined||limit===null)limit=cat.itemsPerSession;if(limit===undefined||limit===null)limit=1;if(Number(limit)<0)return subjects.length;return Math.max(0,Math.min(subjects.length,isFinite(Number(limit))?Math.floor(Number(limit)):1));})(), subjects: subjects});
    });
    if (!count) throw new Error('No active text cards found. Export a list containing written prayer points.');
    warnings.push('Card stacks and card order are imported. Photos, PDFs, feeds and advanced subject scheduling are not supported.');
    if (!metadata) warnings.push('No stack metadata found. If you expect rotating cards, import the original PrayerMate backup, not a downloaded daily snapshot.');
    if (scheduled) warnings.push(scheduled + ' subjects have additional scheduling rules. Use today’s handpicked list to match PrayerMate’s session.');
    return {version: 2, groups: groups, count: count, stacks: stacks, importDay: today, warnings: warnings};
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
  function visitsBefore(day, quota, size, si) { return Math.floor((day * quota + size - 1 - si) / size); }
  function daily(library, settings, date) {
    settings = settings || {};
    var all = list(library);
    if (settings.manualDate === dateKey(date) && Array.isArray(settings.selected)) {
      return all.filter(function (c) { return settings.selected.indexOf(c.id) >= 0; });
    }
    var out = [], day = dayNumber(date), anchor = typeof library.importDay === 'number' ? library.importDay : day;
    library.groups.forEach(function (g, gi) {
      var size = g.subjects.length, quota = settings.mode === 'all' ? size : settings.quotas && settings.quotas[gi] !== undefined ? Number(settings.quotas[gi]) : g.perDay;
      quota = Math.max(0, Math.min(size, isFinite(quota) ? Math.floor(quota) : g.perDay));
      // Select the same rotating set of subjects, but display them in list order.
      var selected = {};
      for (var n = 0; n < quota; n++) selected[((day * quota + n) % size + size) % size] = true;
      g.subjects.forEach(function (s, si) {
        if (!selected[si]) return;
        var visits = visitsBefore(day, quota, size, si) - visitsBefore(anchor, quota, size, si);
        for (var ci = 0; ci < s.cards.length;) {
          var c = s.cards[ci], chosen = ci, end = ci + 1;
          if (c.stack !== undefined) {
            while (end < s.cards.length && s.cards[end].stack === c.stack) end++;
            var length = end - ci, offset = (c.start || 0) + visits;
            if (c.prayedToday && day > anchor && visitsBefore(anchor+1, quota, size, si) === visitsBefore(anchor, quota, size, si)) offset++;
            chosen = ci + (offset % length + length) % length;
          }
          out.push({id: gi + ':' + si + ':' + chosen, title: s.title, category: g.name, text: s.cards[chosen].text});
          ci = end;
        }
      });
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
    return {version: 4, date: dateKey(date), revision: revision, subjects: groupSubjects(daily(library, settings, date)), index: 0, page: 0};
  }
  function upgradeSession(old, library, settings, date) {
    var fresh = makeSession(library, settings, date, old.revision), completed = {}, done = [], remaining = [];
    // Prior versions tracked cards individually. A subject is complete only if
    // every selected card was completed. Resume unfinished subjects from the top.
    array(old.cards).slice(0, old.index).forEach(function (c) { completed[c.id] = true; });
    array(old.subjects).slice(0, old.index).forEach(function (subject) {
      array(subject.cards).forEach(function (c) { completed[c.id] = true; });
    });
    fresh.subjects.forEach(function (subject) {
      if (subject.cards.every(function (c) { return completed[c.id]; })) done.push(subject);
      else remaining.push(subject);
    });
    fresh.subjects = done.concat(remaining); fresh.index = done.length;
    // Preserve the current message page when the subject and selected text are unchanged.
    var current = array(old.subjects)[old.index], next = fresh.subjects[fresh.index];
    if (current && next && current.id === next.id && JSON.stringify(current.cards) === JSON.stringify(next.cards)) {
      fresh.page = Math.min(old.page || 0, subjectPages(next).length - 1);
    }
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
