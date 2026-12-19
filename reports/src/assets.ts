// The stylesheet and the one small script, served by the Worker itself (the page allows no others). Colours
// follow the game's tokens (src/ui/tokens.css).
export const CSS = `:root{color-scheme:light dark;--bg:#fff1e5;--surface:#fff7ef;--wheat:#f2dfce;--ink:#33302e;--soft:#66605c;--line:#ccc1b7;--accent:#990f3d;--link:#0f5499}
@media (prefers-color-scheme:dark){:root{--bg:#1c1a19;--surface:#262322;--wheat:#383331;--ink:#f3e9df;--soft:#bfb4aa;--line:#4d4643;--accent:#f2a0bb;--link:#9cc8ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 -apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif}
header,main,footer{max-width:60rem;margin:0 auto;padding:0 1rem}
header{display:flex;flex-wrap:wrap;align-items:center;gap:0 1.5rem;padding-top:.5rem;border-bottom:1px solid var(--line)}
.site,h1,h2,h3{font-family:Georgia,'Times New Roman',serif}
.site{margin:0;font-weight:700}
nav{display:flex;gap:1.25rem}
nav a,.steps a,.choices a,.choices strong{display:inline-flex;align-items:center;min-height:44px;gap:.3em}
nav a{text-decoration:none}
nav a[aria-current]{color:var(--ink);font-weight:700;box-shadow:inset 0 -3px var(--accent)}
h1{font-size:1.75rem;line-height:1.2;margin:1.25rem 0 .5rem}
h2{font-size:1.2rem;margin:2rem 0 .5rem;color:var(--accent)}
h3{font-size:1rem;margin:1.25rem 0 .25rem}
a{color:var(--link)}
:focus-visible{outline:2px solid var(--link);outline-offset:2px}
main:focus{outline:none}
.skip{position:absolute;left:-999rem}.skip:focus{left:1rem;top:.5rem;background:var(--surface);padding:.5rem}
.meta,footer{color:var(--soft);font-size:.875rem}
footer{margin-top:3rem;border-top:1px solid var(--line)}
code{font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:.9em;overflow-wrap:anywhere}
.tag{display:inline-block;padding:0 .4rem;border:1px solid var(--line);border-radius:3px;background:var(--wheat);color:var(--ink);font:600 .75rem/1.5 -apple-system,'Segoe UI',Arial,sans-serif}
.warn,.bad{color:var(--accent)}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(9.5rem,1fr));gap:.75rem;margin:0}
.tile{padding:.75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.tile dt{font-size:.875rem}.tile dd{margin:0}
.figure{display:block;font-size:1.75rem;font-weight:700;line-height:1.2}
.attention li{margin:.25rem 0;overflow-wrap:anywhere}
.chart{margin:0;padding:.75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.chart svg{display:block;width:100%;height:auto}.chart svg.calendar{max-width:24rem}.chart svg.days{max-width:44rem}
.bar,.on{fill:var(--accent)}.off{fill:var(--wheat)}.hit{fill:transparent}g:hover .hit{fill:var(--wheat)}
.base{stroke:var(--line)}.axis{fill:var(--soft);font-size:11px}
figcaption{margin-top:.5rem;min-height:1.5em}
summary{cursor:pointer;min-height:44px;display:list-item;align-content:center;color:var(--link)}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.9375rem}
th,td{padding:.5rem .75rem .5rem 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top;white-space:nowrap}
tbody th{font-weight:600}.n{text-align:right;padding-right:1.5rem;font-variant-numeric:tabular-nums}
label{display:inline-flex;flex-direction:column;font-size:.875rem;color:var(--soft)}
input,select,button{min-height:44px;padding:.25rem .75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink);font:inherit;max-width:100%}
button{border-color:var(--accent);color:var(--accent);font-weight:700;cursor:pointer}
.search,.filters{display:flex;flex-wrap:wrap;align-items:end;gap:.75rem}
.mine{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem}
.delete{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem}.delete label{display:block;flex-basis:100%;color:var(--ink);font-size:1rem}.delete p{flex-basis:100%;margin:0}
.danger{background:var(--accent);color:var(--bg)}
.note{padding:.5rem .75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.choices{margin:.25rem 0}
.steps a{margin-right:1.25rem}
.history,.scores,.errors{list-style:none;margin:0;padding:0}
.history li{display:flex;gap:.75rem;padding:.4rem 0;border-bottom:1px solid var(--line)}
.history li>div{min-width:0;flex:1;overflow-wrap:anywhere}
time{color:var(--soft);font-variant-numeric:tabular-nums}
.scores{display:grid;grid-template-columns:repeat(auto-fill,minmax(13rem,1fr));gap:.75rem}
.scores li,.errors li{padding:.75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.errors{display:grid;gap:.75rem}.errors p{margin:.2rem 0}
.line{display:block;width:100%;max-width:12rem}.line polyline{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round}.line circle{fill:var(--accent);stroke:var(--surface);stroke-width:2}
`;

export const JS = `'use strict';
(function () {
  // The charts' read-out: the day under the pointer or finger, in words below the chart.
  function show(event) {
    var mark = event.target.closest && event.target.closest('[data-tip]');
    var chart = event.target.closest && event.target.closest('[data-chart]');
    if (!chart) return;
    var out = chart.querySelector('[data-readout]');
    out.textContent = mark ? mark.getAttribute('data-tip') : out.getAttribute('data-rest');
  }
  document.addEventListener('pointerover', show);
  document.addEventListener('pointerdown', show);

  var live = document.querySelector('[data-live]');
  var visible = function () { return document.visibilityState === 'visible'; };
  if (!live) {
    // The other pages: once an hour.
    var due = Date.now() + 3600000;
    setInterval(function () { if (visible() && Date.now() > due) location.reload(); }, 60000);
    return;
  }
  // Overview: every 30 seconds while it's on screen, and only if something is new.
  var status = document.querySelector('[data-live-status]');
  var busy = false;
  var say = function (text) { if (status.textContent !== text) status.textContent = text; };
  function check() {
    if (!visible() || busy) return;
    busy = true;
    fetch('/live?seen=' + encodeURIComponent(live.getAttribute('data-live')), { redirect: 'manual', cache: 'no-store' })
      .then(function (response) {
        if (response.status === 204) return say('Updates every 30 seconds.');
        // Signed out: Access answers instead of the site.
        if (response.status !== 200) return say(response.status >= 500 ? 'Couldn\\u2019t update. Trying again.' : 'Updates have stopped. Reload the page to sign in again.');
        return response.text().then(function (text) {
          var open = live.querySelector('details[open]');
          live.innerHTML = text;
          live.setAttribute('data-live', response.headers.get('X-Mark') || '');
          if (open) live.querySelector('details').open = true;
          say('Updates every 30 seconds.');
        });
      })
      .catch(function () { say('Couldn\\u2019t update. Trying again.'); })
      .then(function () { busy = false; });
  }
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', check);
})();
`;
