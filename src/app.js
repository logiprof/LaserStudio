'use strict';
/* =========================================================================
   Laser Studio — interface
   ========================================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- Polices embarquées ---------- */
const FONT_FILES = window.__FONTS || {};
const FONT_LIST = Object.keys(FONT_FILES);
const fontCache = {};
function getFont(name) {
  if (!FONT_FILES[name]) name = FONT_LIST[0];
  if (!fontCache[name]) {
    const bin = atob(FONT_FILES[name]); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    fontCache[name] = opentype.parse(u8.buffer);
  }
  return fontCache[name];
}

/* ---------- Bibliothèque perso (machines / matériaux) ---------- */
const Lib = {
  key: 'ls.lib.v1', machines: [], materials: [],
  load() { try { const d = JSON.parse(localStorage.getItem(this.key) || '{}'); this.machines = d.machines || []; this.materials = d.materials || []; } catch (e) {} },
  save() { try { localStorage.setItem(this.key, JSON.stringify({ machines: this.machines, materials: this.materials })); } catch (e) {} },
};
Lib.load();
const allMachines = () => [...MACHINES, ...Lib.machines];
const allMaterials = () => [...MATERIALS, ...Lib.materials];

/* ---------- État ---------- */
const state = {
  name: 'Mon projet', machineId: 'xtool-d1pro-10', headId: 'default', materialId: 'ply-poplar', thickness: 3, sheetW: 300, sheetH: 200,
  layers: {}, items: [], sel: null, viewMode: 'sim', unit: 'mms', split: 0.5, grid: null,
  view: { s: 2, ox: 40, oy: 40 },
};
/* ---------- Profil de performance (PC récents / anciens) ---------- */
const PERF_PROFILES = {
  quality: { label: 'Qualité', simCap: 3.0e6, dpr: 2, texMax: 1400, importMax: 4000, desMax: 900 },
  eco:     { label: 'Économie', simCap: 0.9e6, dpr: 1, texMax: 700, importMax: 2500, desMax: 500 },
};
const lowEndPC = () => (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
let PERF = PERF_PROFILES.quality;
function applyPerf(mode) {
  state.perfMode = mode;
  PERF = PERF_PROFILES[mode === 'auto' ? (lowEndPC() ? 'eco' : 'quality') : mode] || PERF_PROFILES.quality;
  for (const k in SIM) delete SIM[k]; for (const k in DES) delete DES[k]; TEX = { key: '', canvas: null };
}
const IMGS = {};
const BMP = {};       // images déjà envoyées au calcul d'arrière-plan      // id → HTMLImageElement
const SIM = {};       // id → {key, canvas}
const DES = {};       // id → {key, canvas}
let TEX = { key: '', canvas: null };
const queue = new Set();

const baseMachine = () => allMachines().find(m => m.id === state.machineId) || MACHINES[0];
const compatHeads = (b) => HEADS.filter(h => h.family === 'all' || h.family === familyOf(b.type));
/* Machine effective = châssis + tête laser montée (l'identifiant inclut la tête pour les calibrations) */
const machine = () => {
  const b = baseMachine(); const h = HEADS.find(x => x.id === state.headId);
  if (!h || h.id === 'default' || h.family !== familyOf(b.type)) return b;
  return { ...b, id: b.id + '@' + h.id, type: h.type, watts: h.watts, spot: h.spot, headName: h.name };
};
/* ---------- Préférences mémorisées entre deux ouvertures ---------- */
const Prefs = {
  key: 'ls.prefs.v1',
  load() { try { return JSON.parse(localStorage.getItem(this.key) || '{}'); } catch (e) { return {}; } },
  save() { const p = this.load(); try { localStorage.setItem(this.key, JSON.stringify({ ...p, machineId: state.machineId, headId: state.headId, unit: state.unit, materialId: state.materialId, thickness: state.thickness, sheetW: state.sheetW, sheetH: state.sheetH })); } catch (e) {} },
  set(k, v) { const p = this.load(); p[k] = v; try { localStorage.setItem(this.key, JSON.stringify(p)); } catch (e) {} },
};
const material = () => allMaterials().find(m => m.id === state.materialId) || MATERIALS[0];
const sheetRect = () => { const m = machine(); const w = Math.min(state.sheetW, m.bedW), h = Math.min(state.sheetH, m.bedH); return { x: 0, y: m.bedH - h, w, h }; };

/* ---------- Unités ---------- */
function fmtSpeed(v) { return state.unit === 'mms' ? `${round(v, v < 10 ? 1 : 0)} mm/s` : `${Math.round(v * 60)} mm/min`; }
window.fmtSpeedRaw = fmtSpeed;
const speedToUnit = v => state.unit === 'mms' ? round(v, 2) : Math.round(v * 60);
const speedFromUnit = v => state.unit === 'mms' ? v : v / 60;
const unitLabel = () => state.unit === 'mms' ? 'mm/s' : 'mm/min';

/* ---------- Historique ---------- */
const hist = { undo: [], redo: [] };
// Copie légère : les données lourdes (src, norm) sont partagées car jamais modifiées sur place
function snapshot() { return { items: state.items.map(i => ({ ...i, adj: i.adj ? { ...i.adj } : undefined })), layers: JSON.parse(JSON.stringify(state.layers)), sel: state.sel }; }
function pushHist() { hist.undo.push(snapshot()); if (hist.undo.length > 80) hist.undo.shift(); hist.redo.length = 0; }
function restoreSnap(d) { state.items = d.items.map(i => ({ ...i })); state.layers = d.layers; state.sel = d.sel; ensureImages(); renderAll(); }
function undo() { if (!hist.undo.length) return; hist.redo.push(snapshot()); restoreSnap(hist.undo.pop()); }
function redo() { if (!hist.redo.length) return; hist.undo.push(snapshot()); restoreSnap(hist.redo.pop()); }

/* ---------- Calques ---------- */
/* ---------- Opérations (ce que l'on veut faire d'un objet) ---------- */
const OPS = {
  cut:     { label: 'Découper', short: 'Découpe', mode: 'line', preset: 'cut', kinds: ['vector', 'text', 'shape'], icon: '✂', desc: 'Traverse le matériau' },
  score:   { label: 'Tracer le contour', short: 'Contour', mode: 'line', preset: 'score', kinds: ['vector', 'text', 'shape'], icon: '✎', desc: 'Trait gravé, sans traverser' },
  engrave: { label: 'Graver', short: 'Gravure', mode: 'fill', preset: 'balanced', kinds: ['vector', 'text', 'shape'], icon: '▦', desc: 'Remplit les formes' },
  dark:    { label: 'Graver foncé', short: 'Gravure foncée', mode: 'fill', preset: 'quality', kinds: ['vector', 'text', 'shape'], icon: '■', desc: 'Contraste maximal' },
  deep:    { label: 'Graver profond', short: 'Gravure profonde', mode: 'fill', preset: 'deep', kinds: ['vector', 'text', 'shape'], icon: '▼', desc: 'Relief / creux marqué' },
  photo:   { label: 'Graver une photo', short: 'Photo', mode: 'image', preset: 'balanced', kinds: ['image'], icon: '◐', desc: 'Tramage fin, dégradés' },
  logo:    { label: 'Graver un logo N&B', short: 'Logo N&B', mode: 'image', preset: 'balanced', dither: 'threshold', kinds: ['image'], icon: '◼', desc: 'Noir ou blanc, net' },
  relief:  { label: 'Niveaux de gris', short: 'Niveaux de gris', mode: 'image', preset: 'quality', dither: 'grayscale', kinds: ['image'], icon: '▤', desc: 'Puissance variable (relief)' },
};
const canCut = () => !!matParams(material(), machine()).cutK;
function opOf(ly) {
  if (!ly) return 'engrave';
  if (ly.op && OPS[ly.op]) return ly.op;
  if (ly.mode === 'line') return ly.preset === 'score' ? 'score' : 'cut';
  if (ly.mode === 'fill') return ly.preset === 'deep' ? 'deep' : ly.preset === 'quality' ? 'dark' : 'engrave';
  return ly.dither === 'threshold' ? 'logo' : ly.dither === 'grayscale' ? 'relief' : 'photo';
}
const opLabel = (ly) => OPS[opOf(ly)].short;
function suggestForLayer(ly) {
  const op = OPS[opOf(ly)], mat = material(), m = machine();
  const opk = opOf(ly);
  let base = suggestFor(ly.mode, m, mat, state.thickness);
  if (opk === 'cut') { const f = base.filter(s => s.key === 'cut' || s.key === 'multi'); if (f.length) base = f; }
  if (opk === 'score') base = base.filter(s => s.key === 'score');
  return base.map(s => {
    const c = { ...s, s: { ...s.s } };
    if (ly.mode === 'image') {
      c.s.dither = op.dither || mat.dither;
      c.s.minPower = c.s.dither === 'grayscale' || m.type === 'co2' ? (m.type === 'co2' ? Math.max(LASER_TYPES.co2.minPower, Math.round(c.s.power * 0.25)) : 0) : 0;
    }
    return c;
  });
}
function defaultPreset(mode) {
  if (mode === 'line') return matParams(material(), machine()).cutK ? 'cut' : 'score';
  return 'balanced';
}
function newLayer(opOrMode) {
  const op = OPS[opOrMode] ? opOrMode : opOrMode === 'line' ? (canCut() ? 'cut' : 'score') : opOrMode === 'image' ? 'photo' : 'engrave';
  const O = OPS[op], mode = O.mode;
  let idx = 0; while (state.layers[idx] && idx < 29) idx++;
  if (state.layers[idx]) { toast('30 calques maximum (limite LightBurn).', true); return 0; }
  const ly = { index: idx, name: 'C' + String(idx).padStart(2, '0'), op, mode, power: 50, minPower: 0, speed: 50, passes: 1, interval: 0.1, dither: O.dither || material().dither, crossHatch: false, auto: true, preset: O.preset };
  state.layers[idx] = ly; applyAuto(ly);
  return idx;
}
function applyAuto(ly) {
  const sugg = suggestForLayer(ly);
  if (!sugg.length) return;
  const s = sugg.find(x => x.key === ly.preset) || sugg.find(x => x.key === OPS[opOf(ly)].preset) || sugg.find(x => x.key === defaultPreset(ly.mode)) || sugg[0];
  ly.applied = s.key; if (s.key === ly.preset || !ly.preset) ly.preset = s.key; Object.assign(ly, s.s);
}
function refreshAutoLayers() { for (const ly of Object.values(state.layers)) if (ly.auto) applyAuto(ly); }
function cleanupLayers() {
  const used = new Set(state.items.map(i => i.layer));
  for (const k of Object.keys(state.layers)) if (!used.has(+k)) delete state.layers[k];
}
function findLayer(op, exceptIdx) { return Object.values(state.layers).find(l => l.auto && opOf(l) === op && l.index !== exceptIdx); }
/* Change l'opération d'un objet : réutilise un calque existant de la même opération ou en crée un */
function setItemOp(it, op) {
  pushHist();
  const ly = state.layers[it.layer];
  const alone = !state.items.some(i => i !== it && i.layer === it.layer);
  const f = findLayer(op, it.layer);
  if (f) it.layer = f.index;
  else if (alone && ly) { const O = OPS[op]; Object.assign(ly, { op, mode: O.mode, preset: O.preset, auto: true, crossHatch: false }); if (O.mode === 'image') ly.dither = O.dither || material().dither; applyAuto(ly); }
  else it.layer = newLayer(op);
  renderAll();
}
const modeLabel = m => ({ image: 'Image', fill: 'Remplissage', line: 'Ligne' }[m]);

/* ---------- Objets ---------- */
const sel = () => state.items.find(i => i.id === state.sel) || null;
function placeCenter(w, h) { const s = sheetRect(); const n = state.items.length % 5; return { x: s.x + s.w / 2 + n * 4, y: s.y + s.h / 2 + n * 4 }; }
function fitSize(w, h, maxW, maxH) { const k = Math.min(1, maxW / w, maxH / h); return [w * k, h * k]; }
function addItem(it) { pushHist(); state.items.push(it); state.sel = it.id; renderAll(); }
function removeItem(id) { for (const k in BMP) if (k.startsWith(id + '|') && !hist.undo.length) delete BMP[k]; pushHist(); state.items = state.items.filter(i => i.id !== id); delete SIM[id]; delete DES[id]; if (state.sel === id) state.sel = null; cleanupLayers(); renderAll(); }
/* Pièces d'un objet (cache) */
const _pieces = new Map();
function piecesOf(it) {
  if (it.kind !== 'vector' && it.kind !== 'text') return [];
  const key = `${it.ver}|${it.w}|${it.h}|${it.flipX}`;
  const c = _pieces.get(it.id); if (c && c.key === key && c.norm === it.norm) return c.pieces;
  const pieces = splitPieces(localPolys(it));
  _pieces.set(it.id, { key, norm: it.norm, pieces });
  return pieces;
}
/* Dégrouper : un objet par pièce, à la même place, sur le même calque */
function ungroupItem(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  const pieces = piecesOf(it);
  if (pieces.length < 2) { toast('Cet objet ne contient qu\'une seule pièce.'); return; }
  pushHist();
  const base = it.name.replace(/ #\d+$/, '');
  const made = pieces.map((pc, n) => {
    const { x0, y0, x1, y1 } = pc.box;
    const w = Math.max(x1 - x0, 0.01), h = Math.max(y1 - y0, 0.01);
    const [cx, cy] = toWorld(it, (x0 + x1) / 2, (y0 + y1) / 2);
    const norm = pc.polys.map(p => ({ closed: p.closed, pts: p.pts.map(([u, v]) => [(u - x0) / w, (v - y0) / h]) }));
    return { id: uid(), kind: 'vector', name: `${base} #${n + 1}`, norm, x: round(cx, 3), y: round(cy, 3), w, h, rot: it.rot || 0, lock: true, layer: it.layer, ver: 1, visible: it.visible };
  });
  const at = state.items.indexOf(it);
  state.items.splice(at, 1, ...made);
  delete SIM[it.id]; _pieces.delete(it.id);
  state.sel = made[0].id;
  renderAll();
  toast(`${made.length} pièces séparées. Ctrl/⌘ Z pour regrouper.`);
}
/* Bandeau « Dégrouper » (mis à jour aussi pendant la saisie d'un texte) */
function fillUngroup(it) {
  const box = $('#ungroupBox'); if (!box) return;
  const n = piecesOf(it).length;
  box.innerHTML = n > 1 ? `<div class="ungroup"><span>${it.kind === 'text' ? 'Ce texte contient' : 'Cet objet contient'} <b>${n} pièces</b>.</span><button class="btn sm primary" id="pUngroup" title="Ctrl/⌘ Maj G">Dégrouper</button></div>` : '';
  const b = $('#pUngroup'); if (b) b.addEventListener('click', () => ungroupItem(it.id));
}
function duplicateItem(id) {
  const it = state.items.find(i => i.id === id); if (!it) return;
  pushHist();
  const c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.x += 5; c.y += 5; c.name = it.name + ' (copie)';
  if (it.kind === 'image') IMGS[c.id] = IMGS[it.id];
  state.items.push(c); state.sel = c.id; renderAll();
}

async function addImageFile(file) {
  const src = await readAsDataURL(file);
  const img = await loadImage(src);
  let finalSrc = src;
  const MAX = PERF.importMax;
  if (Math.max(img.naturalWidth, img.naturalHeight) > MAX) {
    const k = MAX / Math.max(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    // JPEG pour les photos (plus léger), PNG si transparence possible ; encodage asynchrone
    const blob = await new Promise(ok => c.toBlob(ok, /jpe?g/i.test(file.type) ? 'image/jpeg' : 'image/png', 0.92));
    finalSrc = await readAsDataURL(blob);
  }
  const sh = sheetRect();
  const [w, h] = fitSize(img.naturalWidth, img.naturalHeight, Math.min(sh.w * 0.7, 120), sh.h * 0.8);
  const id = uid();
  IMGS[id] = finalSrc === src ? img : await loadImage(finalSrc);
  const p = placeCenter(w, h);
  addItem({ id, kind: 'image', name: file.name.replace(/\.[^.]+$/, ''), src: finalSrc, natW: img.naturalWidth, natH: img.naturalHeight, x: p.x, y: p.y, w, h, rot: 0, lock: true, adj: { brightness: 0, contrast: 0, gamma: 1, invert: false }, layer: newLayer('photo') });
}
async function addSvgFile(file) {
  const text = await file.text();
  let r;
  try { r = svgToPolys(text); } catch (e) { toast('SVG illisible : ' + e.message, true); return; }
  if (!r.polys.length) { toast('Aucun tracé trouvé dans ce SVG (le texte doit être converti en tracés).', true); return; }
  const box = polysBox(r.polys);
  const all = normalizePolys(r.polys, box);
  const sh = sheetRect();
  const [w, h] = fitSize(all.w, all.h, sh.w * 0.9, sh.h * 0.9);
  const p = placeCenter(w, h);
  const base = file.name.replace(/\.[^.]+$/, '');
  const groups = [['fill', r.polys.filter(q => q.fill)], ['line', r.polys.filter(q => !q.fill)]].filter(g => g[1].length);
  pushHist();
  for (const [mode, polys] of groups) {
    const sub = polysBox(polys);
    const n = normalizePolys(polys, sub);
    const k = w / all.w;
    const sw = Math.max(n.w * k, 0.01), shh = Math.max(n.h * k, 0.01);
    const cx = p.x - w / 2 + ((sub.x0 + sub.x1) / 2 - box.x0) * k, cy = p.y - h / 2 + ((sub.y0 + sub.y1) / 2 - box.y0) * k;
    const op = mode === 'fill' ? 'engrave' : (canCut() ? 'cut' : 'score');
    const ly = findLayer(op);
    const it = { id: uid(), kind: 'vector', name: base + (groups.length > 1 ? (mode === 'fill' ? ' (remplissage)' : ' (traits)') : ''), norm: n.norm, x: cx, y: cy, w: sw, h: shh, rot: 0, lock: true, layer: ly ? ly.index : newLayer(op), ver: 1 };
    state.items.push(it); state.sel = it.id;
  }
  renderAll();
  if (groups.length > 1) toast('SVG séparé en 2 objets : formes pleines (remplissage) et traits (ligne).');
  if (w < all.w - 0.01) toast(`Réduit à ${round(w, 1)} × ${round(h, 1)} mm pour tenir sur la plaque.`);
  if (r.skipped) toast(`${r.skipped} élément(s) ignoré(s) : texte non vectorisé, <use> ou image.`);
}
function makeTextNorm(it) {
  const polys = textToPolys(getFont(it.font), it.text, { spacing: it.spacing, align: it.align });
  if (!polys.length) return null;
  return normalizePolys(polys);
}
function addText() {
  const it = { id: uid(), kind: 'text', name: 'Texte', text: 'Laser Studio', font: FONT_LIST.includes('Roboto Bold') ? 'Roboto Bold' : FONT_LIST[0], spacing: 0, align: 'center', rot: 0, lock: true, ver: 1 };
  const n = makeTextNorm(it); it.norm = n.norm; it.nh = n.h; it.nw = n.w;
  it.h = 12; it.w = 12 * n.w / n.h;
  const sh = sheetRect(); if (it.w > sh.w * 0.9) { it.w = sh.w * 0.9; it.h = it.w * n.h / n.w; }
  Object.assign(it, placeCenter(it.w, it.h));
  const ly = findLayer('engrave'); it.layer = ly ? ly.index : newLayer('engrave');
  addItem(it);
  setTimeout(() => { const ta = $('#txtArea'); if (ta) { ta.focus(); ta.select(); } }, 30);
}
function addShape(shape) {
  const sh = sheetRect(); const s = Math.min(50, sh.w * 0.4, sh.h * 0.4);
  const it = { id: uid(), kind: 'shape', shape, name: { rect: 'Rectangle', ellipse: 'Ellipse', star: 'Étoile', heart: 'Cœur' }[shape], w: shape === 'rect' ? s * 1.4 : s, h: s, radius: 0, rot: 0, lock: shape !== 'rect' };
  Object.assign(it, placeCenter(it.w, it.h));
  const op = canCut() ? 'cut' : 'score';
  const ly = findLayer(op); it.layer = ly ? ly.index : newLayer(op);
  addItem(it);
}
const readAsDataURL = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(f); });
const loadImage = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('image illisible')); i.src = src; });
function ensureImages() { for (const it of state.items) if (it.kind === 'image' && it.src && !IMGS[it.id]) { const i = new Image(); i.onload = () => requestDraw(); i.src = it.src; IMGS[it.id] = i; } }

/* ---------- Simulation (cache) ---------- */
function simKey(it) {
  const ly = state.layers[it.layer] || {}, m = machine(), mat = material(), mp = matParams(mat, m);
  if (ly.mode === 'line') return 'line';
  return JSON.stringify([it.w, it.h, it.adj, it.ver, it.radius, it.shape, it.flipX, ly.mode, ly.power, ly.minPower, ly.speed, ly.passes, ly.interval, ly.dither, ly.crossHatch, m.watts, m.spot, m.type, mat.id, mp.E0, mp.abs, state.thickness]);
}
const inflight = {};   // id → clé en cours de calcul
/* Prépare la tâche (rapide, fil principal) puis calcule en arrière-plan */
async function computeSim(it) {
  const ly = state.layers[it.layer]; if (!ly || ly.mode === 'line') return;
  const m = machine(), mat = material(), mp = matParams(mat, m);
  const key = simKey(it);
  if (it.kind === 'image' && !(IMGS[it.id] && IMGS[it.id].complete && IMGS[it.id].naturalWidth)) return;
  let interval = Math.max(ly.interval, 0.01);
  let cols = Math.max(2, Math.round(it.w / interval)), rows = Math.max(2, Math.round(it.h / interval));
  const CAP = PERF.simCap; let reduced = false;
  if (cols * rows > CAP) { const k = Math.sqrt(CAP / (cols * rows)); cols = Math.max(2, Math.round(cols * k)); rows = Math.max(2, Math.round(rows * k)); interval = it.h / rows; reduced = true; }
  const hatch = ly.crossHatch ? 2 : 1;
  const opt = {
    E1: rasterEnergy(m, mp, ly.power, ly.speed, ly.interval, ly.passes) * hatch,
    Emin: ly.dither === 'grayscale' && it.kind === 'image' ? rasterEnergy(m, mp, ly.minPower || 0, ly.speed, ly.interval, ly.passes) * hatch : 0,
    E0: mp.E0, burn: mat.burn, organic: !!mat.organic, spot: m.spot, interval,
  };
  if (mp.abs <= 0.01) { opt.E1 = 0; opt.Emin = 0; }
  const task = { type: 'sim', cols, rows, opt, adj: it.adj, dither: ly.dither };
  const transfer = [];
  if (it.kind === 'image') {
    if (SimWorker.available && window.createImageBitmap) {
      // l'image est envoyée une seule fois au worker (transfert sans copie), puis réutilisée
      try { task.imgId = it.id + '|' + it.src.length; if (!BMP[task.imgId]) { task.bitmap = await createImageBitmap(IMGS[it.id]); transfer.push(task.bitmap); BMP[task.imgId] = true; } else task.bitmap = true; } catch (e) { task.bitmap = null; task.imgId = null; }
    }
    if (!task.bitmap) {
      delete task.imgId;
      const c = document.createElement('canvas'); c.width = cols; c.height = rows;
      const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, cols, rows); x.drawImage(IMGS[it.id], 0, 0, cols, rows);
      task.rgba = x.getImageData(0, 0, cols, rows).data; transfer.push(task.rgba.buffer);
    }
  } else {
    const c = document.createElement('canvas'); c.width = cols; c.height = rows;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(cols / it.w, 0, 0, rows / it.h, cols / 2, rows / 2);
    ctx.beginPath();
    for (const p of localPolys(it)) { if (!p.closed || p.pts.length < 3) continue; ctx.moveTo(p.pts[0][0], p.pts[0][1]); for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0], p.pts[i][1]); ctx.closePath(); }
    ctx.fillStyle = '#000'; ctx.fill('evenodd');
    const d = ctx.getImageData(0, 0, cols, rows).data, mask = new Uint8Array(cols * rows);
    for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3];
    task.mask = mask; transfer.push(mask.buffer);
  }
  if (task.bitmap === true) delete task.bitmap;
  const res = await SimWorker.run(task, transfer).catch(er => { for (const k in BMP) delete BMP[k]; throw er; });
  if (simKey(it) === key) SIM[it.id] = { key, canvas: pixelsToCanvas(res), reduced };
}
let pumping = false;
async function pumpQueue() {
  if (pumping) return; pumping = true; $('#busy').hidden = false;
  try {
    while (queue.size) {
      const id = queue.values().next().value; queue.delete(id);
      const it = state.items.find(i => i.id === id); if (!it) continue;
      const key = simKey(it);
      if (SIM[id] && SIM[id].key === key) continue;
      inflight[id] = key;
      try { await computeSim(it); } catch (e) { console.warn(e); }
      delete inflight[id];
      requestDraw();
    }
  } finally { pumping = false; $('#busy').hidden = true; }
}
let queueTimer = null;
function enqueue(it) {
  if (inflight[it.id] === simKey(it) || queue.has(it.id)) return;
  queue.add(it.id); $('#busy').hidden = false;
  clearTimeout(queueTimer); queueTimer = setTimeout(pumpQueue, drag ? 250 : 120);
}
async function ensureAllSims() {
  for (const it of state.items) { const ly = state.layers[it.layer]; if (ly && ly.mode !== 'line' && it.visible !== false && (!SIM[it.id] || SIM[it.id].key !== simKey(it))) { try { await computeSim(it); } catch (e) { console.warn(e); } } }
  await ensureTexture();
}

function designCanvas(it) {
  const img = IMGS[it.id]; if (!img || !img.naturalWidth) return null;
  const key = JSON.stringify(it.adj);
  if (DES[it.id] && DES[it.id].key === key) return DES[it.id].canvas;
  const k = Math.min(1, PERF.desMax / Math.max(img.naturalWidth, img.naturalHeight));
  const cols = Math.max(1, Math.round(img.naturalWidth * k)), rows = Math.max(1, Math.round(img.naturalHeight * k));
  const g = grayFromImage(img, cols, rows, it.adj);
  const c = document.createElement('canvas'); c.width = cols; c.height = rows;
  const ctx = c.getContext('2d'); const id = ctx.createImageData(cols, rows);
  for (let i = 0; i < g.length; i++) { const v = g[i] * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  ctx.putImageData(id, 0, 0);
  DES[it.id] = { key, canvas: c };
  return c;
}
let texPending = null;
function texKey() { const mat = material(), s = sheetRect(); return mat.id + '|' + mat.base + '|' + mat.tex + '|' + Math.round(s.w) + 'x' + Math.round(s.h) + '|' + PERF.texMax; }
function ensureTexture() {
  const key = texKey();
  if (TEX.key === key) return Promise.resolve(TEX.canvas);
  if (texPending && texPending.key === key) return texPending.p;
  const mat = material(), s = sheetRect();
  const p = SimWorker.run({ type: 'tex', mat: { id: mat.id, base: mat.base, tex: mat.tex }, w: s.w, h: s.h, maxPx: PERF.texMax })
    .then(r => { if (texKey() === key) { TEX = { key, canvas: pixelsToCanvas(r) }; requestDraw(); } return TEX.canvas; })
    .finally(() => { if (texPending && texPending.key === key) texPending = null; });
  texPending = { key, p };
  return p;
}
/* Texture du matériau (calculée en arrière-plan ; couleur unie en attendant) */
function texture() { if (TEX.key !== texKey()) ensureTexture(); return TEX.key === texKey() ? TEX.canvas : null; }

/* ---------- Rendu canvas ---------- */
const cv = $('#cv');
let rafPending = false;
function requestDraw() { if (!rafPending) { rafPending = true; requestAnimationFrame(draw); } }
function draw() {
  rafPending = false;
  const dpr = Math.min(window.devicePixelRatio || 1, PERF.dpr), W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0c0d'; ctx.fillRect(0, 0, W, H);
  const v = state.view;
  if (state.viewMode === 'split') {
    renderScene(ctx, v, 'design');
    const sx = Math.round(W * state.split);
    ctx.save(); ctx.beginPath(); ctx.rect(sx, 0, W - sx, H); ctx.clip();
    ctx.fillStyle = '#0b0c0d'; ctx.fillRect(sx, 0, W - sx, H);
    renderScene(ctx, v, 'sim'); ctx.restore();
    ctx.fillStyle = '#ff8a1f'; ctx.fillRect(sx - 1, 0, 2, H);
    ctx.beginPath(); ctx.arc(sx, H / 2, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a0e04'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('⇔', sx, H / 2 + 1);
    pill(ctx, 'DESIGN', sx - 10, 14, 'right'); pill(ctx, 'RENDU SIMULÉ', sx + 10, 14, 'left');
  } else renderScene(ctx, v, state.viewMode);
  drawSelection(ctx, v);
}
function pill(ctx, txt, x, y, align) {
  ctx.font = '600 10px system-ui'; const w = ctx.measureText(txt).width + 14;
  const X = align === 'right' ? x - w : x;
  ctx.fillStyle = 'rgba(15,16,18,.85)'; ctx.beginPath(); ctx.roundRect(X, y, w, 20, 10); ctx.fill();
  ctx.fillStyle = '#d6d2cc'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, X + 7, y + 10.5);
}
function renderScene(ctx, v, mode, opts = {}) {
  const m = machine(), mat = material(), sh = sheetRect();
  ctx.save(); ctx.translate(v.ox, v.oy); ctx.scale(v.s, v.s);
  // plateau
  ctx.fillStyle = '#17191c'; ctx.fillRect(0, 0, m.bedW, m.bedH);
  if (!opts.noGrid) {
    const px = 1 / v.s;
    const step = v.s * 10 > 7 ? 10 : 50;
    ctx.lineWidth = px;
    const minor = new Path2D(), major = new Path2D();
    for (let x = 0; x <= m.bedW + 0.01; x += step) { const P = x % 50 === 0 ? major : minor; P.moveTo(x, 0); P.lineTo(x, m.bedH); }
    for (let y = 0; y <= m.bedH + 0.01; y += step) { const yy = m.bedH - y, P = y % 50 === 0 ? major : minor; P.moveTo(0, yy); P.lineTo(m.bedW, yy); }
    ctx.strokeStyle = '#1f2226'; ctx.stroke(minor);
    ctx.strokeStyle = '#2b2f35'; ctx.stroke(major);
    ctx.strokeStyle = '#3a3f46'; ctx.strokeRect(0, 0, m.bedW, m.bedH);
    ctx.fillStyle = '#ff8a1f'; ctx.beginPath(); ctx.arc(0, m.bedH, 4 * px, 0, Math.PI * 2); ctx.fill();
  }
  // plaque de matériau (ombre simple, sans flou coûteux)
  ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(sh.x + 1.2 / v.s * 2, sh.y + 2.5 / v.s, sh.w, sh.h);
  const tex = texture();
  ctx.save();
  if (mode === 'design') ctx.globalAlpha = 0.55;
  if (tex) { ctx.imageSmoothingEnabled = true; ctx.drawImage(tex, sh.x, sh.y, sh.w, sh.h); } else { ctx.fillStyle = mat.base; ctx.fillRect(sh.x, sh.y, sh.w, sh.h); }
  ctx.restore();
  // objets
  for (const it of state.items) {
    if (it.visible === false) continue;
    if (mode === 'sim') drawSimItem(ctx, it, v); else drawDesignItem(ctx, it, v);
  }
  ctx.restore();
}
function tracePolys(ctx, polys) {
  ctx.beginPath();
  for (const p of polys) { if (p.pts.length < 2) continue; ctx.moveTo(p.pts[0][0], p.pts[0][1]); for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0], p.pts[i][1]); if (p.closed) ctx.closePath(); }
}
function withItemTransform(ctx, it, fn) { ctx.save(); ctx.translate(it.x, it.y); ctx.rotate((it.rot || 0) * Math.PI / 180); fn(); ctx.restore(); }
function drawDesignItem(ctx, it, v) {
  const ly = state.layers[it.layer]; if (!ly) return;
  const col = LB_COLORS[it.layer];
  if (it.kind === 'image') {
    const c = designCanvas(it);
    withItemTransform(ctx, it, () => {
      if (it.flipX) ctx.scale(-1, 1);
      if (c) { ctx.imageSmoothingEnabled = true; ctx.drawImage(c, -it.w / 2, -it.h / 2, it.w, it.h); }
      ctx.lineWidth = 1.5 / v.s; ctx.strokeStyle = col === '#000000' ? '#888' : col; ctx.strokeRect(-it.w / 2, -it.h / 2, it.w, it.h);
    });
    return;
  }
  const polys = worldPolys(it);
  tracePolys(ctx, polys);
  const c = col === '#000000' ? '#111' : col;
  if (ly.mode === 'fill') { ctx.fillStyle = c; ctx.globalAlpha = 0.75; ctx.fill('evenodd'); ctx.globalAlpha = 1; }
  ctx.lineWidth = 1.4 / v.s; ctx.strokeStyle = col === '#000000' ? '#000' : col; ctx.stroke();
}
function drawSimItem(ctx, it, v) {
  const ly = state.layers[it.layer]; if (!ly) return;
  const m = machine(), mat = material(), mp = matParams(mat, m);
  if (ly.mode === 'line') { drawSimLines(ctx, it, ly, v, m, mat, mp); return; }
  const key = simKey(it), c = SIM[it.id];
  if (!c || c.key !== key) enqueue(it);
  if (!c) { // provisoire
    if (it.kind === 'image') { const d = designCanvas(it); if (d) withItemTransform(ctx, it, () => { if (it.flipX) ctx.scale(-1, 1); ctx.globalAlpha = 0.25; ctx.drawImage(d, -it.w / 2, -it.h / 2, it.w, it.h); }); }
    return;
  }
  withItemTransform(ctx, it, () => {
    if (it.kind === 'image' && it.flipX) ctx.scale(-1, 1);
    ctx.globalCompositeOperation = mat.blend || 'source-over';
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = drag ? 'low' : 'medium';
    ctx.drawImage(c.canvas, -it.w / 2, -it.h / 2, it.w, it.h);
  });
}
function drawSimLines(ctx, it, ly, v, m, mat, mp) {
  const polys = worldPolys(it);
  if (mp.abs <= 0.01) return;
  const need = cutNeeded(mp, state.thickness), r = cutAvail(m, mp, ly.power, ly.speed, ly.passes) / need;
  const minW = 1 / v.s;
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  tracePolys(ctx, polys);
  if (mp.cutK && r >= 1) {
    const kerf = m.spot * LASER_TYPES[m.type].kerfF * (1 + 0.15 * Math.min(r - 1, 2));
    if (mat.organic) { ctx.globalCompositeOperation = 'multiply'; ctx.strokeStyle = mat.burn; ctx.globalAlpha = clamp(0.35 + 0.15 * r, 0.35, 0.85); ctx.lineWidth = Math.max(kerf + 0.35 * Math.min(r, 3), minW * 2); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.strokeStyle = '#08090a'; ctx.lineWidth = Math.max(kerf, minW); ctx.stroke();
  } else if (mp.cutK && r >= 0.45) {
    ctx.globalCompositeOperation = mat.blend || 'source-over'; ctx.strokeStyle = mat.burn; ctx.globalAlpha = 0.9; ctx.lineWidth = Math.max(m.spot * 1.3, minW); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = Math.max(m.spot * 0.5, minW * 0.6); ctx.stroke();
  } else {
    const D = darkness(lineEnergy(m, mp, ly.power, ly.speed, ly.passes), mp.E0);
    const w = m.spot * 1.1;
    ctx.globalCompositeOperation = mat.blend || 'source-over'; ctx.strokeStyle = mat.burn;
    ctx.globalAlpha = clamp(D * Math.min(1, w / minW), 0.02, 1); ctx.lineWidth = Math.max(w, minW); ctx.stroke();
  }
  ctx.restore();
}
function handlesOf(it, v) {
  const S = (u, w) => { const p = toWorld(it, u, w); return [p[0] * v.s + v.ox, p[1] * v.s + v.oy]; };
  const c = [S(-it.w / 2, -it.h / 2), S(it.w / 2, -it.h / 2), S(it.w / 2, it.h / 2), S(-it.w / 2, it.h / 2)];
  const top = S(0, -it.h / 2), r = (it.rot || 0) * Math.PI / 180;
  const rot = [top[0] + Math.sin(r) * 26, top[1] - Math.cos(r) * 26];
  return { c, top, rot };
}
function drawSelection(ctx, v) {
  const it = sel(); if (!it) return;
  const h = handlesOf(it, v);
  ctx.save();
  ctx.strokeStyle = '#ff8a1f'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 4]);
  ctx.beginPath(); h.c.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.closePath(); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(...h.top); ctx.lineTo(...h.rot); ctx.stroke();
  ctx.fillStyle = '#0f1012';
  for (const p of h.c) { ctx.beginPath(); ctx.rect(p[0] - 4.5, p[1] - 4.5, 9, 9); ctx.fill(); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(...h.rot, 5.5, 0, Math.PI * 2); ctx.fillStyle = '#ff8a1f'; ctx.fill();
  ctx.restore();
}

/* ---------- Vue / zoom ---------- */
function fitView(rect) {
  const m = machine(); const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  const r = rect || { x: 0, y: 0, w: m.bedW, h: m.bedH };
  const pad = 36;
  const s = Math.min((W - pad * 2) / r.w, (H - pad * 2) / r.h);
  state.view = { s, ox: W / 2 - (r.x + r.w / 2) * s, oy: H / 2 - (r.y + r.h / 2) * s };
  updZoom(); requestDraw();
}
function zoomAt(f, sx, sy) {
  const v = state.view; const ns = clamp(v.s * f, 0.2, 400);
  const wx = (sx - v.ox) / v.s, wy = (sy - v.oy) / v.s;
  v.s = ns; v.ox = sx - wx * ns; v.oy = sy - wy * ns; updZoom(); requestDraw();
}
function updZoom() {
  const dpmm = 96 / 25.4; $('#zoomVal').textContent = Math.round(state.view.s / dpmm * 100) + ' %';
}
const s2w = (sx, sy) => [(sx - state.view.ox) / state.view.s, (sy - state.view.oy) / state.view.s];

/* ---------- Interaction souris ---------- */
let drag = null;
function hitItem(wx, wy) {
  const tol = 4 / state.view.s;
  for (let i = state.items.length - 1; i >= 0; i--) {
    const it = state.items[i]; if (it.visible === false) continue;
    const [u, w] = toLocal(it, wx, wy);
    if (Math.abs(u) <= it.w / 2 + tol && Math.abs(w) <= it.h / 2 + tol) return it;
  }
  return null;
}
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId);
  const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
  const [wx, wy] = s2w(sx, sy);
  if (state.viewMode === 'split' && Math.abs(sx - r.width * state.split) < 12 && e.button === 0) { drag = { t: 'split' }; return; }
  if (e.button === 1 || e.button === 2 || e.altKey) { drag = { t: 'pan', sx, sy, ox: state.view.ox, oy: state.view.oy }; return; }
  const it = sel();
  if (it) {
    const h = handlesOf(it, state.view);
    if (Math.hypot(sx - h.rot[0], sy - h.rot[1]) < 9) { pushHist(); drag = { t: 'rot', it }; return; }
    for (let k = 0; k < 4; k++) if (Math.hypot(sx - h.c[k][0], sy - h.c[k][1]) < 9) {
      pushHist();
      const opp = (k + 2) % 4, sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      drag = { t: 'size', it, k, w0: it.w, h0: it.h, opp: toWorld(it, sg[opp][0] * it.w / 2, sg[opp][1] * it.h / 2), sg: sg[k] };
      return;
    }
  }
  const hit = hitItem(wx, wy);
  if (hit) {
    if (state.sel !== hit.id) { state.sel = hit.id; renderPanels(); }
    pushHist(); drag = { t: 'move', it: hit, dx: wx - hit.x, dy: wy - hit.y, moved: false };
  } else drag = { t: 'pan', sx, sy, ox: state.view.ox, oy: state.view.oy, click: true };
  requestDraw();
});
cv.addEventListener('pointermove', e => {
  const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
  const [wx, wy] = s2w(sx, sy);
  const m = machine();
  $('#stCursor').textContent = `X ${wx.toFixed(1)}  Y ${(m.bedH - wy).toFixed(1)} mm`;
  if (!drag) {
    let cur = 'default';
    const it = sel();
    if (state.viewMode === 'split' && Math.abs(sx - r.width * state.split) < 12) cur = 'ew-resize';
    else if (it) { const h = handlesOf(it, state.view); if (Math.hypot(sx - h.rot[0], sy - h.rot[1]) < 9) cur = 'grab'; else if (h.c.some(p => Math.hypot(sx - p[0], sy - p[1]) < 9)) cur = 'nwse-resize'; else if (hitItem(wx, wy)) cur = 'move'; }
    else if (hitItem(wx, wy)) cur = 'move';
    cv.style.cursor = cur; return;
  }
  if (drag.t === 'pan') { state.view.ox = drag.ox + sx - drag.sx; state.view.oy = drag.oy + sy - drag.sy; if (Math.hypot(sx - drag.sx, sy - drag.sy) > 3) drag.click = false; requestDraw(); }
  else if (drag.t === 'split') { state.split = clamp(sx / r.width, 0.05, 0.95); requestDraw(); }
  else if (drag.t === 'move') { drag.it.x = round(wx - drag.dx, 2); drag.it.y = round(wy - drag.dy, 2); drag.moved = true; requestDraw(); throttlePanels(); }
  else if (drag.t === 'rot') {
    let a = Math.atan2(wy - drag.it.y, wx - drag.it.x) * 180 / Math.PI + 90;
    if (e.shiftKey) a = Math.round(a / 15) * 15; else a = Math.round(a * 2) / 2;
    drag.it.rot = ((a % 360) + 540) % 360 - 180; requestDraw(); throttlePanels();
  } else if (drag.t === 'size') {
    const it = drag.it, rr = -(it.rot || 0) * Math.PI / 180, c = Math.cos(rr), s = Math.sin(rr);
    const dx = wx - drag.opp[0], dy = wy - drag.opp[1];
    let du = (dx * c - dy * s) * drag.sg[0] / 1, dv = (dx * s + dy * c);
    du = Math.abs(du); dv = Math.abs(dv);
    let w = Math.max(1, du), h = Math.max(1, dv);
    if ((it.lock && !e.shiftKey) || (!it.lock && e.shiftKey)) { const k = Math.max(w / drag.w0, h / drag.h0); w = drag.w0 * k; h = drag.h0 * k; }
    it.w = round(w, 2); it.h = round(h, 2);
    const cw = toWorldRaw(it.rot, drag.sg[0] * it.w / 2, drag.sg[1] * it.h / 2);
    it.x = round(drag.opp[0] + cw[0], 2); it.y = round(drag.opp[1] + cw[1], 2);
    requestDraw(); throttlePanels();
  }
});
function toWorldRaw(rot, u, v) { const r = (rot || 0) * Math.PI / 180; return [u * Math.cos(r) - v * Math.sin(r), u * Math.sin(r) + v * Math.cos(r)]; }
cv.addEventListener('pointerup', () => {
  if (drag) {
    if (drag.t === 'pan' && drag.click && state.sel) { state.sel = null; renderPanels(); requestDraw(); }
    if (drag.t === 'move' && !drag.moved) hist.undo.pop();
    if (drag.t === 'size' || drag.t === 'rot' || drag.t === 'move') { renderPanels(); autosave(); }
  }
  drag = null;
});
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('dblclick', () => { const it = sel(); if (it && it.kind === 'text') { const ta = $('#txtArea'); if (ta) { ta.focus(); ta.select(); } } });
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const r = cv.getBoundingClientRect();
  const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
  if (e.ctrlKey || e.metaKey || mouseWheel) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
  else { state.view.ox -= e.deltaX; state.view.oy -= e.deltaY; requestDraw(); }
}, { passive: false });
let panelT = null;
function throttlePanels() { if (!panelT) panelT = setTimeout(() => { panelT = null; renderProps(); }, 80); }

/* ---------- Clavier ---------- */
document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); return; }
  if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); exportLbrn(); return; }
  if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); $('#fileProject').click(); return; }
  if (typing) return;
  const it = sel();
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && e.key.toLowerCase() === 'd' && it) { e.preventDefault(); duplicateItem(it.id); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'g' && it) { e.preventDefault(); ungroupItem(it.id); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && it) { e.preventDefault(); removeItem(it.id); return; }
  if (e.key === 'Escape') { state.sel = null; renderPanels(); requestDraw(); return; }
  if (it && e.key.startsWith('Arrow')) {
    e.preventDefault(); const d = e.shiftKey ? 10 : 1;
    if (!e.repeat) pushHist();
    if (e.key === 'ArrowLeft') it.x -= d; if (e.key === 'ArrowRight') it.x += d; if (e.key === 'ArrowUp') it.y -= d; if (e.key === 'ArrowDown') it.y += d;
    requestDraw(); throttlePanels(); autosave();
  }
  if (e.key === 'f' || e.key === 'F') fitView();
});

/* ---------- Panneaux ---------- */
function renderAll() { cleanupLayers(); renderLeft(); renderPanels(); requestDraw(); autosave(); Prefs.save(); }
function renderPanels() { renderProps(); renderLists(); }

function renderLeft() {
  // machines
  const ms = $('#selMachine'); const groups = {};
  for (const m of allMachines()) { const g = Lib.machines.includes(m) ? 'Mes machines' : LASER_TYPES[m.type].label; (groups[g] = groups[g] || []).push(m); }
  ms.innerHTML = Object.entries(groups).map(([g, a]) => `<optgroup label="${esc(g)}">${a.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</optgroup>`).join('');
  ms.value = state.machineId;
  const hs = $('#selHead'), bm = baseMachine();
  hs.innerHTML = compatHeads(bm).map(h => `<option value="${h.id}">${h.id === 'default' ? `Tête d'origine (${LASER_TYPES[bm.type].label.split(' ')[0]} ${bm.watts} W)` : esc(h.name)}</option>`).join('');
  if (!compatHeads(bm).some(h => h.id === state.headId)) state.headId = 'default';
  hs.value = state.headId;
  const m = machine();
  $('#machineChips').innerHTML = [`<span class="chip acc">${LASER_TYPES[m.type].label.split(' ')[0]} ${m.watts} W</span>`, `<span class="chip">${m.bedW}×${m.bedH} mm</span>`, `<span class="chip">spot ${m.spot} mm</span>`, `<span class="chip">max ${fmtSpeed(m.maxSpeed)}</span>`].join('');
  // matériaux
  const mt = $('#selMaterial'); const g2 = {};
  for (const x of allMaterials()) { const g = Lib.materials.includes(x) ? 'Mes matériaux' : x.cat; (g2[g] = g2[g] || []).push(x); }
  mt.innerHTML = Object.entries(g2).map(([g, a]) => `<optgroup label="${esc(g)}">${a.map(x => `<option value="${x.id}">${x.id === Prefs.load().favMaterialId ? '★ ' : ''}${esc(x.name)}${x.abs[m.type] <= 0.01 ? ' — incompatible' : ''}</option>`).join('')}</optgroup>`).join('');
  mt.value = state.materialId;
  const fav = Prefs.load().favMaterialId, isFav = fav === state.materialId;
  const fb = $('#btnFav'); fb.textContent = isFav ? '★ Favori' : '☆ Favori'; fb.classList.toggle('fav', isFav); fb.title = isFav ? 'Matériau sélectionné d\'office à chaque ouverture — cliquer pour retirer' : 'Sélectionner ce matériau d\'office à chaque ouverture';
  $('#inThick').value = state.thickness; $('#inSheetW').value = state.sheetW; $('#inSheetH').value = state.sheetH;
  const mat = material(), mp = matParams(mat, m);
  const w = [];
  if (mat.forbidden) w.push(`<div class="v bad">${esc(mat.warn)}</div>`);
  else {
    if (mp.abs <= 0.01) w.push(`<div class="v bad">Incompatible avec un laser ${esc(LASER_TYPES[m.type].label)}.</div>`);
    if (!mp.cutK) w.push(`<div class="v info">Gravure / marquage uniquement (non découpable).</div>`);
    if (mat.warn) w.push(`<div class="v warn">${esc(mat.warn)}</div>`);
    if (mp.calibE || mp.calibCut) w.push(`<div class="v good">Calibré pour cette machine${mp.calibE ? ' (gravure)' : ''}${mp.calibCut ? ' (découpe)' : ''}.</div>`);
  }
  $('#matWarn').innerHTML = w.length ? `<div class="verdict">${w.join('')}</div>` : '';
  $('#emptyMat').textContent = mat.name.toLowerCase();
}

function renderLists() {
  $('#emptyHint').hidden = state.items.length > 0;
  $('#objCount').textContent = state.items.length ? state.items.length : '';
  const icon = { image: 'img', vector: 'svg', text: 'txt', shape: 'forme' };
  $('#objList').innerHTML = state.items.slice().reverse().map(it => `
    <li data-id="${it.id}" class="${it.id === state.sel ? 'sel' : ''} ${it.visible === false ? 'hidden' : ''}">
      <span class="sw" style="background:${LB_COLORS[it.layer]}"></span>
      <span class="nm">${esc(it.name)}</span><span class="kind">${state.layers[it.layer] ? opLabel(state.layers[it.layer]) : icon[it.kind]}</span>
      <button class="eye" data-eye="${it.id}" title="Afficher / masquer">${it.visible === false ? '◌' : '●'}</button>
      <button class="x" data-del="${it.id}" title="Supprimer">×</button>
    </li>`).join('') || '<li class="muted" style="cursor:default">Aucun objet</li>';
  const m = machine(); let total = 0;
  const lys = Object.values(state.layers).sort((a, b) => a.index - b.index);
  $('#layerList').innerHTML = lys.map(ly => {
    const its = state.items.filter(i => i.layer === ly.index && i.visible !== false);
    const t = estimateTime(ly, its, m); total += t;
    return `<li data-layer="${ly.index}"><span class="sw" style="background:${LB_COLORS[ly.index]}"></span>
      <span class="nm"><b>${ly.name}</b> · ${opLabel(ly)}<br><span class="meta">${ly.power} % · ${fmtSpeed(ly.speed)}${ly.passes > 1 ? ' · ×' + ly.passes : ''}</span></span>
      <span class="meta">${fmtDuration(t)}</span></li>`;
  }).join('') || '<li class="muted" style="cursor:default">—</li>';
  $('#totalTime').textContent = lys.length ? '≈ ' + fmtDuration(total) : '';
  $('#stInfo').textContent = lys.length ? `${lys.length} calque(s) · durée estimée ≈ ${fmtDuration(total)}` : '';
}

$('#objList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]'); if (del) { removeItem(del.dataset.del); return; }
  const eye = e.target.closest('[data-eye]'); if (eye) { const it = state.items.find(i => i.id === eye.dataset.eye); it.visible = it.visible === false; renderPanels(); requestDraw(); autosave(); return; }
  const li = e.target.closest('li[data-id]'); if (li) { state.sel = li.dataset.id; renderPanels(); requestDraw(); }
});
$('#layerList').addEventListener('click', e => {
  const li = e.target.closest('li[data-layer]'); if (!li) return;
  const it = state.items.find(i => i.layer === +li.dataset.layer); if (it) { state.sel = it.id; renderPanels(); requestDraw(); }
});

function numField(label, id, val, unit, step = 1, min = '', max = '') {
  return `<label>${label}<span class="inp"><input type="number" id="${id}" value="${val}" step="${step}" min="${min}" max="${max}"><i>${unit}</i></span></label>`;
}
function slider(label, id, val, min, max, step, fmt = v => v) {
  return `<div class="sl"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><output id="${id}O">${fmt(val)}</output></div>`;
}

function renderProps() {
  const it = sel(), m = machine(), mat = material();
  const pc = $('#propsCard'), lc = $('#layerCard'), sc = $('#suggestCard');
  if (!it) {
    pc.innerHTML = `<div class="card-h"><h3>Propriétés</h3></div><p class="muted" style="margin:0">Sélectionnez un objet sur le plateau pour régler sa position, son calque et ses paramètres laser.</p>
      <div class="sub">Raccourcis</div><p class="muted" style="margin:0;font-size:11.5px;line-height:1.7">Molette : zoom · Glisser le fond : déplacer la vue<br>Maj : proportions libres / rotation par 15°<br>Flèches : déplacer (Maj ×10) · Suppr : effacer<br>Ctrl/⌘ Z : annuler · Ctrl/⌘ D : dupliquer · F : ajuster<br>Ctrl/⌘ Maj G : dégrouper les pièces</p>`;
    lc.innerHTML = ''; sc.innerHTML = '';
    return;
  }
  const ly = state.layers[it.layer];
  const kindName = { image: 'Image', vector: 'Vecteur', text: 'Texte', shape: 'Forme' }[it.kind];
  const curOp = opOf(ly), cut = canCut(), mp0 = matParams(mat, m);
  const opsHtml = Object.entries(OPS).filter(([, o]) => o.kinds.includes(it.kind)).map(([k, o]) => {
    const dis = (k === 'cut' && !cut) || mp0.abs <= 0.01;
    const why = k === 'cut' && !cut ? `${mat.name} n'est pas découpable avec cette machine` : o.desc;
    return `<button type="button" class="op ${k === curOp ? 'on' : ''}" data-op="${k}" ${dis ? 'disabled' : ''} title="${esc(why)}"><span class="op-i">${o.icon}</span><span><b>${o.label}</b><small>${esc(dis && k === 'cut' ? 'Non découpable' : o.desc)}</small></span></button>`;
  }).join('');
  let h = `<div class="props-title"><input id="pName" value="${esc(it.name)}"><span class="kind">${kindName}</span></div>
    <div class="sub" style="margin-top:8px">Que voulez-vous faire ?</div><div class="ops">${opsHtml}</div>
    <div class="grid4">
      ${numField('X (centre)', 'pX', round(it.x, 2), 'mm', 0.5)}
      ${numField('Y (centre)', 'pY', round(m.bedH - it.y, 2), 'mm', 0.5)}
      ${numField('Largeur', 'pW', round(it.w, 2), 'mm', 0.5, 1)}
      ${numField('Hauteur', 'pH', round(it.h, 2), 'mm', 0.5, 1)}
      ${numField('Rotation', 'pR', round(it.rot || 0, 1), '°', 1)}
      <label>Calque<select id="pLayer">${layerOptions(it)}</select></label>
    </div>
    <label class="check"><input type="checkbox" id="pLock" ${it.lock ? 'checked' : ''}> Conserver les proportions</label>
    <label class="check"><input type="checkbox" id="pFlip" ${it.flipX ? 'checked' : ''}> Miroir horizontal (tampons, verre gravé au dos)</label>`;
  if (it.kind === 'image') {
    h += `<div class="sub">Image</div>
      ${slider('Luminosité', 'aB', it.adj.brightness, -100, 100, 1)}
      ${slider('Contraste', 'aC', it.adj.contrast, -100, 100, 1)}
      ${slider('Gamma', 'aG', it.adj.gamma, 0.3, 3, 0.05, v => (+v).toFixed(2))}
      <label class="check"><input type="checkbox" id="aI" ${it.adj.invert ? 'checked' : ''}> Négatif (ardoise, anodisé, tampon)</label>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"><button class="btn sm" id="aReset">Réinitialiser</button><button class="btn sm" id="aAuto" title="Ajuste luminosité, contraste, gamma et négatif selon le matériau">Optimiser pour le matériau</button></div>`;
  } else if (it.kind === 'text') {
    h += `<div class="sub">Texte</div><textarea id="txtArea" rows="2">${esc(it.text)}</textarea>
      <div class="rowx"><label>Police<select id="tFont">${FONT_LIST.map(f => `<option ${f === it.font ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
      <label>Alignement<select id="tAlign"><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select></label></div>
      ${slider('Espacement', 'tSp', it.spacing, -10, 40, 1)}`;
  } else if (it.kind === 'shape' && it.shape === 'rect') {
    h += `<div class="sub">Forme</div>${slider('Coins arrondis', 'sR', it.radius || 0, 0, round(Math.min(it.w, it.h) / 2, 1), 0.5, v => v + ' mm')}`;
  }
  if (it.kind === 'vector' || it.kind === 'text') h += `<div id="ungroupBox"></div>`;
  h += `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px"><button class="btn sm" id="pDup">Dupliquer</button><button class="btn sm" id="pCenter">Centrer</button><span class="spacer"></span><button class="btn sm danger" id="pDel">Supprimer</button></div>`;
  pc.innerHTML = h;
  if (it.kind === 'text') $('#tAlign').value = it.align;
  bindProps(it);
  renderLayerCard(it, ly);
}
function layerOptions(it) {
  const opts = Object.values(state.layers).filter(l => it.kind === 'image' ? l.mode === 'image' : l.mode !== 'image').sort((a, b) => a.index - b.index)
    .map(l => `<option value="${l.index}" ${l.index === it.layer ? 'selected' : ''}>${l.name} · ${opLabel(l)}</option>`);
  opts.push(`<option value="new">＋ Nouveau calque</option>`);
  return opts.join('');
}
function bindProps(it) {
  const m = machine();
  const on = (id, ev, fn) => { const el = $('#' + id); if (el) el.addEventListener(ev, fn); };
  const commit = () => { requestDraw(); renderLists(); autosave(); };
  on('pName', 'change', e => { pushHist(); it.name = e.target.value || it.name; renderLists(); autosave(); });
  on('pX', 'change', e => { pushHist(); it.x = +e.target.value; commit(); });
  on('pY', 'change', e => { pushHist(); it.y = m.bedH - +e.target.value; commit(); });
  on('pW', 'change', e => { pushHist(); const v = Math.max(1, +e.target.value); if (it.lock) it.h = it.h * v / it.w; it.w = v; renderProps(); commit(); });
  on('pH', 'change', e => { pushHist(); const v = Math.max(1, +e.target.value); if (it.lock) it.w = it.w * v / it.h; it.h = v; renderProps(); commit(); });
  on('pR', 'change', e => { pushHist(); it.rot = +e.target.value; commit(); });
  on('pLock', 'change', e => { it.lock = e.target.checked; autosave(); });
  on('pFlip', 'change', e => { pushHist(); it.flipX = e.target.checked; commit(); });
  on('pLayer', 'change', e => {
    pushHist();
    if (e.target.value === 'new') it.layer = newLayer(opOf(state.layers[it.layer]));
    else it.layer = +e.target.value;
    renderAll();
  });
  $$('#propsCard [data-op]').forEach(b => b.addEventListener('click', () => { if (b.dataset.op !== opOf(state.layers[it.layer])) { setItemOp(it, b.dataset.op); toast(`${it.name} : ${OPS[b.dataset.op].label.toLowerCase()} — réglages proposés mis à jour.`); } }));
  fillUngroup(it);
  on('pDup', 'click', () => duplicateItem(it.id));
  on('pDel', 'click', () => removeItem(it.id));
  on('pCenter', 'click', () => { pushHist(); const s = sheetRect(); it.x = s.x + s.w / 2; it.y = s.y + s.h / 2; renderProps(); commit(); });
  const sl = (id, fn, fmt = v => v) => on(id, 'input', e => { $('#' + id + 'O').textContent = fmt(e.target.value); fn(+e.target.value); requestDraw(); });
  if (it.kind === 'image') {
    let pushed = false; const ph = () => { if (!pushed) { pushHist(); pushed = true; } };
    sl('aB', v => { ph(); it.adj = { ...it.adj, brightness: v }; });
    sl('aC', v => { ph(); it.adj = { ...it.adj, contrast: v }; });
    sl('aG', v => { ph(); it.adj = { ...it.adj, gamma: v }; }, v => (+v).toFixed(2));
    ['aB', 'aC', 'aG'].forEach(id => on(id, 'change', () => { pushed = false; autosave(); }));
    on('aI', 'change', e => { pushHist(); it.adj = { ...it.adj, invert: e.target.checked }; commit(); });
    on('aReset', 'click', () => { pushHist(); it.adj = { brightness: 0, contrast: 0, gamma: 1, invert: false }; renderProps(); commit(); });
    on('aAuto', 'click', () => { pushHist(); it.adj = autoAdjust(it); renderProps(); commit(); toast('Réglages image adaptés au matériau.'); });
  }
  if (it.kind === 'text') {
    let tt = null;
    const regen = () => { const n = makeTextNorm(it); if (!n) return; const k = it.h / (it.nh || n.h); it.norm = n.norm; it.w = round(n.w * k, 2); it.h = round(n.h * k, 2); it.nh = n.h; it.nw = n.w; it.ver = (it.ver || 0) + 1; const ph = $('#pH'); if (ph) ph.value = it.h; fillUngroup(it); requestDraw(); renderLists(); autosave(); const pw = $('#pW'); if (pw) pw.value = it.w; };
    on('txtArea', 'focus', () => pushHist());
    on('txtArea', 'input', e => { it.text = e.target.value; it.name = (e.target.value.split('\n')[0] || 'Texte').slice(0, 30); clearTimeout(tt); tt = setTimeout(regen, 120); });
    on('tFont', 'change', e => { pushHist(); it.font = e.target.value; regen(); });
    on('tAlign', 'change', e => { pushHist(); it.align = e.target.value; regen(); });
    sl('tSp', v => { it.spacing = v; clearTimeout(tt); tt = setTimeout(regen, 60); });
  }
  if (it.kind === 'shape') sl('sR', v => { it.radius = v; }, v => v + ' mm');
}
/* Ajustements image conseillés selon le matériau */
function autoAdjust(it) {
  const mat = material(), m = machine();
  const a = { brightness: 0, contrast: 0, gamma: 1, invert: false };
  if (mat.style === 'light') { a.invert = true; a.contrast = 15; }
  if (mat.organic) { a.brightness = 8; a.gamma = m.type === 'diode' ? 1.4 : 1.25; a.contrast = 12; }
  if (mat.id === 'walnut' || mat.id === 'oak') { a.contrast = 25; a.gamma = 1.3; }
  if (mat.id === 'leather') { a.gamma = 1.5; a.brightness = 12; }
  return a;
}

function renderLayerCard(it, ly) {
  const lc = $('#layerCard'), sc = $('#suggestCard'), m = machine(), mat = material();
  if (!ly) { lc.innerHTML = ''; sc.innerHTML = ''; return; }
  const ev = evaluateLayer(ly, m, mat, state.thickness);
  const its = state.items.filter(i => i.layer === ly.index && i.visible !== false);
  const t = estimateTime(ly, its, m);
  const step = state.unit === 'mms' ? 1 : 60;
  let h = `<div class="card-h"><h3><span class="sw" style="display:inline-block;vertical-align:-2px;margin-right:6px;background:${LB_COLORS[ly.index]}"></span>Calque ${ly.name}</h3><span class="muted">≈ ${fmtDuration(t)}</span></div>`;
  h += `<div class="grid4">
      ${numField('Puissance max', 'lP', ly.power, '%', 1, 0, 100)}
      ${numField('Vitesse', 'lS', speedToUnit(ly.speed), unitLabel(), step, 0.1)}
      ${numField('Passes', 'lN', ly.passes, '×', 1, 1, 50)}
      ${ly.mode !== 'line' ? numField('Intervalle', 'lI', ly.interval, 'mm', 0.01, 0.01, 1) : numField('Puissance min', 'lPm', ly.minPower ?? ly.power, '%', 1, 0, 100)}
      ${ly.mode === 'image' ? `<label>Tramage<select id="lD">${DITHERS.map(d => `<option value="${d.id}" ${d.id === ly.dither ? 'selected' : ''}>${d.label}</option>`).join('')}</select></label>` : ''}
      ${ly.mode === 'image' && (ly.dither === 'grayscale' || m.type === 'co2') ? numField('Puissance min', 'lPm', ly.minPower || 0, '%', 1, 0, 100) : ''}
    </div>
    ${ly.mode !== 'line' ? `<div class="muted" style="margin-top:6px;font-size:11.5px">≈ ${Math.round(25.4 / ly.interval)} DPI · spot ${m.spot} mm</div>` : ''}
    ${ly.mode === 'fill' ? `<label class="check"><input type="checkbox" id="lX" ${ly.crossHatch ? 'checked' : ''}> Hachures croisées (×2 passes à 90°)</label>` : ''}`;
  if (ev.darkness !== undefined) h += `<div class="meter" title="Noircissement prévu"><b style="width:${Math.round(ev.darkness * 100)}%;background:linear-gradient(90deg, ${mat.base}, ${mat.burn})"></b></div>`;
  h += `<div class="verdict">${ev.msgs.map(x => `<div class="v ${x.level}">${esc(x.msg)}</div>`).join('')}</div>`;
  if (!ly.auto) h += `<p class="hint">Réglages manuels — non recalculés si vous changez de machine ou de matériau.</p>`;
  lc.innerHTML = h;
  const upd = (fn) => e => { pushHist(); fn(e); ly.auto = false; renderLists(); renderLayerCard(it, ly); requestDraw(); autosave(); };
  const on = (id, ev2, fn) => { const el = $('#' + id); if (el) el.addEventListener(ev2, fn); };
  on('lP', 'change', upd(e => ly.power = clamp(+e.target.value, 0, 100)));
  on('lPm', 'change', upd(e => ly.minPower = clamp(+e.target.value, 0, 100)));
  on('lS', 'change', upd(e => ly.speed = Math.max(0.1, speedFromUnit(+e.target.value))));
  on('lN', 'change', upd(e => ly.passes = clamp(Math.round(+e.target.value), 1, 50)));
  on('lI', 'change', upd(e => ly.interval = clamp(+e.target.value, 0.01, 1)));
  on('lD', 'change', upd(e => ly.dither = e.target.value));
  on('lX', 'change', upd(e => ly.crossHatch = e.target.checked));
  $$('#lMode button').forEach(b => b.addEventListener('click', () => { if (b.dataset.m === ly.mode) return; pushHist(); ly.mode = b.dataset.m; ly.auto = true; ly.preset = defaultPreset(ly.mode); applyAuto(ly); renderAll(); }));

  // suggestions
  const sug = suggestForLayer(ly), mp = matParams(mat, m);
  if (!sug.length) { sc.innerHTML = `<div class="card-h"><h3>Réglages proposés · ${esc(OPS[opOf(ly)].short)}</h3></div><div class="v bad">Aucun réglage possible : ${mat.forbidden ? 'matériau à proscrire.' : 'ce laser ne marque pas ce matériau.'}</div>`; return; }
  const calib = ly.mode === 'line' ? mp.calibCut : mp.calibE;
  sc.innerHTML = `<div class="card-h"><h3>Réglages proposés · ${esc(OPS[opOf(ly)].short)}</h3><span class="chip ${calib ? 'good' : ''}">${calib ? 'calibré ✓' : 'estimation'}</span></div>
    <div class="sugg">${sug.map(s => {
      const tmp = { ...ly, ...s.s };
      const e2 = evaluateLayer(tmp, m, mat, state.thickness);
      const tt = estimateTime(tmp, its, m);
      const D = e2.darkness ?? 1;
      const cutTxt = e2.cutRatio !== undefined && mp.cutK ? (e2.cutRatio >= 1 ? ' · traverse' : ' · ne traverse pas') : '';
      const on2 = ly.auto && ly.applied === s.key;
      return `<div class="sg ${on2 ? 'on' : ''}" data-k="${s.key}"><h4>${s.label}<span>≈ ${fmtDuration(tt)}</span></h4><p>${esc(s.desc)}${cutTxt}</p>
        <div class="vals"><span>${s.s.power} %</span><span>${fmtSpeed(s.s.speed)}</span>${s.s.passes > 1 ? `<span>×${s.s.passes}</span>` : ''}${ly.mode !== 'line' ? `<span>${s.s.interval} mm</span>` : ''}</div>
        <span class="sw2" style="background:${ly.mode === 'line' && e2.cutRatio >= 1 ? '#08090a' : mixHex(mat.base, mat.burn, D)}"></span></div>`;
    }).join('')}</div>
    <p class="hint">${calib ? 'Basé sur votre calibration.' : 'Estimation théorique : validez avec une <a href="#" class="link" id="lnkGrid">grille de test</a>, puis calibrez.'}</p>`;
  $$('#suggestCard .sg').forEach(el => el.addEventListener('click', () => {
    pushHist(); const s = sug.find(x => x.key === el.dataset.k);
    Object.assign(ly, s.s); ly.auto = true; ly.preset = s.key; ly.applied = s.key; if (ly.mode === 'fill') ly.op = { quality: 'dark', balanced: 'engrave', deep: 'deep' }[s.key] || ly.op; renderProps();
    renderLists(); renderLayerCard(it, ly); requestDraw(); autosave();
  }));
  const lg = $('#lnkGrid'); if (lg) lg.addEventListener('click', e => { e.preventDefault(); openGridDialog(); });
}
function mixHex(a, b, t) { const A = hex2rgb(a), B = hex2rgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; }

/* ---------- Contrôles globaux ---------- */
$('#selHead').addEventListener('change', e => { state.headId = e.target.value; Prefs.save(); refreshAutoLayers(); renderAll(); toast('Tête laser mémorisée : ' + e.target.selectedOptions[0].text); });
$('#selMachine').addEventListener('change', e => {
  const oldH = machine().bedH;
  state.machineId = e.target.value; state.headId = 'default'; const m = machine();
  const dy = m.bedH - oldH; if (dy) for (const it of state.items) it.y += dy;
  if (state.sheetW > m.bedW) state.sheetW = m.bedW; if (state.sheetH > m.bedH) state.sheetH = m.bedH;
  refreshAutoLayers(); renderAll(); fitView();
});
$('#selMaterial').addEventListener('change', e => {
  state.materialId = e.target.value; const mat = material();
  state.thickness = mat.thick;
    refreshAutoLayers(); renderAll();
  if (mat.forbidden) toast(mat.warn, true);
});
$('#btnFav').addEventListener('click', () => {
  const p = Prefs.load();
  if (p.favMaterialId === state.materialId) { Prefs.set('favMaterialId', null); toast('Favori retiré.'); }
  else { Prefs.set('favMaterialId', state.materialId); Prefs.set('favThickness', state.thickness); Prefs.set('favSheet', [state.sheetW, state.sheetH]); toast(`★ ${material().name} (${state.thickness} mm) sera sélectionné d'office.`); }
  renderLeft();
});
function applyFavorite() {
  const p = Prefs.load(); if (!p.favMaterialId || !allMaterials().some(m => m.id === p.favMaterialId)) return false;
  state.materialId = p.favMaterialId; state.thickness = p.favThickness || material().thick;
  if (p.favSheet) { state.sheetW = p.favSheet[0]; state.sheetH = p.favSheet[1]; }
  return true;
}
$('#inThick').addEventListener('change', e => { state.thickness = Math.max(0.05, +e.target.value || 1); if (Prefs.load().favMaterialId === state.materialId) Prefs.set('favThickness', state.thickness); refreshAutoLayers(); renderAll(); });
$('#inSheetW').addEventListener('change', e => { state.sheetW = clamp(+e.target.value || 100, 10, machine().bedW); renderAll(); });
$('#inSheetH').addEventListener('change', e => { state.sheetH = clamp(+e.target.value || 100, 10, machine().bedH); renderAll(); });
$$('#viewSeg button').forEach(b => b.addEventListener('click', () => { state.viewMode = b.dataset.v; $$('#viewSeg button').forEach(x => x.classList.toggle('on', x === b)); requestDraw(); }));
$$('#unitSeg button').forEach(b => b.addEventListener('click', () => { state.unit = b.dataset.u; $$('#unitSeg button').forEach(x => x.classList.toggle('on', x === b)); Prefs.save(); renderLeft(); renderPanels(); }));
$('#selPerf').addEventListener('change', e => { applyPerf(e.target.value); Prefs.set('perfMode', e.target.value); updPerfLabel(); requestDraw(); toast(`Mode ${PERF.label.toLowerCase()} activé.`); });
function updPerfLabel() { const o = $('#selPerf').options[0]; o.textContent = `Auto (${(lowEndPC() ? PERF_PROFILES.eco : PERF_PROFILES.quality).label})`; $('#selPerf').value = state.perfMode || 'auto'; }
$('#zoomIn').addEventListener('click', () => zoomAt(1.25, cv.clientWidth / 2, cv.clientHeight / 2));
$('#zoomOut').addEventListener('click', () => zoomAt(0.8, cv.clientWidth / 2, cv.clientHeight / 2));
$('#zoomFit').addEventListener('click', () => fitView());
$('#zoomSel').addEventListener('click', () => { const it = sel(); fitView(it ? (() => { const b = rotatedBBox(it); return { x: b.x - 3, y: b.y - 3, w: b.w + 6, h: b.h + 6 }; })() : sheetRect()); });
$('#projName').addEventListener('change', e => { state.name = e.target.value || 'Mon projet'; autosave(); });
$('#addImage').addEventListener('click', () => $('#fileImage').click());
$('#addSvg').addEventListener('click', () => $('#fileSvg').click());
$('#addText').addEventListener('click', addText);
$('#addShape').addEventListener('click', openShapeDialog);
$('#fileImage').addEventListener('change', async e => { for (const f of e.target.files) await addImageFile(f).catch(err => toast(err.message, true)); e.target.value = ''; });
$('#fileSvg').addEventListener('change', async e => { for (const f of e.target.files) await addSvgFile(f); e.target.value = ''; });
$('#fileProject').addEventListener('change', async e => { const f = e.target.files[0]; if (f) await openProjectFile(f); e.target.value = ''; });
$('#btnNew').addEventListener('click', () => { if (state.items.length && !confirm('Effacer le projet en cours ?')) return; pushHist(); state.items = []; state.layers = {}; state.sel = null; state.name = 'Mon projet'; $('#projName').value = state.name; applyFavorite(); renderAll(); fitView(); });
$('#btnOpen').addEventListener('click', () => $('#fileProject').click());
$('#btnSave').addEventListener('click', saveProject);
$('#btnGrid').addEventListener('click', openGridDialog);
$('#btnCalib').addEventListener('click', openCalibDialog);
$('#btnHelp').addEventListener('click', openHelp);
$('#btnEditMachine').addEventListener('click', openMachineDialog);
$('#btnEditMaterial').addEventListener('click', openMaterialDialog);
$('#btnExport').addEventListener('click', exportLbrn);
$('#btnExportMore').addEventListener('click', e => { e.stopPropagation(); $('#exportMenu').hidden = !$('#exportMenu').hidden; });
document.addEventListener('click', () => { $('#exportMenu').hidden = true; });
$('#exportMenu').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  ({ lbrn2: exportLbrn, svg: exportSvg, png: exportPng, sheet: exportSheet })[b.dataset.x]();
});

/* glisser-déposer */
const cwrap = $('#cwrap');
['dragenter', 'dragover'].forEach(t => cwrap.addEventListener(t, e => { e.preventDefault(); $('#drop').hidden = false; }));
['dragleave', 'drop'].forEach(t => cwrap.addEventListener(t, e => { e.preventDefault(); if (t === 'dragleave' && cwrap.contains(e.relatedTarget)) return; $('#drop').hidden = true; }));
cwrap.addEventListener('drop', async e => {
  for (const f of e.dataTransfer.files) {
    const n = f.name.toLowerCase();
    if (n.endsWith('.svg')) await addSvgFile(f);
    else if (n.endsWith('.laserstudio') || n.endsWith('.json')) await openProjectFile(f);
    else if (n.endsWith('.lbrn2') || n.endsWith('.lbrn')) toast('Ouvrez ce fichier directement dans LightBurn. Importez ici des images ou des SVG.', true);
    else if (f.type.startsWith('image/')) await addImageFile(f).catch(err => toast(err.message, true));
  }
});
window.addEventListener('resize', () => requestDraw());

/* ---------- Dialogues ---------- */
const dlg = $('#dlg');
function openDialog(html, bind) { $('#dlgBody').innerHTML = html; dlg.showModal(); if (bind) bind($('#dlgBody')); }
function closeDialog() { dlg.close(); }
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

function openShapeDialog() {
  const svgs = {
    rect: '<rect x="6" y="12" width="36" height="24" rx="2"/>', ellipse: '<ellipse cx="24" cy="24" rx="17" ry="13"/>',
    star: '<path d="M24 6l5 12 13 1-10 8 3 13-11-7-11 7 3-13-10-8 13-1z"/>', heart: '<path d="M24 40C10 30 6 22 6 16a9 9 0 0118-2 9 9 0 0118 2c0 6-4 14-18 24z"/>',
  };
  openDialog(`<h2>Ajouter une forme</h2><div class="shapes">${Object.entries(svgs).map(([k, s]) => `<button class="btn" type="button" data-s="${k}"><svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="#ff8a1f" stroke-width="2.5">${s}</svg></button>`).join('')}</div><div class="acts"><button class="btn" value="cancel">Fermer</button></div>`,
    b => $$('[data-s]', b).forEach(x => x.addEventListener('click', () => { closeDialog(); addShape(x.dataset.s); })));
}

function openHelp() {
  openDialog(`<h2>Comment utiliser Laser Studio</h2>
    <ol>
      <li><b>Choisissez votre machine</b> et votre <b>matériau</b> (épaisseur, taille de plaque). Si votre machine n'est pas listée, « Personnaliser ».</li>
      <li><b>Ajoutez du contenu</b> : image (photo, logo), SVG, texte ou forme. Déplacez / redimensionnez sur le plateau.</li>
      <li>Chaque objet appartient à un <b>calque</b> (comme dans LightBurn) : <i>Image</i>, <i>Remplissage</i> (gravure) ou <i>Ligne</i> (découpe ou contour).</li>
      <li>Cliquez sur un <b>réglage proposé</b> ou saisissez vos valeurs : l'onglet <b>Rendu simulé</b> montre le résultat attendu, <b>Comparer</b> met design et rendu côte à côte.</li>
      <li><b>Exportez vers LightBurn</b> : ouvrez le fichier <code>.lbrn2</code> dans LightBurn (Fichier ▸ Ouvrir). Calques, puissances, vitesses, passes, intervalles et tramage sont repris.</li>
    </ol>
    <p><b>Avant la vraie gravure</b> : vérifiez la mise au point, faites un <i>Cadrage</i> (Frame) dans LightBurn et lancez de préférence une <b>grille de test</b> sur une chute du même matériau.</p>
    <p><b>Calibration</b> : gravez la grille, repérez la meilleure case, puis « Calibrer » — les propositions suivantes seront basées sur VOTRE machine.</p>
    <p class="muted">L'aperçu est une simulation physique simplifiée (énergie par mm², taille du spot, absorption selon la longueur d'onde). Le bois varie d'une planche à l'autre : considérez les réglages comme un point de départ fiable, pas une garantie. Coordonnées : origine en bas à gauche, comme LightBurn par défaut.</p>
    <p class="muted">Sécurité : ne laissez jamais un laser sans surveillance, portez des lunettes adaptées à la longueur d'onde et assurez une extraction des fumées.</p>
    <div class="acts"><button class="btn primary" value="ok">Compris</button></div>`);
}

/* --- Grille de test --- */
function openGridDialog() {
  const m = machine(), mat = material(), mp = matParams(mat, m);
  const sF = suggestFor('fill', m, mat, state.thickness).find(s => s.key === 'balanced');
  const sC = suggestFor('line', m, mat, state.thickness).find(s => s.key === 'cut');
  if (!sF) { toast('Ce matériau n\'est pas compatible avec cette machine.', true); return; }
  const u = unitLabel();
  const hasCut = !!sC;
  openDialog(`<h2>Grille de test</h2>
    <p>Crée une matrice puissance × vitesse sur des calques séparés, avec étiquettes gravées. Gravez-la sur une chute, puis utilisez « Calibrer ».</p>
    <div class="seg" id="gType" style="width:100%"><button type="button" data-t="fill" class="on" style="flex:1">Gravure (remplissage)</button>${hasCut ? '<button type="button" data-t="line" style="flex:1">Découpe</button>' : ''}</div>
    <div class="formgrid" id="gForm"></div>
    <p class="muted" id="gInfo"></p>
    <div class="acts"><button class="btn" value="cancel">Annuler</button><button class="btn primary" type="button" id="gGo">Créer la grille</button></div>`, b => {
    let type = 'fill';
    const defaults = (t) => {
      const s = t === 'fill' ? sF.s : sC.s;
      const lo = s.power * 0.5, hi = Math.min(100, s.power * 1.5);
      return t === 'fill'
        ? { cols: 5, rows: 5, p0: Math.max(LASER_TYPES[m.type].minPower, Math.round(lo)), p1: Math.round(hi), v0: speedToUnit(s.speed * 0.5), v1: speedToUnit(Math.min(m.maxSpeed, s.speed * 1.5)), cell: 10, interval: s.interval, passes: 1 }
        : { cols: 5, rows: 4, p0: Math.round(Math.max(LASER_TYPES[m.type].minPower, s.power * 0.7)), p1: Math.round(Math.min(100, s.power * 1.0)), v0: speedToUnit(s.speed * 0.6), v1: speedToUnit(s.speed * 1.6), cell: 10, interval: 0.1, passes: s.passes };
    };
    const form = (t) => {
      const d = defaults(t);
      $('#gForm', b).innerHTML = `
        ${numField('Puissance de', 'gP0', d.p0, '%', 1, 0, 100)}${numField('à', 'gP1', d.p1, '%', 1, 0, 100)}
        ${numField('Vitesse de', 'gV0', d.v0, u, 'any', 0)}${numField('à', 'gV1', d.v1, u, 'any', 0)}
        ${numField('Colonnes (puissance)', 'gC', d.cols, '', 1, 2, 6)}${numField('Lignes (vitesse)', 'gR', d.rows, '', 1, 2, 5)}
        ${numField('Taille des cases', 'gS', d.cell, 'mm', 1, 4, 30)}${t === 'fill' ? numField('Intervalle', 'gI', d.interval, 'mm', 0.01, 0.02, 0.5) : numField('Passes', 'gN', d.passes, '×', 1, 1, 30)}`;
      upd();
      $$('input', $('#gForm', b)).forEach(i => i.addEventListener('input', upd));
    };
    const upd = () => {
      const c = +$('#gC', b).value, r = +$('#gR', b).value, s = +$('#gS', b).value;
      const W = 14 + c * (s + 3), H = 12 + r * (s + 3);
      $('#gInfo', b).textContent = `${c * r} cases · ${c * r + 1} calques · encombrement ≈ ${Math.round(W)} × ${Math.round(H)} mm`;
    };
    $$('#gType button', b).forEach(x => x.addEventListener('click', () => { type = x.dataset.t; $$('#gType button', b).forEach(y => y.classList.toggle('on', y === x)); form(type); }));
    form(type);
    $('#gGo', b).addEventListener('click', () => {
      const g = { type, p0: +$('#gP0', b).value, p1: +$('#gP1', b).value, v0: speedFromUnit(+$('#gV0', b).value), v1: speedFromUnit(+$('#gV1', b).value), cols: clamp(+$('#gC', b).value, 2, 6), rows: clamp(+$('#gR', b).value, 2, 5), cell: clamp(+$('#gS', b).value, 4, 30), interval: type === 'fill' ? +$('#gI', b).value : 0.1, passes: type === 'line' ? +$('#gN', b).value : 1 };
      if (state.items.length && !confirm('La grille remplace le contenu du projet actuel. Continuer ?')) return;
      closeDialog(); buildGrid(g);
    });
  });
}
function buildGrid(g) {
  pushHist();
  state.items = []; state.layers = {}; state.sel = null;
  const m = machine(), mat = material(), sh = sheetRect();
  const gap = 3, lab = 12, top = 9;
  const W = lab + g.cols * (g.cell + gap), H = top + g.rows * (g.cell + gap) + 6;
  const x0 = sh.x + Math.max(2, (sh.w - W) / 2), y0 = sh.y + Math.max(2, (sh.h - H) / 2);
  const lin = (a, b, i, n) => n === 1 ? a : a + (b - a) * i / (n - 1);
  // calque des étiquettes
  const L0 = newLayer('engrave'); state.layers[L0].name = 'Étiquettes';
  const powers = [], speeds = [], cells = [];
  for (let c = 0; c < g.cols; c++) powers.push(Math.round(lin(g.p0, g.p1, c, g.cols)));
  for (let r = 0; r < g.rows; r++) speeds.push(roundSpeed(lin(g.v0, g.v1, r, g.rows)));
  const label = (txt, cx, cy, hgt) => {
    const it = { id: uid(), kind: 'text', name: txt, text: txt, font: FONT_LIST.includes('Roboto Bold') ? 'Roboto Bold' : FONT_LIST[0], spacing: 0, align: 'center', rot: 0, lock: true, ver: 1, layer: L0 };
    const n = makeTextNorm(it); it.norm = n.norm; it.h = hgt; it.w = hgt * n.w / n.h; it.x = cx; it.y = cy; state.items.push(it);
  };
  for (let r = 0; r < g.rows; r++) {
    cells.push([]);
    for (let c = 0; c < g.cols; c++) {
      const idx = newLayer(g.type === 'fill' ? 'engrave' : 'cut');
      const ly = state.layers[idx];
      Object.assign(ly, { power: powers[c], minPower: powers[c], speed: speeds[r], passes: g.passes, interval: g.interval, auto: false });
      const cx = x0 + lab + c * (g.cell + gap) + g.cell / 2, cy = y0 + top + r * (g.cell + gap) + g.cell / 2;
      state.items.push({ id: uid(), kind: 'shape', shape: 'rect', name: `${powers[c]} % · ${fmtSpeed(speeds[r])}`, x: cx, y: cy, w: g.cell, h: g.cell, radius: 0, rot: 0, lock: false, layer: idx });
      cells[r].push(idx);
    }
  }
  powers.forEach((p, c) => label(p + '%', x0 + lab + c * (g.cell + gap) + g.cell / 2, y0 + top / 2 - 0.5, 2.6));
  speeds.forEach((v, r) => label(String(speedToUnit(v)), x0 + lab / 2 - 1, y0 + top + r * (g.cell + gap) + g.cell / 2, 2.4));
  label(`${unitLabel()} · ${mat.name} ${state.thickness}mm${g.type === 'fill' ? ' · ' + g.interval + 'mm' : ' · x' + g.passes}`, x0 + W / 2, y0 + H - 2, 2.2);
  const lyL = state.layers[L0]; // étiquettes : marquage net mais rapide
  state.grid = { ...g, powers, speeds, machineId: m.id, materialId: mat.id };
  state.name = `Grille ${g.type === 'fill' ? 'gravure' : 'découpe'} — ${mat.name}`; $('#projName').value = state.name;
  renderAll(); fitView({ x: x0 - 5, y: y0 - 5, w: W + 10, h: H + 10 });
  toast('Grille créée : aperçu dans « Rendu simulé », puis exportez vers LightBurn.');
}

/* --- Calibration --- */
function openCalibDialog() {
  const m = machine(), mat = material(), mp = matParams(mat, m);
  const g = state.grid && state.grid.machineId === m.id && state.grid.materialId === mat.id ? state.grid : null;
  const u = unitLabel();
  const gridHtml = g ? `<div class="sub">Cliquez sur la case qui vous a donné ${g.type === 'fill' ? 'le meilleur rendu' : 'la découpe traversante la plus rapide/propre'}</div>
    <div style="display:grid;grid-template-columns:auto repeat(${g.cols},1fr);gap:4px;align-items:center;font-family:var(--mono);font-size:11px">
      <span></span>${g.powers.map(p => `<span style="text-align:center;color:var(--mut)">${p}%</span>`).join('')}
      ${g.speeds.map((v, r) => `<span style="color:var(--mut);padding-right:4px">${speedToUnit(v)}</span>${g.powers.map((p, c) => `<button type="button" class="btn sm" data-p="${p}" data-v="${v}" style="height:30px">●</button>`).join('')}`).join('')}
    </div>` : `<p class="muted">Astuce : créez d'abord une « Grille de test » pour pouvoir cliquer directement sur la meilleure case.</p>`;
  openDialog(`<h2>Calibrer ${esc(mat.name)} sur ${esc(m.name)}</h2>
    <div class="seg" id="cType" style="width:100%"><button type="button" data-t="fill" class="${!g || g.type === 'fill' ? 'on' : ''}" style="flex:1">Gravure</button>${mat.cutK ? `<button type="button" data-t="line" class="${g && g.type === 'line' ? 'on' : ''}" style="flex:1">Découpe</button>` : ''}</div>
    ${gridHtml}
    <div class="formgrid">
      ${numField('Puissance', 'cP', '', '%', 1, 0, 100)}${numField('Vitesse', 'cV', '', u, 'any', 0)}
      ${numField('Intervalle (gravure)', 'cI', g?.interval || 0.1, 'mm', 0.01, 0.01)}${numField('Passes', 'cN', g?.passes || 1, '×', 1, 1)}
    </div>
    <p id="cOut" class="muted"></p>
    <div class="acts">${(mp.calibE || mp.calibCut) ? '<button class="btn danger" type="button" id="cReset">Réinitialiser</button><span class="spacer"></span>' : ''}<button class="btn" value="cancel">Annuler</button><button class="btn primary" type="button" id="cSave">Enregistrer la calibration</button></div>`, b => {
    let type = (!g || g.type === 'fill') ? 'fill' : 'line';
    $$('#cType button', b).forEach(x => x.addEventListener('click', () => { type = x.dataset.t; $$('#cType button', b).forEach(y => y.classList.toggle('on', y === x)); calc(); }));
    $$('[data-p]', b).forEach(x => x.addEventListener('click', () => { $$('[data-p]', b).forEach(y => y.style.background = ''); x.style.background = 'var(--acc)'; $('#cP', b).value = x.dataset.p; $('#cV', b).value = speedToUnit(+x.dataset.v); calc(); }));
    const calc = () => {
      const P = +$('#cP', b).value, V = speedFromUnit(+$('#cV', b).value), I = +$('#cI', b).value, N = +$('#cN', b).value || 1;
      if (!P || !V) { $('#cOut', b).textContent = 'Saisissez la puissance et la vitesse de la meilleure case.'; return null; }
      const base = { ...mp, E0: mat.E0, cutK: mat.cutK };
      if (type === 'fill') {
        const E = rasterEnergy(m, base, P, V, I, N); const E0 = E / 1.8;
        $('#cOut', b).textContent = `Sensibilité mesurée : ${round(E0, 3)} J/mm² (théorique ${mat.E0}). Les suggestions de gravure seront ${E0 > mat.E0 ? 'plus énergiques' : 'plus douces'} de ${Math.round(Math.abs(E0 / mat.E0 - 1) * 100)} %.`;
        return { E0 };
      } else {
        const need = cutAvail(m, base, P, V, N); const cutK = need / Math.pow(state.thickness, 1.3);
        $('#cOut', b).textContent = `Énergie de découpe mesurée : ${round(cutK, 3)} (théorique ${mat.cutK}) pour ${state.thickness} mm.`;
        return { cutK };
      }
    };
    $$('input', b).forEach(i => i.addEventListener('input', calc));
    $('#cSave', b).addEventListener('click', () => { const r = calc(); if (!r) return; Calib.set(m.id, mat.id, r); closeDialog(); refreshAutoLayers(); renderAll(); toast('Calibration enregistrée : les suggestions utilisent maintenant vos mesures.'); });
    const rs = $('#cReset', b); if (rs) rs.addEventListener('click', () => { Calib.clear(m.id, mat.id); closeDialog(); refreshAutoLayers(); renderAll(); toast('Calibration réinitialisée.'); });
    calc();
  });
}

/* --- Machine perso --- */
function openMachineDialog() {
  const bm = baseMachine(), m = machine(), custom = Lib.machines.includes(bm);
  openDialog(`<h2>Machine personnalisée</h2><p class="muted">Indiquez la puissance <b>optique</b> (pas la puissance électrique). Exemple : « 80 W » publicitaires = souvent 10 W optiques.</p>
    <div class="formgrid">
      <label class="full">Nom<input type="text" id="mN" value="${esc(custom ? m.name : m.name + ' (perso)')}"></label>
      <label>Type de laser<select id="mT">${Object.entries(LASER_TYPES).map(([k, v]) => `<option value="${k}" ${k === m.type ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      ${numField('Puissance optique', 'mW', m.watts, 'W', 0.5, 0.5)}
      ${numField('Vitesse max', 'mS', speedToUnit(m.maxSpeed), unitLabel(), 'any', 1)}
      ${numField('Diamètre du spot', 'mD', m.spot, 'mm', 0.01, 0.01)}
      ${numField('Zone de travail X', 'mX', m.bedW, 'mm', 1, 10)}
      ${numField('Zone de travail Y', 'mY', m.bedH, 'mm', 1, 10)}
    </div>
    <div class="acts">
      <button class="btn ghost" type="button" id="libExp">Exporter ma bibliothèque</button><button class="btn ghost" type="button" id="libImp">Importer</button><span class="spacer"></span>
      ${custom ? '<button class="btn danger" type="button" id="mDel">Supprimer</button>' : ''}
      <button class="btn" value="cancel">Annuler</button>
      ${custom ? '<button class="btn" type="button" id="mUpd">Mettre à jour</button>' : ''}
      <button class="btn primary" type="button" id="mNew">Enregistrer comme nouvelle</button>
    </div>`, b => {
    const read = () => ({ name: $('#mN', b).value || 'Ma machine', type: $('#mT', b).value, watts: +$('#mW', b).value || 1, maxSpeed: speedFromUnit(+$('#mS', b).value || 100), spot: +$('#mD', b).value || 0.1, bedW: +$('#mX', b).value || 300, bedH: +$('#mY', b).value || 300 });
    $('#mNew', b).addEventListener('click', () => { const n = { id: 'u-' + uid(), ...read() }; Lib.machines.push(n); Lib.save(); state.machineId = n.id; state.headId = 'default'; closeDialog(); refreshAutoLayers(); renderAll(); fitView(); });
    const up = $('#mUpd', b); if (up) up.addEventListener('click', () => { Object.assign(bm, read()); state.headId = 'default'; Lib.save(); closeDialog(); refreshAutoLayers(); renderAll(); fitView(); });
    const del = $('#mDel', b); if (del) del.addEventListener('click', () => { Lib.machines = Lib.machines.filter(x => x !== bm); Lib.save(); state.machineId = MACHINES[0].id; state.headId = 'default'; closeDialog(); refreshAutoLayers(); renderAll(); fitView(); });
    bindLibButtons(b);
  });
}
function bindLibButtons(b) {
  $('#libExp', b).addEventListener('click', () => download('ma-bibliotheque-laser.json', JSON.stringify({ format: 'laserstudio-lib', machines: Lib.machines, materials: Lib.materials, calibrations: Calib.all() }, null, 2), 'application/json'));
  $('#libImp', b).addEventListener('click', () => $('#fileLib').click());
}
$('#fileLib').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    for (const m of d.machines || []) if (!Lib.machines.some(x => x.id === m.id)) Lib.machines.push(m);
    for (const m of d.materials || []) if (!Lib.materials.some(x => x.id === m.id)) Lib.materials.push(m);
    Lib.save();
    if (d.calibrations) { const a = Calib.all(); Object.assign(a, d.calibrations); try { localStorage.setItem(Calib.key, JSON.stringify(a)); } catch (er) {} }
    closeDialog(); renderAll(); toast('Bibliothèque importée.');
  } catch (er) { toast('Fichier de bibliothèque invalide.', true); }
});

/* --- Matériau perso --- */
function openMaterialDialog() {
  const mat = material(), custom = Lib.materials.includes(mat);
  const texs = { wood: 'Bois massif', ply: 'Contreplaqué', mdf: 'Uni (MDF)', cork: 'Liège', leather: 'Cuir', card: 'Carton', paper: 'Papier', fabric: 'Tissu', slate: 'Ardoise', stone: 'Pierre', metal: 'Métal brossé', glossy: 'Plastique brillant', glass: 'Verre / transparent', flat: 'Uni' };
  openDialog(`<h2>Matériau personnalisé</h2><p class="muted">Partez d'un matériau proche, ajustez, puis calibrez avec une grille de test pour des suggestions précises.</p>
    <div class="formgrid">
      <label class="full">Nom<input type="text" id="tN" value="${esc(custom ? mat.name : mat.name + ' (perso)')}"></label>
      <label>Couleur du matériau<input type="color" id="tB" value="${mat.base}" style="width:100%;height:32px;background:none;border:0"></label>
      <label>Couleur de gravure<input type="color" id="tG" value="${mat.burn}" style="width:100%;height:32px;background:none;border:0"></label>
      <label>Aspect<select id="tX">${Object.entries(texs).map(([k, v]) => `<option value="${k}" ${k === mat.tex ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>La gravure…<select id="tS"><option value="dark" ${mat.style !== 'light' ? 'selected' : ''}>fonce le matériau</option><option value="light" ${mat.style === 'light' ? 'selected' : ''}>éclaircit / givre</option></select></label>
      ${numField('Sensibilité E0 (bas = sensible)', 'tE', mat.E0, 'J/mm²', 0.01, 0.01)}
      ${numField('Énergie de découpe (0 = non découpable)', 'tK', mat.cutK || 0, '', 0.01, 0)}
      ${numField('Épaisseur par défaut', 'tT', mat.thick, 'mm', 0.1, 0.1)}
      <label>Tramage conseillé<select id="tD">${DITHERS.map(d => `<option value="${d.id}" ${d.id === mat.dither ? 'selected' : ''}>${d.label}</option>`).join('')}</select></label>
      <label class="check full" style="margin:0"><input type="checkbox" id="tO" ${mat.organic ? 'checked' : ''}> Organique (peut carboniser)</label>
      <div class="full sub" style="margin:0">Compatibilité / absorption (0 = impossible, 1 = excellente)</div>
      ${Object.keys(LASER_TYPES).map(k => numField(LASER_TYPES[k].label, 'tA_' + k, mat.abs[k] ?? 0, '', 0.05, 0, 1)).join('')}
      <label class="full">Note / avertissement<input type="text" id="tW" value="${esc(mat.warn || '')}"></label>
    </div>
    <div class="acts">
      <button class="btn ghost" type="button" id="libExp">Exporter ma bibliothèque</button><button class="btn ghost" type="button" id="libImp">Importer</button><span class="spacer"></span>
      ${custom ? '<button class="btn danger" type="button" id="tDel">Supprimer</button>' : ''}
      <button class="btn" value="cancel">Annuler</button>
      ${custom ? '<button class="btn" type="button" id="tUpd">Mettre à jour</button>' : ''}
      <button class="btn primary" type="button" id="tNew">Enregistrer comme nouveau</button>
    </div>`, b => {
    const read = () => {
      const light = $('#tS', b).value === 'light';
      const abs = {}; for (const k of Object.keys(LASER_TYPES)) abs[k] = clamp(+$('#tA_' + k, b).value || 0, 0, 1);
      const k = +$('#tK', b).value;
      return { cat: 'Mes matériaux', name: $('#tN', b).value || 'Mon matériau', base: $('#tB', b).value, burn: $('#tG', b).value, tex: $('#tX', b).value, style: light ? 'light' : 'dark', blend: light ? 'screen' : 'multiply', organic: $('#tO', b).checked, E0: Math.max(0.01, +$('#tE', b).value), cutK: k > 0 ? k : null, thick: +$('#tT', b).value || 3, thicks: [], dither: $('#tD', b).value, interval: mat.interval || 0.1, abs, warn: $('#tW', b).value };
    };
    $('#tNew', b).addEventListener('click', () => { const n = { id: 'u-' + uid(), ...read() }; Lib.materials.push(n); Lib.save(); state.materialId = n.id; state.thickness = n.thick; closeDialog(); refreshAutoLayers(); renderAll(); });
    const up = $('#tUpd', b); if (up) up.addEventListener('click', () => { Object.assign(mat, read()); Lib.save(); TEX.key = ''; closeDialog(); refreshAutoLayers(); renderAll(); });
    const del = $('#tDel', b); if (del) del.addEventListener('click', () => { Lib.materials = Lib.materials.filter(x => x !== mat); Lib.save(); state.materialId = MATERIALS[0].id; closeDialog(); refreshAutoLayers(); renderAll(); });
    bindLibButtons(b);
  });
}

/* ---------- Projet : enregistrer / ouvrir / autosave ---------- */
function projectData() {
  const m = machine(), mat = material();
  return {
    format: 'laserstudio', version: 1, name: state.name, machineId: state.machineId, headId: state.headId, materialId: state.materialId, thickness: state.thickness, sheetW: state.sheetW, sheetH: state.sheetH,
    layers: state.layers, items: state.items, grid: state.grid, unit: state.unit,
    customMachine: Lib.machines.includes(baseMachine()) ? baseMachine() : null, customMaterial: Lib.materials.includes(mat) ? mat : null,
  };
}
function loadProjectData(d) {
  if (d.customMachine && !allMachines().some(x => x.id === d.customMachine.id)) { Lib.machines.push(d.customMachine); Lib.save(); }
  if (d.customMaterial && !allMaterials().some(x => x.id === d.customMaterial.id)) { Lib.materials.push(d.customMaterial); Lib.save(); }
  Object.assign(state, { name: d.name || 'Projet', materialId: d.materialId, thickness: d.thickness, sheetW: d.sheetW, sheetH: d.sheetH, layers: d.layers || {}, items: d.items || [], grid: d.grid || null, sel: null });
  for (const k in SIM) delete SIM[k]; for (const k in DES) delete DES[k]; for (const k in IMGS) delete IMGS[k];
  $('#projName').value = state.name;
  ensureImages();
}
function saveProject() { download(safeName(state.name) + '.laserstudio', JSON.stringify(projectData()), 'application/json'); toast('Projet enregistré.'); }
async function openProjectFile(f) {
  try {
    const d = JSON.parse(await f.text());
    if (d.format !== 'laserstudio') throw new Error('format');
    pushHist(); loadProjectData(d); renderAll(); fitView();
  } catch (e) { toast('Ce fichier n\'est pas un projet Laser Studio.', true); }
}
let asT = null;
/* Images stockées une seule fois dans IndexedDB : la sauvegarde auto reste minuscule et instantanée */
const ImgStore = {
  p: null,
  open() { return this.p || (this.p = new Promise((ok, ko) => { const r = indexedDB.open('laserstudio', 1); r.onupgradeneeded = () => r.result.createObjectStore('img'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); })); },
  async tx(mode, fn) { const db = await this.open(); return new Promise(ok => { const t = db.transaction('img', mode); const r = fn(t.objectStore('img')); t.oncomplete = () => ok(r && r.result); t.onerror = () => ok(null); }); },
  put(id, src) { return this.tx('readwrite', s => s.put(src, id)).catch(() => null); },
  get(id) { return this.tx('readonly', s => s.get(id)).catch(() => null); },
  async prune(keep) { try { const keys = await this.tx('readonly', s => s.getAllKeys()); for (const k of keys || []) if (!keep.has(k)) await this.tx('readwrite', s => s.delete(k)); } catch (e) {} },
};
const storedImgs = new Set();
function autosaveData() {
  for (const it of state.items) if (it.src && !storedImgs.has(it.id)) { storedImgs.add(it.id); ImgStore.put(it.id, it.src); }
  const d = projectData();
  return JSON.stringify({ ...d, items: d.items.map(i => i.src ? { ...i, src: undefined, imgRef: true } : i) });
}
function autosave() {
  clearTimeout(asT);
  asT = setTimeout(() => {
    const run = () => { try { localStorage.setItem('ls.autosave', autosaveData()); } catch (e) { /* quota : ignoré */ } };
    window.requestIdleCallback ? requestIdleCallback(run, { timeout: 3000 }) : run();
  }, 1500);
}
window.addEventListener('pagehide', () => { clearTimeout(asT); try { localStorage.setItem('ls.autosave', autosaveData()); } catch (e) {} });
async function restoreImages() {
  const miss = state.items.filter(i => i.kind === 'image' && !i.src);
  for (const it of miss) { const src = await ImgStore.get(it.id); if (src) { it.src = src; storedImgs.add(it.id); } }
  if (miss.length) { state.items = state.items.filter(i => i.kind !== 'image' || i.src); ensureImages(); renderAll(); }
  ImgStore.prune(new Set(state.items.map(i => i.id)));
}

/* ---------- Exports ---------- */
const safeName = s => (s || 'projet').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'projet';
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function imagePNG(it, ly) {
  const img = IMGS[it.id]; if (!img || !img.naturalWidth) return null;
  let cols = Math.round(it.w / ly.interval), rows = Math.round(it.h / ly.interval);
  const k = Math.min(1, 6000 / Math.max(cols, rows)); cols = Math.max(1, Math.round(cols * k)); rows = Math.max(1, Math.round(rows * k));
  const g = grayFromImage(img, cols, rows, it.adj);
  const c = document.createElement('canvas'); c.width = cols; c.height = rows;
  const ctx = c.getContext('2d'); const id = ctx.createImageData(cols, rows);
  for (let i = 0; i < g.length; i++) { const x = i % cols, y = (i / cols) | 0; const src = it.flipX ? y * cols + (cols - 1 - x) : i; const v = g[src] * 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  ctx.putImageData(id, 0, 0);
  return c.toDataURL('image/png').split(',')[1];
}
function renderOffscreen(rect, maxPx, mode = 'sim') {
  const s = maxPx / Math.max(rect.w, rect.h);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(rect.w * s)); c.height = Math.max(1, Math.round(rect.h * s));
  const ctx = c.getContext('2d'); ctx.fillStyle = '#17191c'; ctx.fillRect(0, 0, c.width, c.height);
  renderScene(ctx, { s, ox: -rect.x * s, oy: -rect.y * s }, mode, { noGrid: true });
  return c;
}
function contentRect() {
  const its = state.items.filter(i => i.visible !== false); if (!its.length) return sheetRect();
  const bs = its.map(rotatedBBox); const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
  return { x: x - 3, y: y - 3, w: Math.max(...bs.map(b => b.x + b.w)) - x + 6, h: Math.max(...bs.map(b => b.y + b.h)) - y + 6 };
}
function preflight() {
  const its = state.items.filter(i => i.visible !== false);
  if (!its.length) { toast('Rien à exporter : ajoutez du contenu.', true); return false; }
  const m = machine(), mat = material();
  if (mat.forbidden && !confirm(mat.warn + '\n\nExporter quand même ?')) return false;
  const out = its.filter(it => { const b = rotatedBBox(it); return b.x < -0.01 || b.y < -0.01 || b.x + b.w > m.bedW + 0.01 || b.y + b.h > m.bedH + 0.01; });
  if (out.length && !confirm(`${out.length} objet(s) dépasse(nt) la zone de travail. Exporter quand même ?`)) return false;
  return true;
}
function settingsText() {
  const m = machine(), mat = material();
  const lines = [`Projet : ${state.name}`, `Machine : ${m.name} — ${LASER_TYPES[m.type].label}, ${m.watts} W optiques, spot ${m.spot} mm`, `Matériau : ${mat.name}, ${state.thickness} mm`, ''];
  let total = 0;
  for (const ly of Object.values(state.layers).sort((a, b) => a.index - b.index)) {
    const its = state.items.filter(i => i.layer === ly.index && i.visible !== false); if (!its.length) continue;
    const t = estimateTime(ly, its, m); total += t;
    let s = `${ly.name} (${opLabel(ly)}) : ${ly.power} %`;
    if (ly.mode === 'image' && ly.minPower) s += ` (min ${ly.minPower} %)`;
    s += ` · ${fmtSpeed(ly.speed)} · ${ly.passes} passe(s)`;
    if (ly.mode !== 'line') s += ` · intervalle ${ly.interval} mm (${Math.round(25.4 / ly.interval)} DPI)`;
    if (ly.mode === 'image') s += ` · tramage ${ly.dither}`;
    if (ly.crossHatch) s += ' · hachures croisées';
    s += ` · ≈ ${fmtDuration(t)}`;
    lines.push(s);
  }
  lines.push('', `Durée totale estimée : ≈ ${fmtDuration(total)}`, '', 'Généré par Laser Studio — réglages indicatifs : faites un essai sur une chute, mise au point et cadrage avant de lancer.');
  return lines.join('\n');
}
async function exportLbrn() {
  if (!preflight()) return;
  $('#busy').hidden = false; await ensureAllSims();
  const m = machine();
  const imagePNGs = {};
  for (const it of state.items) if (it.kind === 'image' && it.visible !== false) { const p = imagePNG(it, state.layers[it.layer]); if (p) imagePNGs[it.id] = p; }
  let thumbnail = '';
  try { thumbnail = renderOffscreen(contentRect(), 300).toDataURL('image/png').split(',')[1]; } catch (e) {}
  const xml = buildLbrn2({ layers: state.layers, items: state.items, bedW: m.bedW, bedH: m.bedH, thickness: state.thickness }, { imagePNGs, thumbnail, notes: settingsText() });
  download(safeName(state.name) + '.lbrn2', xml, 'application/xml'); $('#busy').hidden = true;
  openDialog(`<h2>Fichier LightBurn exporté</h2>
    <p><code>${esc(safeName(state.name))}.lbrn2</code></p>
    <ol>
      <li>Dans LightBurn : <b>Fichier ▸ Ouvrir</b> et choisissez le fichier (ou glissez-le dans la fenêtre).</li>
      <li>Vérifiez les calques dans la fenêtre <b>Découpes / Calques</b> : puissance, vitesse, passes et intervalle sont déjà renseignés. Les découpes sont placées en dernier.</li>
      <li>Placez la pièce, faites la <b>mise au point</b> puis un <b>Cadrage</b> (Frame) avant de lancer.</li>
    </ol>
    <p class="muted">Les notes du projet LightBurn contiennent la fiche de réglages. Positions : origine en bas à gauche (réglage par défaut de LightBurn).</p>
    <div class="acts"><button class="btn primary" value="ok">OK</button></div>`);
}
function exportSvg() {
  if (!preflight()) return;
  const m = machine(), imagePNGs = {};
  for (const it of state.items) if (it.kind === 'image') { const p = imagePNG(it, state.layers[it.layer]); if (p) imagePNGs[it.id] = p; }
  download(safeName(state.name) + '.svg', buildSVG({ layers: state.layers, items: state.items, bedW: m.bedW, bedH: m.bedH }, imagePNGs), 'image/svg+xml');
}
async function exportPng() {
  if (!state.items.length) { toast('Rien à exporter.', true); return; }
  await ensureAllSims();
  renderOffscreen(contentRect(), 2400).toBlob(b => download(safeName(state.name) + '-apercu.png', b));
}
function exportSheet() { download(safeName(state.name) + '-reglages.txt', settingsText(), 'text/plain'); }

/* ---------- Divers ---------- */
let toastT = null;
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3800); }

/* ---------- Démarrage ---------- */
(function init() {
  try { const u = localStorage.getItem('ls.unit'); if (u) { state.unit = u; $$('#unitSeg button').forEach(x => x.classList.toggle('on', x.dataset.u === u)); } } catch (e) {}
  try { const d = JSON.parse(localStorage.getItem('ls.autosave') || 'null'); if (d && d.format === 'laserstudio') loadProjectData(d); } catch (e) {}
  const pr = Prefs.load();
  applyPerf(pr.perfMode || 'auto');
  if (pr.machineId) state.machineId = pr.machineId;
  if (pr.headId) state.headId = pr.headId;
  if (pr.unit) state.unit = pr.unit;
  if (!state.items.length && !applyFavorite()) { if (pr.materialId) state.materialId = pr.materialId; if (pr.thickness) state.thickness = pr.thickness; if (pr.sheetW) { state.sheetW = pr.sheetW; state.sheetH = pr.sheetH; } }
  $$('#unitSeg button').forEach(x => x.classList.toggle('on', x.dataset.u === state.unit));
  if (!allMachines().some(m => m.id === state.machineId)) state.machineId = MACHINES[0].id;
  if (!allMaterials().some(m => m.id === state.materialId)) state.materialId = MATERIALS[0].id;
  const s = machine(); state.sheetW = Math.min(state.sheetW, s.bedW); state.sheetH = Math.min(state.sheetH, s.bedH);
  $('#projName').value = state.name;
  updPerfLabel();
  renderAll();
  requestAnimationFrame(() => fitView());
  restoreImages();
  new ResizeObserver(() => requestDraw()).observe(cv);
})();
