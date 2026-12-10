# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Intégration de `fix/ios-sdk-27` dans `develop` (merge de `origin/develop` dans la
branche), avec le passage des pods iOS en frameworks statiques que la fusion rend nécessaire (J-078)

**Demande d'origine** : « ok pour tes recos » — intégrer `fix/ios-sdk-27` en premier : merge de
`develop` dans la branche, renuméroter ses entrées J-065 et J-066 du journal (numéros déjà pris
dans `develop`), puis PR. Puis, le build iOS de l'arbre fusionné ayant échoué sur FirebaseAuth :
« C'est pire, fait ce qu'il faut en autonomie ».

**Branche** : `fix/ios-sdk-27` (6b0cbaf), merge de `origin/develop` (fe0eb39) lancé par Cédric.

**Hors périmètre explicite** :

- Aucun changement de comportement de l'app : le code iOS et `linking.ts` sont ceux de la branche,
  déjà validés sur appareil (iPhone 13 le 2026-11-23, iPad le 2026-11-26). Seuls changent les
  numéros du journal cités dans leurs commentaires, et l'intégration des pods (`Podfile`).
- Un seul commit : l'arbre fusionné ne compile pas sur iOS sans le correctif J-078, il n'y a pas
  d'état intermédiaire propre à commiter à part.
- Ce qui restait au contrat du correctif iOS reste ouvert, au TODO : scène reconnectée (non
  déclenchable à la demande), lien à froid Android, pile temps réel, règles du capteur `native`
  proposées en J-076 (c'est Cédric qui les applique, ADR-016).
- La règle proposée en J-078 (build natif noté au contrat avant de fusionner une dépendance native)
  est à arbitrer par Cédric, au TODO.
- Les métriques de `PROGRESS.md` : seul le nombre de tests est remesuré (1929, les tests de
  `linking.ts` de la branche s'ajoutent), le reste garde sa date.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                          | Comment on le vérifie                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Plus aucun marqueur de conflit dans l'arbre                                                                                                                                        | `git diff --check` et `grep` des marqueurs sur les quatre fichiers en conflit                                                                                                                                         |
| 2   | `Podfile.lock` = celui réécrit par le `pod install` de Cédric sur le `Podfile` final : aucune version de pod ne change par rapport à `develop`                                     | `git diff origin/develop -- ios/Podfile.lock` : `PODFILE CHECKSUM` = `shasum ios/Podfile`, `COCOAPODS: 1.17.0`, empreintes de podspecs, `React-FabricComponents` ajouté à `RNGestureHandler`, aucune ligne de version |
| 3   | Le journal n'a qu'une entrée par numéro : celles de la branche deviennent J-076 et J-077, en fin de fichier, suivies de J-078                                                      | `grep '^## J-0'` sans doublon ; index de J-001 à J-078 dans l'ordre                                                                                                                                                   |
| 4   | Les renvois aux entrées iOS suivent la renumérotation, ceux de `develop` à J-065 et J-066 restent intacts                                                                          | `grep 'J-06[56]\|J-07[67]'` dans `src/App.tsx`, `linking.ts`, `linking.test.ts`, PROGRESS, TODO                                                                                                                       |
| 5   | `PROGRESS.md` garde les sections des deux côtés, celle du correctif iOS à sa place chronologique                                                                                   | Relecture : section du 2026-11-23 entre celles du 2026-11-26 et du 2026-11-19                                                                                                                                         |
| 6   | Le build iOS de l'arbre fusionné passe après un `pod install` simple                                                                                                               | Cédric, le 2026-12-07 : `pod install` puis Clean Build Folder et build Xcode, « ca compile »                                                                                                                          |
| 7   | `ios/Podfile` intègre les pods en frameworks statiques sans variable d'environnement, la tolérance aux en-têtes non modulaires limitée aux cibles `RNFB*`, commentaires en anglais | Relecture de `ios/Podfile` ; J-078 décrit cause, correctif et règle proposée ; RUNBOOK (« Anonymous Auth », étape 2) et TODO disent de relancer `pod install`                                                         |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché. — Sans objet : aucun
      écran touché par l'intégration.
- [x] Toute donnée externe validée par un schéma Zod. — Sans objet : aucun code de données touché.
- [x] Toute string affichée passe par `useTranslation()`. — Sans objet : aucune string ajoutée.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md`, `RUNBOOK.md`, `JOURNAL-ECHECS.md`
      (`ARCHITECTURE.md` ne décrit pas la couche native : sans objet).
- [x] ADR si décision d'architecture. — Non : l'intégration des pods en frameworks statiques suit
      la documentation de React Native Firebase, sans alternative retenue ; consignée en J-078.
      ADR-006 reçoit une note d'amendement (sa section Compromis citait `use_modular_headers!`).
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [x] `cd ios && pod install && cd ..`, puis build iOS (condition 6) — fait le 2026-12-07.
- [ ] Lancer l'app sur un appareil iOS et vérifier l'authentification anonyme et le partage.
- [ ] Pousser la branche, ouvrir la PR vers `develop` avec le label `harness-change` (le diff
      touche `docs/harness/`), fusionner en `--merge`.
- [ ] Appliquer au capteur `native` les deux règles proposées en J-076 ; arbitrer la règle de J-078.
