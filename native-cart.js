/* Apex native bag: Fourthwall Storefront API cart + slide-out drawer.
   - Top-right Bag (homepage button, subpage links) opens this drawer on every page.
   - PDP "Add to Bag" adds the selected size/variant to the Storefront cart and opens the drawer.
   - Checkout hands off to Fourthwall hosted checkout: /checkout/?cartId=...&cartCurrency=USD|EUR.
   - Anything that cannot be resolved falls back to the original link / direct Fourthwall product URL.
   Storefront API calls go through the Apex Vercel proxy, which holds the public storefront token server-side (Vercel env var). */
(function () {
  if (window.ApexNativeCart) return;
  var API = "https://apex-storefront-proxy-stoopline.vercel.app/api/fw";
  var SHOP = "https://apex-hybrid-co-shop.fourthwall.com";
  var REGION = (document.documentElement.getAttribute("data-apex-region") || (/(^|\.)eu\.apexhybridco\.com$/.test(location.hostname) ? "eu" : "us"));
  var CURRENCY = REGION === "eu" ? "EUR" : "USD";
  var CART_KEY = "apex_fw_cart_" + REGION;
  var cache = {};

  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (_) {} }
  function track(path) {
    try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: path, title: path, event: true }); } catch (_) {}
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(p) {
    if (!p || p.value == null) return "";
    if (REGION === "eu") return ""; // EU store shows no prices; currency is set at checkout.
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: p.currency || CURRENCY }).format(p.value); } catch (_) { return (CURRENCY === "EUR" ? "€" : "$") + Number(p.value).toFixed(2); }
  }
  function api(path, opts) {
    opts = opts || {};
    var url = API + "?path=" + encodeURIComponent("/v1" + path) + "&currency=" + CURRENCY;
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
      // stale cart id: start a new cart once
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
    var u = SHOP + "/cart/checkout?cartId=" + encodeURIComponent(id) + "&currency=" + CURRENCY;
    try { if (window.apexUtmUrl) u = window.apexUtmUrl(u); } catch (_) {}
    try { var code = window.apexStoredCode && window.apexStoredCode(); if (code) u += "&promo=" + encodeURIComponent(code); } catch (_) {}
    return u;
  }

  /* ---------- product lookup ---------- */
  function slugFromUrl(u) {
    var m = String(u || "").match(/fourthwall\.com\/(?:[a-z]{2}-[a-z]+\/)?products\/([a-z0-9][a-z0-9-]*)/i);
    return m ? m[1].toLowerCase() : null;
  }
  function getProduct(slug) {
    if (cache[slug]) return Promise.resolve(cache[slug]);
    return api("/products/" + encodeURIComponent(slug)).then(function (p) { cache[slug] = p; return p; });
  }
  function vSize(v) { return v && v.attributes && v.attributes.size && v.attributes.size.name ? String(v.attributes.size.name) : ""; }
  function vColor(v) { return v && v.attributes && v.attributes.color && v.attributes.color.name ? String(v.attributes.color.name) : ""; }
  function available(v) { return !(v && v.stock && v.stock.type === "LIMITED" && Number(v.stock.inStock) <= 0); }

  /* ---------- UI ---------- */
  var root, panel, body, foot, badgeEls = [];
  function css() {
    var st = document.createElement("style");
    st.textContent =
      ".ApexCart{position:fixed;inset:0;z-index:1000;display:none;font-family:\"Inter Tight\",Inter,system-ui,-apple-system,sans-serif;letter-spacing:-.01em}" +
      ".ApexCart.is-open{display:block}.ApexCart__bg{position:absolute;inset:0;background:rgba(15,23,42,.45)}" +
      ".ApexCart__panel{position:absolute;top:0;right:0;bottom:0;width:min(420px,100%);background:#fff;color:#0f172a;display:flex;flex-direction:column;box-shadow:-12px 0 40px rgba(15,23,42,.18)}" +
      ".ApexCart__head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid #e5e7eb}.ApexCart__head h2{margin:0;font-size:18px;letter-spacing:-.03em}" +
      ".ApexCart__x{border:0;background:#f1f5f9;width:38px;height:38px;border-radius:999px;font-size:18px;cursor:pointer;color:#0f172a}" +
      ".ApexCart__body{flex:1;overflow:auto;padding:14px 18px;-webkit-overflow-scrolling:touch}.ApexCart__foot{border-top:1px solid #e5e7eb;padding:14px 18px calc(14px + env(safe-area-inset-bottom,0px))}" +
      ".ApexCart__empty{color:#475569;font-size:14.5px;margin:18px 0}.ApexCart__line{display:grid;grid-template-columns:64px 1fr;gap:12px;padding:12px 0;border-bottom:1px solid #f1f5f9}" +
      ".ApexCart__line img{width:64px;height:80px;object-fit:cover;border-radius:8px;background:#f1f5f9}.ApexCart__name{margin:0;font-size:14px;font-weight:600;line-height:1.25}.ApexCart__var{margin:2px 0 8px;font-size:12.5px;color:#475569}" +
      ".ApexCart__qty{display:inline-flex;align-items:center;border:1px solid #cbd5e1;border-radius:999px}.ApexCart__qty button{border:0;background:transparent;width:34px;height:34px;font-size:17px;cursor:pointer;color:#0f172a}.ApexCart__qty span{min-width:22px;text-align:center;font-size:14px;font-weight:600}" +
      ".ApexCart__rm{border:0;background:transparent;color:#475569;font-size:12.5px;text-decoration:underline;margin-left:10px;cursor:pointer}" +
      ".ApexCart__price{float:right;font-size:13.5px;font-weight:700}" +
      ".ApexCart__sub{display:flex;justify-content:space-between;font-size:14px;font-weight:700;margin:0 0 10px}" +
      ".ApexCart__co{display:flex;align-items:center;justify-content:center;width:100%;min-height:50px;border:0;border-radius:999px;background:#0066ff;color:#fff;font:700 15px/1 inherit;cursor:pointer}.ApexCart__co[disabled]{opacity:.5;cursor:default}" +
      ".ApexCart__note{margin:8px 0 0;font-size:12px;color:#64748b;text-align:center}.ApexCart__status{margin:0 0 10px;font-size:13.5px;color:#475569}.ApexCart__status.is-error{color:#b91c1c}" +
      ".ApexPick__img{width:100%;max-height:220px;object-fit:contain;border-radius:10px;background:#f8fafc}.ApexPick__name{margin:10px 0 2px;font-size:16px;font-weight:700}.ApexPick__price{margin:0 0 10px;font-size:14px;color:#334155;font-weight:600}" +
      ".ApexPick__lbl{margin:10px 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#475569}.ApexPick__opts{display:flex;flex-wrap:wrap;gap:8px}" +
      ".ApexPick__opt{min-width:46px;min-height:42px;padding:0 12px;border:1.5px solid #cbd5e1;border-radius:10px;background:#fff;font:700 13.5px/1 inherit;cursor:pointer;color:#0f172a}.ApexPick__opt[aria-pressed=true]{background:#0f172a;border-color:#0f172a;color:#fff}.ApexPick__opt[disabled]{opacity:.35;text-decoration:line-through;cursor:default}" +
      ".ApexPick__add{margin-top:16px}.ApexPick__direct{display:block;text-align:center;margin-top:10px;font-size:13px;color:#475569}" +
      ".ApexBagCount[hidden]{display:none}display:inline-block;min-width:18px;margin-left:4px;padding:0 5px;border-radius:999px;background:#0066ff;color:#fff;font:700 11px/18px \"Inter Tight\",Inter,system-ui,sans-serif;text-align:center;vertical-align:1px}" +
      ".ApexEuBag{border:1px solid #0f172a;background:transparent;color:#0f172a;border-radius:999px;padding:8px 13px;font:700 13px/1 \"Inter Tight\",Inter,system-ui,sans-serif;cursor:pointer;margin-left:8px}" +
      ".ApexAddBtn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;margin-top:8px;width:100%;border:1.5px solid currentColor;border-radius:999px;background:transparent;color:inherit;font:700 14px/1 \"Inter Tight\",Inter,system-ui,sans-serif;cursor:pointer}" +
      "body.apex-cart-lock{overflow:hidden}";
    document.head.appendChild(st);
  }
  function build() {
    if (root) return;
    css();
    root = document.createElement("div");
    root.className = "ApexCart";
    root.setAttribute("data-apex-cart", "native");
    root.innerHTML = '<div class="ApexCart__bg" data-close></div><aside class="ApexCart__panel" role="dialog" aria-modal="true" aria-label="Bag"><div class="ApexCart__head"><h2>Your bag</h2><button type="button" class="ApexCart__x" data-close aria-label="Close bag">&#10005;</button></div><div class="ApexCart__body"></div><div class="ApexCart__foot"></div></aside>';
    document.body.appendChild(root);
    body = root.querySelector(".ApexCart__body");
    foot = root.querySelector(".ApexCart__foot");
    root.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t.closest("[data-close]")) { close(); return; }
      var q = t.closest("[data-qty]");
      if (q) { changeQty(q.getAttribute("data-vid"), Number(q.getAttribute("data-qty"))).catch(function () { status("Could not update your bag. Please try again.", true); }); return; }
      var rm = t.closest("[data-remove]");
      if (rm) { changeQty(rm.getAttribute("data-remove"), 0).catch(function () { status("Could not update your bag. Please try again.", true); }); return; }
      var co = t.closest("[data-checkout]");
      if (co) { var u = checkoutUrl(); if (u) { track("native-cart/checkout/" + REGION); co.textContent = "Opening secure checkout..."; location.href = u; } return; }
      var opt = t.closest(".ApexPick__opt");
      if (opt && pick) { pick[opt.getAttribute("data-kind")] = opt.getAttribute("data-val"); renderPick(); return; }
      var add = t.closest("[data-pick-add]");
      if (add && pick) { confirmPick(add); }
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && root.classList.contains("is-open")) close(); });
  }
  var mode = "cart", pick = null, statusMsg = "", statusErr = false;
  function status(m, err) { statusMsg = m || ""; statusErr = !!err; render(); }
  function open() { build(); root.classList.add("is-open"); document.body.classList.add("apex-cart-lock"); }
  function close() { if (!root) return; root.classList.remove("is-open"); document.body.classList.remove("apex-cart-lock"); mode = "cart"; pick = null; statusMsg = ""; }
  function isOpen() { return !!root && root.classList.contains("is-open"); }

  function imgOf(obj) {
    var im = obj && obj.images && obj.images[0];
    if (!im) return "";
    return im.transformedUrl || im.url || "";
  }
  function render() {
    updateBadges();
    if (!root) return;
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
    body.innerHTML = html;
    var sub = "";
    if (REGION !== "eu" && items.length) {
      var total = 0, cur = CURRENCY;
      items.forEach(function (it) { var p = it.variant && it.variant.unitPrice; if (p) { total += Number(p.value) * (Number(it.quantity) || 1); cur = p.currency || cur; } });
      sub = '<p class="ApexCart__sub"><span>Subtotal</span><span>' + esc(money({ value: total, currency: cur })) + "</span></p>";
    }
    foot.innerHTML = sub + '<button type="button" class="ApexCart__co" data-checkout' + (items.length ? "" : " disabled") + ">Checkout</button>" +
      '<p class="ApexCart__note">' + (REGION === "eu" ? "Charged in your local currency at checkout. " : "Free US shipping. ") + "Secure checkout and fulfillment by Fourthwall.</p>";
  }

  function renderPick() {
    if (!pick) return;
    var p = pick.product, vs = (p.variants || []);
    var colors = [], sizes = [];
    vs.forEach(function (v) { var c = vColor(v), s = vSize(v); if (c && colors.indexOf(c) === -1) colors.push(c); if (s && sizes.indexOf(s) === -1) sizes.push(s); });
    var match = vs.filter(function (v) { return (!pick.color || !vColor(v) || vColor(v) === pick.color) && (!pick.size || !vSize(v) || vSize(v) === pick.size); })[0];
    pick.variant = match || null;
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
        html += '<button type="button" class="ApexPick__opt" data-kind="size" data-val="' + esc(s) + '" aria-pressed="' + (pick.size === s) + '"' + (v && !available(v) ? " disabled" : "") + ">" + esc(s) + "</button>";
      });
      html += "</div>";
    }
    if (statusMsg) html += '<p class="ApexCart__status' + (statusErr ? " is-error" : "") + '" style="margin-top:10px">' + esc(statusMsg) + "</p>";
    body.innerHTML = html;
    var needSize = sizes.length > 1 && !pick.size;
    foot.innerHTML = '<button type="button" class="ApexCart__co ApexPick__add" data-pick-add' + (needSize || !match ? " disabled" : "") + ">" + (needSize ? "Select a size" : "Add to bag") + "</button>" +
      (pick.fallback ? '<a class="ApexPick__direct" href="' + esc(pick.fallback) + '">View on Fourthwall</a>' : "");
  }
  function confirmPick(btn) {
    if (!pick || !pick.variant) return;
    btn.disabled = true; btn.textContent = "Adding...";
    addVariant(pick.variant.id, 1).then(function () {
      track("native-cart/add/" + REGION);
      mode = "cart"; pick = null; statusMsg = "Added to your bag."; statusErr = false; render();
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
    if (pick.size && !vs.some(function (v) { return vSize(v).toLowerCase() === String(pick.size).toLowerCase(); })) pick.size = null;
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
      if (home) { if (n > 0) home.textContent = String(n); return; }
      if (!badge) { badge = document.createElement("b"); badge.className = "ApexBagCount"; b.appendChild(badge); }
      badge.textContent = String(n);
      badge.hidden = n === 0;
    });
  }

  function openBag() {
    build(); mode = "cart"; statusMsg = ""; open();
    body.innerHTML = '<p class="ApexCart__empty">Loading your bag...</p>'; foot.innerHTML = "";
    loadCart().then(function () { render(); }).catch(function () { render(); });
    if (!cartId()) render();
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
    // card links change with the city dropdown; refresh slug at click time via the live href (handled above)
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
    }
  }, true);

  function boot() {
    build();
    euBagButton();
    euButtons();
    updateBadges();
    if (cartId()) loadCart();
    var q = new URLSearchParams(location.search);
    if (q.get("bag") === "1") openBag();
    if (REGION === "eu" && window.MutationObserver) {
      var t = null;
      new MutationObserver(function () { if (t) return; t = setTimeout(function () { t = null; euButtons(); }, 200); }).observe(document.body, { childList: true, subtree: true });
    }
  }
  window.ApexNativeCart = { open: openBag, add: addVariant, checkoutUrl: checkoutUrl, region: REGION };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
