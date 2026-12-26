"use strict";
const G = window.GEO, $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ROUND = 10;

/* ---------- tárolás: játékosonként egy XML, IndexedDB-ben ---------- */
let db;
const clean = s => String(s).replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD]/g, "");
function toXML(p) {
  const doc = document.implementation.createDocument(null, "jatekos");
  const set = (el, o) => Object.entries(o).forEach(([k, v]) => v !== undefined && v !== "" && el.setAttribute(k, clean(v)));
  const root = doc.documentElement;
  set(root, { id: p.id, nev: p.name, letrehozva: new Date(p.created).toISOString() });
  for (const g of p.games) {
    const G_ = root.appendChild(doc.createTextNode("\n  ")) && root.appendChild(doc.createElement("jatek"));
    set(G_, { id: g.id, idopont: new Date(g.date).toISOString(), mod: g.mode, terulet: g.regions.join(","), allam: g.states.join(","),
      nehezseg: g.mode === "city" ? g.diff : undefined, pontozas: g.v, pont: g.score, kerdesszam: g.total });
    for (const i of g.items) {
      G_.appendChild(doc.createTextNode("\n    "));
      set(G_.appendChild(doc.createElement("kerdes")), { kulcs: i.key, hely: i.name, talalt: i.ok ? 1 : 0, km: i.d, mp: i.t, pont: i.pts });
    }
    G_.appendChild(doc.createTextNode("\n  "));
  }
  root.appendChild(doc.createTextNode("\n"));
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(doc);
}
function fromXML(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml"), root = doc.documentElement;
  if (doc.getElementsByTagName("parsererror").length || root.tagName !== "jatekos") throw new Error("xml");
  const a = (el, k) => el.getAttribute(k) || "", num = (el, k) => { const v = Number(a(el, k)); if (!Number.isFinite(v)) throw new Error(k); return v; };
  const list = v => v ? v.split(",") : [];
  const p = { id: a(root, "id"), name: a(root, "nev"), created: Date.parse(a(root, "letrehozva")) || Date.now(), games: [] };
  if (!/^[a-z0-9]+$/.test(p.id) || !p.name) throw new Error("jatekos");
  for (const el of root.getElementsByTagName("jatek")) {
    const g = { id: a(el, "id"), date: Date.parse(a(el, "idopont")), mode: a(el, "mod"), regions: list(a(el, "terulet")), states: list(a(el, "allam")),
      diff: Number(a(el, "nehezseg")) || 1, v: num(el, "pontozas"), score: num(el, "pont"), total: num(el, "kerdesszam"),
      items: [...el.getElementsByTagName("kerdes")].map(q => ({ key: a(q, "kulcs"), name: a(q, "hely"), ok: a(q, "talalt") === "1", d: num(q, "km"), t: num(q, "mp"), pts: num(q, "pont") })) };
    if (!MODES[g.mode] || !g.regions.length || !g.regions.every(r => REGIONS[g.mode][r]) || !g.states.every(c => G.states.some(s => s.c === c)) || !Number.isFinite(g.date)) throw new Error("jatek");
    p.games.push(g);
  }
  return p;
}
const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open("vakterkep", 2);
  r.onupgradeneeded = e => {
    const d = r.result, t = r.transaction;
    d.createObjectStore("xml", { keyPath: "id" });
    if (e.oldVersion !== 1) return;
    // az első változat adatainak átvétele
    t.objectStore("users").getAll().onsuccess = u => t.objectStore("games").getAll().onsuccess = g => {
      for (const user of u.target.result) {
        const games = g.target.result.filter(x => x.userId === user.id).map(x => ({ ...x, v: 1, regions: [x.region], states: x.state ? [x.state] : [], items: x.items.map(i => ({ ...i, t: 0 })) }));
        t.objectStore("xml").put({ id: user.id, xml: toXML({ ...user, games }) });
      }
    };
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
function tx(mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction("xml", mode), req = fn(t.objectStore("xml"));
    t.oncomplete = () => res(req && req.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const players = async () => (await tx("readonly", s => s.getAll())).map(r => fromXML(r.xml)).sort((a, b) => a.name.localeCompare(b.name, "hu"));
const savePlayer = p => tx("readwrite", s => s.put({ id: p.id, xml: toXML(p) }));
function download(p) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([toXML(p)], { type: "application/xml" }));
  a.download = `vakterkep-${p.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.xml`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pref = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
};

/* ---------- beállítások ---------- */
const MODES = { country: "Ország", city: "Város", state: "USA állam" };
const REGIONS = {
  country: { eu: "Európa", as: "Ázsia", af: "Afrika", na: "Észak-Amerika", sa: "Dél-Amerika", oc: "Óceánia", world: "Egész világ" },
  city: { eu: "Európa", na: "Észak-Amerika", sa: "Dél-Amerika", us: "USA" },
  state: { us: "USA" }
};
const DIFF = { 1: "Könnyű", 2: "Közepes", 3: "Nehéz" };
const BOUNDS = {
  eu: [-24, 34, 45, 71], world: [-170, -56, 190, 78], as: [26, -11, 150, 60], af: [-20, -36, 52, 38],
  na: [-168, 7, -52, 72], sa: [-83, -56, -34, 13], oc: [110, -48, 200, 5], us: [-126, 21, -66, 50]
};
let cfg = { mode: "country", areas: { country: ["eu"], city: ["eu"], state: ["us"] }, states: [], diff: 1, borders: true, practice: false, instant: false };
try { Object.assign(cfg, JSON.parse(pref.get("cfg2") || "{}")); } catch {}
const save = () => pref.set("cfg2", JSON.stringify(cfg));
const picked = () => cfg.areas[cfg.mode];
const onlyUS = () => cfg.mode === "city" && picked().join() === "us";
let user = null;

/* ---------- menü ---------- */
const seg = (key, map, on) => `<div class="seg">${Object.entries(map).map(([v, l]) =>
  `<button data-k="${key}" data-v="${v}" aria-pressed="${on(v)}">${l}</button>`).join("")}</div>`;
const check = (id, text) => `<label><input type="checkbox" id="${id}" ${cfg[id] ? "checked" : ""}> ${text}</label>`;

async function menu() {
  $("#game").hidden = true; const m = $("#menu"); m.hidden = false;
  const users = await players();
  user = users.find(u => u.id === pref.get("user")) || users[0] || null;
  const stateBox = onlyUS() ? `<details id="stbox"><summary>Államok: ${cfg.states.length ? cfg.states.length + " kiválasztva" : "mind"}</summary>
    <div class="states">${[...G.states].sort((a, b) => a.n.localeCompare(b.n, "hu")).map(s =>
      `<label><input type="checkbox" value="${s.c}" ${cfg.states.includes(s.c) ? "checked" : ""}> ${esc(s.n)}</label>`).join("")}</div></details>` : "";
  m.innerHTML = `<h1>Vaktérkép</h1>
  <h2>Játékos</h2>
  ${users.length ? `<div class="row"><select id="user">${users.map(u => `<option value="${u.id}" ${u.id === user.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select><button id="stats">Eredmények</button></div>` : ""}
  <form class="row" id="add"><input id="name" maxlength="20" placeholder="Név" required><button>Új játékos</button></form>
  <h2>Feladat</h2>${seg("mode", MODES, v => cfg.mode === v)}
  <h2>Terület</h2>${seg("area", REGIONS[cfg.mode], v => picked().includes(v))}${stateBox}
  ${cfg.mode === "city" ? `<h2>Nehézség</h2>${seg("diff", DIFF, v => cfg.diff === +v)}` : ""}
  <h2>Beállítások</h2>
  ${check("instant", "Koppintásra azonnal elfogadja")}
  ${cfg.mode === "city" ? check("borders", "Határvonalak") : ""}
  ${check("practice", "Elrontottak előre")}
  <button class="go" id="start" ${user ? "" : "disabled"}>${user ? "Indítás" : "Adj meg egy nevet"}</button>
  <p class="small">Natural Earth · US Census · GeoNames (CC BY 4.0)</p>`;
  m.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
    const { k, v } = b.dataset;
    if (k === "mode") cfg.mode = v;
    else if (k === "diff") cfg.diff = +v;
    else {
      let a = picked().includes(v) ? picked().filter(x => x !== v) : [...picked(), v];
      if (v === "world" && a.includes("world")) a = ["world"]; else if (v !== "world") a = a.filter(x => x !== "world");
      if (a.length) cfg.areas[cfg.mode] = a;
    }
    save(); menu();
  });
  if ($("#user")) $("#user").onchange = e => { pref.set("user", e.target.value); menu(); };
  document.querySelectorAll("#stbox input").forEach(i => i.onchange = () => {
    cfg.states = [...document.querySelectorAll("#stbox input:checked")].map(x => x.value); save();
    $("#stbox summary").textContent = `Államok: ${cfg.states.length ? cfg.states.length + " kiválasztva" : "mind"}`;
  });
  for (const id of ["instant", "borders", "practice"]) if ($("#" + id)) $("#" + id).onchange = e => { cfg[id] = e.target.checked; save(); };
  $("#add").onsubmit = async e => {
    e.preventDefault(); const name = clean($("#name").value).trim(); if (!name) return;
    let u = users.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!u) await savePlayer(u = { id: uid(), name, created: Date.now(), games: [] });
    pref.set("user", u.id);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    menu();
  };
  if ($("#stats")) $("#stats").onclick = stats;
  $("#start").onclick = start;
}

/* ---------- eredmények ---------- */
const areaName = g => g.states.length
  ? g.states.map(c => G.states.find(s => s.c === c).n).join(", ")
  : g.regions.map(r => REGIONS[g.mode][r]).join(", ");
const label = g => `${MODES[g.mode]}: ${areaName(g)}${g.mode === "city" ? ` (${DIFF[g.diff].toLowerCase()})` : ""}`;
const pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";
const sec = t => t.toFixed(1).replace(".", ",") + " mp";

async function stats() {
  const games = [...user.games].sort((a, b) => b.date - a.date);
  const items = games.flatMap(g => g.items), timed = items.filter(i => i.t > 0);
  const byMode = {}, byItem = {};
  for (const g of games) {
    const x = byMode[label(g)] ||= { games: 0, n: 0, ok: 0, best: null };
    x.games++; x.n += g.items.length; x.ok += g.items.filter(i => i.ok).length;
    // csak az időt is számoló pontozás hasonlítható össze
    if (g.v === 2 && g.items.length === g.total) x.best = Math.max(x.best || 0, g.score);
    for (const i of g.items) { const y = byItem[i.key] ||= { name: i.name, n: 0, miss: 0 }; y.n++; if (!i.ok) y.miss++; }
  }
  const worst = Object.values(byItem).filter(x => x.miss).sort((a, b) => b.miss / b.n - a.miss / a.n || b.miss - a.miss).slice(0, 10);
  $("#menu").innerHTML = `<h1>${esc(user.name)}</h1>
  <p>${games.length} játék, ${items.length} kérdés, ${pct(items.filter(i => i.ok).length, items.length)} találat${timed.length ? `, átlag ${sec(timed.reduce((a, i) => a + i.t, 0) / timed.length)}` : ""}</p>
  ${games.length ? `<h2>Összesítés</h2><table><tr><th>Játék</th><th>Kör</th><th>Találat</th><th>Csúcs</th></tr>
  ${Object.entries(byMode).map(([k, x]) => `<tr><td>${esc(k)}</td><td>${x.games}</td><td>${pct(x.ok, x.n)}</td><td>${x.best ?? "–"}</td></tr>`).join("")}</table>
  ${worst.length ? `<h2>Gyakori hibák</h2><table><tr><th>Hely</th><th>Hiba</th></tr>${worst.map(x => `<tr><td>${esc(x.name)}</td><td>${x.miss}/${x.n}</td></tr>`).join("")}</table>` : ""}
  <h2>Utolsó körök</h2><table><tr><th>Mikor, mi</th><th>Találat</th><th>Pont</th></tr>
  ${games.slice(0, 20).map(g => `<tr><td>${new Date(g.date).toLocaleString("hu", { dateStyle: "short", timeStyle: "short" })}<br><span class="small">${esc(label(g))}</span></td><td>${g.items.filter(i => i.ok).length}/${g.items.length}</td><td>${g.score}</td></tr>`).join("")}</table>` : "<p>Még nincs lejátszott kör.</p>"}
  <h2>Adatok</h2><div class="row wrap"><button id="exp">XML letöltése</button><button id="imp">XML betöltése</button><button id="del">Játékos törlése</button><input type="file" id="file" accept=".xml,text/xml,application/xml" hidden></div>
  <button class="go" id="back">Vissza</button>`;
  scrollTo(0, 0);
  $("#back").onclick = menu;
  $("#exp").onclick = () => download(user);
  $("#imp").onclick = () => $("#file").click();
  $("#file").onchange = async e => {
    try {
      const p = fromXML(await e.target.files[0].text());
      const old = (await players()).find(x => x.id === p.id);
      if (old) p.games = [...new Map([...old.games, ...p.games].map(g => [g.id, g])).values()];
      await savePlayer(p); pref.set("user", p.id); menu();
    } catch { alert("Ez nem Vaktérkép XML."); }
  };
  $("#del").onclick = async () => {
    if (!confirm(`${user.name} és minden eredménye törlődik. Biztos?`)) return;
    await tx("readwrite", s => s.delete(user.id)); menu();
  };
}

/* ---------- vetület ---------- */
const RAD = Math.PI / 180;
const merc = (lon, lat) => [lon, -Math.log(Math.tan(Math.PI / 4 + Math.max(-84, Math.min(84, lat)) * RAD / 2)) / RAD];
const unmerc = (x, y) => [x, (2 * Math.atan(Math.exp(-y * RAD)) - Math.PI / 2) / RAD];
// USA egészének nézetében Alaszka és Hawaii kis betétben jelenik meg
const INSET = {
  AK: { from: merc(-152, 63), to: merc(-117, 26), k: .27, box: [-126, 21.3, -109, 30.3] },
  HI: { from: merc(-157.5, 20.5), to: merc(-104, 24), k: 1, box: [-108.5, 21.3, -99.5, 26.5] }
};
let insets = false;
function proj(lon, lat, st) {
  const p = merc(lon, lat), i = insets && INSET[st];
  return i ? [i.to[0] + (p[0] - i.from[0]) * i.k, i.to[1] + (p[1] - i.from[1]) * i.k] : p;
}
function unproj(x, y) {
  if (insets) for (const i of Object.values(INSET)) {
    const a = merc(i.box[0], i.box[1]), b = merc(i.box[2], i.box[3]);
    if (x >= a[0] && x <= b[0] && y >= b[1] && y <= a[1])
      return unmerc(i.from[0] + (x - i.to[0]) / i.k, i.from[1] + (y - i.to[1]) / i.k);
  }
  return unmerc(x, y);
}

/* ---------- geometria ---------- */
const wrap = (lon, ref) => lon - 360 * Math.round((lon - ref) / 360);
function km(a, b) {
  const s = Math.sin((b[1] - a[1]) * RAD / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}
function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
const inside = (pt, polys) => polys.some(p => [-360, 0, 360].some(o =>
  inRing(pt[0] + o, pt[1], p[0]) && !p.slice(1).some(h => inRing(pt[0] + o, pt[1], h))));
function borderKm(pt, polys) {
  let d = 1e9;
  for (const p of polys) for (const v of p[0]) d = Math.min(d, km(pt, v));
  return d;
}

/* ---------- térkép rajzolása ---------- */
const cv = $("#map"), ctx = cv.getContext("2d");
let view = { k: 1, x: 0, y: 0 }, fitK = 1, W = 0, H = 0, layers = [], game = null;

function path(polys, st, off = 0) {
  const P = new Path2D();
  for (const poly of polys) for (const r of poly) {
    r.forEach((v, i) => { const p = proj(v[0] + off, v[1], st); i ? P.lineTo(p[0], p[1]) : P.moveTo(p[0], p[1]); });
    P.closePath();
  }
  return P;
}
function buildLayers() {
  layers = [];
  const usView = game.usView, borders = game.mode !== "city" || cfg.borders;
  const land = [];
  for (const c of G.countries) if (!(usView && c.c === "US")) land.push(c.p);
  land.push(G.other);
  for (const off of insets ? [0] : [-360, 0, 360])
    for (const p of land) layers.push({ P: path(p, null, off), fill: usView ? "#dcd9d0" : "#f4f1e8", stroke: borders || usView ? "#8a867a" : "#f4f1e8" });
  if (usView) {
    if (insets) for (const i of Object.values(INSET)) {
      const [x0, y0, x1, y1] = i.box;
      layers.push({ P: path([[[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]]), fill: "#c3d3da", stroke: "#8a867a" });
    }
    for (const s of G.states) layers.push({ P: path(s.p, s.c), fill: "#f3efdf", stroke: borders ? "#8a867a" : "#f4f1e8" });
  }
}
function fit() {
  let pts;
  if (game.states.length) {
    const list = G.states.filter(s => game.states.includes(s.c)), ref = list[0].p[0][0][0][0];
    pts = list.flatMap(s => s.p.flatMap(p => p[0])).map(v => merc(wrap(v[0], ref), v[1]));
  } else {
    const b = game.regions.map(r => BOUNDS[r]);
    let u = [Math.min(...b.map(x => x[0])), Math.min(...b.map(x => x[1])), Math.max(...b.map(x => x[2])), Math.max(...b.map(x => x[3]))];
    if (u[2] - u[0] > 330) u = BOUNDS.world;
    pts = [merc(u[0], u[1]), merc(u[2], u[3])];
  }
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  fitK = Math.min(W / (x1 - x0), H / (y1 - y0)) * .95;
  view = { k: fitK, x: W / 2 - fitK * (x0 + x1) / 2, y: H / 2 - fitK * (y0 + y1) / 2 };
}
const toScreen = p => [p[0] * view.k + view.x, p[1] * view.k + view.y];
function marker(p, color) {
  const [x, y] = toScreen(p);
  ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fillStyle = color; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.stroke();
}
function draw() {
  if (!game) return;
  const d = devicePixelRatio || 1;
  ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, W, H);
  ctx.setTransform(d * view.k, 0, 0, d * view.k, d * view.x, d * view.y);
  ctx.lineJoin = "round"; ctx.lineWidth = 1 / view.k;
  for (const l of layers) { ctx.fillStyle = l.fill; ctx.fill(l.P, "evenodd"); ctx.strokeStyle = l.stroke; ctx.stroke(l.P); }
  const t = game.done && game.queue[game.i];
  if (t && t.shape) for (const P of t.paths) {
    ctx.fillStyle = "#6b8f5acc"; ctx.fill(P, "evenodd"); ctx.strokeStyle = "#33502a"; ctx.lineWidth = 2 / view.k; ctx.stroke(P);
  }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  if (game.done && !t.shape && game.tap) {
    ctx.beginPath(); ctx.moveTo(...toScreen(game.tap)); ctx.lineTo(...toScreen(t.at));
    ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = "#333"; ctx.stroke(); ctx.setLineDash([]);
  }
  if (t) {
    marker(t.at, "#33502a");
    const [x, y] = toScreen(t.at);
    ctx.font = "bold 15px Georgia, serif"; ctx.textAlign = "center"; ctx.lineWidth = 4;
    ctx.strokeStyle = "#fff"; ctx.strokeText(t.name, x, y - 13); ctx.fillStyle = "#111"; ctx.fillText(t.name, x, y - 13);
  }
  if (game.tap) marker(game.tap, "#b03a2e");
}
function resize() {
  if ($("#game").hidden) return;
  const d = devicePixelRatio || 1, r = cv.getBoundingClientRect(), first = !W;
  const cx = (W / 2 - view.x) / view.k, cy = (H / 2 - view.y) / view.k;
  W = r.width; H = r.height; cv.width = W * d; cv.height = H * d;
  if (first) fit(); else view = { k: view.k, x: W / 2 - cx * view.k, y: H / 2 - cy * view.k };
  draw();
}
new ResizeObserver(resize).observe($("#mapwrap"));

function zoomAt(f, x = W / 2, y = H / 2) {
  const k = Math.max(fitK * .7, Math.min(fitK * 60, view.k * f)), r = k / view.k;
  view = { k, x: x - (x - view.x) * r, y: y - (y - view.y) * r }; draw();
}
const pointers = new Map(); let moved = 0, multi = false;
const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.onpointerdown = e => {
  cv.setPointerCapture(e.pointerId);
  if (!pointers.size) { moved = 0; multi = false; } else multi = true;
  pointers.set(e.pointerId, pos(e));
};
cv.onpointermove = e => {
  const old = pointers.get(e.pointerId); if (!old) return;
  const p = pos(e); moved += Math.hypot(p[0] - old[0], p[1] - old[1]);
  if (pointers.size === 1) { view.x += p[0] - old[0]; view.y += p[1] - old[1]; pointers.set(e.pointerId, p); draw(); return; }
  const two = () => { const [a, b] = [...pointers.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
  const a = two(); pointers.set(e.pointerId, p); const b = two();
  view.x += b[0] - a[0]; view.y += b[1] - a[1]; zoomAt(a[2] ? b[2] / a[2] : 1, b[0], b[1]);
};
cv.onpointerup = e => {
  if (!pointers.delete(e.pointerId) || multi || moved > 8 || game.done) return;
  const [x, y] = pos(e);
  game.tap = [(x - view.x) / view.k, (y - view.y) / view.k];
  if (cfg.instant) return answer();
  $("#ok").hidden = false; $("#fb").textContent = ""; draw();
};
cv.onpointercancel = e => pointers.delete(e.pointerId);
cv.onwheel = e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.25 : .8, ...pos(e)); };
document.querySelectorAll("#zoom button").forEach(b => b.onclick = () => {
  if (+b.dataset.z) zoomAt(+b.dataset.z); else { fit(); draw(); }
});

/* ---------- játékmenet ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const countryName = k => (G.countries.find(c => c.c === k) || {}).n || k;
const MINPOP = { eu: [700e3, 250e3, 0], na: [1e6, 350e3, 0], sa: [1e6, 350e3, 0], us: [400e3, 150e3, 60e3] };

function pool(states) {
  if (cfg.mode === "state") return G.states.map(s => ({ key: "s:" + s.c, name: s.n, st: s.c, shape: s.p }));
  const areas = picked();
  if (cfg.mode === "country") return G.countries.filter(c => c.q && (areas.includes("world") || c.r.some(r => areas.includes(r))))
    .map(c => ({ key: "c:" + c.c, name: c.n, shape: c.p }));
  const found = new Map();
  for (const region of areas) {
    let list = G.cities.filter(c => c.r === region);
    if (states.length) list = states.flatMap(st => list.filter(c => c.s === st).sort((a, b) => b.pop - a.pop).slice(0, [5, 10, 15][cfg.diff - 1]));
    else list = list.filter(c => c.pop >= MINPOP[region][cfg.diff - 1] || (c.cap && region !== "us"));
    for (const c of list) {
      const key = `v:${c.k}:${c.s || ""}:${c.n}`;
      found.set(key, { key, name: c.n, st: c.s, region, lonlat: [c.x, c.y], sub: c.s ? G.states.find(s => s.c === c.s)?.n : countryName(c.k) });
    }
  }
  return [...found.values()];
}

let clock;
const elapsed = () => (performance.now() - game.t0) / 1000;
// 3 mp-ig teljes pont, utána csökken, 20 mp-től a fele jár
const speed = t => .5 + .5 * Math.max(0, Math.min(1, (20 - t) / 17));
const stopClock = () => clearInterval(clock);

async function start() {
  const states = onlyUS() ? [...cfg.states] : [];
  let list = shuffle(pool(states));
  if (cfg.practice) {
    const miss = {};
    for (const g of [...user.games].sort((a, b) => a.date - b.date)) for (const i of g.items) miss[i.key] = !i.ok;
    list.sort((a, b) => !!miss[b.key] - !!miss[a.key]);
  }
  const queue = shuffle(list.slice(0, ROUND)), regions = [...picked()];
  const record = { id: uid(), date: Date.now(), mode: cfg.mode, regions, states, diff: cfg.diff, v: 2, score: 0, total: queue.length, items: [] };
  game = { ...record, record, player: user, queue, i: 0, usView: regions.join() === "us" };
  insets = game.usView && !states.length;
  $("#menu").hidden = true; $("#game").hidden = false; W = 0;
  buildLayers(); resize(); ask();
}

function ask() {
  const t = game.queue[game.i];
  game.tap = null; game.done = false; game.t0 = performance.now();
  $("#q").textContent = t.name;
  $("#fb").textContent = "";
  $("#ok").textContent = "Ez az"; $("#ok").hidden = true;
  const tick = () => $("#progress").textContent = `${game.i + 1}/${game.total} · ${Math.floor(elapsed())} mp`;
  stopClock(); tick(); clock = setInterval(tick, 250);
  draw();
}

function judge() {
  const t = game.queue[game.i], ll = unproj(...game.tap);
  ll[0] = wrap(ll[0], 0);
  let ok, d = 0, pts;
  if (t.shape) {
    ok = inside(ll, t.shape);
    if (!ok) {
      d = borderKm(ll, t.shape);
      // apró országoknál ujjnyi tűrés
      const near = t.shape.some(p => p[0].some(v => { const s = toScreen(proj(wrap(v[0], unproj(...game.tap)[0]), v[1], t.st)), m = toScreen(game.tap); return Math.hypot(s[0] - m[0], s[1] - m[1]) < 14; }));
      const xs = t.shape.flatMap(p => p[0].map(v => toScreen(proj(v[0], v[1], t.st))));
      const size = Math.max(...xs.map(s => s[0])) - Math.min(...xs.map(s => s[0]));
      if (near && size < 30) { ok = true; d = 0; }
    }
    pts = ok ? 1000 : Math.max(0, Math.round(500 * (1 - d / 1000)));
    t.paths = [...(insets ? [0] : [-360, 0, 360])].map(o => path(t.shape, t.st, o));
    const big = t.shape.reduce((a, b) => b[0].length > a[0].length ? b : a)[0];
    const xx = big.map(v => v[0]), yy = big.map(v => v[1]);
    t.at = proj(wrap((Math.min(...xx) + Math.max(...xx)) / 2, unproj(...game.tap)[0]), (Math.min(...yy) + Math.max(...yy)) / 2, t.st);
  } else {
    d = km(ll, t.lonlat);
    const thr = game.states.length ? (game.states.length === 1 ? 30 : 50) : { eu: 100, na: 200, sa: 200, us: 150 }[t.region];
    ok = d <= thr;
    pts = d <= thr / 4 ? 1000 : Math.round(1000 * Math.exp(-(d - thr / 4) / (thr * 3)));
    t.at = proj(wrap(t.lonlat[0], unproj(...game.tap)[0]), t.lonlat[1], t.st);
  }
  return { t, ok, d: Math.round(d), pts };
}

async function answer() {
  const time = Math.round(elapsed() * 10) / 10;
  stopClock();
  const { t, ok, d, pts: base } = judge(), pts = Math.round(base * speed(time));
  game.done = true; game.record.score += pts;
  game.record.items.push({ key: t.key, name: t.name, ok, d, t: time, pts });
  $("#fb").innerHTML = `<b class="${ok ? "good" : "bad"}">${ok ? "Jó" : "Mellé"}</b>${d && !(t.shape && ok) ? `, ${d} km` : ""} · ${sec(time)} · ${pts} pont${t.sub ? `<br><span class="small">${esc(t.sub)}</span>` : ""}`;
  $("#ok").hidden = false; $("#ok").textContent = game.i + 1 < game.total ? "Tovább" : "Vége";
  draw();
  const p = game.player;
  p.games = [...p.games.filter(g => g.id !== game.record.id), game.record];
  try { await savePlayer(p); } catch { $("#fb").append(" (nem sikerült menteni)"); }
}

$("#ok").onclick = () => {
  if (game.finished) { game = null; return menu(); }
  if (!game.done) return answer();
  if (++game.i < game.total) return ask();
  const r = game.record;
  game.finished = true; game.i--;
  $("#q").textContent = `${r.score} pont`;
  $("#fb").textContent = `${r.items.filter(i => i.ok).length}/${r.total} találat, ${sec(r.items.reduce((a, i) => a + i.t, 0))}`;
  $("#ok").textContent = "Menü";
};
$("#quit").onclick = () => { stopClock(); game = null; menu(); };

openDB().then(d => { db = d; menu(); }).catch(() => {
  $("#menu").innerHTML = "<p>A helyi tárhely nem érhető el. Privát ablakban nem működik.</p>";
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js");
