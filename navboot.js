/* Outdoor Adventure Oz navigation: start-up shim (20270102a, field audit P1-3).
   Loads before MapLibre and the big scripts so that on a weak signal:
   - the Menu drawer (shipped collapsed) can be opened and closed with Menu / x straight away,
   - a "Loading map..." indicator shows until nav.js reports the map has loaded,
   - the service worker is registered (moved out of an inline script so the page can carry a strict Content-Security-Policy).
   nav.js sets window.__navDrawerReady once it owns the drawer; these handlers then stand down. No network use. */
(function () {
  'use strict';
  var d = document.getElementById('nav-drawer'), t = document.getElementById('nav-toggle-drawer'), x = document.getElementById('nav-drawer-close');
  function set(open) {
    if (!d) return;
    d.classList.toggle('collapsed', !open);
    if (!open) d.classList.add('nav-user-closed');
    document.body.classList.toggle('nav-drawer-open', !!open);
    if (t) { t.classList.toggle('active', !!open); t.setAttribute('aria-expanded', String(!!open)); }
  }
  if (t) t.addEventListener('click', function () { if (window.__navDrawerReady) return; set(d.classList.contains('collapsed')); });
  if (x) x.addEventListener('click', function () { if (window.__navDrawerReady) return; set(false); });
  var ap = document.getElementById('nav-access-chip'), pop = document.getElementById('nav-access-pop');
  if (ap && pop) ap.addEventListener('click', function () { var o = pop.hidden; pop.hidden = !o; ap.setAttribute('aria-expanded', String(o)); });
  setTimeout(function () {
    var l = document.getElementById('nav-loading'), m = l && l.querySelector('.nav-loading-msg');
    if (m) m.textContent = 'Still loading the map (weak signal?). Menu works now; search and routes start as soon as the map arrives.';
  }, 8000);
  if ('serviceWorker' in navigator) addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {}); });
})();
