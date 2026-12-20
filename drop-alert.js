/* Apex City Drop-Alert email capture (US + EU).
   A signup is: (1) validated in the browser, (2) POSTed as JSON {email, city, region, source, page, ts} to the
   Apex drop-alert endpoint, which stores it durably in a private Vercel Blob store, (3) counted as a GoatCounter
   event drop-alert/signup/<city>/<source> (no email in the event), and (4) kept in this browser's localStorage.
   Only if the network request fails does the form fall back to a pre-filled email to apexhybridco@gmail.com. */
(function () {
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var TO = 'apexhybridco@gmail.com';
  var ENDPOINT = window.APEX_DROP_ALERT_ENDPOINT || 'https://apex-storefront-proxy-stoopline.vercel.app/api/drop-alert';

  function track(path, title) {
    var tries = 0, t = setInterval(function () {
      tries++;
      if (window.goatcounter && window.goatcounter.count) { clearInterval(t); try { window.goatcounter.count({ path: path, title: title, event: true }); } catch (_) {} }
      else if (tries > 40) clearInterval(t);
    }, 250);
  }
  function clean(s) { return String(s || 'any').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40); }

  /* First-touch traffic source, shared with native-cart.js via sessionStorage "apex_src". */
  function normSource(raw) {
    var s = String(raw || '').toLowerCase();
    if (!s) return '';
    if (/tiktok/.test(s)) return 'tiktok';
    if (/instagram|instagr\.am|(^|[^a-z])ig([^a-z]|$)/.test(s)) return 'instagram';
    if (/pinterest|pin\.it/.test(s)) return 'pinterest';
    if (/google/.test(s)) return 'google';
    if (/facebook|fb\.com|fb\.me/.test(s)) return 'facebook';
    if (/youtube|youtu\.be/.test(s)) return 'youtube';
    if (/bing/.test(s)) return 'bing';
    return s.replace(/^(www|m|l|lm)\./, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }
  function trafficSource() {
    var saved = '';
    try { saved = sessionStorage.getItem('apex_src') || ''; } catch (_) {}
    if (saved) return saved;
    var src = '';
    try {
      var q = new URLSearchParams(location.search);
      src = normSource(q.get('utm_source') || q.get('ref') || '');
      if (!src) { try { src = normSource((JSON.parse(sessionStorage.getItem('apex_utm') || '{}') || {}).utm_source); } catch (_) {} }
      if (!src && document.referrer) {
        var h = new URL(document.referrer).hostname;
        if (h && h !== location.hostname && !/(^|\.)apexhybridco\.com$/.test(h)) src = normSource(h);
      }
      if (!src && location.pathname.indexOf('/ig') === 0) src = 'instagram';
    } catch (_) {}
    if (!src) src = 'direct';
    try { sessionStorage.setItem('apex_src', src); } catch (_) {}
    return src;
  }
  trafficSource();

  function init(form) {
    var region = form.getAttribute('data-region') || 'us';
    var formSource = form.getAttribute('data-source') || (location.pathname.indexOf('/ig') === 0 ? 'ig' : 'site');
    var email = form.querySelector('input[type=email]');
    var city = form.querySelector('select, input[name=city]');
    var msg = form.querySelector('.DropAlert__msg');
    if (!email || !msg) return;

    function prefill() {
      if (!city) return;
      var q = new URLSearchParams(location.search);
      var want = (q.get('city') || q.get('race') || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
      if (!want) return;
      for (var i = 0; i < city.options.length; i++) {
        if (city.options[i].value === want) { city.selectedIndex = i; return; }
      }
    }
    prefill();
    window.addEventListener('apex:city', function (ev) {
      if (!city || !ev.detail) return;
      for (var i = 0; i < city.options.length; i++) if (city.options[i].value === ev.detail) { city.selectedIndex = i; return; }
    });

    function cityLabel(cityVal) {
      if (city && city.options && city.selectedIndex >= 0) return city.options[city.selectedIndex].text;
      return cityVal === 'any' ? 'every city' : cityVal;
    }

    function showOk(cityVal) {
      var label = cityLabel(cityVal);
      msg.textContent = cityVal === 'any' ? "You're on the list for every city drop." : "You're on the list for " + label + ".";
      msg.className = 'DropAlert__msg is-ok';
      email.value = '';
    }

    function showFallback(val, cityVal) {
      var cityName = cityLabel(cityVal);
      var subject = 'Drop alert: ' + cityName;
      var body = 'Please add ' + val + ' to the ' + cityName + ' Race Day drop alert list (' + region.toUpperCase() + ').';
      msg.innerHTML = '';
      msg.appendChild(document.createTextNode('Almost done: '));
      var a = document.createElement('a');
      a.href = 'mailto:' + TO + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      a.textContent = 'tap here to confirm your ' + cityName + ' drop alert by email';
      msg.appendChild(a);
      msg.appendChild(document.createTextNode('.'));
      msg.className = 'DropAlert__msg is-ok';
    }

    var busy = false;
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (busy) return;
      var val = (email.value || '').trim();
      msg.className = 'DropAlert__msg';
      if (!EMAIL_RE.test(val)) {
        msg.textContent = 'Please enter a valid email address.';
        msg.classList.add('is-error');
        email.focus();
        return;
      }
      var cityVal = city ? city.value : 'any';
      region = form.getAttribute('data-region') || region;
      formSource = form.getAttribute('data-source') || formSource;
      var src = trafficSource();
      var rec = { email: val, city: cityVal, region: region, source: src === 'direct' ? formSource : src, page: location.pathname + location.search, ts: new Date().toISOString() };
      try {
        var saved = JSON.parse(localStorage.getItem('apex_drop_alerts') || '[]');
        saved.push(rec);
        localStorage.setItem('apex_drop_alerts', JSON.stringify(saved));
      } catch (_) {}

      var btn = form.querySelector('button[type=submit]');
      var btnText = btn ? btn.textContent : '';
      busy = true;
      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
      msg.textContent = 'Saving...';

      function done() { busy = false; if (btn) { btn.disabled = false; btn.textContent = btnText; } }

      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 12000) : null;
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(rec),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok && j && j.ok !== false, status: r.status, j: j }; });
      }).then(function (res) {
        if (timer) clearTimeout(timer);
        done();
        if (res.ok) {
          showOk(cityVal);
          track('drop-alert/signup/' + clean(cityVal) + '/' + clean(rec.source), 'Drop alert signup ' + cityVal + ' ' + rec.source);
        } else if (res.status === 400 && res.j && res.j.error === 'invalid_email') {
          msg.textContent = 'Please enter a valid email address.';
          msg.className = 'DropAlert__msg is-error';
          email.focus();
        } else {
          showFallback(val, cityVal);
        }
      }).catch(function () {
        if (timer) clearTimeout(timer);
        done();
        showFallback(val, cityVal);
      });
    });
  }

  function boot() { document.querySelectorAll('form.DropAlert__form').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
