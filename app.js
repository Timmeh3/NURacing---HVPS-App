// NURacing HVPS app - pages, tools and file handling. Data: PARAMS, LAPS (planner), FAULTS, CAN, PEN, EEPROM, DOCS,
// content: LEARN, HOWTO, RESOLVER, MATHS. Android shell exposes window.Android (copy, share, saveFile, openAsset, shareAsset).
'use strict';
(function () {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
const hex = (n, w) => '0x' + n.toString(16).toUpperCase().padStart(w || 3, '0');
const today = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`; };
const view = $('view'), bar = $('bar');
const ANDROID = !!(window.Android && Android.saveFile);

// ---------------- planner inputs, shared by Planner and PEN code
const S = { event: 'Endurance', grip: 'High', mass: 75, soc: 90, temp: 30 };
try { Object.assign(S, JSON.parse(localStorage.getItem('nu26planner') || '{}')); } catch (e) {}
const saveS = () => { try { localStorage.setItem('nu26planner', JSON.stringify(S)); } catch (e) {} };

// ---------------- files out: clipboard, share, save, open
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 2200); }
function copy(text) {
  if (window.Android && Android.copy) { Android.copy(text); return; }
  const done = () => toast('Copied');
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, fb); else fb();
  function fb() { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) {} t.remove(); }
}
const canShare = !!((window.Android && Android.share) || navigator.share);
function share(text) { if (window.Android && Android.share) Android.share(text); else if (navigator.share) navigator.share({ text }).catch(() => {}); }
function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
function saveBytes(name, mime, bytes) {
  if (ANDROID) { toast(Android.saveFile(name, mime, b64(bytes))); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const saveText = (name, text, mime) => saveBytes(name, mime || 'text/plain', new TextEncoder().encode(text));
function openDoc(d, how) {
  if (window.Desktop) { (how === 'share' ? Desktop.saveDoc : Desktop.openDoc)('docs/' + d.f).then(r => { if (r !== 'ok') toast(r); }); return; }
  if (ANDROID) { (how === 'share' ? Android.shareAsset : Android.openAsset).call(Android, 'docs/' + d.f, d.mime); return; }
  if (how === 'share' && navigator.share) { navigator.share({ title: d.t, url: new URL('docs/' + d.f, location.href).href }).catch(() => {}); return; }
  window.open('docs/' + d.f, '_blank');
}

// ---------------- zip (store only) for PEN sketches
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(files) {     // files: [{name, text}] -> Uint8Array
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), name, data); central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  const all = parts.concat(central, [new Uint8Array(e.buffer)]), out = new Uint8Array(off + csize + 22); let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

// config.h with the planner's #define values put in (comments and everything else untouched)
function makeConfig(lines, header) {
  const vals = {};
  lines.forEach(l => { const m = l.match(/^#define\s+(\w+)\s+(\S+)/); if (m) vals[m[1]] = m[2]; });
  let src = PEN.files['config.h'], n = 0;
  src = src.replace(/^(#define\s+)(\w+)(\s+)(\S+)([ \t]*)/gm, (all, a, name, sp, v, tr) => {
    if (!(name in vals)) return all;
    n++; const nv = vals[name], pad = tr.length - (nv.length - v.length);   // keep the comments lined up
    return a + name + sp + nv + (tr.length ? ' '.repeat(Math.max(1, pad)) : '');
  });
  return { text: header.map(h => '// ' + h).join('\n') + '\n\n' + src, n, missing: Object.keys(vals).filter(k => !new RegExp('#define\\s+' + k + '\\s').test(PEN.files['config.h'])) };
}
function penZip(folder, lines, header) {
  const files = [];
  for (const [name, text] of Object.entries(PEN.files)) {
    if (name === 'config.h' && lines) continue;
    files.push({ name: folder + '/' + (name === 'PEN_ECU_V6.6.ino' ? folder + '.ino' : name), text });
  }
  if (lines) files.push({ name: folder + '/config.h', text: makeConfig(lines, header).text });
  files.push({ name: folder + '/README_APP.txt', text:
    `${folder} - built by the NURacing HVPS app on ${today()}\n${(header || ['Stock PEN_ECU_V6.6 from PEN Code > Working Code']).join('\n')}\n\n` +
    `Only config.h differs from PEN_ECU_V6.6 (Working Code). The main .ino is renamed to match the folder (Arduino needs this).\n` +
    `Needs the NU24_CAN library in your Arduino libraries folder. Board: Teensy 4.0. Check the serial monitor (9600) after flashing.\n` });
  saveBytes(folder + '.zip', 'application/zip', zip(files));
}

// ---------------- small UI helpers
const card = (inner, cls) => `<div class="card ${cls || ''}">${inner}</div>`;
function blocks(arr) {
  return arr.map(b => {
    if (b.p) return `<p>${md(b.p)}</p>`;
    if (b.h) return `<h3>${md(b.h)}</h3>`;
    if (b.warn) return `<div class="callout warn">&#9888; ${md(b.warn)}</div>`;
    if (b.tip) return `<div class="callout tip">${md(b.tip)}</div>`;
    if (b.eq) return eqHTML(b.eq);
    if (b.list) return `<ul>${b.list.map(x => `<li>${md(x)}</li>`).join('')}</ul>`;
    if (b.steps) return `<ol class="steps">${b.steps.map(x => `<li><strong>${md(x.t)}</strong><span>${md(x.b)}</span></li>`).join('')}</ol>`;
    if (b.table) return table(b.table.head, b.table.rows);
    if (b.svg) return `<div class="fig">${SVGS[b.svg]}</div>`;
    return '';
  }).join('');
}
const eqHTML = e => (typeof MATH !== 'undefined' && MATH[e]) ? `<div class="eq">${MATH[e]}</div>` : `<div class="eq">${esc(e)}</div>`;
const table = (head, rows, cls) => `<div class="scroll"><table class="${cls || ''}"><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${md(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
const listItem = (href, t, s, extra) => `<a class="item" href="${href}"><div><b>${esc(t)}</b><span>${esc(s)}</span></div>${extra || '<i>&rsaquo;</i>'}</a>`;

// SVG line plot. series: [{pts:[[x,y]], col, lab, dash}]  opts: {x:[min,max], y:[min,max], xl, yl, v:[[x,label]], h:[[y,label]]}
function plot(series, o) {
  const W = 340, H = 200, L = 40, R = 10, T = 12, B = 30, iw = W - L - R, ih = H - T - B;
  const X = x => L + (x - o.x[0]) / (o.x[1] - o.x[0]) * iw, Y = y => T + ih - (y - o.y[0]) / (o.y[1] - o.y[0]) * ih;
  const ticks = (a, b, n) => { const st = Math.pow(10, Math.floor(Math.log10((b - a) / n))), m = [1, 2, 5, 10].find(k => (b - a) / (st * k) <= n) * st; const r = []; for (let v = Math.ceil(a / m) * m; v <= b + 1e-9; v += m) r.push(+v.toFixed(6)); return r; };
  let g = '';
  ticks(o.y[0], o.y[1], 5).forEach(v => g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${L - 5}" y="${Y(v) + 4}" class="tk" text-anchor="end">${v}</text>`);
  ticks(o.x[0], o.x[1], 6).forEach(v => g += `<text x="${X(v)}" y="${H - B + 15}" class="tk" text-anchor="middle">${v}</text>`);
  (o.v || []).forEach(([x, lab]) => { const r = X(x) > L + iw * 0.8; g += `<line x1="${X(x)}" x2="${X(x)}" y1="${T}" y2="${T + ih}" class="ref"/><text x="${X(x) + (r ? -3 : 3)}" y="${T + 10}" class="tk" text-anchor="${r ? 'end' : 'start'}">${esc(lab)}</text>`; });
  (o.h || []).forEach(([y, lab]) => g += `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" class="ref"/><text x="${W - R - 2}" y="${Y(y) - 4}" class="tk" text-anchor="end">${esc(lab)}</text>`);
  series.forEach(s => {
    const d = s.pts.filter(p => isFinite(p[1])).map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(Math.max(o.y[0], Math.min(o.y[1], p[1]))).toFixed(1)).join('');
    g += `<path d="${d}" fill="none" stroke="${s.col}" stroke-width="2.2" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
  });
  g += `<text x="${L + iw / 2}" y="${H - 3}" class="ax" text-anchor="middle">${esc(o.xl)}</text><text x="11" y="${T + ih / 2}" class="ax" text-anchor="middle" transform="rotate(-90 11 ${T + ih / 2})">${esc(o.yl)}</text>`;
  const leg = series.filter(s => s.lab).map(s => `<span><i style="background:${s.col}"></i>${esc(s.lab)}</span>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="plot">${g}</svg>${leg ? `<div class="legend">${leg}</div>` : ''}`;
}
const COL = { b: '#4a7cf0', o: '#f26a21', g: '#3fbf86', w: '#d8deea', r: '#ff5d5d', y: '#ffc145' };

// ---------------- pages
const PAGES = {};
function page(title, html, back) {
  bar.innerHTML = `<a class="back" href="${back || '#'}" aria-label="Back">&lsaquo;</a><img src="img/logo_s.png" alt=""><h1>${esc(title)}</h1>`;
  document.body.classList.remove('home');
  view.innerHTML = html; window.scrollTo(0, 0);
}

const TILES = [
  ['planner', 'Event planner', 'config.h settings for today', 'M4 18h16M6 14l4-4 3 3 5-6'],
  ['pen', 'PEN code', 'Ready-to-flash sketch per event', 'M8 7l-5 5 5 5M16 7l5 5-5 5M13 5l-2 14'],
  ['resolver', 'Resolver tuning', 'Step by step + Gamma calculator', 'M12 3a9 9 0 1 0 9 9M12 7v5l4 2M17 3h4v4'],
  ['faults', 'Inverter faults', 'Every fault code + decoder', 'M12 3l10 18H2zM12 10v5M12 18v.5'],
  ['can', 'CAN messages', 'All 177 messages on the bus', 'M3 12h18M7 8v8M12 6v12M17 8v8'],
  ['howto', 'How-to', 'RMS GUI, C2Prog, Arduino, tools', 'M4 6h16M4 12h10M4 18h13'],
  ['docs', 'Documents', 'Manuals, datasheets, looms', 'M6 3h8l4 4v14H6zM14 3v4h4'],
  ['maths', 'The maths', 'How the models work', 'M5 5h14M5 19h14M9 5l6 7-6 7'],
  ['learn', 'HVPS 101', 'Start here if you are new', 'M3 8l9-4 9 4-9 4zM7 10v5c3 2 7 2 10 0v-5'],
];
PAGES[''] = () => {
  document.body.classList.add('home'); bar.innerHTML = '';
  view.innerHTML = `<div class="tiles">${TILES.map(([id, t, s, d]) =>
    `<a class="tile" href="#${id}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><b>${t}</b><span>${s}</span></a>`).join('')}</div>
    ${card(`<h2>NU26 HVPS</h2>${table(['', ''], [['Pack', CAR.pack], ['Inverter', CAR.inverter], ['Motor', CAR.motor], ['PEN', CAR.pen], ['CAN', CAR.can]], 'kv')}`)}`;
};

// ---- Planner
PAGES.planner = () => {
  page('Event planner', `${card(`
    <label class="l">Event</label><div class="seg" id="event">${['AutoX', 'Endurance', 'Skid', 'Accel'].map(v => `<button data-v="${v}">${v}</button>`).join('')}</div>
    <label class="l">Grip</label><div class="seg" id="grip"><button data-v="High">High</button><button data-v="Medium">Medium</button><button data-v="Low">Low / Wet</button></div>
    <div class="row"><div><label class="l">Driver weight</label><div class="num"><input id="mass" type="number" inputmode="decimal"><span>KG</span></div></div>
    <div><label class="l">SOC</label><div class="num"><input id="soc" type="number" inputmode="decimal"><span>%</span></div></div></div>
    <label class="l">Battery temp &middot; hottest on the BMS</label><div class="num"><input id="temp" type="number" inputmode="decimal"><span>&deg;C</span></div>
    <button class="go" id="go">Get settings</button>`)}<div id="out"></div>`);
  ['event', 'grip'].forEach(k => {
    const el = $(k), paint = () => el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === S[k]));
    el.onclick = e => { if (e.target.dataset.v) { S[k] = e.target.dataset.v; paint(); } }; paint();
  });
  $('mass').value = S.mass; $('soc').value = S.soc; $('temp').value = S.temp;
  $('go').onclick = function () {
    S.mass = parseFloat($('mass').value); S.soc = parseFloat($('soc').value); S.temp = parseFloat($('temp').value);
    if ([S.mass, S.soc, S.temp].some(x => !isFinite(x))) { $('out').innerHTML = card('<p>Fill in weight, SOC and temperature.</p>', 'warnc'); return; }
    saveS(); const btn = this; btn.disabled = true; btn.textContent = 'Working...';
    setTimeout(() => {
      try { renderPlan(runPlan(), $('out')); $('out').scrollIntoView({ behavior: 'smooth' }); }
      catch (e) { $('out').innerHTML = card(`<p>${esc(e.message || e)}</p>`, 'warnc'); }
      btn.disabled = false; btn.textContent = 'Get settings';
    }, 30);
  };
};
const runPlan = (ev) => plan({ event: ev || S.event, driverMass: S.mass, SOC: S.soc, packTemp: S.temp, grip: S.grip, date: today() }, PARAMS, LAPS);
const hl = l => { const m = l.match(/^#define(\s+)(\S+)(\s+)(\S+)(\s*)(\/\/.*)?$/); if (!m) return `<span class="c">${esc(l)}</span>`;
  return `<span class="k">#define</span>${m[1]}<span class="n">${esc(m[2])}</span>${m[3]}<span class="v">${esc(m[4])}</span>${m[5]}${m[6] ? `<span class="c">${esc(m[6])}</span>` : ''}`; };
function folderFor(title) {
  const t = title.split(' | ')[0].toUpperCase().replace(/,/g, '').replace(/\(TODAY\)/, '').trim().split(/\s+/);
  const ev = t[0], extra = ev === 'ACCEL' ? '_TC' + t[2] : ev === 'SKID' ? '_' + t[1] : '';
  return 'PEN_ECU_V6.6_' + ev + extra;
}
function renderPlan(o, el) {
  let h = card(`<div class="head">${esc(o.header)}</div>`);
  if (o.warnings.length) h += card(o.warnings.map(w => `<p>&#9888; ${esc(w)}</p>`).join(''), 'warnc');
  o.blocks.forEach((b, i) => {
    const notes = b.lines.filter(l => l.startsWith('// ') && !l.startsWith('// =====')).map(l => l.slice(3));
    h += card(`<h3 class="bt">${esc(b.title.split(' | ')[0])}</h3>${notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      <pre>${b.lines.map(hl).join('\n')}</pre><div class="btns"><button data-c="${i}">Copy</button>${canShare ? `<button data-s="${i}">Share</button>` : ''}<button class="pri" data-z="${i}">PEN code &#8681;</button></div>`);
  });
  if (o.table) h += card(`<h2>MAX_POWER options</h2>${`<div class="scroll"><table><tr><th>kW</th><th>time</th><th>kWh</th><th>hottest</th><th>SOC</th><th>min DCL</th><th>pts</th></tr>` +
    o.table.map(x => `<tr class="${x.best ? 'best' : ''}"><td>${(x.P / 1e3).toFixed(0)}</td><td>${x.time.toFixed(0)} s</td><td>${x.E.toFixed(2)}</td><td>${x.hot.toFixed(1)}&deg;</td><td>${(100 * x.soc).toFixed(0)}%</td><td>${x.minDCL.toFixed(0)} A</td><td>${x.pts.toFixed(1)}</td></tr>`).join('') + '</table></div>'}`);
  if (o.summary.length) h += card(o.summary.map(s => `<p class="sum">${esc(s)}</p>`).join(''));
  el.innerHTML = h;
  el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => copy(o.blocks[+b.dataset.c].lines.join('\n')));
  el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => share(o.blocks[+b.dataset.s].lines.join('\n')));
  el.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { const bl = o.blocks[+b.dataset.z];
    penZip(folderFor(bl.title), bl.lines, [`Settings from the NURacing HVPS app, ${today()}`, bl.title.replace(' | ', ' - ').replace(/ \| NU26 planner.*/, ''), ...bl.lines.filter(l => l.startsWith('// model')).map(l => l.slice(3))]); });
}

// ---- PEN code
PAGES.pen = (sub) => {
  if (sub && sub.startsWith('file/')) {
    const name = decodeURIComponent(sub.slice(5)), src = PEN.files[name];
    page(name, card(`<div class="btns"><button id="cp">Copy</button><button id="dl">Save file</button></div>`) +
      `<pre class="code">${src.split('\n').map(l => l.startsWith('#define') ? hl(l) : `<span class="${/^\s*\/\//.test(l) ? 'c' : ''}">${esc(l)}</span>`).join('\n')}</pre>`, '#pen');
    $('cp').onclick = () => copy(src); $('dl').onclick = () => saveText(name, src); return;
  }
  const evs = [['Accel', 'Accel - TC off and TC on'], ['AutoX', 'AutoX'], ['Endurance', 'Endurance'], ['Skid', 'Skid - High, Medium and Low grip']];
  page('PEN code', card(`<p>Each download is the complete <b>PEN_ECU_V6.6</b> sketch with <code>config.h</code> set by the planner for these conditions - unzip, open in Arduino, flash. Everything else is the Working Code exactly.</p>
      <div class="chips">${['grip', 'mass', 'soc', 'temp'].map(k => `<span>${k === 'grip' ? S.grip + ' grip' : k === 'mass' ? S.mass + ' kg' : k === 'soc' ? 'SOC ' + S.soc + ' %' : S.temp + ' &deg;C'}</span>`).join('')}<a href="#planner">change</a></div>
      ${evs.map(([e, t]) => `<button class="wide" data-e="${e}">${t}</button>`).join('')}<div id="penout"></div>`) +
    card(`<h2>Stock code</h2><p>PEN_ECU_V6.6 exactly as in PEN Code &gt; Working Code (current car settings).</p><button class="wide" id="stock">Download PEN_ECU_V6.6</button>
      <div class="list">${Object.keys(PEN.files).map(f => listItem('#pen/file/' + encodeURIComponent(f), f, (PEN.files[f].split('\n').find(l => /^\/\/ ?\w/.test(l) && !/Pedal Box Electronic Node -/.test(l)) || '').replace(/^\/\/\s*/, '').slice(0, 70))).join('')}</div>`) +
    card(`<p class="small">Needs the <b>NU24_CAN</b> library to compile (not in the HVPS Directory - get it from the team GitHub). See How-to &gt; Arduino IDE.</p>`));
  $('stock').onclick = () => penZip('PEN_ECU_V6.6', null, null);
  view.querySelectorAll('[data-e]').forEach(b => b.onclick = () => {
    b.disabled = true; const t = b.textContent; b.textContent = 'Working...';
    setTimeout(() => { try { const o = runPlan(b.dataset.e); renderPlan(o, $('penout')); } catch (e) { toast(e.message); } b.disabled = false; b.textContent = t; }, 30);
  });
};

// ---- Resolver
PAGES.resolver = () => {
  const R = RESOLVER;
  page('Resolver tuning', card(blocks(R.intro)) +
    card(`<h2>Spin speed check</h2><p class="small">Hub (drill) speed to motor speed and the voltage the motor generates on the HV side.</p>
      <div class="row"><div><label class="l">Hub rpm</label><div class="num"><input id="hub" type="number" inputmode="decimal" value="200"><span>RPM</span></div></div>
      <div><label class="l">Motor rpm</label><div class="num"><input id="mot" type="number" inputmode="decimal"><span>RPM</span></div></div></div><div id="spin"></div>`) +
    card(`<h2>Steps</h2><ol class="steps">${R.steps.map(s => s.warn ? `<li class="w">${blocks([s])}</li>` : `<li><strong>${md(s.t)}</strong><span>${md(s.b)}</span></li>`).join('')}</ol>`) +
    card(`<h2>Gamma calculator</h2>
      <label class="l">Current Gamma_Adjust (x10) - what the GUI shows now</label><div class="num"><input id="g0" type="number" inputmode="numeric" value="-2065"><span>&deg;&times;10</span></div>
      <label class="l">Delta_Resolver_In_Fil readings (x10) - one or more, comma separated</label><div class="num"><input id="dl" type="text" inputmode="text" placeholder="e.g. 828, 832, 826"><span>&deg;&times;10</span></div>
      <label class="l">Feedback_Speed sign while you read it</label><div class="seg" id="dir"><button data-v="-1" class="on">Negative (target -900)</button><button data-v="1">Positive (target +900)</button></div>
      <div id="gout"></div>`) +
    card(`<h2>If it will not calibrate</h2>${table(['Symptom', 'Check'], R.trouble)}`) +
    card(`<h2>Resolver wiring</h2>${table(['CM200 pin', 'Name', 'Signal', 'Tamagawa lead'], R.wiring.pins)}<p class="small">${esc(R.wiring.note)}</p>
      <h3>Team checks - resolver checking.xlsx</h3><p class="small">RPM feedback sign and delta reading seen for each way of connecting the leads (pin A1-D1 columns).</p>${table(R.wiring.sheetHead, R.wiring.sheet, 'tight')}`));
  const G = 46 / 14, KE = 0.0478 * Math.SQRT2;
  const spin = (from) => {
    let hub = parseFloat($('hub').value), mot = parseFloat($('mot').value);
    if (from === 'hub') { mot = hub * G; $('mot').value = isFinite(mot) ? Math.round(mot) : ''; } else { hub = mot / G; $('hub').value = isFinite(hub) ? Math.round(hub) : ''; }
    if (!isFinite(mot)) { $('spin').innerHTML = ''; return; }
    const v = KE * mot, ok = mot >= 525 && v < 60;
    $('spin').innerHTML = `<div class="stat ${ok ? 'ok' : 'bad'}"><b>${v.toFixed(0)} V DC</b><span>generated at ${Math.round(mot)} motor rpm &middot; ${(mot * Math.PI * 0.4064 * 60 / 1000 / G).toFixed(0)} kph wheel speed</span></div>
      <p class="small">${mot < 525 ? 'Too slow - the inverter only shows the delta angle above 525 motor rpm (hub 160 rpm).' : v >= 60 ? 'Above 60 V DC - this is high voltage. Slow down to under 850 motor rpm (hub 259 rpm).' : 'Good - fast enough for a delta reading and under 60 V.'}</p>`;
  };
  $('hub').oninput = () => spin('hub'); $('mot').oninput = () => spin('mot'); spin('hub');
  let dir = -1;
  const calc = () => {
    const g0 = parseFloat($('g0').value);
    const vals = $('dl').value.split(/[,;\s]+/).filter(x => x.trim() !== '').map(Number).filter(isFinite);
    if (!isFinite(g0) || !vals.length) { $('gout').innerHTML = '<p class="small">Enter the current Gamma_Adjust and at least one delta reading.</p>'; return; }
    const avg = vals.reduce((a, x) => a + x, 0) / vals.length, spread = Math.max(...vals) - Math.min(...vals), target = 900 * dir;
    const err = avg - target, ng = Math.round(g0 + err), done = Math.abs(err) <= 7;
    const wrap = x => { let y = ((x + 1800) % 3600 + 3600) % 3600 - 1800; return y; };
    $('gout').innerHTML = done
      ? `<div class="stat ok"><b>Calibrated</b><span>delta ${avg.toFixed(0)} is within &plusmn;7 of ${target}. Program ${g0} into Gamma_Adjust_EEPROM_(Deg)_x_10.</span></div>`
      : `<div class="stat"><b>${ng}</b><span>new Gamma_Adjust_(Deg)_x_10 = ${g0} + (${avg.toFixed(0)} - ${target}) &middot; ${(ng / 10).toFixed(1)}&deg;</span></div>
         <p class="small">Enter ${ng} in the Memory View, spin again and re-read. ${Math.abs(ng) > 1800 ? `(Same angle as ${wrap(ng)} - use whichever the team has been using; NU26 has used values below -1800.)` : ''}</p>`;
    if (spread > 40) $('gout').innerHTML += `<p class="small warnt">Readings spread over ${spread} counts (${(spread / 10).toFixed(1)}&deg;) - hold a steadier speed; it should move less than about 20.</p>`;
    if (Math.abs(avg) < 150) $('gout').innerHTML += `<p class="small warnt">A delta near 0 usually means the phases and resolver disagree - see the table below before changing Gamma.</p>`;
  };
  $('dir').onclick = e => { if (!e.target.dataset.v) return; dir = +e.target.dataset.v; $('dir').querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); calc(); };
  $('g0').oninput = calc; $('dl').oninput = calc; calc();
};

// ---- Faults
const allFaults = () => FAULTS.run.map(f => Object.assign({ kind: 'RUN' }, f)).concat(FAULTS.post.map(f => Object.assign({ kind: 'POST' }, f)));
const faultCard = f => `<div class="fault ${f.name === 'Reserved' ? 'res' : ''}"><div class="fh"><b>${esc(f.name)}</b><span class="tag">${f.kind}</span></div>
  <div class="fc"><code>${f.hex}</code> &middot; ${f.kind}_Fault_${f.word} = <b>${f.wv}</b> (${hex(f.wv, 4)}) &middot; bit ${f.bit}</div>${f.desc ? `<p>${esc(f.desc)}</p>` : ''}${f.nu26 ? `<div class="callout tip">${esc(f.nu26)}</div>` : ''}</div>`;
PAGES.faults = (sub) => {
  if (sub && sub.startsWith('cap/')) return capturePage(+sub.slice(4));
  if (sub === 'open') return capturePage(-1);
  const caps = FAULTS.captures.map((c, i) => { const d = parseDiag(c.raw), lo = new Set(d.rows.map(r => r[16])); const codes = [...lo].filter(x => x); return listItem('#faults/cap/' + i, c.file, codes.length ? `Run_Fault_Lo ${codes.join(', ')} - ${decode(codes[0], 'run', 'Lo').map(f => f.name).join(', ')}` : 'No fault in the buffer (cleared or LV cycled before download)'); }).join('');
  page('Inverter faults', card(`<h2>Decode a fault number</h2><p class="small">Type the number from the RMS GUI, DiagDataViewer or MoTeC (decimal, or hex with 0x).</p>
      <div class="row"><div><div class="num"><input id="fv" type="text" placeholder="e.g. 512"></div></div></div>
      <label class="l">Fault type</label><div class="seg" id="fk"><button data-v="run" class="on">RUN</button><button data-v="post">POST</button></div>
      <label class="l">Which number is it</label><div class="seg" id="fw"><button data-v="Lo" class="on">Lo word</button><button data-v="Hi">Hi word</button><button data-v="32">32-bit</button></div><div id="fout"></div>`) +
    card(`<h2>NU26 captures</h2><p class="small">Diagnostic data downloaded from the car's CM200 (MC &gt; CM200 Diag Files). Tap one to see the phase currents.</p><div class="list">${caps}</div>
      <label class="wide filebtn">Open a diag file from the phone<input type="file" id="df" hidden></label>`) +
    card(`<div class="num"><input id="fs" type="search" placeholder="Search faults"></div><div id="flist"></div>`) +
    card(`<p class="small">${esc(FAULTS.source)}. RUN faults stop the motor while running; POST faults are found in the power-up self test. The Hardware Gate/Desaturation fault needs LV cycled; the rest clear with Clear Faults once the cause is gone.</p>`));
  let kind = 'run', word = 'Lo';
  const seg = (id, set) => $(id).onclick = e => { if (!e.target.dataset.v) return; set(e.target.dataset.v); $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); dec(); };
  const dec = () => {
    const s = $('fv').value.trim(); if (!s) { $('fout').innerHTML = ''; return; }
    const v = s.toLowerCase().startsWith('0x') ? parseInt(s, 16) : parseInt(s, 10);
    if (!isFinite(v)) { $('fout').innerHTML = '<p class="small">Not a number.</p>'; return; }
    const fs = decode(v, kind, word);
    $('fout').innerHTML = fs.length ? fs.map(f => faultCard(Object.assign({ kind: kind.toUpperCase() }, f))).join('') : '<p class="small">No faults in that number.</p>';
  };
  seg('fk', v => kind = v); seg('fw', v => word = v); $('fv').oninput = dec;
  const list = () => { const q = $('fs').value.toLowerCase(); $('flist').innerHTML = allFaults().filter(f => f.name !== 'Reserved' && (!q || (f.name + f.desc + f.hex + f.wv + (f.nu26 || '')).toLowerCase().includes(q))).map(faultCard).join(''); };
  $('fs').oninput = list; list();
  $('df').onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(t => { window._diag = { file: f.name, raw: t }; location.hash = '#faults/open'; }); };
};
function decode(v, kind, word) {
  const set = kind === 'post' ? FAULTS.post : FAULTS.run, v32 = word === 'Hi' ? v * 65536 : v;
  return set.filter(f => f.name !== 'Reserved' ? Math.floor(v32 / Math.pow(2, f.bit)) % 2 === 1 : false);
}
function parseDiag(raw) {
  const rows = raw.split(/\r?\n/).filter(l => /^\d/.test(l)).map(l => l.split(',').filter(x => x.trim() !== '').map((x, i) => {
    let n = parseInt(x, 10); if (i < 16 && n > 32767) n -= 65536; return i < 16 ? n / FAULTS.diagMult[i] : n; }));
  return { rows, date: (raw.split('\n')[0] || '').replace(/^#\s*/, '') };
}
function capturePage(i) {
  const c = i >= 0 ? FAULTS.captures[i] : window._diag; if (!c) { location.hash = '#faults'; return; }
  const d = parseDiag(c.raw); if (!d.rows.length) { page('Diag file', card('<p>No diagnostic rows found in that file.</p>', 'warnc'), '#faults'); return; }
  const col = n => d.rows.map((r, k) => [k, r[FAULTS.diagCols.indexOf(n)]]);
  const rng = (ser, pad) => { const v = ser.flatMap(s => s.map(p => p[1])); let a = Math.min(...v), b = Math.max(...v); if (a === b) { a -= 1; b += 1; } const m = (b - a) * (pad || 0.08); return [Math.floor(a - m), Math.ceil(b + m)]; };
  const fi = d.rows.findIndex(r => r[16] || r[17]), N = d.rows.length;
  const iabc = [col('Ia'), col('Ib'), col('Ic')], peak = Math.max(...iabc.flat().map(p => Math.abs(p[1])));
  const codes = [...new Set(d.rows.map(r => r[16]).filter(x => x))], codesHi = [...new Set(d.rows.map(r => r[17]).filter(x => x))];
  const vline = fi >= 0 ? [[fi, 'fault']] : [];
  page(c.file, card(`<div class="head">${esc(d.date)} &middot; ${N} samples at 12 kHz = ${(N / 12).toFixed(1)} ms</div>
     ${fi >= 0 ? `<div class="stat bad"><b>${decode(codes[0] || 0, 'run', 'Lo').concat(decode(codesHi[0] || 0, 'run', 'Hi')).map(f => f.name).join(', ')}</b><span>Run_Fault_Lo ${codes.join(', ') || 0}, Hi ${codesHi.join(', ') || 0} &middot; first seen at sample ${fi} &middot; peak phase current ${peak.toFixed(0)} A</span></div>`
       : `<div class="stat"><b>No fault recorded</b><span>The buffer was cleared or LV was cycled before this was downloaded - it shows normal data, not the fault.</span></div>`}`) +
    card(`<h3>Phase currents</h3>${plot([{ pts: iabc[0], col: COL.o, lab: 'Ia' }, { pts: iabc[1], col: COL.b, lab: 'Ib' }, { pts: iabc[2], col: COL.g, lab: 'Ic' }], { x: [0, N - 1], y: rng(iabc), xl: 'sample (1/12 ms)', yl: 'A', v: vline })}`) +
    card(`<h3>Current commands</h3>${plot([{ pts: col('Iq_cmd'), col: COL.o, lab: 'Iq cmd' }, { pts: col('Id_cmd'), col: COL.b, lab: 'Id cmd' }], { x: [0, N - 1], y: rng([col('Iq_cmd'), col('Id_cmd')]), xl: 'sample', yl: 'A', v: vline })}`) +
    card(`<h3>DC bus</h3>${plot([{ pts: col('Vdc'), col: COL.y, lab: 'Vdc' }], { x: [0, N - 1], y: rng([col('Vdc')]), xl: 'sample', yl: 'V', v: vline })}`) +
    card(`<h3>Resolver angle</h3>${plot([{ pts: col('Gamma_Resolver'), col: COL.w, lab: 'Gamma_Resolver' }, { pts: col('Gamma_Observer'), col: COL.b, lab: 'Gamma_Observer', dash: 1 }], { x: [0, N - 1], y: [0, 360], xl: 'sample', yl: 'deg', v: vline })}`) +
    card(`<div class="btns"><button id="dr">Save raw file</button></div><p class="small">Columns: ${FAULTS.diagCols.join(', ')}. Values scaled as in the CM200 software manual (6.8.2).</p>`), '#faults');
  $('dr').onclick = () => saveText(c.file.replace(/[^\w .()-]/g, '_') + '.txt', c.raw);
}

// ---- CAN
PAGES.can = (sub) => {
  if (sub && sub.startsWith('m/')) return canMsg(+sub.slice(2));
  const F = [['all', 'All'], ['pentx', 'PEN sends'], ['penrx', 'PEN reads'], ['INV', 'Inverter'], ['BATRIUM', 'BMS'], ['other', 'Other nodes']];
  page('CAN messages', card(`<p class="small">${CAN.msgs.length} messages in NU24.dbc &middot; ${CAN.bitrate / 1000} kbit/s &middot; 11-bit IDs except the DC-DC and charger (29-bit). Tap a message for its signals.</p>
    <div class="num"><input id="cs" type="search" placeholder="Search ID, name or signal"></div><div class="chips sel" id="cf">${F.map(([k, t], i) => `<button data-v="${k}" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div>`) + `<div id="cl"></div>`);
  let f = sessionStorage.getItem('canf') || 'all';
  const draw = () => {
    const q = $('cs').value.trim().toLowerCase(), qn = q.startsWith('0x') ? parseInt(q, 16) : NaN;
    const ms = CAN.msgs.map((m, i) => [m, i]).filter(([m]) => (f === 'all' || (f === 'pentx' && m.penTx) || (f === 'penrx' && m.penRx) || m.tx.includes(f) ||
      (f === 'other' && !m.tx.includes('INV') && !m.tx.includes('PEN') && !m.tx.includes('BATRIUM'))) &&
      (!q || m.id === qn || hex(m.id).toLowerCase().includes(q) || m.n.toLowerCase().includes(q) || m.sigs.some(s => s.n.toLowerCase().includes(q))));
    $('cl').innerHTML = card(`<div class="list">${ms.map(([m, i]) => `<a class="item" href="#can/m/${i}"><code class="id">${hex(m.id, m.ext ? 8 : 3)}</code><div><b>${esc(m.n)}</b><span>${esc(m.tx.join(', '))} &middot; ${m.dlc} B${m.cyc ? ' &middot; ' + m.cyc + ' ms' : ''}${m.penTx ? ' &middot; <em>PEN sends</em>' : ''}${m.penRx ? ' &middot; <em>PEN reads</em>' : ''}</span></div><i>&rsaquo;</i></a>`).join('') || '<p class="small">Nothing matches.</p>'}</div>`);
  };
  $('cf').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === f));
  $('cf').onclick = e => { if (!e.target.dataset.v) return; f = e.target.dataset.v; sessionStorage.setItem('canf', f); $('cf').querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); draw(); };
  $('cs').oninput = draw; draw();
};
function canMsg(i) {
  const m = CAN.msgs[i];
  const who = m.tx.map(t => CAN.nodes[t] ? `<b>${t}</b> - ${esc(CAN.nodes[t])}` : `<b>${t}</b>`).join('<br>');
  page(hex(m.id, m.ext ? 8 : 3) + ' ' + m.n, card(`<div class="kvs"><div><span>ID</span><b>${hex(m.id, m.ext ? 8 : 3)} (${m.id})${m.ext ? ' extended' : ''}</b></div><div><span>Length</span><b>${m.dlc} bytes</b></div>
      ${m.cyc ? `<div><span>Rate</span><b>every ${m.cyc} ms</b></div>` : ''}<div><span>Sent by</span><b style="font-weight:400">${who}</b></div></div>
      ${m.penTx ? '<div class="callout tip">The PEN (V6.6) sends this.</div>' : ''}${m.dbcPenUnused ? '<div class="callout">Listed as a PEN message in the DBC, but PEN_ECU_V6.6 does not send it.</div>' : ''}
      ${m.c ? `<p class="small">${esc(m.c)}</p>` : ''}`) +
    card(`<h3>Signals</h3>${m.sigs.map(s => `<div class="sig"><div class="fh"><b>${esc(s.n)}</b>${s.pen ? '<span class="tag">PEN reads</span>' : ''}</div>
      <div class="fc">bit ${s.st}, ${s.len} bit${s.len > 1 ? 's' : ''}${s.be ? ' big-endian' : ''}${s.sg ? ' signed' : ''} &middot; value = raw &times; ${s.sc}${s.of ? ' + ' + s.of : ''}${s.u ? ' ' + esc(s.u) : ''}</div>
      ${s.c ? `<p class="small">${esc(s.c)}</p>` : ''}${Object.keys(s.ch).length ? `<p class="small">${Object.entries(s.ch).map(([k, v]) => `${esc(k)} = ${esc(v)}`).join(' &middot; ')}</p>` : ''}</div>`).join('') || '<p class="small">No signals defined.</p>'}`), '#can');
}

// ---- How-to, Learn (articles)
function articles(key, title, arr, sub) {
  if (sub) { const a = arr.find(x => x.id === sub); if (a) { page(a.t, card(`<p class="lead">${esc(a.s)}</p>${blocks(a.b)}`), '#' + key); return; } }
  page(title, card(`<div class="list">${arr.map(a => listItem('#' + key + '/' + a.id, a.t, a.s)).join('')}</div>`) +
    (key === 'howto' ? card(`<div class="list">${listItem('#resolver', 'Resolver tuning', 'Step-by-step calibration with the Gamma calculator')}${listItem('#pen', 'Flash event settings', 'Download a ready-to-flash PEN sketch')}</div>`) : ''));
}
PAGES.howto = sub => articles('howto', 'How-to', HOWTO, sub);
PAGES.learn = sub => articles('learn', 'HVPS 101', LEARN, sub);

// ---- Documents
PAGES.docs = () => {
  const groups = [...new Set(DOCS.map(d => d.g))];
  page('Documents', card(`<div class="num"><input id="ds" type="search" placeholder="Search documents"></div><p class="small">${DOCS.length} files${ANDROID || window.Desktop ? ' kept inside the app - they open with no signal' : ''}. ${window.Desktop ? 'Click to open; &#8681; to save a copy.' : 'Tap to open; &#8681; to save or share.'}</p>`) + `<div id="dlst"></div>`);
  const draw = () => {
    const q = $('ds').value.toLowerCase();
    $('dlst').innerHTML = groups.map(g => { const ds = DOCS.map((d, i) => [d, i]).filter(([d]) => d.g === g && (!q || (d.t + d.d + d.f + g).toLowerCase().includes(q)));
      return ds.length ? card(`<h3>${esc(g)}</h3><div class="list">${ds.map(([d, i]) => d.off
        ? `<div class="item doc off"><div><b>${esc(d.t)}</b><span>Manufacturer's document - in the Android and Windows apps, not on the website</span></div></div>`
        : `<div class="item doc"><a data-o="${i}"><b>${esc(d.t)}</b><span>${esc(d.d)} &middot; ${d.kb >= 1024 ? (d.kb / 1024).toFixed(1) + ' MB' : d.kb + ' KB'}</span></a><button data-s="${i}" aria-label="Save or share">&#8681;</button></div>`).join('')}</div>`) : ''; }).join('');
  };
  $('dlst').onclick = e => { const o = e.target.closest('[data-o]'), s = e.target.closest('[data-s]'); if (o) openDoc(DOCS[+o.dataset.o], 'open'); if (s) openDoc(DOCS[+s.dataset.s], 'share'); };
  $('ds').oninput = draw; draw();
};

// ---- Maths
PAGES.maths = sub => {
  if (!sub) { page('The maths', card(`<p>How the planner and the PEN work it out - each with the equations and a live plot from the same code the app runs.</p><div class="list">${MATHS.map(m => listItem('#maths/' + m.id, m.t, m.s)).join('')}</div>`)); return; }
  const m = MATHS.find(x => x.id === sub); if (!m) { location.hash = '#maths'; return; }
  page(m.t, card(`<p class="lead">${esc(m.s)}</p>${m.eq.map(eqHTML).join('')}${m.where ? `<table class="where">${m.where.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}<p>${md(m.p)}</p>`) + card('<div id="mplot"></div>'), '#maths');
  (MPLOT[sub] || (() => ''))($('mplot'));
};
const P = PARAMS, rpm2kph = r => r * Math.PI * 0.4064 * 60 / 1000 / (46 / 14), kph2w = k => k / rpm2kph(1) * 2 * Math.PI / 60;
const slider = (id, lab, min, max, step, val, unit) => `<label class="l">${lab}: <b id="${id}v">${val}</b> ${unit}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}">`;
const MPLOT = {
  torque(el) {
    el.innerHTML = '<div id="tp"></div>' + slider('lt', 'LOW_TORQUE', 60, 231, 5, 160, 'Nm') + slider('mt', 'MAX_MOTOR_TORQUE', 80, 231, 5, 220, 'Nm') +
      slider('rs', 'TORQUE_RAMP_START', 0, 40, 1, 7, 'kph') + slider('re', 'TORQUE_RAMP_END', 5, 80, 1, 40, 'kph') + slider('mp', 'MAX_POWER', 5, 80, 1, 76, 'kW') + slider('dc', 'DCL', 10, 280, 10, 280, 'A');
    const draw = () => {
      const g = id => +$(id).value; ['lt', 'mt', 'rs', 're', 'mp', 'dc'].forEach(id => $(id + 'v').textContent = g(id));
      const lt = g('lt'), mt = g('mt'), rs = g('rs'), re = Math.max(g('re'), rs + 1), Pw = g('mp') * 1000, dcl = g('dc'), V = 420;
      const xs = Array.from({ length: 141 }, (_, i) => i);
      const ramp = xs.map(v => [v, v <= rs ? lt : v >= re ? mt : lt + (v - rs) / (re - rs) * (mt - lt)]);
      const pw = xs.map(v => [v, Pw / Math.max(kph2w(v), 1e-3)]), dc = xs.map(v => [v, dcl * V / Math.max(kph2w(v), 1e-3)]);
      const lim = xs.map((v, i) => [v, Math.min(ramp[i][1], pw[i][1], dc[i][1])]);
      $('tp').innerHTML = plot([{ pts: ramp, col: COL.b, lab: 'ramp', dash: 1 }, { pts: pw, col: COL.y, lab: 'power', dash: 1 }, { pts: dc, col: COL.g, lab: 'DCL @ 420 V', dash: 1 }, { pts: lim, col: COL.o, lab: 'limit' }],
        { x: [0, 140], y: [0, 240], xl: 'speed (kph)', yl: 'motor torque (Nm)' });
    };
    el.querySelectorAll('input').forEach(i => i.oninput = draw); draw();
  },
  pedal(el) {
    const Z = 5, mt = 220, rg = 55, pts = [];
    for (let a = 0; a <= 100; a += 0.5) { const ap = Math.min(a, 95); pts.push([a, ap >= Z ? (ap - Z) / (95 - Z) * mt : -(rg * (Z - (ap <= 2.5 ? 0 : ap)) / Z)]); }
    el.innerHTML = plot([{ pts, col: COL.o, lab: 'MAX 220 Nm, regen 55 Nm' }], { x: [0, 100], y: [-60, 240], xl: 'throttle APPS (%)', yl: 'torque request (Nm)', h: [[0, '']], v: [[5, 'Z']] }) +
      '<h3>Zoomed in: the first 20 %</h3>' + plot([{ pts: pts.filter(p => p[0] <= 20), col: COL.o }], { x: [0, 20], y: [-60, 40], xl: 'throttle APPS (%)', yl: 'torque request (Nm)', h: [[0, '']], v: [[2.5, 'floor'], [5, 'Z']] });
  },
  limits(el) {
    const T = [], Sd = [];
    for (let t = 30; t <= 60; t += 0.1) { const l = currentLimitsPEN(P, t, 0.7); T.push([t, l.DCL, l.CCL]); }
    for (let s = 0; s <= 100; s += 0.25) { const l = currentLimitsPEN(P, 35, s / 100); Sd.push([s, l.DCL, l.CCL]); }
    el.innerHTML = '<h3>DCL (drive) vs hottest sensor</h3>' + plot([{ pts: T.map(r => [r[0], r[1]]), col: COL.o }], { x: [30, 60], y: [0, 300], xl: 'hottest sensor (°C), SOC 70 %', yl: 'DCL (A)', v: [[48, '48'], [55, '55']] }) +
      '<h3>DCL vs SOC</h3>' + plot([{ pts: Sd.map(r => [r[0], r[1]]), col: COL.o }], { x: [0, 100], y: [0, 300], xl: 'SOC (%), 35 °C', yl: 'DCL (A)', v: [[10, '10 %']] }) +
      '<h3>CCL (regen) vs hottest sensor</h3>' + plot([{ pts: T.map(r => [r[0], r[2]]), col: COL.b }], { x: [30, 60], y: [0, 30], xl: 'hottest sensor (°C), SOC 70 %', yl: 'CCL (A)', v: [[44, '44'], [45, '45']] }) +
      '<h3>CCL vs SOC</h3>' + plot([{ pts: Sd.map(r => [r[0], r[2]]), col: COL.b }], { x: [0, 100], y: [0, 30], xl: 'SOC (%), 35 °C', yl: 'CCL (A)', v: [[75, '75 %'], [95, '95 %']] });
  },
  battery(el) {
    const oc = [], I = [];
    for (let s = 0; s <= 100; s += 1) oc.push([s, batteryOCV(P, s / 100)]);
    for (let kw = 0; kw <= 80; kw += 1) { const v = batteryOCV(P, 0.5); try { const b = batteryRint(kw * 1000, v, batteryR(P, 35)); I.push([kw, b.I]); } catch (e) {} }
    el.innerHTML = '<h3>Pack open-circuit voltage</h3>' + plot([{ pts: oc, col: COL.o }], { x: [0, 100], y: [300, 460], xl: 'SOC (%)', yl: 'V' }) +
      '<h3>Pack current for a DC power (SOC 50 %, 35 degC)</h3>' + plot([{ pts: I, col: COL.b }], { x: [0, 80], y: [0, 260], xl: 'DC power (kW)', yl: 'A' });
  },
  thermal(el) {
    const pts = [];
    for (let kw = 0; kw <= 80; kw += 1) { try { const b = batteryRint(kw * 1000, batteryOCV(P, 0.6), batteryR(P, 35)); pts.push([kw, P.kHeat * b.Pheat / P.Cth * 60]); } catch (e) {} }
    el.innerHTML = '<h3>Heating rate at a steady DC power</h3>' + plot([{ pts, col: COL.o }], { x: [0, 80], y: [0, Math.ceil(pts[pts.length - 1][1] + 1)], xl: 'DC power (kW)', yl: 'degC per minute' }) +
      '<p class="small">Steady power for illustration - on track the current swings between corners and straights, which the endurance sim replays lap by lap.</p>';
  },
  lap(el) {
    const lap = LAPS[0], q = Object.assign({}, P, { ZERO_TORQUE_APPS: 5, kDrive: P.kDriveAX, Tmax: 200 }), ser = [];
    [[76000, COL.o], [30000, COL.b], [15000, COL.g]].forEach(([pw, c]) => { const r = replayLap(Object.assign({}, q, { MAX_POWER: pw }), lap.s, lap.v); ser.push({ pts: lap.s.map((s, i) => [s, r.v[i] * 3.6]), col: c, lab: `${pw / 1000} kW: ${r.T.toFixed(1)} s` }); });
    el.innerHTML = '<h3>One logged autocross lap replayed at three MAX_POWER settings</h3>' + plot(ser, { x: [0, Math.ceil(lap.s[lap.s.length - 1])], y: [0, 90], xl: 'distance (m)', yl: 'speed (kph)' });
  },
  launch(el) {
    const rows = [['High', 1, 0], ['Medium', 0.8, 0.1], ['Low', 0.6, 0.2]].map(([g, k, dr]) => {
      const car = { mass: 295, a1: 0.579, a2: 0.0392, CdA: 1.3, gripMax: 2650 * k, gripStart: 1600 * k, gripDrop: dr, Tlow: 160, Tmax: 200, rampStart: 7, rampEnd: 40, Pmax: 67640 };
      const t = launchSim({ enable: 0, target: 6, Kp: 8, Ki: 60, recovery: 600, minTorq: 60, alpha: 0.5 }, car);
      return [g + ' grip', ...t.map(x => x.toFixed(2) + ' s')];
    });
    el.innerHTML = '<h3>Model splits, TC off, 160/200 Nm, 75 kg driver</h3>' + table(['', '10 m', '20 m', '40 m', '60 m', '75 m'], rows);
  },
  resolver(el) {
    const pts = []; for (let r = 0; r <= 1500; r += 10) pts.push([r, 0.0478 * Math.SQRT2 * r]);
    el.innerHTML = plot([{ pts, col: COL.o, lab: 'generated DC (V)' }], { x: [0, 1500], y: [0, 110], xl: 'motor rpm', yl: 'V', h: [[60, '60 V']], v: [[525, '525'], [850, '850']] });
  },
};

// ---------------- router
function route() {
  const h = location.hash.replace(/^#/, ''), [k, ...rest] = h.split('/'), sub = rest.join('/');
  (PAGES[k] || PAGES[''])(sub || undefined);
}
window.addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator && location.protocol === 'https:' && document.querySelector('link[rel=manifest]')) { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {} }
})();
