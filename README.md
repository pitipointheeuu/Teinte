# Teinte LUT Lab

Créateur de LUT 3D pour iPhone, pensé pour **Blackmagic Camera**. Tu composes un look en jouant
(cartes de looks, dé « Surprise », pastilles de couleur à glisser sur l'image, roues de couleur),
et tu exportes un fichier `.cube` prêt à importer dans l'app.

## Utilisation

1. **Choisis ton profil caméra** (puce « Entrée » en haut) :
   - **Apple Log** si tu filmes en Apple Log dans Blackmagic Camera (iPhone 15 Pro et plus récents).
     Le LUT convertit le Log en Rec.709 et ajoute ton look.
   - **Rec.709** si tu filmes en vidéo standard. Le LUT ajoute seulement ton look.
2. **Choisis une image** (bouton image). Les exemples (Venise, Shanghai, Petit Paris) sont de vraies
   photos HDR encodées en Apple Log : à gauche de la séparation tu vois le **Log brut** tel que
   l'iPhone l'enregistre, à droite le même plan **avec ton LUT**. Touche l'étiquette « Log brut » pour
   comparer plutôt avec la conversion sans look. Tu peux aussi charger ta photo ou ta vidéo : en profil
   Apple Log, Teinte simule sa version Log ; si elle a été filmée en Apple Log (image plate et grise),
   active « Ma photo ou vidéo est déjà en Apple Log ».
3. **Compose le look** :
   - *Looks* : touche une carte, lance le dé, ou décris une ambiance (quand l'app tourne sur claude.ai).
   - *Teintes* : glisse une pastille sur l'image, elle teinte la zone touchée (ombres, tons moyens
     ou lumières). Les trois roues dosent la couleur de chaque zone.
   - *Lumière* : balance des blancs, exposition, contraste, hautes lumières, ombres, blancs, noirs.
   - *Couleurs* : saturation, vibrance, et réglage par couleur (touche l'image pour choisir).
   - *Courbes* : courbe luma et courbes R, V, B, avec histogramme.
   - Maintiens le doigt sur l'image pour voir l'avant ; le bouton de séparation compare côte à côte.
   - Double-touche un réglage pour le remettre à zéro. Annuler / rétablir en haut à droite.
4. **Exporte** (onglet Export), 33 points conseillé.

### Importer dans Blackmagic Camera

1. Enregistre le fichier dans **Fichiers**. Depuis claude.ai, le `.cube` arrive dans un `.zip` :
   touche le `.zip` une fois dans Fichiers, le `.cube` apparaît à côté.
2. Dans Blackmagic Camera : **Réglages ▸ LUTs**, importe le fichier `.cube`.
3. Sélectionne-le comme LUT d'affichage. Filme avec le **même profil** que celui choisi à l'export.

Apple Log 2 (iPhone 17 Pro) utilise une gamme de couleurs plus large que Teinte ne gère pas
encore : choisis Apple Log dans Blackmagic Camera pour utiliser ces LUT.

## Trois versions

- `dist/teinte-artifact.html` : la version publiée sur claude.ai (export en `.zip`, et création de
  look par description grâce à Claude).
- `docs/` (copie de `dist/pwa/`, aussi en `dist/teinte-pwa.zip`) : **l'app à installer sur
  l'iPhone**, publiée par GitHub Pages. Icône Teinte sur l'écran d'accueil, plein écran, fonctionne
  hors connexion, export direct du `.cube` par la feuille de partage d'iOS, caméra en direct avec le
  look appliqué. La création de look par description n'existe que dans la version claude.ai.
- `dist/teinte.html` : la même app en un seul fichier, sans installation ni mode hors connexion.

### Installer l'app sur l'iPhone

GitHub Pages publie le dossier `docs/` de la branche `main` (Settings ▸ Pages ▸ Deploy from a
branch ▸ `main` ▸ `/docs`). Ouvre **https://pitipointheeuu.github.io/Teinte/** dans **Safari**,
touche Partager ▸ « Sur l'écran d'accueil » : l'icône Teinte apparaît et s'ouvre comme une app.

Mettre à jour : `npm run build` régénère `docs/`, puis pousse sur `main`. L'app installée se met
à jour à sa prochaine ouverture avec du réseau. Les looks enregistrés restent sur le téléphone.

## Images d'exemple en Apple Log

Il n'existe pas de séquence Apple Log libre de droits facile à intégrer : les exemples sont donc
fabriqués à partir de vraies photos HDR (panoramas en lumière linéaire, Poly Haven, licence CC0),
avec la même chaîne qu'un iPhone : cadrage façon caméra principale (environ 74°, 16:9), exposition
automatique sur le gris moyen, conversion en Rec.2020, léger bruit de capteur, puis courbe
Apple Log officielle. Le soleil, les néons et le ciel gardent leur vraie dynamique, comme en Log.

- Venise et Shanghai : Greg Zaal ; Petit Paris : Dimitrios Savva et Jarod Guest (Poly Haven, CC0).
- Script : `tools/make-samples.py image.hdr sortie.jpg --yaw 72 --pitch -7 --fov 82 --ev -0.2`
  (numpy, pillow et opencv-python-headless).

Rien ne vaut un vrai plan : filme quelques secondes en Apple Log dans Blackmagic Camera, puis charge
la vidéo (ou une capture d'une image du clip) avec « Ma photo ou vidéo est déjà en Apple Log ».

## Chaîne couleur (pour les curieux)

Chaque point du LUT suit exactement ce chemin (`src/engine.js`) :

1. **Entrée → lumière de scène linéaire** (primaires Rec.709, composantes négatives tolérées)
   - Apple Log : courbe officielle Apple Log → linéaire Rec.2020 → matrice 3×3 → Rec.709.
   - Rec.709 : valeur^2.4 → inverse de la courbe de tonalité de base.
2. **Étalonnage en lumière linéaire** : balance des blancs (adaptation Bradford le long du locus
   lumière du jour), exposition, zones tonales et roues (gains en diaphragmes, neutres en luminance),
   mélangeur de couleurs, saturation et vibrance en OKLab (avec protection des tons chair).
3. **Gamut** : les couleurs hors Rec.709 sont ramenées en réduisant leur chroma OKLab à teinte et
   luminosité perçues constantes ; les couleurs déjà dans le gamut ne sont jamais touchées.
4. **Sortie** : courbe filmique (gris 18 % → 0,42 ; blanc Apple Log → 1,0), Rec.709 gamma 2.4,
   courbes, noirs (écrasés ou mats), puis mélange d'intensité avec la conversion neutre.

Propriétés vérifiées par les tests : en Rec.709 avec tous les réglages au neutre, le LUT est une
identité exacte ; en Apple Log, le gris 18 % sort à 0,42 et l'échelle de gris reste monotone ;
500 looks aléatoires restent dans [0, 1] sans inversion tonale. L'aperçu affiche le LUT même qui
est exporté, avec la même interpolation : ce que tu vois est ce que la caméra appliquera.

Format `.cube` : en-tête `TITLE` + `LUT_3D_SIZE`, rouge en index le plus rapide, 6 décimales,
ASCII pur, domaine 0–1.

## Développement

```
npm run build          # génère dist/ (artifact, page autonome, app installable et son zip)
npm test               # tests du moteur couleur (Node)
npm run test:browser   # tests de bout en bout dans Chromium (Playwright requis)
node tools/make-icons.mjs   # redessine les icônes de l'app
```

Structure :

- `src/engine.js` : moteur couleur pur (sans DOM), LUT, `.cube`, zip, looks, looks aléatoires.
- `src/app.js` : interface, aperçu WebGL2 (repli CPU), export, annuler/rétablir.
- `src/samples/` : photos d'exemple en Apple Log (voir plus haut).
- `src/scenes.js` : mire de couleurs dessinée à la volée (et scènes de secours).
- `src/style.css`, `src/template.html` : interface en verre dépoli, thème sombre neutre.
- `src/pwa/` : manifeste, service worker hors connexion et icônes de l'app installable.
- `test/` : tests du moteur, test de bout en bout, test d'hôte claude.ai simulé et du repli CPU,
  test d'installation de l'app (manifeste, service worker, ouverture hors connexion).
