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
{price_html(p['price'], '              ')}              <a class="Btn Btn--cobalt Card__buy" href="{b}" aria-label="Buy {e(p['name'])}">Buy</a>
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
# initial photo: default chip = next upcoming race's windbreaker (same rule as eu.js), else fallback
_today = datetime.date.today().isoformat()
_init_key = next((race_wb(r) for r in C['calendar'] if iso_range(r['dates'])[1] >= _today), FALLBACK)
_init_item = next((it for it in wb_items if it['key'] == _init_key), wb_items[0])
init_hd = hoodie_by_key.get(_init_key)
first = _init_item
thumb_front = _init_item['img']
wb_options = ''.join(f'<option value="{e(it["key"])}"' + (' selected' if it['key'] == _init_item['key'] else '') + f'>{e(it["city"])}</option>' for it in wb_items)
hd_items = [dict(it['hoodie'], key=it['key'], city=it['city'], dates=it['dates']) for it in wb_items if it.get('hoodie')]
# initial hoodie: default windbreaker's city if it has a hoodie, else the next upcoming race (by date) whose city has a hoodie
_init_hd_key = _init_item['key'] if _init_item['key'] in hoodie_by_key else next((race_wb(r) for r in C['calendar'] if iso_range(r['dates'])[1] >= _today and race_wb(r) in hoodie_by_key), hd_items[0]['key'])
init_hd = next(h for h in hd_items if h['key'] == _init_hd_key)
hd_options = ''.join(f'<option value="{e(h["key"])}"' + (' selected' if h['key'] == _init_hd_key else '') + f'>{e(h["city"])}</option>' for h in hd_items)
# race slug -> calendar element id (for highlighting the picked race); aliases included
slug_cal = {}
for r in C['calendar']:
    for slug in [r['slug']] + r.get('aliases', []):
        slug_cal[slug] = r['slug']
wbdata = json.dumps({'items': wb_items, 'hoodies': hd_items, 'raceMap': race_map, 'slugCal': slug_cal, 'fallback': FALLBACK}, ensure_ascii=False).replace('</', '<\\/')
gear_cards = ''.join(card(p) for p in C['gear'])
cal = ''
for r in C['calendar']:
    s, en = iso_range(r['dates']); own = r.get('wb') in wb_keys
    wb = r['wb'] if own else FALLBACK
    tag = f'<em><a href="#eu-windbreakers" data-wb="{e(wb)}">{"City windbreaker" if own else "Tour windbreaker"}</a></em>'
    if own and wb in hoodie_by_key:
        tag += f'<em><a href="#eu-windbreakers" data-wb="{e(wb)}" data-pick="hd">Hoodie</a></em>'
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
HEAD = f'''<!doctype html>
<html lang="en-150" data-apex-region="eu">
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
<link rel="stylesheet" href="eu.css?v=20261219city">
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
'''
BODY = f'''
  <main>
    <section class="EUHero">
      <div class="Wrap EUHero__in">
        <p class="Eyebrow">Apex Hybrid Co Europe · 2026 / 2027 Season</p>
        <h1>Built for Europe's race season</h1>
        <p class="Dek">{e(C.get("copy", {}).get("heroDek") or "Race gear for European athletes: Race Day Windbreakers for HYRX races across Europe, plus race tees and hoodies for every start line.")}</p>
        <div class="EUHero__cta">
          <a class="Btn Btn--cobalt Btn--lg" href="#eu-windbreakers">Shop all EU gear</a>
          <a class="Btn Btn--ghost Btn--lg" href="#eu-windbreakers">City windbreakers &amp; hoodies</a>
        </div>
        <ul class="EUHero__notes"><li>EU VAT and duties included at checkout</li><li>Charged in your local currency at checkout</li><li>Made to order</li></ul>
      </div>
    </section>

    <section class="Sec Sec--dark" id="eu-windbreakers" aria-label="EU Race Day Windbreakers and Hoodies">
      <div class="Wrap">
        <div class="SectionHead">
          <h2>City race day gear.</h2>
          <p>Choose your race city on each piece.</p>
        </div>
        <p class="RacePick" id="racePick" hidden></p>
        <div class="CityPair" id="wbModule">
          <article class="CityCard" id="wbCard">
            <a class="CityCard__media" id="wbPhoto" href="{e(first['buy'])}" tabindex="-1" aria-hidden="true">
              <img class="CityCard__img" id="wbFront" src="{thumb_front}" alt="{e(_init_item['name'])} on model" width="800" height="1067" decoding="async">
            </a>
            <div class="CityCard__body">
              <p class="Card__kind">Race Day Windbreaker</p>
              <h3 id="wbTitle">{e(first['name'])}</h3>
              <p class="CityCard__dates" id="wbDates"{'' if first['dates'] else ' hidden'}>{e(first['dates'])}</p>
{price_html(first['price'], '              ', ' id="wbPrice"')}              <div class="CitySel">
                <label for="wbCity">City</label>
                <select id="wbCity" name="wb-city">{wb_options}</select>
              </div>
              <a class="Btn Btn--cobalt Btn--lg CityCard__buy" id="wbBuy" href="{e(first['buy'])}" aria-label="Buy {e(first['name'])}">Buy</a>
            </div>
          </article>
          <article class="CityCard" id="hdCard">
            <a class="CityCard__media" id="hdPhoto" href="{e(init_hd['buy'])}" tabindex="-1" aria-hidden="true">
              <img class="CityCard__img" id="hdFront" src="{init_hd['img']}" alt="{e(init_hd['name'])} on model" width="800" height="1067" decoding="async">
            </a>
            <div class="CityCard__body">
              <p class="Card__kind">Race Day Hoodie</p>
              <h3 id="hdTitle">{e(init_hd['name'])}</h3>
              <p class="CityCard__dates" id="hdDates"{'' if init_hd['dates'] else ' hidden'}>{e(init_hd['dates'])}</p>
{price_html(init_hd['price'], '              ', ' id="hdPrice"')}              <div class="CitySel">
                <label for="hdCity">City</label>
                <select id="hdCity" name="hd-city">{hd_options}</select>
              </div>
              <a class="Btn Btn--cobalt Btn--lg CityCard__buy" id="hdBuy" href="{e(init_hd['buy'])}" aria-label="Buy {e(init_hd['name'])}">Buy</a>
            </div>
          </article>
        </div>
        <script type="application/json" id="wbData">{wbdata}</script>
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
        <div class="More__cta"><a class="Btn Btn--cobalt Btn--lg" href="#eu-windbreakers">Shop all EU gear</a></div>
      </div>
    </section>

    <style id="dropAlertCss">.DropAlert{{padding:28px 0}}.DropAlert__box{{background:#0f172a;color:#fff;border-radius:18px;padding:20px 18px;max-width:720px;margin:0 auto}}.DropAlert h2{{margin:0 0 4px;font-size:22px;letter-spacing:-.03em;color:#fff}}.DropAlert__dek{{margin:0 0 12px;color:#cbd5e1;font-size:14px;line-height:1.45}}.DropAlert__form{{display:grid;grid-template-columns:1fr;gap:8px}}.DropAlert__form label{{font-size:12px;font-weight:700}}.DropAlert__form select,.DropAlert__form input{{width:100%;min-height:48px;border:0;border-radius:12px;padding:0 14px;font:500 16px/1.2 "Inter Tight",Inter,system-ui,sans-serif;background:#fff;color:#0f172a}}.DropAlert__form button{{min-height:48px;border:0;border-radius:999px;background:#0066ff;color:#fff;font:700 15px/1 "Inter Tight",Inter,system-ui,sans-serif;cursor:pointer;margin-top:4px}}.DropAlert__msg{{margin:4px 0 0;font-size:13.5px;min-height:18px;color:#e2e8f0}}.DropAlert__msg.is-error{{color:#fca5a5}}.DropAlert__msg.is-ok a{{color:#fff;font-weight:700}}@media (min-width:720px){{.DropAlert__form{{grid-template-columns:1fr 1.4fr auto;align-items:end}}.DropAlert__form label{{grid-row:1}}.DropAlert__form select{{grid-column:1;grid-row:2}}.DropAlert__form input{{grid-column:2;grid-row:2}}.DropAlert__form button{{grid-column:3;grid-row:2;margin-top:0;padding:0 22px}}.DropAlert__msg{{grid-column:1/-1}}}}</style>
    <section class="DropAlert" id="drop-alert" aria-labelledby="dropAlertTitle">
    <div class="Wrap"><div class="DropAlert__box">
    <h2 id="dropAlertTitle">Get your city&#39;s drop alert</h2>
    <p class="DropAlert__dek">Leave your email and pick your city. We will let you know when that city's Race Day drop is featured.</p>
    <form class="DropAlert__form" data-region="eu" data-source="site" novalidate>
    <label for="dropAlertCity">City</label>
    <select id="dropAlertCity" name="city"><option value="any">Any city</option><option value="paris-eiffel">Paris Eiffel</option><option value="gent">Gent</option><option value="manchester">Manchester</option><option value="amsterdam">Amsterdam</option><option value="verona">Verona</option><option value="toulouse">Toulouse</option><option value="vienna">Vienna</option><option value="mechelen">Mechelen</option><option value="glasgow">Glasgow</option><option value="madrid">Madrid</option><option value="copenhagen">Copenhagen</option><option value="rotterdam">Rotterdam</option><option value="warsaw">Warsaw</option><option value="paris-grand-palais">Paris Grand Palais</option><option value="cologne">Cologne</option><option value="malaga">Málaga</option><option value="london-olympia">London Olympia</option><option value="lyon">Lyon</option><option value="cardiff">Cardiff</option><option value="rimini">Rimini</option><option value="europe-tour">Europe 26/27 Tour</option><option value="stockholm">Stockholm</option><option value="frankfurt">Frankfurt</option></select>
    <label for="dropAlertEmail">Email</label>
    <input id="dropAlertEmail" type="email" name="email" autocomplete="email" inputmode="email" placeholder="you@email.com" required />
    <button type="submit">Notify me</button>
    <p class="DropAlert__msg" role="status" aria-live="polite"></p>
    </form>
    </div></div>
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
<script src="eu.js?v=20261219cut" defer></script>
<script src="drop-alert.js?v=20261220alert" defer></script>
<script src="native-cart.js?v=20261220cart" defer></script>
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
