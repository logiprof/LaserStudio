/* =========================================================================
   Laser Studio — moteur : physique simplifiée, suggestions, tramage,
   géométrie, textures, export LightBurn (.lbrn2)
   ========================================================================= */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, d = 0) => { const k = 10 ** d; return Math.round(v * k) / k; };

/* ---------- Calibrations utilisateur (stockées localement) ---------- */
const Calib = {
  key: 'ls.calib.v1',
  all() { try { return JSON.parse(localStorage.getItem(this.key) || '{}'); } catch (e) { return {}; } },
  get(machineId, matId) { return this.all()[machineId + '|' + matId] || null; },
  set(machineId, matId, data) {
    const a = this.all(); a[machineId + '|' + matId] = Object.assign(a[machineId + '|' + matId] || {}, data, { date: new Date().toISOString() });
    try { localStorage.setItem(this.key, JSON.stringify(a)); } catch (e) {}
  },
  clear(machineId, matId) { const a = this.all(); delete a[machineId + '|' + matId]; try { localStorage.setItem(this.key, JSON.stringify(a)); } catch (e) {} },
};

/* Paramètres effectifs matériau × machine (avec calibration éventuelle) */
function matParams(mat, mach) {
  const c = Calib.get(mach.id, mat.id) || {};
  const abs = mat.abs[mach.type] ?? 0;
  return {
    abs,
    E0: c.E0 || mat.E0,
    cutK: c.cutK || mat.cutK,
    calibE: !!c.E0, calibCut: !!c.cutK,
    cutEff: LASER_TYPES[mach.type].cutEff,
  };
}

/* ---------- Modèle de brûlure ---------- */
// Énergie surfacique d'un balayage raster (J/mm²)
function rasterEnergy(mach, mp, powerPct, speed, interval, passes = 1) {
  return mach.watts * mp.abs * (powerPct / 100) * passes / (Math.max(speed, 0.01) * Math.max(interval, 0.005));
}
// Énergie d'un trait (gravure de ligne) ramenée à la surface du spot
function lineEnergy(mach, mp, powerPct, speed, passes = 1) {
  return mach.watts * mp.abs * (powerPct / 100) * passes / (Math.max(speed, 0.01) * mach.spot);
}
const darkness = (E, E0) => 1 - Math.exp(-E / E0);
// Énergie de découpe : J/mm disponible vs nécessaire
function cutNeeded(mp, thick) { return mp.cutK ? mp.cutK * Math.pow(Math.max(thick, 0.1), 1.3) : Infinity; }
function cutAvail(mach, mp, powerPct, speed, passes) { return mach.watts * (powerPct / 100) * mp.abs * mp.cutEff * passes / Math.max(speed, 0.01); }

/* Évaluation d'un calque → verdict lisible */
function evaluateLayer(layer, mach, mat, thick) {
  const mp = matParams(mat, mach);
  const out = { level: 'ok', msgs: [] };
  const add = (level, msg) => { out.msgs.push({ level, msg }); if (level === 'bad' || (level === 'warn' && out.level === 'ok')) out.level = level; };
  if (mat.forbidden) { add('bad', mat.warn); return out; }
  if (mp.abs <= 0.01) { add('bad', `Ce laser (${LASER_TYPES[mach.type].label}) ne marque pas ce matériau.`); return out; }
  const minP = LASER_TYPES[mach.type].minPower;
  if (layer.power < minP) add('warn', `Puissance sous le seuil d'allumage (~${minP} %).`);
  if (layer.speed > mach.maxSpeed) add('warn', `Vitesse au-delà du maximum machine (${fmtSpeedRaw(mach.maxSpeed)}).`);
  if (mach.type === 'co2' && layer.power > 85) add('warn', 'CO2 : au-delà de ~85 %, la durée de vie du tube chute.');
  if (layer.mode === 'line') {
    const need = cutNeeded(mp, thick), have = cutAvail(mach, mp, layer.power, layer.speed, layer.passes);
    const r = have / need;
    out.cutRatio = r;
    if (!mp.cutK) {
      const D = darkness(lineEnergy(mach, mp, layer.power, layer.speed, layer.passes), mp.E0);
      out.darkness = D;
      add('info', 'Matériau non découpable : le trait sera gravé (contour).');
    } else if (r >= 1.15) add('good', `Découpe traversante prévue (marge ×${round(r, 1)}).`);
    else if (r >= 1) add('warn', `Découpe juste (marge ×${round(r, 2)}) : risque de zones non traversées.`);
    else if (r >= 0.45) add('warn', `Ne traversera pas (≈ ${Math.round(r * 100)} % de l'épaisseur) : ajoutez des passes ou ralentissez.`);
    else { const D = darkness(lineEnergy(mach, mp, layer.power, layer.speed, layer.passes), mp.E0); out.darkness = D; add('info', `Trait de gravure (contour), contraste ≈ ${Math.round(D * 100)} %.`); }
    if (r > 3 && mp.cutK) add('warn', 'Énergie très excessive : bords carbonisés, risque de flamme.');
  } else {
    const E = rasterEnergy(mach, mp, layer.power, layer.speed, layer.interval, layer.passes);
    const D = darkness(E, mp.E0); out.darkness = D; out.E = E;
    const ratio = E / mp.E0;
    if (ratio < 0.5) add('warn', `Gravure très claire (contraste ≈ ${Math.round(D * 100)} %).`);
    else if (ratio > 4 && mat.organic) add('bad', 'Énergie trop forte : carbonisation, détails bouchés, risque de flamme.');
    else if (ratio > 3) add('warn', 'Énergie élevée : gravure profonde, détails fins empâtés.');
    else add('good', `Contraste prévu ≈ ${Math.round(D * 100)} %.`);
    if (layer.interval > mach.spot * 1.25) add('warn', `Intervalle (${layer.interval} mm) > spot (${mach.spot} mm) : lignes de balayage visibles.`);
    if (layer.mode === 'image' && layer.interval < mach.spot * 0.6) add('warn', 'Intervalle bien plus fin que le spot : image empâtée/sombre.');
  }
  if (mat.warn) add(mat.forbidden ? 'bad' : 'info', mat.warn);
  return out;
}

/* ---------- Suggestions de réglages ---------- */
function roundSpeed(v) { return v >= 100 ? Math.round(v / 5) * 5 : v >= 20 ? Math.round(v) : round(v, 1); }

function suggestFor(mode, mach, mat, thick) {
  const mp = matParams(mat, mach);
  const lt = LASER_TYPES[mach.type];
  const res = [];
  if (mat.forbidden || mp.abs <= 0.01) return res;
  const minP = lt.minPower;
  const isGalvo = mach.type === 'fiber' || mach.maxSpeed > 2000;
  const vmax = mach.maxSpeed;

  if (mode === 'image' || mode === 'fill') {
    const presets = mode === 'image'
      ? [
          { key: 'quality', label: 'Qualité', desc: 'Plus lent, meilleurs dégradés.', pf: { diode: 0.4, co2: 0.25, fiber: 0.4, ir: 0.6 }, Ek: 1.3, iv: 0.85, vf: 0.45 },
          { key: 'balanced', label: 'Équilibré', desc: 'Bon compromis temps / rendu.', pf: { diode: 0.6, co2: 0.35, fiber: 0.6, ir: 0.8 }, Ek: 1.35, iv: 1.0, vf: 0.75 },
          { key: 'fast', label: 'Rapide', desc: 'Pour un essai ou un aperçu.', pf: { diode: 0.9, co2: 0.55, fiber: 0.9, ir: 1 }, Ek: 1.25, iv: 1.25, vf: 1 },
        ]
      : [
          { key: 'quality', label: 'Gravure foncée', desc: 'Contraste fort, lignes invisibles.', pf: { diode: 0.5, co2: 0.3, fiber: 0.5, ir: 0.7 }, Ek: 2.2, iv: 0.85, vf: 0.6 },
          { key: 'balanced', label: 'Équilibré', desc: 'Net et bien contrasté.', pf: { diode: 0.7, co2: 0.4, fiber: 0.7, ir: 0.9 }, Ek: 1.8, iv: 1.0, vf: 0.85 },
          { key: 'deep', label: 'Profonde', desc: 'Relief marqué (bois, caoutchouc).', pf: { diode: 0.95, co2: 0.65, fiber: 0.9, ir: 1 }, Ek: 4.0, iv: 1.0, vf: 0.6, passes: mach.type === 'diode' ? 2 : 1 },
        ];
    for (const p of presets) {
      let interval = clamp(round((isGalvo ? Math.max(mach.spot, 0.03) : mach.spot) * 1.0 * p.iv, 2), isGalvo ? 0.02 : 0.05, 0.2);
      if (!isGalvo && mode === 'fill') interval = clamp(round(Math.max(interval, mat.interval * 0.8 * p.iv), 2), 0.05, 0.2);
      const passes = p.passes || 1;
      const E = mp.E0 * p.Ek;
      let pw = (p.pf[mach.type] ?? 0.6) * 100;
      let v = mach.watts * mp.abs * (pw / 100) * passes / (E * interval);
      const vcap = vmax * p.vf;
      if (v > vcap) { v = vcap; pw = E * interval * v / (mach.watts * mp.abs * passes) * 100; }
      if (pw < minP) { pw = minP; }
      if (pw > 100) { pw = 100; v = mach.watts * mp.abs * passes / (E * interval); }
      v = roundSpeed(v);
      pw = Math.round(pw);
      const s = { power: pw, minPower: 0, speed: v, passes, interval };
      if (mode === 'image') {
        s.dither = mat.dither;
        if (s.dither === 'grayscale' || mach.type === 'co2') s.minPower = mach.type === 'co2' ? Math.max(minP, Math.round(pw * 0.25)) : 0;
      }
      res.push({ key: p.key, label: p.label, desc: p.desc, s });
    }
  } else if (mode === 'line') {
    if (mp.cutK) {
      const need = cutNeeded(mp, thick);
      const pfSafe = { diode: 1, co2: 0.7, fiber: 1, ir: 1 }[mach.type];
      const vMinCut = mach.type === 'co2' ? 4 : 1.5;
      const vMaxCut = Math.min(vmax * 0.3, mach.type === 'co2' ? 120 : 40);
      const mk = (label, desc, pf, margin, passBias) => {
        let passes = 1 + passBias, pw = pf * 100, v;
        const pEff = () => mach.watts * (pw / 100) * mp.abs * mp.cutEff;
        v = pEff() * passes / (need * margin);
        while (v < vMinCut && passes < 20) { passes++; v = pEff() * passes / (need * margin); }
        if (v > vMaxCut) { v = vMaxCut; pw = clamp(need * margin * v / (mach.watts * mp.abs * mp.cutEff * passes) * 100, minP, 100); }
        return { label, desc, s: { power: Math.round(pw), minPower: Math.round(pw), speed: roundSpeed(v), passes, interval: 0.1 } };
      };
      const a = mk('Découpe sûre', 'Marge confortable pour traverser.', pfSafe, 1.35, 0);
      a.key = 'cut';
      const b = mk('Multi-passes', 'Moins de brûlure sur les bords.', pfSafe, 1.25, Math.max(1, a.s.passes));
      b.key = 'multi';
      res.push(a, b);
      if (a.s.passes > 8) a.desc += ' Épaisseur au-delà des capacités raisonnables de cette machine.';
    }
    // Gravure de contour (score)
    const target = mp.E0 * 1.6;
    let pw = ({ diode: 0.5, co2: 0.2, fiber: 0.5, ir: 0.8 }[mach.type]) * 100;
    let v = mach.watts * mp.abs * (pw / 100) / (target * mach.spot);
    const vcap = Math.min(vmax * 0.5, isGalvo ? 2000 : 150);
    if (v > vcap) { v = vcap; pw = clamp(target * mach.spot * v / (mach.watts * mp.abs) * 100, minP, 100); }
    res.push({ key: 'score', label: 'Contour gravé', desc: 'Trait fin sans traverser.', s: { power: Math.round(pw), minPower: Math.round(pw), speed: roundSpeed(v), passes: 1, interval: 0.1 } });
  }
  return res;
}

/* ---------- Estimation du temps ---------- */
function estimateTime(layer, items, mach) {
  let t = 0;
  const acc = LASER_TYPES[mach.type].accel;
  const v = Math.max(layer.speed, 0.1);
  for (const it of items) {
    if (layer.mode === 'line') {
      const len = polysLength(worldPolys(it));
      t += (len / v + 0.05 * worldPolys(it).length) * layer.passes;
    } else {
      const bb = rotatedBBox(it);
      const rows = (bb.h / layer.interval) * (layer.crossHatch ? 2 : 1);
      const over = acc > 1e5 ? 0 : (v * v) / (2 * acc);
      const width = layer.mode === 'fill' ? bb.w * 0.85 : bb.w;
      t += rows * ((width + 2 * over) / v + (acc > 1e5 ? 0.0002 : 0.002)) * layer.passes;
    }
  }
  return t;
}
function fmtDuration(s) {
  if (!isFinite(s)) return '—';
  if (s < 60) return Math.max(1, Math.round(s)) + ' s';
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

/* ---------- Géométrie ---------- */
function polysLength(polys) {
  let L = 0;
  for (const p of polys) {
    for (let i = 1; i < p.pts.length; i++) L += Math.hypot(p.pts[i][0] - p.pts[i - 1][0], p.pts[i][1] - p.pts[i - 1][1]);
    if (p.closed && p.pts.length > 2) L += Math.hypot(p.pts[0][0] - p.pts.at(-1)[0], p.pts[0][1] - p.pts.at(-1)[1]);
  }
  return L;
}
function toWorld(it, u, v) {
  const r = (it.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [it.x + u * c - v * s, it.y + u * s + v * c];
}
function toLocal(it, x, y) {
  const r = -(it.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const dx = x - it.x, dy = y - it.y;
  return [dx * c - dy * s, dx * s + dy * c];
}
function rotatedBBox(it) {
  const pts = [[-it.w / 2, -it.h / 2], [it.w / 2, -it.h / 2], [it.w / 2, it.h / 2], [-it.w / 2, it.h / 2]].map(([u, v]) => toWorld(it, u, v));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
/* Polylignes locales (mm, centrées, y vers le bas) */
function localPolys(it) {
  let polys;
  if (it.kind === 'shape') polys = shapePolys(it);
  else if (!it.norm) return [];
  else polys = it.norm.map(p => ({ closed: p.closed, pts: p.pts.map(([u, v]) => [u * it.w - it.w / 2, v * it.h - it.h / 2]) }));
  if (it.flipX) for (const p of polys) for (const q of p.pts) q[0] = -q[0];
  return polys;
}
const _wp = new Map();
function worldPolys(it) {
  const key = `${it.kind}|${it.x}|${it.y}|${it.w}|${it.h}|${it.rot}|${it.flipX}|${it.ver}|${it.radius}|${it.shape}`;
  const c = _wp.get(it.id);
  if (c && c.key === key && c.norm === it.norm) return c.polys;
  const polys = worldPolysRaw(it);
  if (_wp.size > 500) _wp.clear();
  _wp.set(it.id, { key, norm: it.norm, polys });
  return polys;
}
function worldPolysRaw(it) {
  if (it.kind === 'image') { const c = [[-it.w / 2, -it.h / 2], [it.w / 2, -it.h / 2], [it.w / 2, it.h / 2], [-it.w / 2, it.h / 2]]; return [{ closed: true, pts: c.map(([u, v]) => toWorld(it, u, v)) }]; }
  return localPolys(it).map(p => ({ closed: p.closed, pts: p.pts.map(([u, v]) => toWorld(it, u, v)) }));
}
function shapePolys(it) {
  const w = it.w, h = it.h, out = [];
  if (it.shape === 'rect') {
    const r = clamp(it.radius || 0, 0, Math.min(w, h) / 2);
    if (r < 0.01) out.push({ closed: true, pts: [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] });
    else {
      const pts = [], n = 10;
      const corner = (cx, cy, a0) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
      corner(w / 2 - r, -h / 2 + r, -Math.PI / 2); corner(w / 2 - r, h / 2 - r, 0); corner(-w / 2 + r, h / 2 - r, Math.PI / 2); corner(-w / 2 + r, -h / 2 + r, Math.PI);
      out.push({ closed: true, pts });
    }
  } else if (it.shape === 'ellipse') {
    const n = Math.ceil(clamp((w + h) * 1.5, 48, 360)), pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push([Math.cos(a) * w / 2, Math.sin(a) * h / 2]); }
    out.push({ closed: true, pts });
  } else if (it.shape === 'star') {
    const pts = [], k = 5;
    for (let i = 0; i < k * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / k, rr = i % 2 ? 0.42 : 1; pts.push([Math.cos(a) * rr * w / 2, (Math.sin(a) * rr + 0.1) * h / 2 / 1.0]); }
    out.push({ closed: true, pts });
  } else if (it.shape === 'heart') {
    const pts = [], n = 120;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const x = 16 * Math.sin(t) ** 3, y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      pts.push([x / 32 * w, (y + 2.5) / 30 * h]);
    }
    out.push({ closed: true, pts });
  }
  return out;
}
/* Normalisation de polylignes absolues → [0..1] + taille */
function polysBox(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
function normalizePolys(polys, box) {
  const { x0, y0, x1, y1 } = box || polysBox(polys);
  const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);
  return { w, h, norm: polys.filter(p => p.pts.length > 1).map(p => ({ closed: p.closed, pts: p.pts.map(([x, y]) => [(x - x0) / w, (y - y0) / h]) })) };
}

/* ---------- Dégrouper : séparer un dessin en pièces indépendantes ----------
   Une pièce = un contour fermé extérieur + tout ce qu'il contient (trous, cœurs, textes…).
   Un contour situé dans un trou d'une pièce (profondeur paire) redevient une pièce à part. */
function polyArea(pts) { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(a) / 2; }
function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function splitPieces(polys) {
  const P = polys.map((p, i) => {
    const b = polysBox([p]);
    return { p, i, b, closed: p.closed && p.pts.length > 2, area: p.closed && p.pts.length > 2 ? polyArea(p.pts) : 0, parent: -1, depth: 0 };
  });
  const closed = P.filter(q => q.closed).sort((a, b) => b.area - a.area);
  // point de test : milieu du premier segment (évite les sommets partagés)
  const probe = (q) => { const a = q.p.pts[0], b = q.p.pts[1] || a; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  const contains = (A, B) => A !== B && A.closed && A.area > B.area &&
    B.b.x0 >= A.b.x0 - 1e-6 && B.b.x1 <= A.b.x1 + 1e-6 && B.b.y0 >= A.b.y0 - 1e-6 && B.b.y1 <= A.b.y1 + 1e-6 &&
    pointInPoly(...probe(B), A.p.pts);
  // parent = plus petit contour fermé qui contient (closed triés du plus grand au plus petit)
  for (const q of P) for (const c of closed) if (contains(c, q)) q.parent = c.i;
  const byI = new Map(P.map(q => [q.i, q]));
  const depthOf = (q) => { let d = 0, k = q; while (k.parent >= 0) { d++; k = byI.get(k.parent); } return d; };
  for (const q of P) q.depth = depthOf(q);
  // racine de pièce : contour fermé de profondeur paire ; trait ouvert sans parent = pièce à part
  const rootOf = (q) => {
    if (q.closed && q.depth % 2 === 0) return q.i;
    let k = q; while (k.parent >= 0) { k = byI.get(k.parent); if (k.depth % 2 === 0) return k.i; }
    return q.i;
  };
  const groups = new Map();
  for (const q of P) { const r = rootOf(q); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(q.p); }
  // ordre de lecture : de haut en bas, puis de gauche à droite
  return [...groups.values()].map(g => ({ polys: g, box: polysBox(g) }))
    .sort((a, b) => (Math.abs(a.box.y0 - b.box.y0) > 2 ? a.box.y0 - b.box.y0 : a.box.x0 - b.box.x0));
}

/* ---------- Analyse d'un attribut d (SVG path) → polylignes ---------- */
function parsePathD(d, out = []) {
  const n = d.length; let i = 0, cmd = null;
  let x = 0, y = 0, sx = 0, sy = 0, pcx = null, pcy = null, pqx = null, pqy = null;
  let cur = null;
  const numRe = /[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/y;
  const skip = () => { while (i < n && (d[i] === ' ' || d[i] === ',' || d[i] === '\n' || d[i] === '\t' || d[i] === '\r')) i++; };
  const num = () => { skip(); numRe.lastIndex = i; const m = numRe.exec(d); if (!m) return null; i = numRe.lastIndex; return parseFloat(m[0]); };
  const flag = () => { skip(); const c = d[i]; if (c === '0' || c === '1') { i++; return c === '1'; } return null; };
  const start = (px, py) => { cur = { closed: false, pts: [[px, py]] }; out.push(cur); };
  const line = (px, py) => { if (!cur) start(x, y); cur.pts.push([px, py]); };
  const cubic = (x1, y1, x2, y2, x3, y3) => {
    const L = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
    const segs = clamp(Math.ceil(L / 0.35), 6, 100);
    for (let k = 1; k <= segs; k++) { const t = k / segs, mt = 1 - t; line(mt * mt * mt * x + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3, mt * mt * mt * y + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3); }
  };
  const quad = (x1, y1, x2, y2) => {
    const L = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1);
    const segs = clamp(Math.ceil(L / 0.35), 4, 80);
    for (let k = 1; k <= segs; k++) { const t = k / segs, mt = 1 - t; line(mt * mt * x + 2 * mt * t * x1 + t * t * x2, mt * mt * y + 2 * mt * t * y1 + t * t * y2); }
  };
  const arc = (rx, ry, phi, fa, fs, x2, y2) => {
    if (rx === 0 || ry === 0) { line(x2, y2); return; }
    rx = Math.abs(rx); ry = Math.abs(ry);
    const p = phi * Math.PI / 180, cp = Math.cos(p), sp = Math.sin(p);
    const dx = (x - x2) / 2, dy = (y - y2) / 2;
    const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    let lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num_ = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    let co = Math.sqrt(Math.max(0, num_ / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
    if (fa === fs) co = -co;
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const cx = cp * cxp - sp * cyp + (x + x2) / 2, cy = sp * cxp + cp * cyp + (y + y2) / 2;
    const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
    const segs = clamp(Math.ceil(Math.abs(dt) * Math.max(rx, ry) / 0.35), 6, 120);
    for (let k = 1; k <= segs; k++) { const t = t1 + dt * k / segs; line(cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp); }
  };
  while (i < n) {
    skip(); if (i >= n) break;
    const c = d[i];
    if (/[A-Za-z]/.test(c)) { cmd = c; i++; }
    else if (cmd === null) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const before = i;
    if (C === 'Z') { if (cur) { cur.closed = true; } x = sx; y = sy; cur = null; pcx = pcy = pqx = pqy = null; continue; }
    if (C === 'M') { const a = num(), b = num(); if (a === null || b === null) { i = before + 1; continue; } x = rel ? x + a : a; y = rel ? y + b : b; sx = x; sy = y; start(x, y); cmd = rel ? 'l' : 'L'; pcx = pcy = pqx = pqy = null; continue; }
    if (C === 'L') { const a = num(), b = num(); if (a === null || b === null) { if (i === before) i++; continue; } const nx = rel ? x + a : a, ny = rel ? y + b : b; line(nx, ny); x = nx; y = ny; pcx = pcy = pqx = pqy = null; continue; }
    if (C === 'H') { const a = num(); if (a === null) { if (i === before) i++; continue; } const nx = rel ? x + a : a; line(nx, y); x = nx; pcx = pcy = pqx = pqy = null; continue; }
    if (C === 'V') { const a = num(); if (a === null) { if (i === before) i++; continue; } const ny = rel ? y + a : a; line(x, ny); y = ny; pcx = pcy = pqx = pqy = null; continue; }
    if (C === 'C' || C === 'S') {
      let x1, y1;
      if (C === 'C') { const a = num(), b = num(); if (a === null || b === null) { if (i === before) i++; continue; } x1 = rel ? x + a : a; y1 = rel ? y + b : b; }
      else { x1 = pcx !== null ? 2 * x - pcx : x; y1 = pcy !== null ? 2 * y - pcy : y; }
      const a2 = num(), b2 = num(), a3 = num(), b3 = num();
      if (a3 === null || b3 === null) { if (i === before) i++; continue; }
      const x2 = rel ? x + a2 : a2, y2 = rel ? y + b2 : b2, x3 = rel ? x + a3 : a3, y3 = rel ? y + b3 : b3;
      cubic(x1, y1, x2, y2, x3, y3); pcx = x2; pcy = y2; pqx = pqy = null; x = x3; y = y3; continue;
    }
    if (C === 'Q' || C === 'T') {
      let x1, y1;
      if (C === 'Q') { const a = num(), b = num(); if (a === null || b === null) { if (i === before) i++; continue; } x1 = rel ? x + a : a; y1 = rel ? y + b : b; }
      else { x1 = pqx !== null ? 2 * x - pqx : x; y1 = pqy !== null ? 2 * y - pqy : y; }
      const a2 = num(), b2 = num(); if (a2 === null || b2 === null) { if (i === before) i++; continue; }
      const x2 = rel ? x + a2 : a2, y2 = rel ? y + b2 : b2;
      quad(x1, y1, x2, y2); pqx = x1; pqy = y1; pcx = pcy = null; x = x2; y = y2; continue;
    }
    if (C === 'A') {
      const rx = num(), ry = num(), ph = num(), fa = flag(), fs = flag(), a = num(), b = num();
      if (b === null || fa === null || fs === null) { if (i === before) i++; continue; }
      const nx = rel ? x + a : a, ny = rel ? y + b : b; arc(rx, ry, ph, fa, fs, nx, ny); x = nx; y = ny; pcx = pcy = pqx = pqy = null; continue;
    }
    i++;
  }
  return out;
}

/* ---------- Import SVG → polylignes en mm ---------- */
function svgToPolys(svgText) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg') throw new Error('Fichier SVG invalide.');
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;opacity:0;pointer-events:none;width:2000px;height:2000px;';
  const svg = document.importNode(root, true);
  const vb = svg.getAttribute('viewBox');
  if (!svg.getAttribute('width') && vb) { const p = vb.split(/[\s,]+/).map(Number); svg.setAttribute('width', p[2]); svg.setAttribute('height', p[3]); }
  host.appendChild(svg); document.body.appendChild(host);
  const polys = []; let hasFill = false, skipped = 0;
  const px2mm = 25.4 / 96;
  try {
    const els = svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,text,use,image');
    for (const el of els) {
      if (el.closest('defs,clipPath,mask,symbol,marker,pattern')) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === 'text' || tag === 'use' || tag === 'image') { skipped++; continue; }
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const filled = !!(cs.fill && cs.fill !== 'none' && cs.fillOpacity !== '0' && tag !== 'line' && tag !== 'polyline');
      if (filled) hasFill = true;
      let d = '';
      const g = (a) => parseFloat(el.getAttribute(a) || 0);
      if (tag === 'path') d = el.getAttribute('d') || '';
      else if (tag === 'rect') {
        const X = g('x'), Y = g('y'), W = g('width'), H = g('height');
        let rx = el.hasAttribute('rx') ? g('rx') : (el.hasAttribute('ry') ? g('ry') : 0), ry = el.hasAttribute('ry') ? g('ry') : rx;
        rx = Math.min(rx, W / 2); ry = Math.min(ry, H / 2);
        d = rx > 0 ? `M${X + rx} ${Y}H${X + W - rx}A${rx} ${ry} 0 0 1 ${X + W} ${Y + ry}V${Y + H - ry}A${rx} ${ry} 0 0 1 ${X + W - rx} ${Y + H}H${X + rx}A${rx} ${ry} 0 0 1 ${X} ${Y + H - ry}V${Y + ry}A${rx} ${ry} 0 0 1 ${X + rx} ${Y}Z`
          : `M${X} ${Y}H${X + W}V${Y + H}H${X}Z`;
      } else if (tag === 'circle' || tag === 'ellipse') {
        const cx = g('cx'), cy = g('cy'), rx = tag === 'circle' ? g('r') : g('rx'), ry = tag === 'circle' ? g('r') : g('ry');
        d = `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
      } else if (tag === 'line') d = `M${g('x1')} ${g('y1')}L${g('x2')} ${g('y2')}`;
      else if (tag === 'polyline' || tag === 'polygon') { d = 'M' + (el.getAttribute('points') || '').trim(); if (tag === 'polygon') d += 'Z'; }
      const sub = parsePathD(d, []);
      const m = el.getCTM ? el.getCTM() : null;
      for (const p of sub) {
        if (m) p.pts = p.pts.map(([x, y]) => [(m.a * x + m.c * y + m.e) * px2mm, (m.b * x + m.d * y + m.f) * px2mm]);
        else p.pts = p.pts.map(([x, y]) => [x * px2mm, y * px2mm]);
        // ferme automatiquement si premier ≈ dernier
        if (!p.closed && p.pts.length > 2) { const a = p.pts[0], b = p.pts.at(-1); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) { p.pts.pop(); p.closed = true; } }
        if (p.closed && p.pts.length > 2) { const a = p.pts[0], b = p.pts.at(-1); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) p.pts.pop(); }
        p.fill = filled;
        if (p.pts.length > 1) polys.push(p);
      }
    }
  } finally { host.remove(); }
  return { polys, hasFill, skipped };
}

/* ---------- Texte → polylignes (opentype.js) ---------- */
function textToPolys(font, text, opts = {}) {
  const size = 100, lh = (opts.lineHeight || 1.15) * size, spacing = (opts.spacing || 0) * size / 100;
  const lines = String(text || ' ').split('\n');
  const all = [];
  const scale = size / font.unitsPerEm;
  const lineWidths = lines.map(l => { let w = 0; const gl = font.stringToGlyphs(l); gl.forEach((g, i) => { w += g.advanceWidth * scale + spacing; if (i < gl.length - 1) w += font.getKerningValue(g, gl[i + 1]) * scale; }); return w; });
  const maxW = Math.max(...lineWidths, 1);
  lines.forEach((l, li) => {
    const glyphs = font.stringToGlyphs(l);
    let x = opts.align === 'left' ? 0 : opts.align === 'right' ? maxW - lineWidths[li] : (maxW - lineWidths[li]) / 2;
    const y = li * lh;
    glyphs.forEach((g, gi) => {
      const path = g.getPath(x, y, size);
      let cur = null, cx = 0, cy = 0, sx = 0, sy = 0;
      for (const c of path.commands) {
        if (c.type === 'M') { cur = { closed: false, pts: [[c.x, c.y]] }; all.push(cur); cx = sx = c.x; cy = sy = c.y; }
        else if (c.type === 'L') { cur.pts.push([c.x, c.y]); cx = c.x; cy = c.y; }
        else if (c.type === 'Q') { const L = Math.hypot(c.x1 - cx, c.y1 - cy) + Math.hypot(c.x - c.x1, c.y - c.y1), s = clamp(Math.ceil(L / 2.5), 3, 24); for (let k = 1; k <= s; k++) { const t = k / s, m = 1 - t; cur.pts.push([m * m * cx + 2 * m * t * c.x1 + t * t * c.x, m * m * cy + 2 * m * t * c.y1 + t * t * c.y]); } cx = c.x; cy = c.y; }
        else if (c.type === 'C') { const L = Math.hypot(c.x1 - cx, c.y1 - cy) + Math.hypot(c.x2 - c.x1, c.y2 - c.y1) + Math.hypot(c.x - c.x2, c.y - c.y2), s = clamp(Math.ceil(L / 2.5), 3, 32); for (let k = 1; k <= s; k++) { const t = k / s, m = 1 - t; cur.pts.push([m * m * m * cx + 3 * m * m * t * c.x1 + 3 * m * t * t * c.x2 + t * t * t * c.x, m * m * m * cy + 3 * m * m * t * c.y1 + 3 * m * t * t * c.y2 + t * t * t * c.y]); } cx = c.x; cy = c.y; }
        else if (c.type === 'Z') { if (cur) { cur.closed = true; const a = cur.pts[0], b = cur.pts.at(-1); if (cur.pts.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) cur.pts.pop(); } cx = sx; cy = sy; }
      }
      x += g.advanceWidth * scale + spacing;
      if (gi < glyphs.length - 1) x += font.getKerningValue(g, glyphs[gi + 1]) * scale;
    });
  });
  return all.filter(p => p.pts.length > 2);
}

/* ---------- Traitement d'image ---------- */
/* Luminance + réglages (luminosité, contraste, gamma, négatif) à partir de pixels RGBA */
function grayFromRGBA(data, n, adj) {
  const g = new Float32Array(n);
  const b = (adj.brightness || 0) / 100, ct = (adj.contrast || 0) * 2.55;
  const cf = (259 * (ct + 255)) / (255 * (259 - ct));
  const gam = 1 / Math.max(0.1, adj.gamma || 1), inv = !!adj.invert, gamOn = Math.abs(gam - 1) > 1e-3;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    let v = (0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]) / 255;
    v = cf * (v - 0.5) + 0.5 + b;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    if (gamOn) v = Math.pow(v, gam);
    g[i] = inv ? 1 - v : v;
  }
  return g;
}
function grayFromImage(img, cols, rows, adj) {
  const c = document.createElement('canvas'); c.width = cols; c.height = rows;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cols, rows);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cols, rows);
  return grayFromRGBA(ctx.getImageData(0, 0, cols, rows).data, cols * rows, adj);
}
const KERNELS = {
  dither: { d: 16, k: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] },
  jarvis: { d: 48, k: [[1, 0, 7], [2, 0, 5], [-2, 1, 3], [-1, 1, 5], [0, 1, 7], [1, 1, 5], [2, 1, 3], [-2, 2, 1], [-1, 2, 3], [0, 2, 5], [1, 2, 3], [2, 2, 1]] },
  stucki: { d: 42, k: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2], [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]] },
  atkinson: { d: 8, k: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]] },
};
const BAYER8 = (() => { const m = [[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22], [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]]; return m.map(r => r.map(v => (v + 0.5) / 64)); })();
/* Renvoie Float32Array « puissance relative » 0..1 par point */
function ditherGray(g, cols, rows, mode) {
  const out = new Float32Array(g.length);
  if (mode === 'grayscale') { for (let i = 0; i < g.length; i++) out[i] = 1 - g[i]; return out; }
  if (mode === 'threshold') { for (let i = 0; i < g.length; i++) out[i] = g[i] < 0.5 ? 1 : 0; return out; }
  if (mode === 'ordered') { for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const i = y * cols + x; out[i] = g[i] < BAYER8[y & 7][x & 7] ? 1 : 0; } return out; }
  const K = KERNELS[mode] || KERNELS.jarvis, nk = K.k.length;
  const KX = new Int32Array(nk), KY = new Int32Array(nk), KF = new Float32Array(nk), KO = new Int32Array(nk);
  for (let q = 0; q < nk; q++) { KX[q] = K.k[q][0]; KY[q] = K.k[q][1]; KF[q] = K.k[q][2] / K.d; KO[q] = K.k[q][1] * cols + K.k[q][0]; }
  const w = Float32Array.from(g);
  for (let y = 0; y < rows; y++) {
    const edgeY = y >= rows - 2;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x, old = w[i], nv = old < 0.5 ? 0 : 1, err = old - nv;
      out[i] = 1 - nv;
      if (err === 0) continue;
      if (x >= 2 && x < cols - 2 && !edgeY) { for (let q = 0; q < nk; q++) w[i + KO[q]] += err * KF[q]; }
      else for (let q = 0; q < nk; q++) { const xx = x + KX[q], yy = y + KY[q]; if (xx >= 0 && xx < cols && yy < rows) w[i + KO[q]] += err * KF[q]; }
    }
  }
  return out;
}

/* ---------- Simulation de brûlure → pixels ---------- */
const hex2rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/* pw: Float32Array de puissance relative (0..1) par point (grille cols×rows d'intervalle)
   Renvoie des pixels RGBA (couleur de brûlure + alpha = noircissement) */
function burnPixels(pw, cols, rows, opt) {
  // opt: {E1 (énergie pour pw=1), Emin, E0, burn, organic, spot, interval}
  const n = pw.length, A = new Float32Array(n), C = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = pw[i]; if (p <= 0.004) continue;
    const E = opt.Emin + (opt.E1 - opt.Emin) * p, a = 1 - Math.exp(-E / opt.E0);
    A[i] = a;
    if (opt.organic) { const c = (E / opt.E0 - 2.8) / 4; C[i] = a * (c < 0 ? 0 : c > 1 ? 1 : c); }
  }
  // flou gaussien séparable (taille du spot) à la résolution de l'intervalle
  const sigma = (opt.spot / 2.355) / opt.interval;
  if (sigma > 0.3) {
    const r = Math.min(8, Math.ceil(sigma * 2.5)), ker = new Float32Array(2 * r + 1); let sum = 0;
    for (let k = -r; k <= r; k++) { ker[k + r] = Math.exp(-(k * k) / (2 * sigma * sigma)); sum += ker[k + r]; }
    for (let k = 0; k < ker.length; k++) ker[k] /= sum;
    const tmp = new Float32Array(n);
    const pass = (src, horiz) => {
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) {
          let xx = x, yy = y; if (horiz) { xx += k; if (xx < 0 || xx >= cols) continue; } else { yy += k; if (yy < 0 || yy >= rows) continue; }
          acc += src[yy * cols + xx] * ker[k + r];
        }
        tmp[y * cols + x] = acc;
      }
      src.set(tmp);
    };
    pass(A, true); pass(A, false);
    if (opt.organic) { pass(C, true); pass(C, false); }
  }
  const k = clamp(0.785 * (opt.spot / opt.interval) ** 2, 1, 3);
  const gapOn = opt.interval > opt.spot * 1.15, gap = clamp(opt.spot / opt.interval, 0.15, 1), sub = gapOn ? 3 : 1;
  const W = cols, H = rows * sub, buf = new Uint8ClampedArray(W * H * 4);
  const [br, bg, bb] = hex2rgb(opt.burn), ch = [18, 11, 7];
  for (let y = 0; y < rows; y++) for (let s = 0; s < sub; s++) {
    const g = gapOn && s !== 1 ? gap : 1, o = (y * sub + s) * W * 4;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x; let a = A[i]; if (a <= 0.002) continue;
      const c = opt.organic ? Math.min(1, C[i] / a) : 0;
      if (k > 1.02) a = 1 - Math.pow(1 - a, k);
      const j = o + x * 4;
      buf[j] = br + (ch[0] - br) * c; buf[j + 1] = bg + (ch[1] - bg) * c; buf[j + 2] = bb + (ch[2] - bb) * c; buf[j + 3] = a * g * 255;
    }
  }
  return { buf, W, H };
}
function pixelsToCanvas(r) {
  if (r.bitmap) return r.bitmap;
  const c = document.createElement('canvas'); c.width = r.W; c.height = r.H;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.buf.buffer || r.buf), r.W, r.H), 0, 0);
  return c;
}
function burnCanvas(pw, cols, rows, opt) { return pixelsToCanvas(burnPixels(pw, cols, rows, opt)); }

/* ---------- Textures procédurales de matériaux ---------- */
function makeNoise(seed = 1) {
  const p = new Uint8Array(512); let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const perm = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const vals = new Float32Array(256).map(() => rnd());
  const sm = t => t * t * (3 - 2 * t);
  const n2 = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const a = vals[p[(xi & 255) + p[yi & 255]]], b = vals[p[((xi + 1) & 255) + p[yi & 255]]], c = vals[p[(xi & 255) + p[(yi + 1) & 255]]], d = vals[p[((xi + 1) & 255) + p[(yi + 1) & 255]]]; const u = sm(xf), v = sm(yf); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const fbm = (x, y, o = 4) => { let t = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { t += a * n2(x * f, y * f); n += a; a *= 0.5; f *= 2; } return t / n; };
  return { n2, fbm, rnd };
}
function texturePixels(mat, wmm, hmm, maxPx) {
  const res = clamp(maxPx / Math.max(wmm, hmm), 0.5, 4);
  const W = Math.max(2, Math.round(wmm * res)), H = Math.max(2, Math.round(hmm * res));
  const d = new Uint8ClampedArray(W * H * 4);
  const [r0, g0, b0] = hex2rgb(mat.base);
  const N = makeNoise(mat.id.length * 7 + 3);
  const t = mat.tex;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x / res, Y = y / res; let f = 1, sh = 0;
    if (t === 'wood' || t === 'ply') {
      const warp = N.fbm(X * 0.01, Y * 0.06, 3) * 40;
      const ring = Math.sin((Y + warp) * (t === 'ply' ? 0.55 : 0.9));
      const fine = N.fbm(X * 0.4, Y * 4, 2);
      f = 1 - 0.07 * (ring * 0.5 + 0.5) ** 3 - 0.05 * fine + 0.03 * N.fbm(X * 0.02, Y * 0.02, 2);
    } else if (t === 'mdf') f = 1 - 0.06 * N.fbm(X * 1.5, Y * 1.5, 3) + 0.02 * N.fbm(X * 0.05, Y * 0.05);
    else if (t === 'cork') { const n = N.fbm(X * 1.2, Y * 1.2, 4); f = 0.82 + 0.3 * n + (n > 0.62 ? -0.18 : 0); }
    else if (t === 'leather') f = 1 - 0.1 * Math.abs(N.fbm(X * 0.8, Y * 0.8, 4) - 0.5) * 2 - 0.05 * N.fbm(X * 0.05, Y * 0.05);
    else if (t === 'card') f = 1 - 0.04 * N.fbm(X * 2, Y * 2, 2) - 0.02 * (Math.sin(Y * 1.6) * 0.5 + 0.5);
    else if (t === 'paper') f = 1 - 0.02 * N.fbm(X * 2, Y * 2, 2);
    else if (t === 'fabric') f = 1 - 0.06 * ((Math.sin(X * 6) * Math.sin(Y * 6)) * 0.5 + 0.5) - 0.04 * N.fbm(X * 0.5, Y * 0.5);
    else if (t === 'slate') f = 0.9 + 0.2 * N.fbm(X * 0.03, Y * 0.3, 4);
    else if (t === 'stone') { const n = N.fbm(X * 1.5, Y * 1.5, 3); f = 0.85 + 0.35 * (n > 0.6 ? n : n * 0.5); }
    else if (t === 'metal') f = 0.95 + 0.08 * N.fbm(X * 0.02, Y * 3, 3);
    else if (t === 'glossy') { f = 1; sh = 18 * Math.max(0, 1 - Math.abs((X + Y * 0.6) / (wmm + hmm) * 3 - 0.9) * 3); }
    else if (t === 'glass') { f = 1; sh = 22 * Math.max(0, 1 - Math.abs((X - Y * 0.4) / wmm * 2.5 - 0.6) * 4); }
    const j = (y * W + x) * 4;
    d[j] = clamp(r0 * f + sh, 0, 255); d[j + 1] = clamp(g0 * f + sh, 0, 255); d[j + 2] = clamp(b0 * f + sh, 0, 255); d[j + 3] = t === 'glass' ? 200 : 255;
  }
  return { buf: d, W, H };
}
function materialTexture(mat, wmm, hmm, maxPx = 1400) { return pixelsToCanvas(texturePixels(mat, wmm, hmm, maxPx)); }

/* ---------- Calculs lourds en arrière-plan (Web Worker) ---------- */
function runTask(task) {
  if (task.type === 'tex') return texturePixels(task.mat, task.w, task.h, task.maxPx);
  const cache = self.__bmp || (self.__bmp = {});
  if (task.type === 'drop') { if (cache[task.imgId] && cache[task.imgId].close) cache[task.imgId].close(); delete cache[task.imgId]; return { buf: new Uint8ClampedArray(4), W: 1, H: 1 }; }
  if (task.type === 'sim') {
    const { cols, rows } = task; let pw;
    if (task.mask) { pw = new Float32Array(cols * rows); for (let i = 0; i < pw.length; i++) pw[i] = task.mask[i] > 127 ? 1 : 0; }
    else {
      let rgba = task.rgba;
      if (task.imgId) { if (task.bitmap) cache[task.imgId] = task.bitmap; task.bitmap = cache[task.imgId]; if (!task.bitmap) throw new Error('image absente'); }
      if (task.bitmap) {
        const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(cols, rows) : Object.assign(document.createElement('canvas'), { width: cols, height: rows });
        const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, cols, rows); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(task.bitmap, 0, 0, cols, rows);
        rgba = x.getImageData(0, 0, cols, rows).data;
      }
      pw = ditherGray(grayFromRGBA(rgba, cols * rows, task.adj), cols, rows, task.dither);
    }
    return burnPixels(pw, cols, rows, task.opt);
  }
  throw new Error('tâche inconnue');
}
const SimWorker = (() => {
  let w = null, seq = 0; const pend = new Map();
  const fail = () => { w = null; for (const p of pend.values()) p.ko(new Error('worker')); pend.clear(); };
  try {
    const src = [
      `const clamp = ${clamp};`, `const darkness = ${darkness};`, `const hex2rgb = ${hex2rgb};`,
      `const KERNELS = ${JSON.stringify(KERNELS)};`, `const BAYER8 = ${JSON.stringify(BAYER8)};`,
      grayFromRGBA, ditherGray, burnPixels, makeNoise, texturePixels, runTask,
      `onmessage = async (e) => { const { id, task } = e.data; try { const r = runTask(task);
        if (task.type !== 'drop' && typeof createImageBitmap === 'function') { const bitmap = await createImageBitmap(new ImageData(r.buf, r.W, r.H)); postMessage({ id, res: { bitmap, W: r.W, H: r.H } }, [bitmap]); }
        else postMessage({ id, res: r }, [r.buf.buffer]); } catch (err) { postMessage({ id, error: String(err && err.message || err) }); } };`,
    ].map(String).join('\n');
    w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = (e) => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.error ? p.ko(new Error(e.data.error)) : p.ok(e.data.res); };
    w.onerror = fail;
  } catch (e) { w = null; }
  return {
    get available() { return !!w; },
    run(task, transfer = []) {
      if (!w) return new Promise((ok, ko) => setTimeout(() => { try { ok(runTask(task)); } catch (er) { ko(er); } }, 0));
      return new Promise((ok, ko) => { const id = ++seq; pend.set(id, { ok, ko }); w.postMessage({ id, task }, transfer); });
    },
  };
})();

/* ---------- Export LightBurn .lbrn2 ---------- */
const xa = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '&#10;');
const fnum = (v, d = 4) => { const r = round(v, d); return Object.is(r, -0) ? '0' : String(r); };

function buildLbrn2(project, { imagePNGs, thumbnail, notes }) {
  const { layers, items, bedH, thickness } = project;
  const used = [...new Set(items.filter(i => i.visible !== false).map(i => i.layer))].sort((a, b) => a - b);
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push(`<LightBurnProject AppVersion="1.7.03" FormatVersion="1" MaterialHeight="${fnum(thickness, 2)}" MirrorX="False" MirrorY="False">`);
  if (thumbnail) L.push(`    <Thumbnail Source="${thumbnail}"/>`);
  const prio = (m) => (m === 'image' ? 0 : m === 'fill' ? 1 : 2);
  const orderedLayers = used.map(i => layers[i]).sort((a, b) => prio(a.mode) - prio(b.mode) || a.index - b.index);
  orderedLayers.forEach((ly, k) => {
    const tag = ly.mode === 'image' ? 'CutSetting_Img' : 'CutSetting';
    const type = ly.mode === 'image' ? 'Image' : ly.mode === 'fill' ? 'Scan' : 'Cut';
    const v = (n, val) => `        <${n} Value="${xa(val)}"/>`;
    L.push(`    <${tag} type="${type}">`);
    L.push(v('index', ly.index));
    L.push(v('name', ly.name || ('C' + String(ly.index).padStart(2, '0'))));
    L.push(v('minPower', fnum(ly.mode === 'line' ? ly.power : (ly.minPower || 0), 2)));
    L.push(v('maxPower', fnum(ly.power, 2)));
    L.push(v('minPower2', fnum(ly.mode === 'line' ? ly.power : (ly.minPower || 0), 2)));
    L.push(v('maxPower2', fnum(ly.power, 2)));
    L.push(v('speed', fnum(ly.speed, 3)));
    L.push(v('numPasses', ly.passes || 1));
    if (ly.mode !== 'line') {
      L.push(v('interval', fnum(ly.interval, 4)));
      L.push(v('crossHatch', ly.crossHatch ? 1 : 0));
      if (ly.angle) L.push(v('angle', fnum(ly.angle, 2)));
    }
    if (ly.mode === 'image') {
      L.push(v('ditherMode', ly.dither || 'jarvis'));
      L.push(v('dpi', Math.round(25.4 / ly.interval)));
    }
    L.push(v('priority', k));
    L.push(`    </${tag}>`);
  });
  const Y = (y) => bedH - y;
  for (const it of items) {
    if (it.visible === false) continue;
    const ly = layers[it.layer];
    if (it.kind === 'image') {
      const png = imagePNGs[it.id]; if (!png) continue;
      const r = (it.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
      L.push(`    <Shape Type="Bitmap" CutIndex="${it.layer}" W="${fnum(it.w)}" H="${fnum(it.h)}" Gamma="1" Contrast="0" Brightness="0" EnableCSE="0" File="" SourceHash="0" Data="${png}">`);
      L.push(`        <XForm>${fnum(c, 6)} ${fnum(-s, 6)} ${fnum(s, 6)} ${fnum(c, 6)} ${fnum(it.x)} ${fnum(Y(it.y))}</XForm>`);
      L.push('    </Shape>');
    } else {
      for (const p of worldPolys(it)) {
        if (p.pts.length < 2) continue;
        if (ly.mode === 'fill' && !p.closed) continue;
        const pts = p.pts;
        const vl = pts.map(([x, y]) => `V${fnum(x)} ${fnum(Y(y))}`).join('');
        let pl = '';
        for (let i = 0; i < pts.length - 1; i++) pl += `L${i} ${i + 1}`;
        if (p.closed && pts.length > 2) pl += `L${pts.length - 1} 0`;
        L.push(`    <Shape Type="Path" CutIndex="${it.layer}">`);
        L.push('        <XForm>1 0 0 1 0 0</XForm>');
        L.push(`        <VertList>${vl}</VertList>`);
        L.push(`        <PrimList>${pl}</PrimList>`);
        L.push('    </Shape>');
      }
    }
  }
  if (notes) L.push(`    <Notes ShowOnLoad="1" Notes="${xa(notes)}"/>`);
  L.push('</LightBurnProject>');
  return L.join('\n') + '\n';
}

/* ---------- Export SVG (secours) ---------- */
function buildSVG(project, imagePNGs) {
  const { layers, items, bedW, bedH } = project;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${bedW}mm" height="${bedH}mm" viewBox="0 0 ${bedW} ${bedH}">`];
  for (const it of items) {
    if (it.visible === false) continue;
    const col = LB_COLORS[it.layer], ly = layers[it.layer];
    if (it.kind === 'image') {
      const png = imagePNGs[it.id]; if (!png) continue;
      out.push(`<image transform="translate(${fnum(it.x)} ${fnum(it.y)}) rotate(${fnum(it.rot || 0)})" x="${fnum(-it.w / 2)}" y="${fnum(-it.h / 2)}" width="${fnum(it.w)}" height="${fnum(it.h)}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${png}"/>`);
    } else {
      const d = worldPolys(it).map(p => 'M' + p.pts.map(q => fnum(q[0], 3) + ' ' + fnum(q[1], 3)).join('L') + (p.closed ? 'Z' : '')).join('');
      out.push(ly.mode === 'fill' ? `<path d="${d}" fill="${col}" fill-rule="evenodd" stroke="none"/>` : `<path d="${d}" fill="none" stroke="${col}" stroke-width="0.1"/>`);
    }
  }
  out.push('</svg>');
  return out.join('\n');
}
