(function () {
  var chips = document.querySelectorAll('.Chips button');
  var hlTimer;
  function focusCity(id) {
    var card = document.getElementById(id);
    if (!card) return;
    chips.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-target') === id ? 'true' : 'false'); });
    document.querySelectorAll('.Card.is-hl').forEach(function (c) { c.classList.remove('is-hl'); });
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
    card.classList.add('is-hl');
    clearTimeout(hlTimer);
    hlTimer = setTimeout(function () { card.classList.remove('is-hl'); }, 2600);
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-target]');
    if (!t) return;
    ev.preventDefault();
    focusCity(t.getAttribute('data-target'));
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
