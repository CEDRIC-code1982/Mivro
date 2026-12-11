# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : messages de `CreateSessionScreen` annoncés au lecteur d'écran

**Demande d'origine** : « on suit tes recos » — lot 1 (notice GPS de `CreateSessionScreen` non
annoncée, item TODO A11Y P3, plus le test « erreur non typée » de la carte POI relevé par la revue
de `fix/poi-reessayer`), élargi par « on suit tes recos » à l'erreur GPS et à l'erreur de calcul du
midpoint du même écran.

**Branche** : `fix/a11y-notice-gps`, issue de `develop` (0ae5c27).

**Hors périmètre explicite** :

- Annonce d'une relance POI qui échoue de nouveau, et refus répété de « Partager ma position » :
  en attente du test appareil de Cédric.
- Les autres écrans : `JoinSessionScreen` et `MapScreen` annoncent déjà leurs messages.
- Test sur appareil (VoiceOver, TalkBack) : à Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                      | Comment on le vérifie                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | La notice `create-gps-notice` est annoncée sur iOS (`announceForAccessibility`) à chaque apparition, et porte `accessibilityLiveRegion="polite"` pour Android. | `CreateSessionScreen.integration.test.tsx` : annonce sur iOS, rien si l'adresse est résolue. |
| 2   | Même chose pour l'erreur GPS `create-gps-error` ; la même erreur, rencontrée deux fois de suite, est annoncée deux fois.                                       | Test d'intégration : deux appuis sur « Utiliser ma position » en échec → deux annonces.      |
| 3   | Même chose pour l'erreur de calcul `midpoint-error` ; deux appuis en échec sur « Continuer » → deux annonces.                                                  | Test d'intégration.                                                                          |
| 4   | Sur Android, aucune annonce explicite : les trois messages passent par la live region.                                                                         | Test d'intégration avec `Platform.OS = 'android'`.                                           |
| 5   | Le texte annoncé est celui affiché.                                                                                                                            | Les tests comparent l'annonce au contenu du testID.                                          |
| 6   | `POIMapView.test.tsx` couvre le bouton « Réessayer » sur une erreur non typée.                                                                                 | Test ajouté.                                                                                 |
| 7   | Commentaires en anglais dans `CreateSessionScreen.tsx` et dans son test (règle du fichier entier).                                                             | `grep` des accents dans les commentaires des deux fichiers.                                  |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché.
- [x] Toute donnée externe validée par un schéma Zod (aucune nouvelle donnée externe).
- [x] Toute string affichée passe par `useTranslation()`.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md` (`ARCHITECTURE.md` sans
      changement : structure inchangée).
- [x] ADR si décision d'architecture (aucune : motif d'annonce existant, repris de
      `JoinSessionScreen`).
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Test sur appareil : en mode avion, « Utiliser ma position » sur l'écran de création →
      VoiceOver et TalkBack lisent la notice « adresse non résolue » ; permission de localisation
      refusée → l'erreur est lue ; sur TalkBack, un second échec GPS identique est-il relu ?
