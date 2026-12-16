## Nouveauté de cette version
**Dégrouper les pièces** : quand un fichier SVG (ou un texte) contient plusieurs pièces, un bandeau « Cet objet contient N pièces » apparaît dans le panneau de droite. Le bouton **Dégrouper** (ou Ctrl/⌘ Maj G) crée un objet par pièce, à la même place, chacune avec ses motifs intérieurs (cœurs, trous, gravures…). Vous pouvez ensuite déplacer, tourner ou changer l'opération de chaque pièce. Ctrl/⌘ Z pour regrouper.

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
