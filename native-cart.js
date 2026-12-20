/* Apex native bag v2: Fourthwall Storefront API cart + slide-out drawer.
   - Auto-currency by region on US/NA (USD, CAD, MXN, GBP, EUR) with in-bag switcher; EU stays strictly EUR.
   - In-bag live cross-sells ("Complete your race kit") pulled from Fourthwall Storefront API.
   - Live sold-out & low-stock availability badges on size buttons.
   - In-bag promo code input + auto-passthrough from /checkout-code.js.
   - Live Fourthwall collection auto-sync for any [data-fw-collection] container.
   Storefront API calls go through the Apex Vercel proxy (server-side token, zero tokens in client code). */
(function () {
  if (window.ApexNativeCart) return;
  var API = "https://apex-storefront-proxy-stoopline.vercel.app/api/fw";
  var SHOP = "https://checkout.apexhybridco.com";
  var REGION = (document.documentElement.getAttribute("data-apex-region") || (/(^|\.)eu\.apexhybridco\.com$/.test(location.hostname) ? "eu" : "us"));
  var SUPPORTED_CUR = ["USD", "CAD", "MXN", "EUR", "GBP"];
  var CUR_KEY = "apex_fw_currency";
  var PROMO_KEY = "apex_fw_promo";
  var CART_KEY = "apex_fw_cart_" + REGION;
  var cache = {};
  var colCache = {};

  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (_) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (_) {} }

  function detectCurrency() {
    if (REGION === "eu") return "EUR";
    var saved = lsGet(CUR_KEY);
    if (saved && SUPPORTED_CUR.indexOf(saved) !== -1) return saved;
    try {
      var tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || "");
      var lang = (navigator.language || "").toLowerCase();
      if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Montreal|Regina|Whitehorse)/i.test(tz) || lang === "en-ca" || lang === "fr-ca") return "CAD";
      if (/^America\/(Mexico_City|Cancun|Monterrey|Tijuana|Merida|Chihuahua|Mazatlan|Hermosillo)/i.test(tz) || lang === "es-mx") return "MXN";
      if (/^Europe\/London$/i.test(tz) || lang === "en-gb") return "GBP";
    } catch (_) {}
    return "USD";
  }

  var CURRENCY = detectCurrency();

  function setCurrency(next) {
    if (REGION === "eu" || SUPPORTED_CUR.indexOf(next) === -1 || next === CURRENCY) return;
    CURRENCY = next;
    lsSet(CUR_KEY, next);
    cache = {};
    colCache = {};
    if (cartId()) {
      loadCart().then(function () { render(); loadUpsells(); }).catch(function () { render(); });
    } else {
      render();
      loadUpsells();
    }
    mountCollections();
    track("native-cart/currency/" + next);
  }

  function getPromo() {
    var fromCheckout = "";
    try { fromCheckout = (window.apexStoredCode && window.apexStoredCode()) || ssGet("apx_promo_code") || ""; } catch (_) {}
    var local = lsGet(PROMO_KEY) || "";
    return String(local || fromCheckout || "").trim().toUpperCase();
  }
  function setPromo(code) {
    code = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (code) {
      lsSet(PROMO_KEY, code);
      ssSet("apx_promo_code", code);
    } else {
      lsDel(PROMO_KEY);
      try { sessionStorage.removeItem("apx_promo_code"); } catch (_) {}
    }
    return code;
  }

  function track(path) {
    try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: path, title: path, event: true }); } catch (_) {}
  }

  /* First-touch traffic source (utm_source / ref / external referrer host), kept in sessionStorage so it
     survives navigation between /ig/, /calendar.html and the homepage. Shared with drop-alert.js. */
  function evClean(s, fb) { var v = String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60); return v || fb || "unknown"; }
  function normSource(raw) {
    var s = String(raw || "").toLowerCase();
    if (!s) return "";
    if (/tiktok/.test(s)) return "tiktok";
    if (/instagram|instagr\.am|(^|[^a-z])ig([^a-z]|$)/.test(s)) return "instagram";
    if (/pinterest|pin\.it/.test(s)) return "pinterest";
    if (/google/.test(s)) return "google";
    if (/facebook|fb\.com|fb\.me/.test(s)) return "facebook";
    if (/youtube|youtu\.be/.test(s)) return "youtube";
    if (/bing/.test(s)) return "bing";
    return s.replace(/^(www|m|l|lm)\./, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  }
  function trafficSource() {
    var saved = ssGet("apex_src");
    if (saved) return saved;
    var src = "";
    try {
      var q = new URLSearchParams(location.search);
      src = normSource(q.get("utm_source") || q.get("ref") || "");
      if (!src) { try { src = normSource((JSON.parse(ssGet("apex_utm") || "{}") || {}).utm_source); } catch (_) {} }
      if (!src && document.referrer) {
        var h = new URL(document.referrer).hostname;
        if (h && h !== location.hostname && !/(^|\.)apexhybridco\.com$/.test(h)) src = normSource(h);
      }
      if (!src && location.pathname.indexOf("/ig") === 0) src = "instagram";
    } catch (_) {}
    if (!src) src = "direct";
    ssSet("apex_src", src);
    return src;
  }
  trafficSource();
  function trackEvent(path, title) {
    var tries = 0;
    (function send() {
      tries++;
      if (window.goatcounter && window.goatcounter.count) { try { window.goatcounter.count({ path: path, title: title || path, event: true }); } catch (_) {} }
      else if (tries < 40) setTimeout(send, 250);
    })();
  }
  /* City for city products (e.g. chicago-race-day-hoodie -> chicago), otherwise the product slug. */
  function cityOrSlug(slug) {
    var s = evClean(slug, "unknown");
    var m = s.match(/^(.+?)-race-day-(hoodie|windbreaker|tee|jacket)(-eu)?$/);
    return m ? m[1] : s;
  }
  var SLUG_KEY = "apex_fw_vslug_" + REGION;
  function rememberSlug(variantId, slug) {
    if (!variantId || !slug) return;
    var map = {};
    try { map = JSON.parse(lsGet(SLUG_KEY) || "{}") || {}; } catch (_) {}
    map[variantId] = slug;
    var keys = Object.keys(map);
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach(function (k) { delete map[k]; });
    lsSet(SLUG_KEY, JSON.stringify(map));
  }
  function itemSlug(it) {
    var v = (it && it.variant) || {};
    if (v.product && v.product.slug) return v.product.slug;
    try { var map = JSON.parse(lsGet(SLUG_KEY) || "{}") || {}; if (v.id && map[v.id]) return map[v.id]; } catch (_) {}
    var nm = (v.product && v.product.name) || String(v.name || "").split(" - ")[0];
    return nm ? evClean(nm, "unknown") : "unknown";
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(p) {
    if (!p || p.value == null) return "";
    if (REGION === "eu") return ""; // EU store shows no prices; currency is set in EUR at checkout.
    var cur = p.currency || CURRENCY || "USD";
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur }).format(p.value); } catch (_) { return cur + " " + Number(p.value).toFixed(2); }
  }
  function api(path, opts) {
    opts = opts || {};
    var sep = path.indexOf("?") === -1 ? "" : "";
    var extra = opts.query ? "&" + opts.query : "";
    var url = API + "?path=" + encodeURIComponent("/v1" + path) + "&currency=" + encodeURIComponent(CURRENCY) + extra;
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
    return fetch(url, { method: opts.method || "GET", headers: opts.body ? { "Content-Type": "application/json" } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (timer) clearTimeout(timer); if (!r.ok) { var e = new Error("http_" + r.status); e.status = r.status; throw e; } return r.json(); })
      .catch(function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  /* ---------- cart state ---------- */
  var cart = null;
  function cartId() { return lsGet(CART_KEY); }
  function setCart(c) { cart = c; if (c && c.id) lsSet(CART_KEY, c.id); render(); return c; }
  function loadCart() {
    var id = cartId();
    if (!id) return Promise.resolve(null);
    return api("/carts/" + encodeURIComponent(id)).then(setCart).catch(function (e) {
      if (e && (e.status === 404 || e.status === 400)) { lsDel(CART_KEY); cart = null; render(); }
      return null;
    });
  }
  function ensureCart() {
    if (cart && cart.id) return Promise.resolve(cart);
    return loadCart().then(function (c) {
      if (c && c.id) return c;
      return api("/carts", { method: "POST", body: { items: [] } }).then(setCart);
    });
  }
  function addVariant(variantId, qty) {
    return ensureCart().then(function (c) {
      return api("/carts/" + encodeURIComponent(c.id) + "/add", { method: "POST", body: { items: [{ variantId: variantId, quantity: qty || 1 }] } });
    }).then(setCart).catch(function (e) {
      if (e && (e.status === 404 || e.status === 400) && cartId()) {
        lsDel(CART_KEY); cart = null;
        return api("/carts", { method: "POST", body: { items: [{ variantId: variantId, quantity: qty || 1 }] } }).then(setCart);
      }
      throw e;
    });
  }
  function changeQty(variantId, qty) {
    if (!cart || !cart.id) return Promise.resolve();
    var path = qty <= 0 ? "/remove" : "/change";
    var item = qty <= 0 ? { variantId: variantId } : { variantId: variantId, quantity: qty };
    return api("/carts/" + encodeURIComponent(cart.id) + path, { method: "POST", body: { items: [item] } }).then(setCart);
  }
  function count() {
    if (!cart || !cart.items) return 0;
    return cart.items.reduce(function (n, i) { return n + (Number(i.quantity) || 0); }, 0);
  }
  function checkoutUrl() {
    var id = cart && cart.id ? cart.id : cartId();
    if (!id) return null;
    var u = SHOP + "/cart/checkout?cartId=" + encodeURIComponent(id) + "&currency=" + encodeURIComponent(CURRENCY);
    try { if (window.apexUtmUrl) u = window.apexUtmUrl(u); } catch (_) {}
    var code = getPromo();
    if (code) u += "&promo=" + encodeURIComponent(code);
    return u;
  }

  /* ---------- product & collection lookup ---------- */
  function slugFromUrl(u) {
    var m = String(u || "").match(/fourthwall\.com\/(?:[a-z]{2}-[a-z]+\/)?products\/([a-z0-9][a-z0-9-]*)/i);
    return m ? m[1].toLowerCase() : null;
  }
  function getProduct(slug) {
    var key = CURRENCY + ":" + slug;
    if (cache[key]) return Promise.resolve(cache[key]);
    return api("/products/" + encodeURIComponent(slug)).then(function (p) { cache[key] = p; return p; });
  }
  function loadCollection(slug, size) {
    slug = slug || "all";
    size = Number(size) || 12;
    var key = CURRENCY + ":" + slug + ":" + size;
    if (colCache[key]) return Promise.resolve(colCache[key]);
    return api("/collections/" + encodeURIComponent(slug) + "/products", { query: "size=" + size })
      .then(function (d) {
        var list = (d && d.results) || [];
        colCache[key] = list;
        return list;
      });
  }
  function vSize(v) { return v && v.attributes && v.attributes.size && v.attributes.size.name ? String(v.attributes.size.name) : ""; }
  function vColor(v) { return v && v.attributes && v.attributes.color && v.attributes.color.name ? String(v.attributes.color.name) : ""; }
  function available(v) { return !(v && v.stock && v.stock.type === "LIMITED" && Number(v.stock.inStock) <= 0); }
  function lowStockCount(v) {
    if (v && v.stock && v.stock.type === "LIMITED") {
      var n = Number(v.stock.inStock);
      if (n > 0 && n <= 5) return n;
    }
    return 0;
  }

  /* ---------- UI ---------- */
  var root, panel, body, foot, upsellList = null;
  function css() {
    var st = document.createElement("style");
    st.textContent =
      ".ApexCart{position:fixed;inset:0;z-index:1000;display:none;font-family:\"Inter Tight\",Inter,system-ui,-apple-system,sans-serif;letter-spacing:-.01em}" +
      ".ApexCart.is-open{display:block}.ApexCart__bg{position:absolute;inset:0;background:rgba(15,23,42,.45)}" +
      ".ApexCart__panel{position:absolute;top:0;right:0;bottom:0;width:min(420px,100%);background:#fff;color:#0f172a;display:flex;flex-direction:column;box-shadow:-12px 0 40px rgba(15,23,42,.18)}" +
      ".ApexCart__head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid #e5e7eb}.ApexCart__head h2{margin:0;font-size:18px;letter-spacing:-.03em;margin-right:auto}" +
      ".ApexCart__cur{border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;border-radius:999px;padding:5px 10px;font:700 12px/1 inherit;cursor:pointer}" +
      ".ApexCart__x{border:0;background:#f1f5f9;width:36px;height:36px;border-radius:999px;font-size:17px;cursor:pointer;color:#0f172a;flex:0 0 auto}" +
      ".ApexCart__body{flex:1;overflow:auto;padding:14px 18px;-webkit-overflow-scrolling:touch}.ApexCart__foot{border-top:1px solid #e5e7eb;padding:12px 18px calc(14px + env(safe-area-inset-bottom,0px))}" +
      ".ApexCart__empty{color:#475569;font-size:14.5px;margin:14px 0}.ApexCart__line{display:grid;grid-template-columns:64px 1fr;gap:12px;padding:12px 0;border-bottom:1px solid #f1f5f9}" +
      ".ApexCart__line img{width:64px;height:80px;object-fit:cover;border-radius:8px;background:#f1f5f9}.ApexCart__name{margin:0;font-size:14px;font-weight:600;line-height:1.25}.ApexCart__var{margin:2px 0 8px;font-size:12.5px;color:#475569}" +
      ".ApexCart__qty{display:inline-flex;align-items:center;border:1px solid #cbd5e1;border-radius:999px}.ApexCart__qty button{border:0;background:transparent;width:34px;height:34px;font-size:17px;cursor:pointer;color:#0f172a}.ApexCart__qty span{min-width:22px;text-align:center;font-size:14px;font-weight:600}" +
      ".ApexCart__rm{border:0;background:transparent;color:#475569;font-size:12.5px;text-decoration:underline;margin-left:10px;cursor:pointer}" +
      ".ApexCart__price{float:right;font-size:13.5px;font-weight:700}" +
      ".ApexCart__promo{display:flex;gap:6px;margin:0 0 10px}.ApexCart__promo input{flex:1;min-width:0;height:36px;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;font:600 13px/1 inherit;text-transform:uppercase;color:#0f172a;background:#fff}" +
      ".ApexCart__promo button{height:36px;padding:0 12px;border:1px solid #0f172a;border-radius:8px;background:#0f172a;color:#fff;font:700 12.5px/1 inherit;cursor:pointer}" +
      ".ApexCart__promoTag{display:flex;align-items:center;justify-content:space-between;background:#f1f5f9;border-radius:8px;padding:7px 10px;margin:0 0 10px;font-size:12.5px;font-weight:600;color:#0f172a}" +
      ".ApexCart__promoTag button{border:0;background:transparent;color:#475569;font-size:12px;text-decoration:underline;cursor:pointer}" +
      ".ApexCart__sub{display:flex;justify-content:space-between;font-size:14px;font-weight:700;margin:0 0 10px}" +
      ".ApexCart__co{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;border:0;border-radius:999px;background:#0066ff;color:#fff;font:700 15px/1 inherit;cursor:pointer}.ApexCart__co[disabled]{opacity:.5;cursor:default}" +
      ".ApexCart__note{margin:8px 0 0;font-size:12px;color:#64748b;text-align:center}.ApexCart__status{margin:0 0 10px;font-size:13.5px;color:#475569}.ApexCart__status.is-error{color:#b91c1c}" +
      ".ApexUpsell{margin-top:18px;padding-top:14px;border-top:1px solid #e5e7eb}.ApexUpsell__ttl{margin:0 0 10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#475569}" +
      ".ApexUpsell__row{display:grid;grid-template-columns:48px 1fr auto;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #f1f5f9}.ApexUpsell__row:last-child{border-bottom:0}" +
      ".ApexUpsell__row img{width:48px;height:60px;object-fit:cover;border-radius:6px;background:#f1f5f9}.ApexUpsell__name{margin:0;font-size:13px;font-weight:600;line-height:1.25}.ApexUpsell__price{margin:2px 0 0;font-size:12px;color:#475569;font-weight:600}" +
      ".ApexUpsell__btn{border:1px solid #0f172a;background:#fff;color:#0f172a;border-radius:999px;padding:7px 11px;font:700 12px/1 inherit;cursor:pointer;white-space:nowrap}.ApexUpsell__btn:hover{background:#0f172a;color:#fff}" +
      ".ApexPick__img{width:100%;max-height:220px;object-fit:contain;border-radius:10px;background:#f8fafc}.ApexPick__name{margin:10px 0 2px;font-size:16px;font-weight:700}.ApexPick__price{margin:0 0 10px;font-size:14px;color:#334155;font-weight:600}" +
      ".ApexPick__lbl{margin:10px 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#475569}.ApexPick__opts{display:flex;flex-wrap:wrap;gap:8px}" +
      ".ApexPick__opt{min-width:48px;min-height:42px;padding:4px 12px;border:1.5px solid #cbd5e1;border-radius:10px;background:#fff;font:700 13.5px/1.1 inherit;cursor:pointer;color:#0f172a;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:2px}" +
      ".ApexPick__opt[aria-pressed=true]{background:#0f172a;border-color:#0f172a;color:#fff}" +
      ".ApexPick__opt[disabled]{opacity:.45;cursor:default;background:#f8fafc}.ApexPick__opt[disabled] .ApexPick__sz{text-decoration:line-through}" +
      ".ApexPick__tag{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#b91c1c}.ApexPick__opt[aria-pressed=true] .ApexPick__tag{color:#93c5fd}" +
      ".ApexPick__add{margin-top:14px}.ApexPick__direct{display:block;text-align:center;margin-top:10px;font-size:13px;color:#475569}" +
      ".ApexBagCount{display:inline-block;min-width:18px;margin-left:4px;padding:0 5px;border-radius:999px;background:#0066ff;color:#fff;font:700 11px/18px \"Inter Tight\",Inter,system-ui,sans-serif;text-align:center;vertical-align:1px}.ApexBagCount[hidden]{display:none}" +
      ".ApexEuBag{border:1px solid #0f172a;background:transparent;color:#0f172a;border-radius:999px;padding:8px 13px;font:700 13px/1 \"Inter Tight\",Inter,system-ui,sans-serif;cursor:pointer;margin-left:8px}" +
      ".ApexAddBtn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;margin-top:8px;width:100%;border:1.5px solid currentColor;border-radius:999px;background:transparent;color:inherit;font:700 14px/1 \"Inter Tight\",Inter,system-ui,sans-serif;cursor:pointer}" +
      ".ApexFwGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px}" +
      ".ApexFwCard{display:flex;flex-direction:column;border-radius:14px;overflow:hidden;border:1px solid rgba(15,23,42,.10);background:#fff;color:#0f172a}" +
      ".ApexFwCard__img{aspect-ratio:4/5;width:100%;object-fit:cover;background:#f1f5f9;display:block}" +
      ".ApexFwCard__body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:6px;flex:1}" +
      ".ApexFwCard__name{margin:0;font-size:14.5px;font-weight:700;line-height:1.25}.ApexFwCard__price{margin:0;font-size:13.5px;color:#475569;font-weight:600}" +
      ".ApexFwCard__btn{margin-top:auto;width:100%;min-height:40px;border:0;border-radius:999px;background:#0f172a;color:#fff;font:700 13px/1 inherit;cursor:pointer}.ApexFwCard__btn:hover{background:#0066ff}" +
      "body.apex-cart-lock{overflow:hidden}";
    document.head.appendChild(st);
  }

  function build() {
    if (root) return;
    css();
    root = document.createElement("div");
    root.className = "ApexCart";
    root.setAttribute("data-apex-cart", "native");
    var curHtml = REGION === "eu" ? "" : ('<select class="ApexCart__cur" data-currency aria-label="Currency">' + SUPPORTED_CUR.map(function (c) { return '<option value="' + c + '"' + (c === CURRENCY ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select>");
    root.innerHTML = '<div class="ApexCart__bg" data-close></div><aside class="ApexCart__panel" role="dialog" aria-modal="true" aria-label="Bag"><div class="ApexCart__head"><h2>Your bag</h2>' + curHtml + '<button type="button" class="ApexCart__x" data-close aria-label="Close bag">&#10005;</button></div><div class="ApexCart__body"></div><div class="ApexCart__foot"></div></aside>';
    document.body.appendChild(root);
    body = root.querySelector(".ApexCart__body");
    foot = root.querySelector(".ApexCart__foot");
    root.addEventListener("change", function (ev) {
      var sel = ev.target && ev.target.closest && ev.target.closest("[data-currency]");
      if (sel) setCurrency(sel.value);
    });
    root.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t.closest("[data-close]")) { close(); return; }
      var q = t.closest("[data-qty]");
      if (q) { changeQty(q.getAttribute("data-vid"), Number(q.getAttribute("data-qty"))).catch(function () { status("Could not update your bag. Please try again.", true); }); return; }
      var rm = t.closest("[data-remove]");
      if (rm) { changeQty(rm.getAttribute("data-remove"), 0).catch(function () { status("Could not update your bag. Please try again.", true); }); return; }
      var up = t.closest("[data-upsell-slug]");
      if (up) {
        var slug = up.getAttribute("data-upsell-slug");
        up.disabled = true; up.textContent = "...";
        getProduct(slug).then(function (p) { showPicker(p, { fallback: SHOP + "/products/" + slug }); }).catch(function () { up.disabled = false; up.textContent = "+ Add"; });
        return;
      }
      var prApply = t.closest("[data-promo-apply]");
      if (prApply) {
        var inp = foot.querySelector("[data-promo-input]");
        var code = setPromo(inp ? inp.value : "");
        statusMsg = code ? ("Code " + code + " will apply at checkout.") : "";
        statusErr = false;
        render();
        return;
      }
      var prClear = t.closest("[data-promo-clear]");
      if (prClear) { setPromo(""); statusMsg = ""; render(); return; }
      var co = t.closest("[data-checkout]");
      if (co) { var u = checkoutUrl(); if (u) { (function () {
          var keys = [], n = 0;
          ((cart && cart.items) || []).forEach(function (it) { var k = cityOrSlug(itemSlug(it)); if (keys.indexOf(k) === -1) keys.push(k); n += Number(it.quantity) || 1; });
          var primary = keys.length === 1 ? keys[0] : (keys.length ? "multi" : "empty");
          var src = trafficSource();
          trackEvent("native-cart/checkout/" + REGION + "/" + primary + "/" + evClean(src, "direct"), "Checkout " + REGION + " " + primary + " items=" + n + " " + CURRENCY + " " + src);
        })(); co.textContent = "Opening secure checkout..."; location.href = u; } return; }
      var opt = t.closest(".ApexPick__opt");
      if (opt && pick && !opt.disabled) { pick[opt.getAttribute("data-kind")] = opt.getAttribute("data-val"); renderPick(); return; }
      var add = t.closest("[data-pick-add]");
      if (add && pick) { confirmPick(add); }
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && root.classList.contains("is-open")) close(); });
  }

  var mode = "cart", pick = null, statusMsg = "", statusErr = false;
  function status(m, err) { statusMsg = m || ""; statusErr = !!err; render(); }
  function open() { build(); root.classList.add("is-open"); document.body.classList.add("apex-cart-lock"); }
  function close() { if (!root) return; root.classList.remove("is-open"); document.body.classList.remove("apex-cart-lock"); mode = "cart"; pick = null; statusMsg = ""; }

  function imgOf(obj) {
    var im = obj && obj.images && obj.images[0];
    if (!im) return "";
    return im.transformedUrl || im.url || "";
  }

  function loadUpsells() {
    loadCollection("all", 12).then(function (list) {
      upsellList = list;
      if (root && root.classList.contains("is-open") && mode === "cart") render();
    }).catch(function () {});
  }

  function upsellsHtml(cartItems) {
    if (!upsellList || !upsellList.length) return "";
    var inCartSlugs = {};
    (cartItems || []).forEach(function (it) {
      var s = it.variant && it.variant.product && it.variant.product.slug;
      if (s) inCartSlugs[s] = true;
    });
    var picks = upsellList.filter(function (p) {
      if (!p || !p.slug || inCartSlugs[p.slug]) return false;
      if (p.state && p.state.type && p.state.type !== "AVAILABLE") return false;
      return true;
    }).slice(0, 3);
    if (!picks.length) return "";
    var out = '<div class="ApexUpsell"><p class="ApexUpsell__ttl">Complete your race kit</p>';
    picks.forEach(function (p) {
      var img = imgOf(p);
      var v0 = (p.variants || [])[0];
      var priceStr = v0 && money(v0.unitPrice) ? money(v0.unitPrice) : "";
      out += '<div class="ApexUpsell__row">' +
        (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" />' : "<div></div>") +
        '<div><p class="ApexUpsell__name">' + esc(p.name) + "</p>" +
        (priceStr ? '<p class="ApexUpsell__price">' + esc(priceStr) + "</p>" : "") +
        '</div><button type="button" class="ApexUpsell__btn" data-upsell-slug="' + esc(p.slug) + '">+ Add</button></div>';
    });
    out += "</div>";
    return out;
  }

  function render() {
    updateBadges();
    if (!root) return;
    var curSel = root.querySelector("[data-currency]");
    if (curSel && curSel.value !== CURRENCY) curSel.value = CURRENCY;
    if (mode === "pick") { renderPick(); return; }
    var items = (cart && cart.items) || [];
    var html = "";
    if (statusMsg) html += '<p class="ApexCart__status' + (statusErr ? " is-error" : "") + '">' + esc(statusMsg) + "</p>";
    if (!items.length) {
      html += '<p class="ApexCart__empty">Your bag is empty.</p>';
    } else {
      items.forEach(function (it) {
        var v = it.variant || {};
        var qty = Number(it.quantity) || 1;
        var name = v.product && v.product.name ? v.product.name : (v.name || "Item");
        var desc = v.attributes && v.attributes.description ? v.attributes.description : [vColor(v), vSize(v)].filter(Boolean).join(", ");
        var img = imgOf(v) || imgOf(v.product) || imgOf(it);
        html += '<div class="ApexCart__line">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" />' : "<div></div>") + "<div>" +
          '<p class="ApexCart__name">' + esc(name) + (money(v.unitPrice) ? '<span class="ApexCart__price">' + esc(money(v.unitPrice)) + "</span>" : "") + "</p>" +
          '<p class="ApexCart__var">' + esc(desc) + "</p>" +
          '<div class="ApexCart__qty"><button type="button" data-vid="' + esc(v.id) + '" data-qty="' + (qty - 1) + '" aria-label="Decrease quantity">&minus;</button><span>' + qty + '</span><button type="button" data-vid="' + esc(v.id) + '" data-qty="' + (qty + 1) + '" aria-label="Increase quantity">+</button></div>' +
          '<button type="button" class="ApexCart__rm" data-remove="' + esc(v.id) + '">Remove</button></div></div>';
      });
    }
    html += upsellsHtml(items);
    body.innerHTML = html;

    var promo = getPromo();
    var promoHtml = "";
    if (items.length) {
      promoHtml = promo
        ? '<div class="ApexCart__promoTag"><span>Promo code: <strong>' + esc(promo) + '</strong></span><button type="button" data-promo-clear>Remove</button></div>'
        : '<div class="ApexCart__promo"><input type="text" data-promo-input placeholder="Promo code (optional)" aria-label="Promo code" /><button type="button" data-promo-apply>Apply</button></div>';
    }
    var sub = "";
    if (REGION !== "eu" && items.length) {
      var total = 0, cur = CURRENCY;
      items.forEach(function (it) { var p = it.variant && it.variant.unitPrice; if (p) { total += Number(p.value) * (Number(it.quantity) || 1); cur = p.currency || cur; } });
      sub = '<p class="ApexCart__sub"><span>Subtotal</span><span>' + esc(money({ value: total, currency: cur })) + "</span></p>";
    }
    foot.innerHTML = promoHtml + sub + '<button type="button" class="ApexCart__co" data-checkout' + (items.length ? "" : " disabled") + ">Checkout</button>" +
      '<p class="ApexCart__note">' + (REGION === "eu" ? "Charged in EUR at checkout. " : "Free US shipping. ") + "Secure checkout and fulfillment by Fourthwall.</p>";
  }

  function renderPick() {
    if (!pick) return;
    var p = pick.product, vs = (p.variants || []);
    var colors = [], sizes = [];
    vs.forEach(function (v) { var c = vColor(v), s = vSize(v); if (c && colors.indexOf(c) === -1) colors.push(c); if (s && sizes.indexOf(s) === -1) sizes.push(s); });
    var match = vs.filter(function (v) { return (!pick.color || !vColor(v) || vColor(v) === pick.color) && (!pick.size || !vSize(v) || vSize(v) === pick.size); })[0];
    pick.variant = (match && available(match)) ? match : null;
    var img = imgOf(match) || imgOf(p);
    var html = (img ? '<img class="ApexPick__img" src="' + esc(img) + '" alt="" />' : "") + '<p class="ApexPick__name">' + esc(p.name) + "</p>";
    if (match && money(match.unitPrice)) html += '<p class="ApexPick__price">' + esc(money(match.unitPrice)) + "</p>";
    if (colors.length > 1) {
      html += '<p class="ApexPick__lbl">Color</p><div class="ApexPick__opts">';
      colors.forEach(function (c) { html += '<button type="button" class="ApexPick__opt" data-kind="color" data-val="' + esc(c) + '" aria-pressed="' + (pick.color === c) + '">' + esc(c) + "</button>"; });
      html += "</div>";
    }
    if (sizes.length && !(sizes.length === 1 && /one size/i.test(sizes[0]))) {
      html += '<p class="ApexPick__lbl">Size</p><div class="ApexPick__opts">';
      sizes.forEach(function (s) {
        var v = vs.filter(function (x) { return vSize(x) === s && (!pick.color || !vColor(x) || vColor(x) === pick.color); })[0];
        var ok = !v || available(v);
        var low = ok && v ? lowStockCount(v) : 0;
        var tag = !ok ? '<span class="ApexPick__tag">Sold out</span>' : (low ? '<span class="ApexPick__tag">Only ' + low + " left</span>" : "");
        html += '<button type="button" class="ApexPick__opt" data-kind="size" data-val="' + esc(s) + '" aria-pressed="' + (pick.size === s && ok) + '"' + (!ok ? ' disabled aria-label="Size ' + esc(s) + ' — Sold out"' : "") + '><span class="ApexPick__sz">' + esc(s) + "</span>" + tag + "</button>";
      });
      html += "</div>";
    }
    if (statusMsg) html += '<p class="ApexCart__status' + (statusErr ? " is-error" : "") + '" style="margin-top:10px">' + esc(statusMsg) + "</p>";
    body.innerHTML = html;
    var needSize = sizes.length > 1 && !pick.size;
    var soldOut = match && !available(match);
    foot.innerHTML = '<button type="button" class="ApexCart__co ApexPick__add" data-pick-add' + (needSize || !pick.variant ? " disabled" : "") + ">" + (soldOut ? "Sold out" : (needSize ? "Select a size" : "Add to bag")) + "</button>";
  }

  function confirmPick(btn) {
    if (!pick || !pick.variant) return;
    btn.disabled = true; btn.textContent = "Adding...";
    var addedSlug = (pick.product && pick.product.slug) || "";
    rememberSlug(pick.variant.id, addedSlug);
    addVariant(pick.variant.id, 1).then(function () {
      var src = trafficSource();
      trackEvent("native-cart/add/" + REGION + "/" + cityOrSlug(addedSlug) + "/" + evClean(src, "direct"), "Add to bag " + REGION + " " + (addedSlug || "unknown") + " " + src);
      mode = "cart"; pick = null; statusMsg = "Added to your bag."; statusErr = false; render();
      if (!upsellList) loadUpsells();
    }).catch(function () {
      if (pick && pick.fallback) { location.href = pick.fallback; return; }
      status("Could not add this item. Please try again.", true);
    });
  }

  function showPicker(product, opts) {
    opts = opts || {};
    build();
    var vs = product.variants || [];
    pick = { product: product, fallback: opts.fallback || null, color: opts.color || null, size: opts.size || null };
    if (!pick.color && vs.length) pick.color = vColor(vs[0]) || null;
    if (pick.size && !vs.some(function (v) { return vSize(v).toLowerCase() === String(pick.size).toLowerCase() && available(v); })) pick.size = null;
    if (!pick.size && vs.length) {
      var sizes = []; vs.forEach(function (v) { var s = vSize(v); if (s && sizes.indexOf(s) === -1) sizes.push(s); });
      if (sizes.length === 1) pick.size = sizes[0];
    }
    mode = "pick"; statusMsg = ""; open(); renderPick();
  }

  function updateBadges() {
    var n = count();
    document.querySelectorAll(".BagBtn").forEach(function (b) {
      var badge = b.querySelector(".ApexBagCount");
      var home = b.querySelector("#cartCount");
      if (home) { home.textContent = String(n); return; }
      if (!badge) { badge = document.createElement("b"); badge.className = "ApexBagCount"; b.appendChild(badge); }
      badge.textContent = String(n);
      badge.hidden = n === 0;
    });
  }

  function openBag() {
    build(); mode = "cart"; statusMsg = ""; open();
    body.innerHTML = '<p class="ApexCart__empty">Loading your bag...</p>'; foot.innerHTML = "";
    if (!upsellList) loadUpsells();
    loadCart().then(function () { render(); }).catch(function () { render(); });
    if (!cartId()) render();
  }

  /* ---------- Live Fourthwall collection auto-sync ---------- */
  function mountCollections() {
    var els = document.querySelectorAll("[data-fw-collection]");
    if (!els.length) return;
    build();
    els.forEach(function (el) {
      var slug = el.getAttribute("data-fw-collection") || "all";
      var limit = Number(el.getAttribute("data-fw-limit")) || 8;
      loadCollection(slug, limit).then(function (list) {
        var avail = list.filter(function (p) { return !p.state || p.state.type === "AVAILABLE"; }).slice(0, limit);
        if (!avail.length) return;
        el.innerHTML = '<div class="ApexFwGrid">' + avail.map(function (p) {
          var img = imgOf(p);
          var v0 = (p.variants || [])[0];
          var priceStr = v0 && money(v0.unitPrice) ? money(v0.unitPrice) : "";
          return '<article class="ApexFwCard">' +
            (img ? '<img class="ApexFwCard__img" src="' + esc(img) + '" alt="' + esc(p.name) + '" loading="lazy" />' : "") +
            '<div class="ApexFwCard__body"><h3 class="ApexFwCard__name">' + esc(p.name) + "</h3>" +
            (priceStr ? '<p class="ApexFwCard__price">' + esc(priceStr) + "</p>" : "") +
            '<button type="button" class="ApexFwCard__btn" data-fw-quick="' + esc(p.slug) + '">Quick add</button></div></article>';
        }).join("") + "</div>";
      }).catch(function () {});
    });
  }

  /* ---------- PDP helpers ---------- */
  function selectedSize() {
    try { if (typeof state !== "undefined" && state && state.size) return String(state.size); } catch (_) {}
    try { if (typeof window.state !== "undefined" && window.state && window.state.size) return String(window.state.size); } catch (_) {}
    var btns = document.querySelectorAll(".StaticSizeBtn");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], cs = getComputedStyle(b);
      var pressed = b.getAttribute("aria-pressed") === "true" || b.classList.contains("is-active") || b.classList.contains("is-selected");
      var dark = /rgb\(15, 23, 42\)|rgb\(0, 0, 0\)/.test(cs.backgroundColor);
      if (pressed || dark) return (b.getAttribute("data-size") || b.textContent || "").trim();
    }
    return null;
  }
  function selectedColor() {
    var b = document.querySelector('[data-color][aria-pressed="true"], .StaticColorBtn.is-active, [data-colour][aria-pressed="true"]');
    return b ? (b.getAttribute("data-color") || b.getAttribute("data-colour") || b.textContent || "").trim() : null;
  }
  function pdpSlug() {
    var a = document.querySelector('a[href*="fourthwall.com/products/"], a[href*="fourthwall.com/en-eur/products/"]');
    return a ? slugFromUrl(a.getAttribute("href")) : null;
  }
  function pdpFallback() {
    var a = document.querySelector('a[href*="fourthwall.com/products/"], a[href*="fourthwall.com/en-eur/products/"]');
    return a ? a.href : null;
  }
  function addFromPdp(link) {
    var slug = pdpSlug();
    var fallback = (link && link.href) || pdpFallback();
    if (!slug) { if (fallback) location.href = fallback; return; }
    var size = selectedSize(), color = selectedColor();
    build(); open(); body.innerHTML = '<p class="ApexCart__empty">Loading...</p>'; foot.innerHTML = "";
    getProduct(slug).then(function (p) {
      showPicker(p, { size: size, color: color, fallback: pdpFallback() || fallback });
    }).catch(function () {
      if (fallback) location.href = fallback;
    });
  }

  /* EU product cards: add an "Add to bag" button next to each Fourthwall Buy link */
  function euButtons() {
    if (REGION !== "eu") return;
    document.querySelectorAll('a[href*="fourthwall.com"]').forEach(function (a) {
      if (a.getAttribute("data-apex-add") || a.closest(".ApexCart")) return;
      if (!/\/products\//.test(a.getAttribute("href") || "")) return;
      if (!a.classList.contains("CityCard__buy") && !a.classList.contains("Btn")) return;
      a.setAttribute("data-apex-add", "1");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ApexAddBtn";
      btn.textContent = "Add to bag";
      btn.addEventListener("click", function () {
        var slug = slugFromUrl(a.getAttribute("href"));
        if (!slug) { location.href = a.href; return; }
        build(); open(); body.innerHTML = '<p class="ApexCart__empty">Loading...</p>'; foot.innerHTML = "";
        getProduct(slug).then(function (p) { showPicker(p, { fallback: a.href }); }).catch(function () { location.href = a.href; });
      });
      a.insertAdjacentElement("afterend", btn);
    });
  }

  function euBagButton() {
    if (REGION !== "eu" || document.querySelector(".BagBtn")) return;
    var row = document.querySelector(".SiteHead__row");
    if (!row) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "BagBtn ApexEuBag";
    b.setAttribute("aria-label", "Open bag");
    b.textContent = "Bag";
    var us = row.querySelector(".USLink");
    if (us) { us.insertAdjacentElement("afterend", b); } else row.appendChild(b);
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var quick = t.closest("[data-fw-quick]");
    if (quick) {
      ev.preventDefault();
      var slug = quick.getAttribute("data-fw-quick");
      build(); open(); body.innerHTML = '<p class="ApexCart__empty">Loading...</p>'; foot.innerHTML = "";
      getProduct(slug).then(function (p) { showPicker(p, { fallback: SHOP + "/products/" + slug }); }).catch(function () { location.href = SHOP + "/products/" + slug; });
      return;
    }
    var bag = t.closest(".BagBtn, [data-bag]");
    if (bag && !bag.closest(".ApexCart")) {
      ev.preventDefault(); ev.stopPropagation();
      openBag();
      return;
    }
    var add = t.closest('a#staticAddBagLink, a[href*="index.html?add="], a[href*="?add="]');
    if (add && document.getElementById("staticBuyNowBtn") && REGION !== "eu") {
      ev.preventDefault(); ev.stopPropagation();
      addFromPdp(add);
      return;
    }
    var fwLink = t.closest('a[href*="fourthwall.com"]');
    if (fwLink && !fwLink.closest(".ApexCart") && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && !ev.altKey && ev.button === 0) {
      var fwSlug = slugFromUrl(fwLink.getAttribute("href"));
      if (fwSlug) {
        ev.preventDefault(); ev.stopPropagation();
        build(); open(); body.innerHTML = '<p class="ApexCart__empty">Loading...</p>'; foot.innerHTML = "";
        getProduct(fwSlug).then(function (p) { showPicker(p, { fallback: fwLink.href }); }).catch(function () { location.href = fwLink.href; });
        return;
      }
    }
  }, true);

  function boot() {
    build();
    euBagButton();
    euButtons();
    mountCollections();
    updateBadges();
    if (cartId()) loadCart();
    var q = new URLSearchParams(location.search);
    if (q.get("bag") === "1") openBag();
    if (REGION === "eu" && window.MutationObserver) {
      var t = null;
      new MutationObserver(function () { if (t) return; t = setTimeout(function () { t = null; euButtons(); }, 200); }).observe(document.body, { childList: true, subtree: true });
    }
  }
  window.ApexNativeCart = { open: openBag, add: addVariant, checkoutUrl: checkoutUrl, loadCollection: loadCollection, setCurrency: setCurrency, region: REGION };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
