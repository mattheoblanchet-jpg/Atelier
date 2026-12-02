# Atelier — mon logiciel de montage vidéo

Un logiciel de montage vidéo personnel qui tourne dans le navigateur (Chrome, Edge ou Safari récents),
sur Mac comme sur PC. **Tes vidéos ne quittent jamais ton ordinateur** : tout se passe en local,
rien n'est envoyé sur internet.

## Ce qu'il sait faire (version 0.2)

**Montage**
- Timeline multipiste (vidéo et audio), glisser-déposer, rogner, couper (`S`), aimantation, repères (`M`)
- Annuler / rétablir illimités, copier / coller / dupliquer, suppression sans trou
- Vitesse de ×0,1 à ×8, **arrêt sur image** (`F`), détacher le son
- **Suppression automatique des silences** et **repérage des temps forts** de la musique
- Plusieurs projets, sauvegarde automatique

**Image**
- Position, échelle, rotation, opacité, miroir, recadrage, **images clés** (◆) sur tout
- **Masques** : rectangle arrondi, cercle, linéaire, bande, étoile, cœur (adoucis, inversables)
- Fond flou, modes de fusion, déplacement et zoom directement dans l'aperçu

**Bibliothèques**
- **445 transitions** professionnelles (zoom, glitch, cube 3D, papier, liquide…) + 14 classiques, avec aperçu animé
- **78 effets vidéo** empilables : flous, distorsions, glitch, VHS, vieux film, néon, lueur, fuites de lumière,
  particules (neige, pluie, cœurs, confettis, paillettes), tremblement, Ken Burns, cadres…
- **106 filtres** en 12 catégories (Ciné, Film, Vintage, Portrait, Nuit, Noir & blanc…), étalonnage complet, **LUT .cube**
- **Plus de 1 900 polices** (catalogue Google Fonts complet) + polices installées sur l'ordinateur + import .ttf/.otf
- **40 styles de texte**, animations lettre par lettre, machine à écrire, mot par mot
- 33 animations d'entrée/sortie + 13 animations en boucle (pulsation, flottement, néon, vague de lettres…)
- ~200 stickers, fond vert avec pipette, calques d'ajustement, voix off

**Export**
- Vidéo jusqu'en **8K**, de 24 à **120 images/s**, codecs H.264, H.265 (HEVC), AV1, VP9, débit jusqu'à 200 Mb/s
- Export du **son seul (WAV)** et d'une **image (PNG)**, export d'une partie seulement (sélection, entre repères)
- Formats 16:9, 9:16 (TikTok / Reels / Shorts), 1:1, 4:5, 21:9, 4:3

**Assistant IA (Claude)**
- Bouton « Assistant IA » : tu décris ce que tu veux, il fait le montage (coupes, textes, filtres, effets,
  transitions, images clés, silences, rythme, format…) et vérifie le résultat en regardant l'image.
- Toutes ses modifications s'annulent en un clic.
- Il retient tes préférences (« mes sous-titres sont toujours en jaune ») et les applique ensuite.
- Il faut une clé API Anthropic (console.anthropic.com), facturée à l'usage, séparée de l'abonnement claude.ai.
  La clé reste dans ton navigateur.

## Raccourcis clavier

| Touche | Action |
| --- | --- |
| `Espace` | Lecture / pause |
| `S` (ou `Ctrl/Cmd+B`) | Couper au curseur |
| `Suppr` / `Maj+Suppr` | Supprimer / supprimer sans laisser de trou |
| `Ctrl/Cmd+Z`, `Ctrl/Cmd+Maj+Z` | Annuler, rétablir |
| `Ctrl/Cmd+C`, `V`, `D` | Copier, coller, dupliquer |
| `←` / `→` (`Maj` = 1 s) | Image par image |
| `M` / `N` | Repère / aimantation |
| `F` | Arrêt sur image |
| `+` / `-` | Zoom de la timeline |
| `Ctrl/Cmd+E` | Exporter |

## Musique

Tu peux importer n'importe quel fichier audio de ton ordinateur (MP3, WAV, M4A…) et le couper au moment voulu.

- Les morceaux d'Apple Music, Spotify, etc. sont protégés (DRM) : aucune appli ne peut les utiliser dans une vidéo.
- Sources de musique libre : YouTube Audio Library, Pixabay Music, Uppbeat, Free Music Archive.
- Même en « non répertorié », YouTube analyse les vidéos (Content ID) : une musique protégée peut faire bloquer ou couper le son de la vidéo.

## Lancer le projet sur ton ordinateur (pour le développement)

Il faut [Node.js](https://nodejs.org) (version 20 ou plus).

```bash
npm install
npm run dev      # ouvre http://localhost:5173
npm run build    # version finale dans dist/
```

Chaque mise à jour poussée sur la branche `main` est publiée automatiquement sur GitHub Pages
(voir `.github/workflows/deploy.yml`).

Astuce : ajoute `?debug` à l'adresse pour avoir les outils de diagnostic dans la console (`window.atelier`).

## Comment c'est construit

| Dossier | Rôle |
| --- | --- |
| `src/types.ts` | Le modèle de données d'un projet (pistes, clips, effets…) |
| `src/state/` | État de l'éditeur, historique, opérations de montage |
| `src/engine/timeline.ts` | Calcul de ce qui est visible / audible à chaque instant (transitions, animations, images clés) |
| `src/engine/compositor.ts` | Rendu WebGL2 : superposition, étalonnage, effets, fond vert, LUT |
| `src/engine/player.ts` | Aperçu en temps réel |
| `src/export/exporter.ts` | Export image par image + mixage audio, encodage WebCodecs via [Mediabunny](https://mediabunny.dev) |
| `src/engine/effects.ts` | Les 78 effets vidéo (shaders GLSL) |
| `src/engine/gltransitions.ts` | Catalogue des transitions GL (`public/data/transitions.json`) |
| `src/ai/` | Assistant IA : appel à Claude, outils qui agissent sur le montage, mémoire |
| `src/media/` | Import, vignettes, formes d'onde, polices |
| `src/persist/` | Sauvegarde locale (IndexedDB) |
| `src/ui/` | Interface (React) |

L'aperçu et l'export utilisent exactement le même moteur : ce que tu vois est ce que tu exportes.

## Idées pour la suite

- Sous-titres automatiques (reconnaissance vocale sur l'ordinateur)
- Atténuation automatique de la musique quand tu parles (ducking)
- Courbes de vitesse (rampes), lecture à l'envers
- Courbes de couleur, roues chromatiques, masques
- Stabilisation, suivi de mouvement, détourage sans fond vert
- Bibliothèque de musique libre intégrée, autocollants, modèles

## Licences des ressources incluses

- Transitions : collection [gl-transitions](https://github.com/gl-transitions/gl-transitions), licence MIT
  (voir `public/data/gl-transitions-LICENSE.txt` ; auteur et licence de chaque transition dans `public/data/transitions.json`).
- Liste des polices : métadonnées Google Fonts (paquet `google-font-metadata`, MIT). Les polices elles-mêmes sont
  chargées depuis Google Fonts, sous leurs licences libres (OFL / Apache).
