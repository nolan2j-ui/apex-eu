#!/usr/bin/env python3
"""Builds index.html + sitemap.xml from eu-config.json (single source of truth for Buy URLs, calendar, prices).
Usage: python3 build.py"""
import json, html, datetime, os
C = json.load(open('eu-config.json', encoding='utf-8'))
e = html.escape
IMG_V = '?v=20261209eu4'  # bump when card photos change (GitHub Pages caches images 10 min)

def price_html(price, indent, pid=''):
    # EU home shows no USD figures: the price line is only written when a price is set in eu-config.json.
    if not price: return ''
    return f'{indent}<p class="Price"{pid}>{e(price)}</p>\n'  # bump when card photos change (GitHub Pages caches images 10 min)
MON = {m: i for i, m in enumerate(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], 1)}

def iso_range(s):
    a, b = s.split('–'); y = int(b.split()[-1])
    bd, bm = int(b.split()[0]), MON[b.split()[1]]
    ap = a.split(); ad = int(ap[0]); am = MON[ap[1]] if len(ap) > 1 else bm
    return datetime.date(y, am, ad).isoformat(), datetime.date(y, bm, bd).isoformat()

def card(p, wb=False, lazy=True):
    k = p['key']; pid = ('wb-' if wb else 'gear-') + k
    load = ' loading="lazy" decoding="async"' if lazy else ' decoding="async"'
    alt = e(p['name'] + (' ' + p['kind'].lower() if p.get('kind') else '')) + ' on model'
    kind = '<p class="Card__kind">' + e(p['kind']) + '</p>' if p.get('kind') else ''
    b = e(p['buy'])
    return f'''
          <article class="Card" id="{pid}">
            <div class="Card__media"><a class="Card__hit" href="{b}" aria-label="{e(p['name'])}">
              <img class="Card__img" src="images/{k}.webp{IMG_V}" alt="{alt}" width="800" height="1067"{load}>
              <img class="Card__img Card__img--b" src="images/{k}-b.webp{IMG_V}" alt="{e(p['name'])} back view on model" width="800" height="1067" loading="lazy" decoding="async">
            </a></div>
            <div class="Card__body">
              {kind}
              <h3><a href="{b}">{e(p['name'])}</a></h3>
{price_html(p['price'], '              ')}              <small class="CurNote">Charged in your local currency at checkout</small>
              <a class="Btn Btn--cobalt Card__buy" href="{b}" aria-label="Buy {e(p['name'])}">Buy</a>
            </div>
          </article>'''

wb_keys = [p['key'] for p in C['windbreakers']]
FALLBACK = C.get('windbreakerFallback', 'europe-tour')
assert FALLBACK in wb_keys, 'windbreakerFallback must be a windbreaker key'

def race_wb(r):
    return r['wb'] if r.get('wb') in wb_keys else FALLBACK

# windbreaker toggle module data: each chip shows that windbreaker's own -eu listing front on-model photo ('photo');
# missing photo -> Tour photo (never another city's). Initial <img> = default chip (next upcoming race's windbreaker).
THUMB = C.get('windbreakerThumbnail', {})
def wb_photo(p):
    ph = p.get('photo')
    if ph and os.path.exists(f"images/{ph}.webp"): return ph
    return 'wb-europe-tour'
dates_by_wb = {}
for r in C['calendar']:
    if race_wb(r) != FALLBACK or r.get('wb') == FALLBACK: dates_by_wb.setdefault(race_wb(r), []).append(r['dates'])
wb_items = [{'key': p['key'], 'city': p['city'], 'name': p['name'], 'price': p['price'], 'buy': p['buy'],
             'img': f"images/{wb_photo(p)}.webp{IMG_V}", 'dates': p.get('datesLabel') or ' · '.join(dates_by_wb.get(p['key'], []))} for p in C['windbreakers']]
# optional city hoodie (19 EU race-day hoodies): shown as a second product card under the windbreaker in the toggle module
hoodie_by_key = {}
for p in C['windbreakers']:
    h = p.get('hoodie')
    if h and os.path.exists(f"images/{h['photo']}.webp"):
        hoodie_by_key[p['key']] = {'name': h['name'], 'price': h['price'], 'buy': h['buy'], 'img': f"images/{h['photo']}.webp{IMG_V}"}
for it in wb_items:
    if it['key'] in hoodie_by_key: it['hoodie'] = hoodie_by_key[it['key']]
race_map = {}
for r in C['calendar']:
    for slug in [r['slug']] + r.get('aliases', []):
        race_map[slug] = race_wb(r)
wbdata = json.dumps({'items': wb_items, 'raceMap': race_map, 'fallback': FALLBACK}, ensure_ascii=False).replace('</', '<\\/')
# initial photo: default chip = next upcoming race's windbreaker (same rule as eu.js), else fallback
_today = datetime.date.today().isoformat()
_init_key = next((race_wb(r) for r in C['calendar'] if iso_range(r['dates'])[1] >= _today), FALLBACK)
_init_item = next((it for it in wb_items if it['key'] == _init_key), wb_items[0])
init_hd = hoodie_by_key.get(_init_key)
first = _init_item
thumb_front = _init_item['img']
chips = ''.join(f'<button type="button" data-wb="{e(p["key"])}" aria-pressed="false">{e(p["city"])}</button>' for p in C['windbreakers'])
gear_cards = ''.join(card(p) for p in C['gear'])
cal = ''
for r in C['calendar']:
    s, en = iso_range(r['dates']); own = r.get('wb') in wb_keys
    wb = r['wb'] if own else FALLBACK
    tag = f'<em><a href="#eu-windbreakers" data-wb="{e(wb)}">{"City windbreaker" if own else "Tour windbreaker"}</a></em>'
    if own and wb in hoodie_by_key:
        tag += f'<em><a href="#eu-windbreakers" data-wb="{e(wb)}">Hoodie</a></em>'
    cal += f'''
          <li class="Cal__item{' Cal__item--wb' if own else ''}" id="race-{r['slug']}" data-start="{s}" data-end="{en}" data-wb="{e(wb)}"><small>{e(r['country'])}</small><strong>{e(r['city'])}</strong><span>{e(r['dates'])}</span>{tag}</li>'''

FAST = C.get('canBeMadeInEurope', {})
def fast_row(exclude=None, cls=''):
    if not FAST.get('enabled'): return ''
    gear = {p['key']: p for p in C['gear']}
    items = [gear[k] for k in FAST['items'] if k in gear and k != exclude][:3]
    if not items: return ''
    li = ''.join(f'<a class="Fast__item" href="{e(p["buy"])}"><img src="images/{p["key"]}-t.webp{IMG_V}" alt="{e(p["name"])} tee on model" width="120" height="160" loading="lazy" decoding="async"><span><strong>{e(p["name"])}</strong><small>{e(p["price"]) + ' · ' if p["price"] else ''}Buy</small></span></a>' for p in items)
    return f'<div class="Fast{cls}"><p class="Fast__label">{e(FAST["label"])}<small> {e(FAST["note"])}</small></p><div class="Fast__row">{li}</div></div>'

# spotlight data for ?race=<slug>
prod = {p['key']: dict(p, group='wb') for p in C['windbreakers']}
prod.update({p['key']: dict(p, group='gear') for p in C['gear']})
races = {}
for r in C['calendar']:
    # spotlight always matches the race's calendar windbreaker link: own -eu windbreaker ('wb') or the Tour windbreaker fallback
    p = prod[race_wb(r)]
    # spotlight photo = that windbreaker's own -eu listing front on-model photo (Tour photo if it has none)
    img_key = wb_photo(p) if p.get('group') == 'wb' else p['key']
    if not os.path.exists(f"images/{img_key}.webp"): img_key = 'wb-europe-tour'
    entry = {'city': r['city'], 'dates': r['dates'], 'name': p['name'], 'kind': p.get('kind', 'Windbreaker'),
             'price': p['price'], 'img': f"images/{img_key}.webp{IMG_V}", 'buy': p['buy'], 'fast': fast_row(exclude=p['key'], cls=' Fast--spot'), 'cal': r['slug']}
    for slug in [r['slug']] + r.get('aliases', []):
        races[slug] = entry
racedata = json.dumps(races, ensure_ascii=False).replace('</', '<\\/')

LOGO = '<span class="Wordmark__logo" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 2.5L21 20.5H16.6L12 11.2L7.4 20.5H3L12 2.5Z" fill="#FFFFFF"/><path d="M8.8 15.8H15.2L16.7 18.8H7.3L8.8 15.8Z" fill="#0066ff"/></svg></span><span class="Wordmark__text"><strong>Apex</strong><span>Hybrid Co</span></span>'
TITLE = 'Apex Hybrid Co EU | Race Day Windbreakers and Race Gear for Europe'
DESC = C.get('copy', {}).get('description') or 'Apex Hybrid Co for Europe: Race Day Windbreakers for HYRX races across Europe, plus tees and hoodies for hybrid racing.'
US = e(C['usSite']); ALL = e(C['shopAllEU'])
SPOT_JS = """(function(){function spot(){try{var r=new URLSearchParams(location.search).get('race');if(!r)return;r=r.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9-]/g,'');var d=JSON.parse(document.getElementById('raceData').textContent)[r];if(!d)return;var s=document.getElementById('raceSpot');s.innerHTML='<div class="Wrap Spot__in"><a class="Spot__img" href="'+d.buy+'"><img src="'+d.img+'" alt="'+d.name+' on model" width="800" height="1067" decoding="async"></a><div class="Spot__txt"><p class="Eyebrow">Racing '+d.city+' &middot; '+d.dates+'</p><h2>'+d.name+'</h2>'+(d.price?'<p class="Price">'+d.price+'</p>':'')+'<small class="CurNote">Charged in your local currency at checkout</small><a class="Btn Btn--cobalt Btn--lg" href="'+d.buy+'">Buy</a></div></div><div class="Wrap">'+(d.fast||'')+'</div>';s.hidden=false;document.documentElement.classList.add('has-race');var li=document.getElementById('race-'+(d.cal||r));if(li)li.classList.add('Cal__item--pick');if(window.apexUtmUrl){var fl=s.querySelectorAll('a[href*="fourthwall.com"]');for(var k=0;k<fl.length;k++)fl[k].href=window.apexUtmUrl(fl[k].href);}}catch(_){}}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',spot);else spot();})();"""

HEAD = f'''<!doctype html>
<html lang="en-150">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(TITLE)}</title>
<meta name="description" content="{e(DESC)}">
<link rel="canonical" href="https://eu.apexhybridco.com/">
<link rel="alternate" hreflang="en-US" href="https://www.apexhybridco.com/">
<link rel="alternate" hreflang="en-150" href="https://eu.apexhybridco.com/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Apex Hybrid Co">
<meta property="og:title" content="{e(TITLE)}">
<meta property="og:description" content="{e(DESC)}">
<meta property="og:url" content="https://eu.apexhybridco.com/">
<meta property="og:image" content="https://eu.apexhybridco.com/images/london.webp">
<link rel="icon" href="favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="eu.css?v=20261210hd1">
</head>
<body id="top">
  <header class="SiteHead">
    <div class="Wrap SiteHead__row">
      <div class="Brand">
        <a class="Wordmark" href="/" aria-label="Apex Hybrid Co EU home">{LOGO}</a>
        <span class="EUTag" aria-label="EU store">EU</span>
      </div>
      <a class="USLink" href="{US}">Shop US site &rarr;</a>
    </div>
  </header>
  <section class="Spot" id="raceSpot" aria-label="Your race" hidden></section>
  <script type="application/json" id="raceData">{racedata}</script>
  <script>{SPOT_JS}</script>
'''
BODY = f'''
  <main>
    <section class="EUHero">
      <div class="Wrap EUHero__in">
        <p class="Eyebrow">Apex Hybrid Co Europe · 2026 / 2027 Season</p>
        <h1>Built for Europe's race season</h1>
        <p class="Dek">{e(C.get("copy", {}).get("heroDek") or "Race gear for European athletes: Race Day Windbreakers for HYRX races across Europe, plus race tees and hoodies for every start line.")}</p>
        <div class="EUHero__cta">
          <a class="Btn Btn--cobalt Btn--lg" href="{ALL}">Shop all EU gear</a>
          <a class="Btn Btn--ghost Btn--lg" href="#eu-windbreakers">City windbreakers &amp; hoodies</a>
          <a class="Btn Btn--ghost Btn--lg" href="#eu-calendar">Race calendar</a>
        </div>
        <ul class="EUHero__notes"><li>EU VAT and duties included at checkout</li><li>Charged in your local currency</li><li>Made to order</li></ul>
      </div>
    </section>

    <section class="Sec Sec--dark" id="eu-windbreakers" aria-label="EU Race Day Windbreakers and Hoodies">
      <div class="Wrap">
        <div class="SectionHead">
          <h2>EU city windbreakers &amp; hoodies.</h2>
          <p>Pick your race city. Every Buy button checks out through our Fourthwall store.</p>
        </div>
        <div class="Wb" id="wbModule">
          <div class="Wb__media">
            <div class="Wb__photo" id="wbPhoto">
              <img class="Wb__img" id="wbFront" src="{thumb_front}" alt="{e(_init_item['name'])} on model" width="800" height="1067" decoding="async">
            </div>
            <div class="Wb__chips" id="wbChips" role="group" aria-label="Choose a city">{chips}</div>
          </div>
          <div class="Wb__txt">
            <p class="Eyebrow" id="wbCity">{e(first['city'])}</p>
            <h3 id="wbTitle">{e(first['name'])}</h3>
            <p class="Wb__dates" id="wbDates">{e(first['dates'])}</p>
{price_html(first['price'], '            ', ' id="wbPrice"')}            <small class="CurNote">Charged in your local currency at checkout</small>
            <a class="Btn Btn--cobalt Btn--lg Wb__buy" id="wbBuy" href="{e(first['buy'])}">Buy</a>
            <div class="WbHd" id="wbHd"{'' if init_hd else ' hidden'}>
              <a class="WbHd__img" id="wbHdImgLink" href="{e(init_hd['buy']) if init_hd else '#'}" tabindex="-1" aria-hidden="true"><img id="wbHdImg" src="{init_hd['img'] if init_hd else 'images/hd-lyon.webp' + IMG_V}" alt="{e(init_hd['name']) + ' on model' if init_hd else ''}" width="800" height="1067" loading="lazy" decoding="async"></a>
              <div class="WbHd__txt">
                <p class="WbHd__kind">Hoodie</p>
                <p class="WbHd__name" id="wbHdName">{e(init_hd['name']) if init_hd else ''}</p>
{price_html(init_hd['price'] if init_hd else '', '                ', ' id="wbHdPrice"')}                <a class="Btn Btn--ghost WbHd__buy" id="wbHdBuy" href="{e(init_hd['buy']) if init_hd else '#'}">Buy hoodie</a>
              </div>
            </div>
          </div>
        </div>
        <script type="application/json" id="wbData">{wbdata}</script>
        {fast_row()}
      </div>
    </section>

    <section class="Sec Cal" id="eu-calendar" aria-label="EU race calendar">
      <div class="Wrap">
        <div class="SectionHead">
          <h2>EU race calendar.</h2>
          <div class="Cal__tools"><button type="button" id="calPrev" aria-label="Earlier races">&larr;</button><button type="button" id="calNext" aria-label="Later races">&rarr;</button></div>
        </div>
        <ol class="Cal__rail" id="calRail">{cal}
        </ol>
        <p class="Cal__src">Upcoming HYROX races in Europe and the UK, from the official race finder: <a href="https://hyrox.com/find-my-race/">hyrox.com/find-my-race</a>. Dates can move, so confirm on the event page.</p>
      </div>
    </section>

    <section class="Sec More" id="more-gear" aria-label="More gear">
      <div class="Wrap">
        <div class="SectionHead">
          <h2>More gear.</h2>
          <p>Race tees and hoodies that fit any start line.</p>
        </div>
        <div class="EUGrid">{gear_cards}
        </div>
        <div class="More__cta"><a class="Btn Btn--cobalt Btn--lg" href="{ALL}">Shop all EU gear</a></div>
      </div>
    </section>

    <section class="Ship" aria-label="Shipping and fit">
      <div class="Wrap Ship__in">
        <div>
          <strong>Ships to the EU</strong>
          <p>EU VAT and duties included at checkout. UK orders may owe duty on delivery.</p>
        </div>
        <div class="Ship__links">
          <a class="Btn Btn--ghost" href="https://www.apexhybridco.com/size-guide.html">Size guide</a>
          <a class="Btn Btn--ghost" href="https://www.apexhybridco.com/shipping.html">Shipping details</a>
        </div>
      </div>
    </section>
  </main>

  <footer class="SiteFooter">
    <div class="Wrap FootGrid">
      <div>
        <a class="Wordmark" href="/" aria-label="Apex Hybrid Co EU home">{LOGO}</a>
        <p>Apex Hybrid Co Europe</p>
      </div>
      <div>
        <h4>Follow</h4>
        <a class="FootLink" href="https://www.instagram.com/apexhybridofficial/">Instagram @apexhybridofficial</a>
      </div>
      <div>
        <h4>Main site</h4>
        <a class="FootLink" href="https://www.apexhybridco.com/">apexhybridco.com</a>
        <a class="FootLink" href="{US}">Shop US site</a>
      </div>
    </div>
    <div class="Wrap Fine">Apex Hybrid Co is an independent athletic brand for hybrid racing and recovery. Not affiliated with or endorsed by HYROX World GmbH. HYROX is a registered trademark of its owner. Secure checkout and fulfillment by Fourthwall.</div>
  </footer>
<script src="utm.js?v=20261209eu"></script>
<script src="eu.js?v=20261213usd" defer></script>
<script data-goatcounter="https://apexhybridco.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>
</body>
</html>
'''
open('index.html', 'w', encoding='utf-8').write(HEAD + BODY)
today = datetime.date.today().isoformat()
open('sitemap.xml', 'w').write(f'''<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>https://eu.apexhybridco.com/</loc>
    <lastmod>{today}</lastmod>
    <xhtml:link rel="alternate" hreflang="en-150" href="https://eu.apexhybridco.com/"/>
    <xhtml:link rel="alternate" hreflang="en-US" href="https://www.apexhybridco.com/"/>
  </url>
</urlset>
''')
print('built', len(HEAD + BODY), 'bytes')
