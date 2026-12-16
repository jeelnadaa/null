// Runs before the app. If the window's code cannot run on this system's web engine, or does not start, it says so
// instead of leaving the window blank. A plain script, so even an engine that cannot read the app can run it.
(function () {
  var shown = false;
  function show(what) {
    window.__bootError = window.__bootError || what;
    if (shown || window.__nullStarted) return;
    shown = true;
    var box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;padding:40px;font:15px/1.5 system-ui,sans-serif;color:#16181a;background:#e9eaea;z-index:2147483647';
    box.innerHTML = '<div style="max-width:560px"><b style="font-size:22px">null could not open its window</b>' +
      '<p>The web engine of this system is missing something null needs. Updating the system usually fixes it. If it does not, please report the line below.</p>' +
      '<pre style="white-space:pre-wrap;font-size:12px;opacity:.75"></pre></div>';
    box.querySelector('pre').textContent = what;
    (document.body || document.documentElement).appendChild(box);
  }
  addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && t.tagName) show('Could not load ' + (t.src || t.href || t.tagName));
    else show(String(e.message || e.error) + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ':' + e.colno + ')' : ''));
  }, true);
  addEventListener('unhandledrejection', function (e) { show('Unhandled: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  setTimeout(function () { if (!window.__nullStarted) show('The window did not start within 20 seconds.'); }, 20000);
})();
