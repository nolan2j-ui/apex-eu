(function () {
  // Windbreaker toggle module: one model photo + city chips (data from eu-config.json via #wbData).
  var wbBox = document.getElementById('wbModule'), wbDataEl = document.getElementById('wbData');
  var selectWb = function () {};
  if (wbBox && wbDataEl) {
    var WD = JSON.parse(wbDataEl.textContent), items = WD.items || [];
    var byKey = {}; items.forEach(function (it) { byKey[it.key] = it; });
    var chipsEl = document.getElementById('wbChips');
    var title = document.getElementById('wbTitle'), price = document.getElementById('wbPrice'), buy = document.getElementById('wbBuy');
    var cityEl = document.getElementById('wbCity'), datesEl = document.getElementById('wbDates');
    var current = null;
    var hdBox = document.getElementById('wbHd'), hdImg = document.getElementById('wbHdImg'), hdImgLink = document.getElementById('wbHdImgLink');
    var hdName = document.getElementById('wbHdName'), hdPrice = document.getElementById('wbHdPrice'), hdBuy = document.getElementById('wbHdBuy');
    function utm(u) { return window.apexUtmUrl ? window.apexUtmUrl(u) : u; }
    var photo = document.getElementById('wbFront');
    // Each chip shows that windbreaker's own -eu listing front on-model photo (it.img, from eu-config.json).
    selectWb = function (key, scrollChip) {
      var it = byKey[key] || byKey[WD.fallback] || items[0];
      if (!it) return;
      current = it.key;
      if (photo && it.img && photo.getAttribute('src') !== it.img) {
        photo.src = it.img;
        photo.alt = it.name + ' on model';
      }
      if (cityEl) cityEl.textContent = it.city;
      if (datesEl) { datesEl.textContent = it.dates || ''; datesEl.hidden = !it.dates; }
      title.textContent = it.name;
      if (price) price.textContent = it.price;
      buy.href = utm(it.buy);
      buy.setAttribute('aria-label', 'Buy ' + it.name);
      // City hoodie card (only for cities with an EU race-day hoodie in eu-config.json).
      if (hdBox) {
        var hd = it.hoodie;
        hdBox.hidden = !hd;
        if (hd) {
          if (hdImg) { if (hdImg.getAttribute('src') !== hd.img) hdImg.src = hd.img; hdImg.alt = hd.name + ' on model'; }
          if (hdImgLink) hdImgLink.href = utm(hd.buy);
          if (hdName) hdName.textContent = hd.name;
          if (hdPrice) hdPrice.textContent = hd.price;
          if (hdBuy) { hdBuy.href = utm(hd.buy); hdBuy.setAttribute('aria-label', 'Buy ' + hd.name); }
        }
      }
      var btns = chipsEl.querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i].getAttribute('data-wb') === it.key;
        btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
        if (on && scrollChip && chipsEl.scrollWidth > chipsEl.clientWidth) {
          chipsEl.scrollTo({ left: btns[i].offsetLeft - (chipsEl.clientWidth - btns[i].offsetWidth) / 2, behavior: 'smooth' });
        }
      }
    };
    chipsEl.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-wb]');
      if (b) selectWb(b.getAttribute('data-wb'), false);
    });
    // Initial chip: ?race=<slug> -> that race's windbreaker; else #wb-<key>; else next upcoming race's windbreaker.
    var initial = null;
    try {
      var r = (new URLSearchParams(location.search).get('race') || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]/g, '');
      if (r && WD.raceMap[r]) initial = WD.raceMap[r];
    } catch (_) {}
    var h = (location.hash || '').replace(/^#/, '');
    if (!initial && /^wb-/.test(h) && byKey[h.slice(3)]) initial = h.slice(3);
    if (!initial) {
      var d = new Date(), today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      var lis = document.querySelectorAll('#calRail .Cal__item');
      for (var j = 0; j < lis.length; j++) {
        if (lis[j].getAttribute('data-end') >= today) { initial = lis[j].getAttribute('data-wb'); break; }
      }
    }
    selectWb(initial || WD.fallback, true);
  }

  // Calendar "windbreaker" links: select that chip in the module, then scroll to the module.
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest('a[data-wb]');
    if (!t) return;
    ev.preventDefault();
    selectWb(t.getAttribute('data-wb'), true);
    var mod = document.getElementById('eu-windbreakers');
    if (mod) mod.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });

  // Race calendar: hide finished races, flag races on this week, scroll buttons.
  var d = new Date(), today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  document.querySelectorAll('#calRail .Cal__item').forEach(function (li) {
    var s = li.getAttribute('data-start'), e = li.getAttribute('data-end');
    if (e < today) li.remove();
    else if (s <= today) li.classList.add('Cal__item--now');
  });
  var rail = document.getElementById('calRail');
  function step(dir) { rail.scrollBy({ left: dir * rail.clientWidth * 0.8, behavior: 'smooth' }); }
  var p = document.getElementById('calPrev'), n = document.getElementById('calNext');
  if (p) p.addEventListener('click', function () { step(-1); });
  if (n) n.addEventListener('click', function () { step(1); });

  // Pass UTM tags (captured by utm.js) through to every Fourthwall link.
  if (window.apexUtmUrl) {
    document.querySelectorAll('a[href*="fourthwall.com"]').forEach(function (a) { a.href = window.apexUtmUrl(a.href); });
  }
})();
