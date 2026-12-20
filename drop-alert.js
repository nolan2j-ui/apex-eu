/* Apex City Drop-Alert email capture (US + EU).
   No form backend exists yet, so a signup is: (1) validated in the browser, (2) counted as a GoatCounter event
   (drop-alert/<region>/<city>, no email in the event), (3) kept in this browser's localStorage, and
   (4) offered as a pre-filled email to apexhybridco@gmail.com so the visitor can confirm it by sending.
   Set window.APEX_DROP_ALERT_ENDPOINT to a form endpoint later to POST {email, city, region, source, ts} instead. */
(function () {
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var TO = 'apexhybridco@gmail.com';

  function track(path, title) {
    var tries = 0, t = setInterval(function () {
      tries++;
      if (window.goatcounter && window.goatcounter.count) { clearInterval(t); try { window.goatcounter.count({ path: path, title: title, event: true }); } catch (_) {} }
      else if (tries > 40) clearInterval(t);
    }, 250);
  }
  function clean(s) { return String(s || 'any').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40); }

  function init(form) {
    var region = form.getAttribute('data-region') || 'us';
    var source = form.getAttribute('data-source') || (location.pathname.indexOf('/ig') === 0 ? 'ig' : 'site');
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

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var val = (email.value || '').trim();
      msg.className = 'DropAlert__msg';
      if (!EMAIL_RE.test(val)) {
        msg.textContent = 'Please enter a valid email address.';
        msg.classList.add('is-error');
        email.focus();
        return;
      }
      var cityVal = city ? city.value : 'any';
      var cityName = city && city.options ? city.options[city.selectedIndex].text : cityVal;
      var rec = { email: val, city: cityVal, region: region, source: source, ts: new Date().toISOString() };
      try {
        var saved = JSON.parse(localStorage.getItem('apex_drop_alerts') || '[]');
        saved.push(rec);
        localStorage.setItem('apex_drop_alerts', JSON.stringify(saved));
      } catch (_) {}
      track('drop-alert/' + clean(region) + '/' + clean(cityVal), 'Drop alert signup ' + region + ' ' + cityVal);

      var endpoint = window.APEX_DROP_ALERT_ENDPOINT;
      if (endpoint) {
        try {
          fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(rec) }).catch(function () {});
        } catch (_) {}
      }
      var subject = 'Drop alert: ' + cityName;
      var body = 'Please add ' + val + ' to the ' + cityName + ' Race Day drop alert list (' + region.toUpperCase() + ').';
      var href = 'mailto:' + TO + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      msg.innerHTML = '';
      msg.appendChild(document.createTextNode('Almost done: '));
      var a = document.createElement('a');
      a.href = href;
      a.textContent = 'tap here to confirm your ' + cityName + ' drop alert by email';
      msg.appendChild(a);
      msg.appendChild(document.createTextNode('.'));
      msg.classList.add('is-ok');
    });
  }

  function boot() { document.querySelectorAll('form.DropAlert__form').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
