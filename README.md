# Laser Studio

Préparation de gravure et de découpe laser, avec aperçu simulé du rendu et export direct vers **LightBurn** (`.lbrn2`).

- Machines et têtes laser (diode, CO2, fibre, infrarouge), mémorisées d'une ouverture à l'autre
- 25 matériaux, matériau favori sélectionné d'office, alertes de sécurité
- Import d'images, de SVG, de texte et de formes ; dégroupage des pièces d'un fichier
- Pour chaque objet : découper, tracer le contour, graver, graver foncé/profond, photo, logo, niveaux de gris, avec des réglages proposés adaptés
- Rendu simulé, comparaison avant/après, durée estimée
- Grille de test et calibration sur votre propre machine
- Mode Économie pour les ordinateurs anciens

## Télécharger

Les installables (Mac et Windows) sont dans l'onglet **[Releases](../../releases/latest)**. Le mode d'emploi d'installation se trouve sur la page de la version.

## Compiler soi-même

Chaque envoi sur `main` compile automatiquement les installables (voir `.github/workflows/build.yml`).

En local (Node.js 20 ou plus récent) :

```
npm ci
node build.mjs                          # produit dist/index.html (application complète, hors-ligne)
mkdir -p desktop/app && cp dist/index.html desktop/app/
cd desktop && npm ci
npm run dist:mac                        # sur un Mac
npm run dist:win                        # sur Windows
```

## Structure

| Dossier / fichier | Rôle |
|---|---|
| `src/data.js` | Machines, têtes laser, matériaux |
| `src/engine.js` | Physique simplifiée, suggestions, tramage, simulation, export LightBurn |
| `src/app.js` | Interface |
| `src/index.html`, `src/style.css` | Page et styles |
| `build.mjs` | Assemble tout (polices comprises) en un seul fichier HTML |
| `desktop/` | Application de bureau (Electron) |
