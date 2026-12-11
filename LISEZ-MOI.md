# Laser Studio 1.3.1 — installation

Téléchargez les installables dans l'onglet **Releases** du dépôt GitHub (https://github.com/logiprof/LaserStudio/releases/latest).

## Quel fichier télécharger ?

| Votre ordinateur | Fichier |
|---|---|
| **Mac Apple Silicon** (M1, M2, M3, M4…) | `LaserStudio-mac-arm64-….dmg` |
| **Mac Intel** (macOS 12 ou plus récent) | `LaserStudio-mac-x64-….dmg` |
| Ancien Mac Intel (macOS 10.13 à 11) | `LaserStudio-AncienMac-10.13-x64-….zip` |
| Windows 10 / 11 | `LaserStudio-Windows-Installateur-….exe` |
| Ancien PC Windows 7 / 8 / 10 (64 bits) | `LaserStudio-AncienWindows-7-8-10-x64-….zip` |
| Windows 32 bits | `LaserStudio-AncienWindows-7-8-10-ia32-….zip` |

Pour savoir quel Mac vous avez : menu Pomme ▸ **À propos de ce Mac** (« Puce Apple M… » ou « Processeur Intel »).

## Installer sur Mac
1. Ouvrez le fichier `.dmg` et glissez **Laser Studio** dans **Applications**.
2. Lancez Laser Studio. macOS indique qu'il ne peut pas vérifier le développeur : cliquez **OK** (ou **Terminé**).
3. Ouvrez **Réglages Système ▸ Confidentialité et sécurité**, descendez et cliquez **Ouvrir quand même**, puis confirmez.

C'est à faire une seule fois. L'application est signée « ad hoc » : elle n'est plus considérée comme « endommagée », mais elle n'est pas certifiée par Apple (cela demanderait un compte développeur Apple payant).

Si macOS dit malgré tout que l'app est endommagée, ouvrez le Terminal et collez :
```
xattr -cr "/Applications/Laser Studio.app"
```

## Installer sur Windows
Lancez l'installateur. Si SmartScreen affiche « Windows a protégé votre ordinateur » : **Informations complémentaires ▸ Exécuter quand même**.

## Ancien PC : réglages utiles
- **Performance** (en haut de l'aperçu) : « Auto » choisit seul le mode **Économie** sur les PC à 4 cœurs ou moins / 4 Go de RAM ou moins. Vous pouvez le forcer.
  Le mode Économie calcule l'aperçu avec moins de détails, n'utilise pas la haute résolution d'écran et allège textures et images importées. **Le fichier exporté vers LightBurn est identique dans les deux modes.**
- **Affichage ▸ Accélération graphique (GPU)** : décochez-la si la fenêtre reste noire, clignote ou plante (pilotes graphiques anciens). L'application redémarre.
- Fermez LightBurn pendant la préparation si l'ordinateur a peu de mémoire.

## Utilisation
1. Choisissez la **machine**, la **tête laser** et le **matériau** (★ Favori pour l'avoir d'office).
2. **Ajoutez** une image, un SVG, du texte ou une forme (glisser-déposer accepté).
3. Pour chaque objet, choisissez **ce que vous voulez faire** (découper, graver, contour, photo…) : les réglages proposés s'adaptent.
4. **Rendu simulé** et **Comparer** montrent le résultat attendu ; durée estimée par calque.
5. **Exporter vers LightBurn** ▸ fichier `.lbrn2` ▸ dans LightBurn : *Fichier ▸ Ouvrir*.

Conseil : faites d'abord une **Grille de test** sur une chute, puis **Calibrer**.

Configuration minimale conseillée : processeur double cœur (2014 ou plus), 4 Go de RAM, écran 1366×768.
