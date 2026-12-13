# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : libellé de catégorie au singulier pour un lieu

**Demande d'origine** : « Go lot 1 » — item TODO P3 « Libellés de catégorie au singulier » : un
seul lieu s'annonce et s'affiche « Le Comptoir, Cafés », car `categories.*` est au pluriel
(libellés des filtres).

**Branche** : `fix/categorie-singulier`, issue de `develop` (9a224b7).

**Hors périmètre explicite** :

- Les filtres de `POIScreenHeader` gardent `categories.*` au pluriel (ils désignent un ensemble).
- Pas de pluriel i18next (`_one` / `_other`) : le libellé d'un lieu est toujours au singulier.

---

## Conditions de fin

| #   | Condition                                                                                                                    | Comment on le vérifie                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | Nouvelles clés `poi:categoryName.<catégorie>` au singulier, en FR et en EN, pour chaque valeur de `POICategorySchema`.       | Nouveau test `locales.poiCategories.test.ts` : clé présente et non vide. |
| 2   | Les filtres gardent une clé `categories.<catégorie>` pour chaque catégorie, dans les deux langues.                           | Même test.                                                               |
| 3   | `POICard` (texte et libellé a11y), `POIDetailSheet` (en-tête) et le marqueur de `POIMapView` affichent le libellé singulier. | Tests des trois composants : « Restaurant », plus « Restaurants ».       |
| 4   | `POIScreenHeader` affiche toujours le pluriel.                                                                               | Ses tests existants, inchangés, restent verts.                           |
| 5   | Commentaires en anglais dans `POICard.tsx` et `POIDetailSheet.tsx` (règle du fichier entier).                                | Relecture des deux fichiers, aucun commentaire français restant.         |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché (inchangés : seul le
      libellé de catégorie change).
- [x] Toute donnée externe validée par un schéma Zod (aucune nouvelle donnée externe).
- [x] Toute string affichée passe par `useTranslation()`.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md` (`ARCHITECTURE.md` sans
      changement : structure inchangée).
- [x] ADR si décision d'architecture (aucune : simple ajout de clés i18n).
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Vérifier sur appareil que la liste, la fiche et la carte affichent « Café », « Restaurant »…
      et que VoiceOver lit le singulier.
