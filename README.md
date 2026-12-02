# Atelier — mon logiciel de montage vidéo

Un logiciel de montage vidéo personnel qui tourne dans le navigateur (Chrome, Edge ou Safari récents),
sur Mac comme sur PC. **Tes vidéos ne quittent jamais ton ordinateur** : tout se passe en local,
rien n'est envoyé sur internet.

## Ce qu'il sait faire (version 0.1)

**Montage**
- Timeline multipiste (vidéo et audio), autant de pistes que tu veux
- Glisser-déposer depuis le Finder ou la bibliothèque, déplacer, rogner les bords, couper (`S`)
- Aimantation, repères (`M`), zoom de la timeline, suppression avec fermeture du trou
- Annuler / rétablir illimités, copier / coller / dupliquer
- Vitesse de ×0,1 à ×8 (ralenti, accéléré)
- Détacher le son d'une vidéo sur une piste audio
- Plusieurs projets, sauvegarde automatique

**Image**
- Position, échelle, rotation, opacité, miroir, recadrage
- **Images clés** (le losange ◆) pour animer position, zoom, rotation, opacité et volume
- Déplacer et zoomer directement dans l'aperçu (glisser + molette)
- Modes Adapter / Remplir / Étirer, **fond flou** (parfait pour mettre du 16:9 en vertical)
- Modes de fusion (écran, produit, addition…)

**Couleur et effets**
- 16 filtres prêts à l'emploi (Ciné, Vintage, Teal & Orange, Noir & blanc…)
- Étalonnage : exposition, contraste, hautes lumières, ombres, saturation, vibrance, température, teinte…
- Virage partiel (split toning) et **LUT .cube** (comme dans DaVinci Resolve)
- Flou, netteté, vignette, grain de film
- **Incrustation fond vert** avec pipette
- **Calques d'ajustement** : un effet appliqué à tout ce qui est en dessous

**Transitions et animations**
- 14 transitions : fondu enchaîné, fondu au noir/blanc, pousser, volet, zoom, flou, rotation
- Animations d'entrée et de sortie : fondu, glisser, zoom, pop, tourbillon, flou, machine à écrire

**Texte**
- 9 styles prêts (Titre, Bandeau, Légende TikTok, Néon, Manuscrit…), 12 polices
- Contour, ombre / lueur, fond arrondi, espacement, interligne

**Son**
- Volume (jusqu'à +6 dB), fondus d'entrée / sortie, formes d'onde
- Enregistrement de **voix off** au micro

**Export**
- MP4 (H.264) ou WebM, de 480p à 4K, 24 à 60 images/seconde
- Formats 16:9, 9:16 (TikTok / Reels / Shorts), 1:1, 4:5, 21:9, 4:3
- Encodage accéléré par le matériel de ton ordinateur quand il le permet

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
| `src/media/` | Import, vignettes, formes d'onde |
| `src/persist/` | Sauvegarde locale (IndexedDB) |
| `src/ui/` | Interface (React) |

L'aperçu et l'export utilisent exactement le même moteur : ce que tu vois est ce que tu exportes.

## Idées pour la suite

- Sous-titres automatiques (reconnaissance vocale sur l'ordinateur)
- Suppression automatique des silences
- Calage des coupes sur le rythme de la musique
- Atténuation automatique de la musique quand tu parles (ducking)
- Courbes de couleur, roues chromatiques, masques
- Stabilisation, suivi de mouvement, détourage sans fond vert
- Bibliothèque de musique libre intégrée, autocollants, modèles
