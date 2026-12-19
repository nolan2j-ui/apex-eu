(function () {
  // Consolidated city cards: one Race Day Windbreaker card and one Race Day Hoodie card,
  // each with a city <select> (data from eu-config.json via #wbData).
  var box = document.getElementById('wbModule'), dataEl = document.getElementById('wbData');
  function utm(u) { return window.apexUtmUrl ? window.apexUtmUrl(u) : u; }
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function makeCard(prefix, list) {
    var byKey = {}; list.forEach(function (it) { byKey[it.key] = it; });
    var sel = document.getElementById(prefix + 'City');
    var img = document.getElementById(prefix + 'Front'), photoLink = document.getElementById(prefix + 'Photo');
    var title = document.getElementById(prefix + 'Title'), dates = document.getElementById(prefix + 'Dates');
    var price = document.getElementById(prefix + 'Price'), buy = document.getElementById(prefix + 'Buy');
    var card = document.getElementById(prefix + 'Card');
    function select(key) {
      var it = byKey[key];
      if (!it) return null;
      if (sel && sel.value !== it.key) sel.value = it.key;
      if (img && it.img) {
        if (img.getAttribute('src') !== it.img) img.src = it.img;
        img.alt = it.name + ' on model';
      }
      if (photoLink) photoLink.href = utm(it.buy);
      if (title) title.textContent = it.name;
      if (dates) { dates.textContent = it.dates || ''; dates.hidden = !it.dates; }
      if (price) price.textContent = it.price || '';
      if (buy) { buy.href = utm(it.buy); buy.setAttribute('aria-label', 'Buy ' + it.name); }
      return it;
    }
    if (sel) sel.addEventListener('change', function () { select(sel.value); });
    return { byKey: byKey, select: select, card: card, sel: sel, list: list };
  }

  if (box && dataEl) {
    var WD = JSON.parse(dataEl.textContent);
    var wb = makeCard('wb', WD.items || []);
    var hd = makeCard('hd', WD.hoodies || []);

    // Finished races are removed from the calendar first so the default city is the next upcoming race.
    var d = new Date(), today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    document.querySelectorAll('#calRail .Cal__item').forEach(function (li) {
      var s = li.getAttribute('data-start'), e = li.getAttribute('data-end');
      if (e < today) li.remove();
      else if (s <= today) li.classList.add('Cal__item--now');
    });

    function nextRaceWb() {
      var lis = document.querySelectorAll('#calRail .Cal__item');
      for (var j = 0; j < lis.length; j++) {
        if (lis[j].getAttribute('data-end') >= today) return lis[j].getAttribute('data-wb');
      }
      return null;
    }
    function highlight(id) {
      document.querySelectorAll('.Cal__item--pick').forEach(function (li) { li.classList.remove('Cal__item--pick'); });
      var li = id && document.getElementById(id);
      if (li) li.classList.add('Cal__item--pick');
    }

    // ?race=<slug>: pre-select that race's windbreaker (and its hoodie when the city has one).
    var race = '', raceKey = null;
    try {
      race = (new URLSearchParams(location.search).get('race') || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]/g, '');
      if (race && WD.raceMap[race]) raceKey = WD.raceMap[race];
    } catch (_) {}
    var h = (location.hash || '').replace(/^#/, '');
    var hashKey = (!raceKey && /^wb-/.test(h) && wb.byKey[h.slice(3)]) ? h.slice(3) : null;

    var wbKey = raceKey || hashKey || nextRaceWb() || WD.fallback;
    var wbItem = wb.select(wbKey) || wb.select(WD.fallback);
    if (raceKey || hashKey) {
      if (hd.byKey[wbItem.key]) hd.select(wbItem.key);
      else {
        // picked race has no hoodie: show the next upcoming race (by date) whose city has a hoodie
        var hl = document.querySelectorAll('#calRail .Cal__item'), hp = null;
        for (var q = 0; q < hl.length && !hp; q++) {
          var hq = hl[q].getAttribute('data-wb');
          if (hd.byKey[hq]) hp = hq;
        }
        if (hp) hd.select(hp);
      }
    } else if (!hd.byKey[wbItem.key]) {
      // default hoodie: the default windbreaker's city, else the next upcoming race that has a hoodie
      var lis = document.querySelectorAll('#calRail .Cal__item'), pick = null;
      for (var k = 0; k < lis.length && !pick; k++) {
        var kk = lis[k].getAttribute('data-wb');
        if (hd.byKey[kk]) pick = kk;
      }
      if (pick) hd.select(pick);
    } else {
      hd.select(wbItem.key);
    }

    if (raceKey) {
      var calId = 'race-' + ((WD.slugCal && WD.slugCal[race]) || race);
      highlight(calId);
      var li = document.getElementById(calId);
      var pickEl = document.getElementById('racePick');
      if (pickEl && li) {
        var city = li.querySelector('strong'), dates = li.querySelector('span');
        pickEl.textContent = 'Your race: ' + (city ? city.textContent : '') + (dates ? ' \u00b7 ' + dates.textContent : '');
        pickEl.hidden = false;
      }
    }

    // Calendar links: "City windbreaker" / "Tour windbreaker" selects that city on the windbreaker card;
    // "Hoodie" selects it on the hoodie card. Then scroll to the city cards.
    document.addEventListener('click', function (ev) {
      var t = ev.target.closest('a[data-wb]');
      if (!t) return;
      ev.preventDefault();
      var key = t.getAttribute('data-wb');
      var target = (t.getAttribute('data-pick') === 'hd' && hd.byKey[key]) ? hd : wb;
      target.select(key);
      var mod = (target === hd && hd.card) ? hd.card : document.getElementById('eu-windbreakers');
      if (mod) mod.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    });
  } else {
    var d2 = new Date(), today2 = d2.getFullYear() + '-' + ('0' + (d2.getMonth() + 1)).slice(-2) + '-' + ('0' + d2.getDate()).slice(-2);
    document.querySelectorAll('#calRail .Cal__item').forEach(function (li) {
      if (li.getAttribute('data-end') < today2) li.remove();
    });
  }

  // Race calendar scroll buttons.
  var rail = document.getElementById('calRail');
  function step(dir) { rail.scrollBy({ left: dir * rail.clientWidth * 0.8, behavior: 'smooth' }); }
  var p = document.getElementById('calPrev'), n = document.getElementById('calNext');
  if (rail && p) p.addEventListener('click', function () { step(-1); });
  if (rail && n) n.addEventListener('click', function () { step(1); });

  // Pass UTM tags (captured by utm.js) through to every Fourthwall link.
  if (window.apexUtmUrl) {
    document.querySelectorAll('a[href*="fourthwall.com"]').forEach(function (a) { a.href = window.apexUtmUrl(a.href); });
  }
})();
