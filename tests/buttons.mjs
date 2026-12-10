// Version 47: press every button, link, tab, switch and menu on each kind of page, like a curious visitor, and check
// that nothing breaks: no script error, no "undefined"/"NaN" on screen, no blank page, no internal link to a missing page.
//   node buttons.mjs <port> <base> <part>/<parts> [route...]
// Each page kind is pressed through in English and Chinese at desktop width and in English at phone width; the work
// is split into <parts> so GitHub runs the parts side by side. After every press the controls are looked up again
// (a press can add, remove or reorder them); a press that leaves the page or changes a setting is undone by opening
// the page again. Buttons that start the AI download (a large file) are left alone, as are links to other websites
// (the link check covers those).
// Version 48: a page must finish drawing (heading shown, at least 5 controls) or it fails - before, a page still loading
// could pass with nothing pressed; a plain link is pressed once per address on a page; the parts are balanced by cost;
// a press that leaves a page unreadable is reported instead of stopping the run; each page's time is printed.
const [port, base, part = '1/1', ...only] = process.argv.slice(2);
const [partK, partN] = part.split('/').map(Number);
const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page' && !t.url.startsWith('chrome-extension')).webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); let errors = [];
const IGNORE = /api\/live\/headlines|tech-hub-relay|favicon/; // same allow-list as interact.mjs (local-only endpoint, relay)
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0]);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('ERR ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !IGNORE.test((m.params.entry.url ?? '') + m.params.entry.text)) errors.push('LOG ' + (m.params.entry.text + ' ' + (m.params.entry.url ?? '')).slice(0, 200));
  // a press that opens alert/confirm/prompt must not freeze the test
  if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false });
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };

// same readiness rule as interact.mjs; after a press only a short wait (most presses change the page at once).
// `quick`: a page change inside the site (no reload) draws in well under the first-load wait, so it is polled faster;
// it still waits for the heading, for loading placeholders to go and for two identical samples in a row.
const settle = async (max = 3000, needH1 = true, quick = false) => {
  const t0 = Date.now(); let last = null, same = 0;
  await sleep(quick ? 80 : needH1 ? 400 : 120);
  while (Date.now() - t0 < max) {
    const size = await ev(`(() => { const m = document.querySelector('main'); if (document.readyState !== 'complete' || !m || !m.textContent.trim()) return -1;
      if (m.querySelector('.skeleton, .state--loading, .live__item--loading, [aria-busy="true"]')) return -2;
      if (${needH1} && !m.querySelector('h1')) return -3;
      return document.body.innerHTML.length; })()`);
    if (size > 0 && size === last) { if (++same >= (needH1 && !quick ? 2 : 1)) return; } else same = 0;
    last = size; await sleep(quick ? 70 : needH1 ? 150 : 100);
  }
};

// one sample of every kind of page (22), with the device page in each category
const ROUTES = only.length ? only : [
  '#/', '#/devices', '#/devices/smartphone?sort=price', '#/devices/tablet',
  '#/device/samsung-galaxy-s26-ultra', '#/device/apple-iphone-duo', '#/device/apple-ipad-pro-13-m5', '#/device/xiaomi-watch-s3',
  '#/device/redmi-buds-6', '#/compare', '#/compare/samsung-galaxy-s26-ultra,apple-iphone-18-pro-max', '#/chipsets',
  '#/chipset/dimensity-8400', '#/search?q=galaxy%20s26', '#/news', '#/reviews', '#/methodology', '#/coverage',
  '#/charts?tab=cpu', '#/charts?tab=battery', '#/source/soyacincau', '#/brand/samsung',
];
const PASSES = [{ lang: 'en', width: 1366 }, { lang: 'zh', width: 1366 }, { lang: 'en', width: 390 }];
// Version 48: the parts share the work by measured cost (before: every n-th page, which left two parts at 14 min and six
// at 34-36). Cost of a page = link addresses it opens + its other controls + 8 for opening it, averaged over the three
// passes (counted 10 Dec 2026); a route without a number counts as 60. Biggest first, each to the lightest part, so
// every runner gets the same pages each time.
const COST = { '#/devices': 160, '#/devices/smartphone?sort=price': 336, '#/devices/tablet': 196, '#/device/samsung-galaxy-s26-ultra': 115, '#/device/apple-iphone-duo': 88, '#/device/apple-ipad-pro-13-m5': 71, '#/device/xiaomi-watch-s3': 62, '#/compare': 43, '#/compare/samsung-galaxy-s26-ultra,apple-iphone-18-pro-max': 104, '#/chipsets': 212, '#/chipset/dimensity-8400': 36, '#/search?q=galaxy%20s26': 65, '#/news': 179, '#/reviews': 89, '#/methodology': 116, '#/coverage': 397, '#/charts?tab=cpu': 242, '#/charts?tab=battery': 125, '#/source/soyacincau': 101, '#/brand/samsung': 233, '#/': 132, '#/device/redmi-buds-6': 63 };
const ALL = PASSES.flatMap((p) => ROUTES.map((route) => ({ ...p, route })));
const load = Array(partN).fill(0), mine = [];
ALL.map((u, i) => ({ i, c: COST[u.route] ?? 60 })).sort((a, b) => b.c - a.c || a.i - b.i).forEach(({ i, c }) => {
  let k = 0; for (let j = 1; j < partN; j++) if (load[j] < load[k]) k = j;
  load[k] += c; if (k === partK - 1) mine.push(i);
});
const units = mine.sort((a, b) => a - b).map((i) => ALL[i]);

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});

// visible, enabled controls in page order; `key` tells the same control apart after the page re-draws
const LIST = `(() => {
  const SKIP = '[data-ai-start], [data-ai-retry], [download], [disabled], [aria-disabled="true"], [inert] *';
  const sel = 'button, a[href], summary, select, input[type="checkbox"], input[type="radio"], [role="button"], [role="tab"], [role="switch"], [role="menuitem"]';
  return [...document.querySelectorAll(sel)].filter((el) => {
    if (el.matches(SKIP)) return false;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false;
    const st = getComputedStyle(el); if (st.visibility === 'hidden' || st.display === 'none') return false;
    if (el.tagName === 'A') { const u = new URL(el.href, location.href); if (u.origin !== location.origin || el.target === '_blank' || !/^https?:$/.test(u.protocol)) return false; }
    return true;
  });
})()`;
const KEY = (el) => `((el) => (el.tagName + ' ' + (el.getAttribute('data-action') || el.getAttribute('href') || '') + ' ' + (el.getAttribute('aria-label') || el.textContent || el.value || '')).replace(/\\s+/g, ' ').trim().slice(0, 70))(${el})`;
const state = `location.hash + '|' + localStorage.getItem('tch-lang') + '|' + localStorage.getItem('tch.mode.v1') + '|' + localStorage.getItem('tch.theme.v1')`;

let fails = 0, pressed = 0, pagesDone = 0, prefScript = null;
const MIN_CONTROLS = 5; // every page has at least the menu, search, language and theme buttons
const fail = (where, what, msgs) => { fails++; console.log(`FAIL  [${where}] ${what}${msgs.length ? ' — ' + msgs.join(' | ') : ''}`); };
const t0 = Date.now();

for (const u of units) {
  const where = `${u.lang} ${u.width} ${u.route}`;
  const tu = Date.now();
  const prefs = `localStorage.setItem('tch-lang','${u.lang}'); localStorage.setItem('tch.mode.v1', JSON.stringify('detailed')); localStorage.setItem('tch.theme.v1', JSON.stringify('light')); 1`;
  await send('Emulation.setDeviceMetricsOverride', { width: u.width, height: u.width < 600 ? 844 : 900, deviceScaleFactor: 1, mobile: u.width < 600 });
  // the settings are written before the site's own scripts run, so the page opens in one load and draws in the
  // pass's language (before: load the site, write the settings, change the address - a page still loading then
  // drew nothing and the test pressed nothing on it)
  const open = async () => {
    if (prefScript) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: prefScript });
    prefScript = (await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { ${prefs} } catch (e) {}` })).result?.identifier;
    await send('Page.navigate', { url: 'about:blank' }); await sleep(100);
    await send('Page.navigate', { url: base + u.route }); await settle(15000);
    return ev(`!!document.querySelector('main h1')`);
  };
  errors = [];
  const drawn = await open();
  if (errors.length) fail(where, 'opening the page', errors.splice(0));
  if (!drawn) { fail(where, 'the page did not finish drawing in 15 s', []); continue; }
  const home = await ev(state);
  const done = new Set(); let count = 0, reopen = 0;
  for (let guard = 0; guard < 700; guard++) { // the biggest page (coverage) has about 390 controls
    // the first control not pressed yet, looked up afresh
    const next = await ev(`(() => { const done = new Set(${JSON.stringify([...done])}); const list = ${LIST};
      const seen = new Map(); // the same label twice on a page: "#0", "#1" in page order
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        // a plain link to an address already pressed on this page leads to the same page: pressed once per address
        // (news cards link the same device many times); links with an action of their own are pressed one by one
        if (el.tagName === 'A' && !el.hasAttribute('data-action') && !el.hasAttribute('onclick')) { const k = 'A ' + el.getAttribute('href'); if (!done.has(k)) return { i, k }; continue; }
        const b = ${KEY('el')}; const n = seen.get(b) || 0; seen.set(b, n + 1); const k = b + ' #' + n; if (!done.has(k)) return { i, k };
      }
      return null; })()`);
    if (!next || typeof next !== 'object') break;
    done.add(next.k); count++;
    errors = [];
    const how = await ev(`(() => { const el = ${LIST}[${next.i}]; if (!el) return 'gone';
      if (el.tagName === 'SELECT') { const o = [...el.options].find((o) => !o.selected && !o.disabled); if (o) { el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); } return 'select'; }
      el.click(); return 'click'; })()`);
    if (how === 'gone') continue;
    const moved = (await ev('location.hash')) !== u.route; // every route here is the page's own hash ("#/...")
    await settle(moved ? 4000 : 1500, moved, moved); // a link to another page: wait until that page is drawn
    const after = await ev(`(() => { const m = document.querySelector('main'); const t = m ? m.innerText : '';
      const bad = (t.match(/\\bundefined\\b|\\bNaN\\b|\\[object Object\\]|Infinity%/) || [])[0];
      const missing = /^(Page not found|页面未找到|找不到页面)$/.test((document.querySelector('main h1.state__title')?.innerText || '').trim());
      return { blank: !t.trim(), bad: bad || '', missing, s: ${state}, h: location.hash }; })()`);
    const msgs = errors.splice(0);
    if (typeof after?.s !== 'string') { // the press left the site or opened a page that failed to load: report it, open the page again
      fail(where, `pressing ${next.k}`, [...msgs, 'the page could not be read after the press']); reopen++; await open(); errors = []; continue;
    }
    if (after.blank) msgs.push('the page went blank');
    if (after.bad) msgs.push(`"${after.bad}" on the page`);
    if (after.missing && after.h !== u.route) msgs.push(`opened a missing page ${after.h}`);
    if (msgs.length) fail(where, `pressing ${next.k}`, msgs);
    if (after.s !== home) {
      reopen++;
      // only the address changed: go back in-page (fast); a changed setting (language, theme, mode): open afresh
      if (after.s.slice(after.h.length) === home.slice(home.indexOf('|'))) { await ev(`location.hash = ${JSON.stringify(u.route)}; 1`); await settle(4000, true, true); }
      else await open();
      errors = [];
    }
  }
  if (count < MIN_CONTROLS) fail(where, `only ${count} control(s) found - the page did not draw fully`, []);
  pressed += count; pagesDone++;
  console.log(`PASS  [${where}] ${count} controls pressed in ${Math.round((Date.now() - tu) / 1000)} s (page opened again ${reopen}×)`);
}

await ev(`localStorage.setItem('tch-lang','en'); localStorage.setItem('tch.mode.v1', JSON.stringify('detailed')); localStorage.setItem('tch.theme.v1', JSON.stringify('light')); 1`);
await send('Emulation.clearDeviceMetricsOverride');
console.log(`\npages checked: ${pagesDone} of ${units.length} (part cost ${load[partK - 1]} of ${load.reduce((a, b) => a + b, 0)})\ncontrols pressed: ${pressed} in ${Math.round((Date.now() - t0) / 1000)} s (part ${partK} of ${partN})`);
console.log(`${fails} failed check(s)`);
process.exit(0);
