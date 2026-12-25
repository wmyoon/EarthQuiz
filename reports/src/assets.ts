// The stylesheet and the one small script, served by the Worker itself (the page allows no others). Colours
// follow the game's tokens (src/ui/tokens.css).
//
// The colours the charts add, each measured, not judged by eye (scripts/tests/reports.test.ts checks them):
// --good: a change for the better, in words beside an arrow (the game's teal, for "correct"); a change for the worse
//   takes --accent, as "Reported" and errors already do. --mute: the three weeks before the last 7 days, in the charts.
// --part2, --part3: the parts of a split bar after the first, which has the accent; --on1 to --on3, the number
//   printed on each. --track: the unfilled part of a meter, a pale step of the accent.
//
// On a phone a chart's caption runs to two lines and a day's read-out to one. The caption keeps room for two, so that
// tapping a day doesn't move the page under the finger.
export const CSS = `:root{color-scheme:light dark;--bg:#fff1e5;--surface:#fff7ef;--wheat:#f2dfce;--ink:#33302e;--soft:#66605c;--line:#ccc1b7;--accent:#990f3d;--link:#0f5499;--good:#0d7680;--mute:#95877b;--part2:#7d7269;--part3:#cbbdaf;--on1:#fff;--on2:#fff;--on3:#33302e;--track:#e8c3cd}
@media (prefers-color-scheme:dark){:root{--bg:#1c1a19;--surface:#262322;--wheat:#383331;--ink:#f3e9df;--soft:#bfb4aa;--line:#4d4643;--accent:#f2a0bb;--link:#9cc8ff;--good:#6ccdd6;--mute:#7a706a;--part2:#93877f;--part3:#544c48;--on1:#1c1a19;--on2:#1c1a19;--on3:#f3e9df;--track:#53343f}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 -apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif}
header,main,footer{max-width:70rem;margin:0 auto;padding:0 1rem}
main>p,section>p{max-width:56rem}
header{display:flex;flex-wrap:wrap;align-items:center;gap:0 1.5rem;padding-top:.5rem;border-bottom:1px solid var(--line)}
.site,h1,h2,h3{font-family:Georgia,'Times New Roman',serif}
.site{margin:0;font-weight:700}
nav{display:flex;flex-wrap:wrap;gap:0 1.25rem}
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
.warn,.bad,.worse{color:var(--accent)}.better{color:var(--good)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.count{display:inline-block;min-width:1.5rem;padding:0 .4rem;border-radius:1rem;background:var(--accent);color:var(--bg);font:700 .8125rem/1.5rem -apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif;text-align:center;vertical-align:.15em}
.attention{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:6px;background:var(--surface)}
.attention li{display:flex;align-items:baseline;gap:.25rem .75rem;padding:.5rem .75rem}
.attention li+li{border-top:1px solid var(--line)}
.attention .tag{flex:none;min-width:7.5rem;text-align:center}
.attention li>span:last-child{min-width:0;overflow-wrap:anywhere}
.lead,.card,.panel,.stats div{border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.lead{display:grid;grid-template-columns:14rem minmax(0,1fr);align-items:start;gap:1rem 1.5rem;padding:.75rem 1rem}
.lead .chart{padding:0;border:0;background:none}
.lead h3,.card h3,.chart h3{margin:0;color:var(--soft);font:600 .875rem/1.4 -apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif}
.lead p,.card p{margin:0}
.hero{font-size:3.5rem;font-weight:700;line-height:1.1}
.figure{display:block;font-size:2rem;font-weight:700;line-height:1.2}
.change{color:var(--soft);font-size:.875rem}.moved{line-height:1.3}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(12.5rem,1fr));gap:.75rem;margin-top:.75rem}
.card{padding:.75rem}
.spark{display:block;max-width:17rem;margin-top:.6rem}.cover{fill:var(--surface)}.read{min-height:1.5em}
.rows{margin:.5rem 0 0;border-top:1px solid var(--line)}
.rows div{display:flex;justify-content:space-between;align-items:baseline;gap:.75rem;padding:.35rem 0;font-size:.875rem}
.rows div+div{border-top:1px solid var(--line)}
.rows dd{flex:none;margin:0}.rows b{margin-right:.35rem;font-size:1rem}
.rows .change{display:inline-block;min-width:4.75rem}
.panel{margin:.75rem 0;padding:.75rem 1rem}.panel p{margin:.25rem 0}
.says strong{margin-right:.15em;font-size:1.75rem;line-height:1.2}
.split{display:block;margin:.5rem 0 .25rem}
.split rect{stroke:var(--surface);stroke-width:2}
.split text{font:600 .8125rem -apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif;pointer-events:none}
.p1{fill:var(--accent)}.p2{fill:var(--part2)}.p3{fill:var(--part3)}.on1{fill:var(--on1)}.on2{fill:var(--on2)}.on3{fill:var(--on3)}
.legend{display:flex;flex-wrap:wrap;gap:.25rem 1.25rem;list-style:none;margin:.25rem 0 .5rem;padding:0;font-size:.875rem}
.key{display:inline-block;width:.75rem;height:.75rem;margin:0 .35rem 0 .1rem;border-radius:2px;vertical-align:-.05rem}
.key.bar,.key.p1{background:var(--accent)}.key.old{background:var(--mute)}.key.p2{background:var(--part2)}.key.p3{background:var(--part3)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(9.5rem,1fr));gap:.75rem;margin:.75rem 0}
.stats div{padding:.6rem .75rem}.stats dt{color:var(--soft);font-size:.875rem}.stats dd{margin:0}.stats .figure{font-size:1.5rem}.stats .meta{display:block;line-height:1.35}
.meter{margin-right:.5rem;vertical-align:middle}.track{fill:var(--track)}.fill{fill:var(--accent)}
.reach{font-size:1.0625rem}
@media (max-width:40rem){.lead{grid-template-columns:1fr}.attention li{flex-direction:column}.attention .tag{min-width:0}
.card{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:.75rem;align-items:end}.card h3,.card .figure,.card .moved{grid-column:1}.card .spark{grid-column:2;grid-row:1/3;margin:0}.card .read{grid-column:2;grid-row:3}.card .rows{grid-column:1/3}
.chart figcaption{min-height:3em}}
.chart{margin:0;padding:.75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.chart svg{display:block}.chart h3+svg{margin-top:.4rem}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(17rem,1fr));gap:.75rem;margin:.75rem 0}.chart svg.calendar{width:100%;height:auto;max-width:24rem}.chart.small{max-width:26rem}
.bar,.on{fill:var(--accent)}.old{fill:var(--mute)}.off{fill:var(--wheat)}.hit{fill:transparent}g:hover .hit{fill:var(--wheat)}
.base{stroke:var(--line)}.axis{fill:var(--soft);font-size:.75rem}
figcaption{margin-top:.5rem;min-height:1.5em}
summary{cursor:pointer;min-height:44px;display:list-item;align-content:center;color:var(--link)}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.9375rem}
th,td{padding:.5rem .75rem .5rem 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top;white-space:nowrap}
tbody th{font-weight:600}.n{text-align:right;padding-right:1.5rem;font-variant-numeric:tabular-nums}
.places tbody th,.places td:last-child{min-width:8rem;white-space:normal}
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
.history,.errors{list-style:none;margin:0;padding:0}
.history li{display:flex;gap:.75rem;padding:.4rem 0;border-bottom:1px solid var(--line)}
.history li>div{min-width:0;flex:1;overflow-wrap:anywhere}
.history details p{margin:.2rem 0;font-size:.875rem}
time{color:var(--soft);font-variant-numeric:tabular-nums}
.errors li{padding:.75rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.errors{display:grid;gap:.75rem}.errors p{margin:.2rem 0}
.said,.errors .said{margin:.4rem 0;padding-inline-start:.75rem;border-inline-start:3px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere}.errors .from{margin-bottom:.6rem}.errors form{margin-top:.5rem}
.line{display:block;width:7.5rem}.line polyline{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round}.line circle{fill:var(--accent);stroke:var(--surface);stroke-width:2}
`;

export const JS = `'use strict';
(function () {
  // The charts' read-out: the day under the pointer or finger, in words below its chart. Away from a chart's marks,
  // every read-out goes back to its caption: a page has several charts, and none keeps a day that's no longer pointed at.
  function show(event) {
    var mark = event.target.closest && event.target.closest('[data-tip]');
    var chart = mark && mark.closest('[data-chart]');
    var outs = document.querySelectorAll('[data-readout]');
    for (var i = 0; i < outs.length; i++) {
      var text = chart && chart.contains(outs[i]) ? mark.getAttribute('data-tip') : outs[i].getAttribute('data-rest');
      if (outs[i].textContent !== text) outs[i].textContent = text;
    }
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
