/* =========================================================================
   Laser Studio — bibliothèque machines & matériaux
   Puissances = puissance OPTIQUE (W). Vitesses = mm/s.
   E0 = énergie surfacique (J/mm²) qui donne ~63 % de noircissement.
   cutK = énergie linéaire (J/mm) nécessaire par mm^1.3 d'épaisseur (laser CO2).
   abs = rendement d'absorption par type de laser (0 = impossible).
   ========================================================================= */
const LASER_TYPES = {
  diode: { label: 'Diode (455 nm)', cutEff: 0.6, minPower: 1, accel: 2000, kerfF: 1.6 },
  co2:   { label: 'CO2 (10,6 µm)',  cutEff: 1.0, minPower: 10, accel: 3000, kerfF: 1.3 },
  fiber: { label: 'Fibre (1064 nm)', cutEff: 0.2, minPower: 1, accel: 1e6, kerfF: 1.2 },
  ir:    { label: 'Diode IR (1064 nm)', cutEff: 0.2, minPower: 1, accel: 2000, kerfF: 1.2 },
};

const MACHINES = [
  // ---- Diodes ----
  { id: 'xtool-d1pro-10', name: 'xTool D1 Pro 10 W', type: 'diode', watts: 10, maxSpeed: 400, bedW: 430, bedH: 390, spot: 0.08 },
  { id: 'xtool-d1pro-20', name: 'xTool D1 Pro 20 W', type: 'diode', watts: 20, maxSpeed: 400, bedW: 430, bedH: 400, spot: 0.1 },
  { id: 'xtool-s1-20', name: 'xTool S1 20 W', type: 'diode', watts: 20, maxSpeed: 600, bedW: 498, bedH: 319, spot: 0.1 },
  { id: 'xtool-s1-40', name: 'xTool S1 40 W', type: 'diode', watts: 40, maxSpeed: 600, bedW: 498, bedH: 319, spot: 0.12 },
  { id: 'xtool-m1-10', name: 'xTool M1 10 W', type: 'diode', watts: 10, maxSpeed: 400, bedW: 385, bedH: 300, spot: 0.08 },
  { id: 'sculpfun-s9', name: 'Sculpfun S9 5,5 W', type: 'diode', watts: 5.5, maxSpeed: 166, bedW: 410, bedH: 420, spot: 0.06 },
  { id: 'sculpfun-s30-10', name: 'Sculpfun S30 Pro 10 W', type: 'diode', watts: 10, maxSpeed: 600, bedW: 410, bedH: 400, spot: 0.08 },
  { id: 'sculpfun-s30-20', name: 'Sculpfun S30 Pro Max 20 W', type: 'diode', watts: 20, maxSpeed: 600, bedW: 410, bedH: 400, spot: 0.1 },
  { id: 'ortur-lm3-10', name: 'Ortur Laser Master 3 10 W', type: 'diode', watts: 10, maxSpeed: 333, bedW: 400, bedH: 400, spot: 0.08 },
  { id: 'atomstack-a10', name: 'Atomstack A10 Pro 10 W', type: 'diode', watts: 10, maxSpeed: 333, bedW: 400, bedH: 400, spot: 0.08 },
  { id: 'atomstack-a20', name: 'Atomstack A20 Pro 20 W', type: 'diode', watts: 20, maxSpeed: 333, bedW: 400, bedH: 400, spot: 0.1 },
  { id: 'falcon2-22', name: 'Creality Falcon2 22 W', type: 'diode', watts: 22, maxSpeed: 416, bedW: 400, bedH: 415, spot: 0.1 },
  { id: 'falcon2-40', name: 'Creality Falcon2 40 W', type: 'diode', watts: 40, maxSpeed: 416, bedW: 400, bedH: 415, spot: 0.15 },
  { id: 'longer-ray5-10', name: 'Longer Ray5 10 W', type: 'diode', watts: 10, maxSpeed: 266, bedW: 400, bedH: 400, spot: 0.08 },
  { id: 'gen-diode-5', name: 'Diode générique 5 W', type: 'diode', watts: 5, maxSpeed: 200, bedW: 400, bedH: 400, spot: 0.08 },
  { id: 'gen-diode-10', name: 'Diode générique 10 W', type: 'diode', watts: 10, maxSpeed: 300, bedW: 400, bedH: 400, spot: 0.08 },
  { id: 'gen-diode-20', name: 'Diode générique 20 W', type: 'diode', watts: 20, maxSpeed: 300, bedW: 400, bedH: 400, spot: 0.1 },
  // ---- CO2 ----
  { id: 'k40', name: 'K40 (40 W nominal ≈ 30 W réels)', type: 'co2', watts: 30, maxSpeed: 300, bedW: 300, bedH: 200, spot: 0.15 },
  { id: 'xtool-p2-55', name: 'xTool P2 55 W', type: 'co2', watts: 55, maxSpeed: 600, bedW: 600, bedH: 305, spot: 0.1 },
  { id: 'omtech-50', name: 'OMTech Polar 50 W', type: 'co2', watts: 50, maxSpeed: 500, bedW: 500, bedH: 300, spot: 0.15 },
  { id: 'co2-60', name: 'CO2 Ruida 60 W (700×500)', type: 'co2', watts: 60, maxSpeed: 500, bedW: 700, bedH: 500, spot: 0.15 },
  { id: 'co2-80', name: 'CO2 Ruida 80 W (900×600)', type: 'co2', watts: 80, maxSpeed: 600, bedW: 900, bedH: 600, spot: 0.18 },
  { id: 'thunder-nova35', name: 'Thunder Laser Nova 35 (80 W)', type: 'co2', watts: 80, maxSpeed: 1000, bedW: 900, bedH: 600, spot: 0.15 },
  { id: 'co2-100', name: 'CO2 Ruida 100 W (1300×900)', type: 'co2', watts: 100, maxSpeed: 600, bedW: 1300, bedH: 900, spot: 0.2 },
  // ---- Fibre / IR ----
  { id: 'fiber-20', name: 'Fibre galvo 20 W (110×110)', type: 'fiber', watts: 20, maxSpeed: 7000, bedW: 110, bedH: 110, spot: 0.03 },
  { id: 'fiber-30', name: 'Fibre galvo 30 W (150×150)', type: 'fiber', watts: 30, maxSpeed: 7000, bedW: 150, bedH: 150, spot: 0.03 },
  { id: 'fiber-50', name: 'Fibre galvo 50 W (150×150)', type: 'fiber', watts: 50, maxSpeed: 7000, bedW: 150, bedH: 150, spot: 0.04 },
  { id: 'xtool-f1u-20', name: 'xTool F1 Ultra fibre 20 W', type: 'fiber', watts: 20, maxSpeed: 4000, bedW: 115, bedH: 115, spot: 0.03 },
  { id: 'ir-2w', name: 'Module IR 2 W (xTool / Falcon)', type: 'ir', watts: 2, maxSpeed: 400, bedW: 400, bedH: 400, spot: 0.03 },
];

/* tex: type de texture procédurale · blend: mode de fusion de la brûlure
   style: 'dark' (brunit) | 'light' (blanchit/givre) · organic: carbonise si trop d'énergie */
const MATERIALS = [
  { id: 'ply-poplar', cat: 'Bois', name: 'Contreplaqué peuplier', thick: 3, thicks: [1.5, 3, 4, 5, 6], base: '#e3c99b', burn: '#3a2414', tex: 'ply', blend: 'multiply', organic: true, E0: 0.45, cutK: 0.85, abs: { diode: 0.95, co2: 1, fiber: 0.55, ir: 0.5 }, dither: 'jarvis', interval: 0.1 },
  { id: 'ply-birch', cat: 'Bois', name: 'Contreplaqué bouleau', thick: 3, thicks: [1.5, 3, 4, 6, 9], base: '#ead5ab', burn: '#3b2516', tex: 'ply', blend: 'multiply', organic: true, E0: 0.5, cutK: 1.0, abs: { diode: 0.95, co2: 1, fiber: 0.55, ir: 0.5 }, dither: 'jarvis', interval: 0.1 },
  { id: 'basswood', cat: 'Bois', name: 'Tilleul (basswood)', thick: 3, thicks: [1.5, 3, 5, 6], base: '#f0ddb6', burn: '#3a2414', tex: 'wood', blend: 'multiply', organic: true, E0: 0.4, cutK: 0.8, abs: { diode: 0.95, co2: 1, fiber: 0.55, ir: 0.5 }, dither: 'jarvis', interval: 0.1 },
  { id: 'mdf', cat: 'Bois', name: 'MDF', thick: 3, thicks: [2, 3, 4, 6], base: '#b98e60', burn: '#2a1a10', tex: 'mdf', blend: 'multiply', organic: true, E0: 0.5, cutK: 1.15, abs: { diode: 0.95, co2: 1, fiber: 0.6, ir: 0.55 }, dither: 'stucki', interval: 0.1, warn: 'Colles urée-formaldéhyde : bonne extraction des fumées obligatoire.' },
  { id: 'walnut', cat: 'Bois', name: 'Noyer', thick: 3, thicks: [2, 3, 6], base: '#7d5537', burn: '#21110a', tex: 'wood', blend: 'multiply', organic: true, E0: 0.55, cutK: 1.1, abs: { diode: 0.95, co2: 1, fiber: 0.6, ir: 0.55 }, dither: 'jarvis', interval: 0.1, warn: 'Bois foncé : contraste plus faible, privilégiez une gravure plus profonde.' },
  { id: 'oak', cat: 'Bois', name: 'Chêne', thick: 3, thicks: [3, 6, 10], base: '#c79d66', burn: '#33200f', tex: 'wood', blend: 'multiply', organic: true, E0: 0.65, cutK: 1.25, abs: { diode: 0.95, co2: 1, fiber: 0.6, ir: 0.55 }, dither: 'stucki', interval: 0.1 },
  { id: 'maple', cat: 'Bois', name: 'Érable', thick: 3, thicks: [3, 6], base: '#eedcb9', burn: '#3a2414', tex: 'wood', blend: 'multiply', organic: true, E0: 0.55, cutK: 1.15, abs: { diode: 0.95, co2: 1, fiber: 0.55, ir: 0.5 }, dither: 'jarvis', interval: 0.1 },
  { id: 'bamboo', cat: 'Bois', name: 'Bambou', thick: 3, thicks: [2, 3, 6], base: '#dbb97f', burn: '#3b2312', tex: 'wood', blend: 'multiply', organic: true, E0: 0.6, cutK: 1.2, abs: { diode: 0.95, co2: 1, fiber: 0.6, ir: 0.55 }, dither: 'stucki', interval: 0.1 },
  { id: 'cork', cat: 'Bois', name: 'Liège', thick: 3, thicks: [2, 3, 5], base: '#c49766', burn: '#3a2414', tex: 'cork', blend: 'multiply', organic: true, E0: 0.35, cutK: 0.45, abs: { diode: 0.9, co2: 1, fiber: 0.5, ir: 0.5 }, dither: 'threshold', interval: 0.12 },
  { id: 'leather', cat: 'Cuir & textile', name: 'Cuir tannage végétal', thick: 2, thicks: [1, 1.5, 2, 3], base: '#b5773f', burn: '#2b1409', tex: 'leather', blend: 'multiply', organic: true, E0: 0.3, cutK: 0.5, abs: { diode: 0.9, co2: 1, fiber: 0.5, ir: 0.45 }, dither: 'jarvis', interval: 0.1, warn: 'Évitez le cuir tanné au chrome (fumées toxiques) et le simili-cuir PVC.' },
  { id: 'felt', cat: 'Cuir & textile', name: 'Feutre / tissu coton', thick: 2, thicks: [1, 2, 3], base: '#6f8199', burn: '#2b2b2b', tex: 'fabric', blend: 'multiply', organic: true, E0: 0.2, cutK: 0.25, abs: { diode: 0.8, co2: 1, fiber: 0.4, ir: 0.4 }, dither: 'threshold', interval: 0.12, warn: 'Tissus synthétiques : fondent, ventiler.' },
  { id: 'cardboard', cat: 'Papier & carton', name: 'Carton', thick: 3, thicks: [1, 2, 3, 5], base: '#bb8f5c', burn: '#2e1d10', tex: 'card', blend: 'multiply', organic: true, E0: 0.25, cutK: 0.28, abs: { diode: 0.9, co2: 1, fiber: 0.5, ir: 0.5 }, dither: 'threshold', interval: 0.12, warn: 'Risque d\'inflammation : ne jamais laisser la machine sans surveillance.' },
  { id: 'paper', cat: 'Papier & carton', name: 'Papier 160 g', thick: 0.2, thicks: [0.1, 0.2, 0.3], base: '#f5f2eb', burn: '#5a3d22', tex: 'paper', blend: 'multiply', organic: true, E0: 0.12, cutK: 0.07, abs: { diode: 0.7, co2: 1, fiber: 0.3, ir: 0.3 }, dither: 'threshold', interval: 0.12, warn: 'Très inflammable : air assist faible, surveillance permanente.' },
  { id: 'acrylic-black', cat: 'Plastiques', name: 'Acrylique coulé noir', thick: 3, thicks: [2, 3, 4, 5, 6], base: '#141416', burn: '#d9d9d9', tex: 'glossy', blend: 'source-over', style: 'light', E0: 0.5, cutK: 1.3, abs: { diode: 0.6, co2: 1, fiber: 0.1, ir: 0.1 }, dither: 'jarvis', interval: 0.1, warn: 'Préférez l\'acrylique COULÉ (le extrudé gravé moins bien). Diode : uniquement acrylique opaque foncé.' },
  { id: 'acrylic-clear', cat: 'Plastiques', name: 'Acrylique transparent', thick: 3, thicks: [2, 3, 4, 5, 6, 8], base: '#cfe2e8', burn: '#ffffff', tex: 'glass', blend: 'source-over', style: 'light', E0: 0.5, cutK: 1.3, abs: { diode: 0, co2: 1, fiber: 0, ir: 0 }, dither: 'jarvis', interval: 0.1, warn: 'Transparent : une diode le traverse sans le marquer. Laser CO2 requis.' },
  { id: 'eva', cat: 'Plastiques', name: 'Mousse EVA', thick: 3, thicks: [2, 3, 5, 10], base: '#2d2f33', burn: '#555a60', tex: 'fabric', blend: 'source-over', style: 'light', organic: false, E0: 0.3, cutK: 0.35, abs: { diode: 0.8, co2: 1, fiber: 0.3, ir: 0.3 }, dither: 'threshold', interval: 0.12 },
  { id: 'rubber', cat: 'Plastiques', name: 'Caoutchouc à tampon (laser)', thick: 2.3, thicks: [2.3, 3], base: '#9b9b97', burn: '#3a3a3a', tex: 'mdf', blend: 'multiply', E0: 0.6, cutK: 1.2, abs: { diode: 0.5, co2: 1, fiber: 0.3, ir: 0.3 }, dither: 'threshold', interval: 0.07, warn: 'Uniquement du caoutchouc « laser » sans chlore. Gravure en négatif miroir pour un tampon.' },
  { id: 'slate', cat: 'Minéraux & verre', name: 'Ardoise', thick: 5, thicks: [5, 7], base: '#3b4046', burn: '#a7afb6', tex: 'slate', blend: 'screen', style: 'light', E0: 0.7, cutK: null, abs: { diode: 0.8, co2: 1, fiber: 0.8, ir: 0.6 }, dither: 'jarvis', interval: 0.1 },
  { id: 'granite', cat: 'Minéraux & verre', name: 'Granit noir / pierre', thick: 10, thicks: [10, 20], base: '#232528', burn: '#bdbdb7', tex: 'stone', blend: 'screen', style: 'light', E0: 0.8, cutK: null, abs: { diode: 0.6, co2: 1, fiber: 0.8, ir: 0.6 }, dither: 'jarvis', interval: 0.08 },
  { id: 'glass', cat: 'Minéraux & verre', name: 'Verre', thick: 4, thicks: [3, 4, 5], base: '#cbdfe3', burn: '#f3f6f7', tex: 'glass', blend: 'source-over', style: 'light', E0: 0.4, cutK: null, abs: { diode: 0, co2: 1, fiber: 0, ir: 0 }, dither: 'stucki', interval: 0.12, warn: 'Astuce : papier humide ou savon sur le verre pour un givrage plus régulier. CO2 uniquement.' },
  { id: 'anodized', cat: 'Métaux', name: 'Aluminium anodisé noir', thick: 1, thicks: [0.5, 1, 2], base: '#1f2124', burn: '#dadde0', tex: 'metal', blend: 'source-over', style: 'light', E0: 0.5, cutK: null, abs: { diode: 0.85, co2: 0.7, fiber: 1, ir: 0.9 }, dither: 'stucki', interval: 0.07 },
  { id: 'steel', cat: 'Métaux', name: 'Acier inox (marquage noir)', thick: 1, thicks: [0.5, 1, 2], base: '#b9bec4', burn: '#25252a', tex: 'metal', blend: 'multiply', E0: 2.0, cutK: null, abs: { diode: 0, co2: 0, fiber: 1, ir: 0.8 }, dither: 'jarvis', interval: 0.03, warn: 'Diode / CO2 : impossible sans spray de marquage (choisissez « Métal + spray »).' },
  { id: 'metal-spray', cat: 'Métaux', name: 'Métal + spray de marquage', thick: 1, thicks: [0.5, 1, 2], base: '#bfc4ca', burn: '#111214', tex: 'metal', blend: 'multiply', E0: 3.0, cutK: null, abs: { diode: 0.8, co2: 0.9, fiber: 0.6, ir: 0.6 }, dither: 'threshold', interval: 0.08, warn: 'Type LaserBond / CerMark. Vitesse lente, puissance élevée, puis rinçage.' },
  { id: 'pvc', cat: 'À proscrire', name: 'PVC / vinyle / simili-cuir', thick: 3, thicks: [3], base: '#e8e8e8', burn: '#000000', tex: 'flat', blend: 'multiply', forbidden: true, E0: 0.5, cutK: null, abs: { diode: 0, co2: 0, fiber: 0, ir: 0 }, dither: 'jarvis', interval: 0.1, warn: 'INTERDIT : dégage du chlore (gaz toxique et corrosif qui détruit la machine).' },
  { id: 'polycarb', cat: 'À proscrire', name: 'Polycarbonate (Lexan)', thick: 3, thicks: [3], base: '#d6e4ea', burn: '#4a3a20', tex: 'glass', blend: 'multiply', forbidden: true, E0: 0.5, cutK: null, abs: { diode: 0, co2: 0, fiber: 0, ir: 0 }, dither: 'jarvis', interval: 0.1, warn: 'Déconseillé : jaunit, brûle et fond, fumées nocives.' },
];

/* Couleurs des 30 calques LightBurn (C00 … C29) */
const LB_COLORS = ['#000000', '#0000FF', '#FF0000', '#00E000', '#D0D000', '#FF8000', '#00E0E0', '#FF00FF', '#B4B4B4', '#0000A0', '#A00000', '#00A000', '#A0A000', '#C08000', '#00A0FF', '#A000A0', '#808080', '#7D87B9', '#BB7784', '#4A6FE3', '#D33F6A', '#8CD78C', '#F0B98D', '#F6C4E1', '#FA9ED4', '#500A78', '#B45A00', '#004754', '#86FA88', '#FFDB66'];

const DITHERS = [
  { id: 'jarvis', label: 'Jarvis (photos)' },
  { id: 'stucki', label: 'Stucki (photos, net)' },
  { id: 'dither', label: 'Floyd-Steinberg' },
  { id: 'atkinson', label: 'Atkinson (contrasté)' },
  { id: 'ordered', label: 'Ordonné (trame)' },
  { id: 'threshold', label: 'Seuil (logos N&B)' },
  { id: 'grayscale', label: 'Niveaux de gris' },
];

/* Têtes laser interchangeables (puissance OPTIQUE). family : châssis compatibles */
const HEADS = [
  { id: 'default', name: 'Tête d\'origine', family: 'all' },
  { id: 'd5', name: 'Diode 5 W', family: 'gantry', type: 'diode', watts: 5, spot: 0.06 },
  { id: 'd10', name: 'Diode 10 W', family: 'gantry', type: 'diode', watts: 10, spot: 0.08 },
  { id: 'd20', name: 'Diode 20 W', family: 'gantry', type: 'diode', watts: 20, spot: 0.1 },
  { id: 'd22', name: 'Diode 22 W', family: 'gantry', type: 'diode', watts: 22, spot: 0.1 },
  { id: 'd40', name: 'Diode 40 W', family: 'gantry', type: 'diode', watts: 40, spot: 0.15 },
  { id: 'ir2', name: 'Infrarouge 1064 nm 2 W', family: 'gantry', type: 'ir', watts: 2, spot: 0.03 },
  { id: 'c40', name: 'Tube CO2 40 W (≈ 30 W réels)', family: 'co2', type: 'co2', watts: 30, spot: 0.15 },
  { id: 'c50', name: 'Tube CO2 50 W', family: 'co2', type: 'co2', watts: 50, spot: 0.15 },
  { id: 'c60', name: 'Tube CO2 60 W', family: 'co2', type: 'co2', watts: 60, spot: 0.15 },
  { id: 'c80', name: 'Tube CO2 80 W', family: 'co2', type: 'co2', watts: 80, spot: 0.18 },
  { id: 'c100', name: 'Tube CO2 100 W', family: 'co2', type: 'co2', watts: 100, spot: 0.2 },
  { id: 'c130', name: 'Tube CO2 130 W', family: 'co2', type: 'co2', watts: 130, spot: 0.25 },
  { id: 'f20', name: 'Source fibre 20 W', family: 'fiber', type: 'fiber', watts: 20, spot: 0.03 },
  { id: 'f30', name: 'Source fibre 30 W', family: 'fiber', type: 'fiber', watts: 30, spot: 0.03 },
  { id: 'f50', name: 'Source fibre 50 W', family: 'fiber', type: 'fiber', watts: 50, spot: 0.04 },
  { id: 'f60', name: 'Source fibre 60 W', family: 'fiber', type: 'fiber', watts: 60, spot: 0.04 },
];
const familyOf = (t) => (t === 'diode' || t === 'ir') ? 'gantry' : t;
