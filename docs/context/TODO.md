# TODO.md — Mivro

> Tâches restantes priorisées. Cocher au fur et à mesure, ajouter les découvertes (cf. CLAUDE.md > AUTO-MAINTENANCE).
> Dernière mise à jour : 2026-12-07 (intégration de `fix/ios-sdk-27` dans `develop`, journal renuméroté J-076 et J-077 ; pods iOS en frameworks statiques, J-078). Avant : 2026-12-03 (index `memberUids`, `fix/index-member-uids`, ADR-019 : item P3 coché, tests sur l'émulateur, build et déploiement à Cédric). Avant : tests des règles RTDB sur l'émulateur, `test/regles-rtdb-emulateur`, ADR-018 (item P2 coché).

## Refactor archi (2026-07-13) — ✅ FAIT

- [x] Passage layer-first → **feature-first + `services/{domain,infra,utils}`** + `serviceContainer` (aligné lineguard), state Zustand centralisé `src/state/`, alias remaniés.
- [x] **Tests co-localisés** (chaque `*.test` à côté du sujet ; intégration `*.integration.test`) ; helpers → `src/test-utils/` ; E2E → `e2e/`.
- [x] Stack inchangée (Zustand/Zod/TanStack), Atomic Design conservé (DS-004), `npm run check` vert, 1133 tests intacts. Docs à jour (CLAUDE.md v8.9, ARCHITECTURE.md).
- [ ] (P3, non bloquant) Ajouter des barrels `features/<F>/index.ts` (imports actuellement en chemin direct).

---

Priorités : **P0** bloquant/immédiat · **P1** important · **P2** souhaitable · **P3** plus tard.
Ordre d'exécution recommandé : Fix QA P1 → F7 → F4 → F5 → F8 → ADR → F6 → PostHog → Beta. (Fix QA P1, F7, F4, F5, **F8 et ADR rattrapage faits** — F4/F5/F8 attendent la vérif device par Cédric.) **Il ne reste QUE des tâches à blocker externe : F6 comptes dev, PostHog VPS, Beta secrets/signing.**

---

## P0 — Fix QA P1 (accessibilité & robustesse) — ✅ FAIT (2026-06-15)

_Estimation : S (M pour VoiceOver). Dépendances : aucune. Blockers : aucun._

- [x] **VoiceOver Map** : carte annoncée (`SessionMapView` accessible + `accessibilityLabel` résumant la session) + hint « Vue liste » clarifié (A11Y-003/006)
- [x] **Erreur réseau Nominatim** : `AddressAutocomplete` mappe `network`/`rate_limited`/`server_error` vers les messages dédiés (au lieu de « aucun résultat ») (ERR-001/003)
- [x] **GPS mode avion** : `GetCurrentLocationUseCase` renvoie `addressResolved`; le flux affiche une **notice non-bloquante** « Adresse non résolue (hors ligne) » et ajoute quand même le point (ERR-001)
- [x] **EmptyState / champ fantôme** : cause racine trouvée via screenshots — le `BottomSheet` (non-portail) fuyait dans le `ScrollView` de F1 (2ᵉ champ « Tape une adresse » sous Continuer). **Corrigé** : migration vers `BottomSheetModal` + `BottomSheetModalProvider` (App.tsx). Backdrop 0.5→0.7 + sheet `flex:1` conservés.
- [x] **Layout 200 % / footer carte** : screenshot — « Voir les lieux à proximité » débordait sur 2 lignes. **Corrigé** : boutons du footer empilés verticalement (`actionsRow` en colonne, boutons pleine largeur), robuste en Dynamic Type. Compteur F1 `flexWrap` conservé.
- [x] Docs mises à jour (PROGRESS.md + TODO.md) — commits `fix(qa-p1)` + `fix(qa-p1): bottom sheet portal`

---

## P1 — F7 Profil — passe 1 ✅ FAIT (2026-06-20)

_Estimation : M. Décision avatars tranchée : **emoji-based** (ADR-012, pas de SVG/photo pour cette passe du MVP)._

- [x] `UpdateProfileUseCase` (core, pur, validé Zod) + câblé dans `di/container.ts`
- [x] Entité `Avatar` (`AvatarSchema`, `AvatarIdSchema` 20 ids, `AVATARS`, `getAvatarById`)
- [x] `avatarId?` ajouté à `User` + `Participant` (`MidpointSession`)
- [x] Grille de 20 avatars prédéfinis (atom `Avatar` + molecule `AvatarPicker`, emoji-based)
- [x] Édition `displayName` → `useAuthStore.updateProfile` (persisté MMKV) + exposé via `useAuth`
- [x] Enrichir `ProfileScreen.tsx` (édition nom + grille avatars)
- [x] Afficher l'avatar dans `ParticipantCard` (refactorée pour utiliser l'atom `Avatar`)
- [x] i18n namespace `profile` complété FR + EN (`displayName`, `avatarPicker`, `avatarNames`)
- [x] Tests (entité, usecase, atom, picker, intégration ProfileScreen) — `npm run check` vert (661 tests)

## P1 — F7 Profil — passe 2 (photo + intégration session)

_Estimation : S. **Étape native** : npm install + pod install + permissions._
**⚠️ BLOCKER** : permissions caméra/galerie (`NSCameraUsageDescription` / `NSPhotoLibraryUsageDescription` dans `Info.plist` + `AndroidManifest`).

- [x] Installer `react-native-image-picker` + `@dr.pogodin/react-native-fs` (npm install + `pod install` — faits)
- [x] Photo picker + resize 200×200 (resize natif `maxWidth/maxHeight`), copie FileSystem (`Documents/profile-photos/`) — port `IProfilePhotoService` + adapter `ImagePickerProfilePhotoService` (infra), câblé DI
- [x] Entité `User.photoUri?` (Zod) + `UpdateProfileUseCase` gère set/clear (`photoUri: null` = effacer)
- [x] Intégrer la photo dans l'atom `Avatar` (photo > emoji > initiale, via `<Image>`)
- [x] `ProfileScreen` : boutons galerie/caméra/supprimer + états loading/erreur (hook `useProfilePhoto`, cleanup ancien fichier au remplacement/suppression)
- [x] Permissions natives : iOS `NSCameraUsageDescription` + `NSPhotoLibraryUsageDescription` ; Android `CAMERA`
- [x] Peupler `avatarId` du `Participant` à la création de session via GPS « ma position » (`useCreateSessionFlow` → avatar emoji du user courant, PAS la photo)
- [x] i18n namespace `profile.photo` FR + EN (boutons, loading, erreurs typées)
- [x] Tests (entité User.photoUri, UpdateProfileUseCase clear, adapter mock IP+FS, hook useProfilePhoto, Avatar photo, ProfileScreen intégration) — `npm run check` vert (**718 tests**) + update PROGRESS.md
- [ ] **À tester sur device** : permissions iOS/Android réelles, resize effectif 200×200, persistance MMKV du chemin après kill, cleanup FileSystem réel, ouverture réelle du picker

> **F7 entièrement livrée** (passes 1 + 2, testée + reviewée APPROVED). Reste uniquement la vérif device ci-dessus.

## P1 — F4 Temps réel Firebase (S09-10) — ✅ CODE + TESTS + CÂBLAGE FIREBASE EU FAITS (2026-06-20, reviewé APPROVED, non commité) ; reste actions console/natives (Cédric)

_Estimation : L. Dépendances : `@react-native-firebase/app` + `/database` (v25, API modulaire). Décision : ADR-006._
**Projet Firebase EU fourni et câblé** : `mivro-40125`, Realtime Database région **europe-west1** (RGPD OK), URL `https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/`. La PAUSE « transport » est **levée**. Restent les actions console Firebase + fichiers de config natifs + déploiement rules + `pod install` → **à faire par Cédric** (voir ci-dessous). Aucun faux fichier de config créé.

- [x] Entité `RealtimeParticipant` (Zod strict) + `RealtimeLocationUpdate`
- [x] Port `IRealtimeService` (`subscribeToSession` / `publishLocation` / `leaveSession`) + `RealtimeError`
- [x] `TrackParticipantsUseCase` (core, sans dépendance infra)
- [x] Port `IGeolocationService.watchPosition` + adapter `RNGeolocationService.watchPosition` (m/s→km/h, heading borné, Zod)
- [x] Adapter `FirebaseRealtimeService` → `src/infrastructure/realtime/` (Realtime DB, API modulaire, Zod sur les lectures, onDisconnect)
- [x] Store `useRealtimeStore` (Zustand, **NON persisté** — RGPD)
- [x] Affichage live sur carte (markers halo distincts) + **vue liste alternative a11y** `LiveParticipantsList` (A11Y-006)
- [x] Optimisations batterie (5s en mouvement / 30s arrêt / off en background via AppState) — dans `useRealtimeTracking`
- [x] Consentement partage explicite et SÉPARÉ (`RealtimeConsentModal` + `hasSharingConsent`) + suppression positions en fin de session (`leaveSession` + remove) (RGPD)
- [x] DI câblé (`di/container.ts`) + i18n namespace `realtime` FR/EN + config native (Podfile `use_modular_headers!`, Android google-services plugin)
- [x] `npx tsc --noEmit` 0 erreur + lint/prettier verts
- [x] Tests (Firebase mocké via le port `IRealtimeService`, watchPosition mocké via le port geoloc) — ~168 cas F4, **867 tests** au total, `npm run check` vert, seuils respectés
- [x] Review APPROVED (1 tour de corrections appliqué) : 1 bug corrigé (boucle de rendu Zustand v5 — sélecteur renvoyant un nouvel objet, fix `useMemo`/références stables) + 3 corrections review (dont **watch GPS conditionné au consentement**)
- [x] **Câblage URL EU + rules + `firebase.json` fait** (2026-06-20) : projet `mivro-40125` (RTDB europe-west1, RGPD OK) ; `FIREBASE_DATABASE_URL` dans `.env`/`.env.example` + typée (`react-native-config.d.ts`) ; `FirebaseRealtimeService.db()` cible l'instance EU explicitement (`getDatabase(getApp(), url)`, fallback si vide) ; `database.rules.json` (+ `database.rules.README.md`, racine fermée + validation alignée sur `RealtimeParticipantSchema` + `$other` refusé) ; `firebase.json` → `database.rules.json`

**Reste à Cédric (actions console Firebase + natives) :**

- [x] ~~**Console Firebase — app iOS**~~ → **FAIT (2026-08-24)** : app enregistrée (bundle `com.cedricpineau.mivro`), `ios/Mivro/GoogleService-Info.plist` en place et **référencé dans la cible Xcode** (4 occurrences dans `project.pbxproj`, présent en Copy Bundle Resources).
- [x] ~~**Console Firebase — app Android**~~ → **FAIT (2026-08-24)** : app enregistrée (`applicationId` `com.cedricpineau.mivro`), `google-services.json` en place dans le module app, plugin Google Services déjà câblé.
- [x] ~~**Créer `.env`**~~ → **FAIT (2026-08-24)** : `.env` porte `FIREBASE_DATABASE_URL` en `europe-west1`. ⚠️ Pour le recréer après un clone, **jamais** `cp` sec (il écraserait un `.env` local non versionné) : `[ -f .env ] || cp .env.example .env`. `react-native-config` le lit au build natif → rebuild ensuite.
- [x] ~~**Déployer les rules**~~ → **FAIT (2026-08-24)** : `firebase deploy --only database` exécuté, règles publiées vérifiées identiques à `database.rules.json` (racine deny, 3 chemins ouverts sous `sessions/$sessionId`).
- [ ] **iOS** : `cd ios && pod install` (le CDN CocoaPods avait flanché côté CI ; pods en frameworks statiques depuis le 2026-12-07, J-078)
- [ ] **Vérif device** : live multi-appareils (positions qui bougent en temps réel) + **opti batterie réelle** (5s/30s + coupure background)

## P1 — F5 Partage deep link (S11) — ✅ CODE + TESTS + REVIEW APPROVED (2026-06-20, non commité) ; reste device (Cédric)

_Décision produit : join = participant collaboratif (l'invité ajoute son point de départ → midpoint recalculé → tous voient le nouveau midpoint + positions live F4) → session collaborative live. Session partagée sur Firebase RTDB (étend F4)._

- [x] Entité `SharedSession` (meta + members, Zod) + helpers (`computeExpiresAt`, `buildShareLink`)
- [x] Port `ISessionShareService` + `SessionShareError` (codes `not_found`/`expired`/`closed`/`network`/`not_configured`/…)
- [x] UseCases `ShareSessionUseCase` + `JoinSessionUseCase` (vérif expiration + recalcul midpoint via `CalculateMidpointUseCase`)
- [x] Adapter `FirebaseSessionShareService` (API modulaire v25, validation Zod, error mapping, LOG-001, pas de coords loggées)
- [x] Store `useSharedSessionStore` (NON persisté, RGPD) + action `loadSharedSession` sur `useSessionStore`
- [x] Deep linking : `linking.ts` + `NavigationContainer linking` + route `JoinSession` + `JoinSessionScreen` (loading/success/error)
- [x] Config native : iOS `CFBundleURLTypes` (scheme `mivro`) + Android `<intent-filter>` (scheme `mivro`)
- [x] UI : bouton « Partager la session » sur `MapScreen` → `Share` natif
- [x] i18n namespace `share` FR + EN
- [x] DI : `sessionShareService` + `shareSessionUseCase` + `joinSessionUseCase` câblés
- [x] Security rules : `sessions/$sessionId/meta` + `members/$memberId` ajoutés (racine fermée, `$other` refusé aux feuilles)
- [x] Hook `useSharedSessionSync` (abonnement live RTDB monté dans `MapScreen`, désabonnement au démontage/changement de sessionId) — branche le join collaboratif live (correction review)
- [x] Suppression RGPD : `deleteSharedSession` déclenché au reset par le **propriétaire** (`isOwner`), joiner → purge locale seule (correction review)
- [x] **Tests** : ~143 cas F5 (usecases Share/Join : expiration, full, recalcul, anti-race ; adapter mock firebase ; store `useSharedSessionStore` ; hooks `useSessionShare` + `useSharedSessionSync` ; `linking.ts` ; `JoinSessionScreen`) — **1021 tests** au total, `npm run check` vert, coverage core 100 / infra ~98 / presentation ~94
- [x] Review APPROVED (1 tour) : 5 corrections — join live (abonnement), suppression RGPD, gestion d'erreurs join (expired/not_found/closed), relecture roster anti-race, rules meta/members
- [ ] **⚠️ Reste à Cédric** : redéployer les rules étendues (`firebase deploy --only database`) ; `pod install` (déjà requis F4) ; rebuild natif (scheme deep link) ; tester `xcrun simctl openurl booted mivro://session/<id>` / `adb shell am start -a android.intent.action.VIEW -d "mivro://session/<id>"` — sur Android, **à froid (app tuée, `adb shell am force-stop com.cedricpineau.mivro` avant) et à chaud**, cf. J-077 (`getInitialURL` à 3 s de `linking.ts`, validé à froid sur iOS seulement) + join multi-devices + recalcul live + suppression en fin de session
- [ ] **⚠️ Reste à Cédric (iOS SDK 27, 2026-11-23)** : sur appareil iOS, vérifier qu'un lien `mivro://session/<id>` ouvre `JoinSession` **à froid** (app tuée) et **à chaud** (app en arrière-plan). Fait le 2026-11-23 sur iPhone 13 (iOS 27.3, Debug) : à chaud ✅ ; à froid ❌, l'app ouvrait son onglet par défaut (délai de 150 ms de React Navigation, **J-077**, corrigé dans `linking.ts`) ; à froid ✅ avec le correctif, le même jour. Validé par Cédric le 2026-11-26 : écran de chargement (et non écran blanc) pendant la lecture du lien à froid, ouverture puis fermeture de LogBox en Debug, et sur iPad liens à froid et à chaud et affichage après rotation. Reste en observation : la scène reconnectée ci-dessous. Le relais à chaud n'existait pas avant `fix/ios-sdk-27` (J-076) ; les deux chemins passent maintenant par le `SceneDelegate`. Cas limite à observer si possible : scène reconnectée par iOS alors que le processus vit encore (l'écran existant doit être repris, sans rejouer le lien du premier lancement : app lancée par `mivro://session/A`, puis lien vers B → B s'ouvre, pas A). Sur ce même cas de scène reconnectée, observer aussi (revue du 2026-11-23) :
  - un `Modal` React Native ouvert au moment de la reconnexion survit au changement de fenêtre ;
  - iOS ne vide pas lui-même le `rootViewController` de l'ancienne fenêtre à la déconnexion — sinon c'est le repli qui s'exécute (nouvelle surface montée, lien du premier lancement rejoué) ;
  - sur iPad, `Dimensions` / `useWindowDimensions` restent justes après la reprise dans la nouvelle fenêtre.
- [ ] **⚠️ Reste à Cédric (frameworks statiques, J-078, 2026-12-07)** : le build Xcode passe depuis le passage des pods en frameworks statiques ; reste à lancer l'app sur un appareil iOS et à vérifier l'authentification anonyme et le partage (liste « Anonymous Auth » du RUNBOOK). Après tout `git pull` qui touche le `Podfile`, un `cd ios && pod install` simple suffit. À arbitrer : la règle proposée en J-078 (build natif iOS et Android noté au DONE-CONTRACT avant de fusionner une dépendance native).
- [ ] **Décision en attente** : universal links (AASA/assetlinks) — MVP en scheme `mivro://` seul (tranché)
- [ ] **Limite MVP** : « Copier le lien » dédié non implémenté (pas de dép. Clipboard) → la share sheet native offre déjà « Copier ». Ajouter `@react-native-clipboard/clipboard` si un bouton dédié est voulu.

## P1 — F8 Biométrie (S12) — ✅ CODE + TESTS + REVIEW APPROVED (2026-06-29, non commité) ; reste device (Cédric)

_Estimation : S. Dépendances : `react-native-keychain` (déjà installé)._
**Décision MVP** : « compte requis » **relâché** → verrou **opt-in pour tout utilisateur (guest inclus)**, car F6 (Auth) reste bloqué par les comptes dev. Réversible quand F6 existera (cf. « Décisions en attente »).

- [x] Port `IBiometricService` (core) + `BiometricError` typée + types `BiometricType`/`BiometricErrorCode`
- [x] Adapter `KeychainBiometricService` (`infra/security/`, secret sentinelle `BIOMETRY_ANY_OR_DEVICE_PASSCODE` + `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, sentinelle jamais loggée, mapping erreurs heuristique) + câblé DI
- [x] Flag `biometricEnabled` + `setBiometricEnabled` dans `usePreferencesStore` (persisté MMKV)
- [x] Hook `useBiometricLock` (isLocked, unlock, enable/disable, re-lock `inactive`/`background` + `→ active`, anti-lockout : auto-désactivation + `disableLockAndContinue` + `showDisableEscape` après 3 échecs)
- [x] Molecule `BiometricLockScreen` (overlay bloquant, prompt différé jusqu'au type connu, bouton « Désactiver le verrou et continuer », a11y)
- [x] Gate `BiometricLockGate` dans `App.tsx` (enveloppe l'arbre, masquage a11y `importantForAccessibility`/`accessibilityElementsHidden` quand verrouillé)
- [x] Toggle opt-in dans `ProfileScreen`
- [x] i18n namespace `biometric` FR + EN ; natif : iOS `NSFaceIDUsageDescription`, Android `USE_BIOMETRIC`
- [x] **Tests** : ~140 cas F8 (port, adapter mock keychain, hook, molecule, store, intégration ProfileScreen) — **1133 tests** au total, `npm run check` vert, seuils respectés
- [x] Review APPROVED (1 tour) : 1 bloquant (anti-lockout double filet) + 1 majeur (masquage app-switcher) + 2 mineurs (a11y du gate, prompt différé)
- [ ] **À tester sur device** (Cédric) : Face ID / Touch ID / empreinte réels (simulateur iOS : Features → Face ID → Enrolled/Matching), fallback passcode device, échappatoire anti-lockout, masquage app-switcher
- [x] **(edge iOS/Android) — CORRIGÉ (2026-07-14)** : le re-lock `→ active` provoquait une **boucle infinie de prompt Face ID** (iOS) et un **blocage au déverrouillage au démarrage** (Android), car le prompt biométrique fait passer l'app `inactive`/`background` puis `active` → re-lock juste après le succès → l'overlay se remonte → auto-prompt → boucle. **Fix** : garde `isAuthenticatingRef` (ignore les transitions AppState pendant notre propre prompt) + **suppression de la branche `→ active`** (redondante : on est déjà verrouillé au retour via inactive/background). 2 tests de régression ajoutés. Reste la vérif device.

---

## P2 — F6 Auth Google/Apple

_Estimation : M. Dépendances : `@react-native-google-signin/google-signin`, `@invertase/react-native-apple-authentication`._
**⚠️ BLOCKER / PAUSE OBLIGATOIRE** : comptes développeur (Google Cloud OAuth client + Apple « Sign in with Apple » capability).

- [ ] Brancher les signatures no-op de `useAuthStore` sur les libs réelles
- [ ] Login Google + Apple, persistance de l'état
- [ ] Conserver le guest-first (ADR-004)
- [ ] Android : Zero-Tap Sign-In Restoration, exigence Play d'avril 2027 (voir § Exigences Google
      Play 2027). Elle demande un serveur de vérification WebAuthn.
- [ ] Tests + update docs

## P2 — ADR rattrapage — ✅ FAIT (2026-07-14)

_Série ADR-001→014 complète dans `docs-site/docs/adr/`._

- [x] ADR-001 Nominatim vs Google
- [x] ADR-002 Clean Architecture
- [x] ADR-003 Expo vs RN CLI
- [x] ADR-004 Guest-first auth
- [x] ADR-005 Zustand vs Redux
- [x] ADR-006 Firebase Realtime — **écrit** (2026-06-20, rédigé avec F4)
- [x] ADR-007 New Architecture
- [x] ADR-008 MMKV storage
- [x] ADR-009 External APIs scaling
- [x] ADR-010 Sentry + PostHog
- [x] ADR-014 Réorganisation feature-first + `services/` (bonus — documente le refactor 2026-07-13)

## P2 — PostHog analytics

_Estimation : M. Dépendances : SDK PostHog._
**⚠️ BLOCKER / PAUSE OBLIGATOIRE** : instance PostHog auto-hébergée (VPS, données EU) + clé projet.

- [ ] Port `IAnalyticsService` (core)
- [ ] Adapter `PostHogAnalytics` → `src/services/infra/analytics/`
- [ ] Opt-out dans `usePreferencesStore`
- [ ] JAMAIS : GPS exact / identités / contenus utilisateur
- [ ] Tests + update docs

---

## P3 — TestFlight + Play Beta (S12)

_Estimation : L. Dépendances : comptes stores._
**⚠️ BLOCKER / PAUSE OBLIGATOIRE** : clé API Google Maps Android prod, certificats de signing, provisioning profiles.

- [ ] Clé API Google Maps Android (release)
- [ ] Build signing iOS + Android
- [ ] Couverture tenue aux seuils par couche de `jest.config.js` (`coverageThreshold`, CI) : 90 %
      (`entities`, `services/domain`, `services/utils`, `theme`), 70 % (`services/infra`), 50 %
      (`features`, `components`, `state`, `hooks`, `navigations`), et 70 % en global.
- [ ] Upload TestFlight + Play Console (piste interne)

---

## P3 — Exigences Google Play 2027 (avant toute publication Android)

_Source : Play Console Help « Play Console technical quality requirements »
(<https://support.google.com/googleplay/android-developer/answer/17492799>), lue le 2026-11-12.
Les deux exigences ont été remontées par Cédric depuis ses tickets FDI et adaptées ici à Mivro._

- [ ] **Optimisation du code DEX (R8), exigée à partir de février 2027.** Une app dont le DEX dépasse 10 Mo
      doit être réduite, optimisée et obscurcie à au moins 25 % sur chacun des trois axes, pour tout
      bundle envoyé sur Play. Sinon : visibilité et capacité de publication réduites.
      État de Mivro : `android/app/build.gradle` (l. 76) contient `enableProguardInReleaseBuilds = false`,
      donc 0 %. Le fichier par défaut est `proguard-android.txt`, et non la variante `-optimize` comme
      chez FDI. `proguard-rules.pro` est vide (commentaires seulement).
  - [ ] Mesurer la taille du DEX sur un AAB de release : `./gradlew bundleRelease`, puis la taille des
        `base/dex/*.dex`. Sous 10 Mo, rien n'est obligatoire, mais R8 reste recommandé.
  - [ ] Passer `enableProguardInReleaseBuilds = true` avec `proguard-android-optimize.txt`, et
        `shrinkResources true`.
  - [ ] Ajouter les règles keep nécessaires. RN, Firebase, MMKV, Sentry et react-native-maps
        livrent leurs règles consommateur ; les manques n'apparaissent qu'à l'exécution.
  - [ ] Envoyer le mapping R8 à **Sentry**, pas à Crashlytics : Mivro n'a pas Crashlytics (ADR-010).
        Il faut pour ça le plugin Gradle Sentry (`autoUploadProguardMapping`). Aucune intégration
        Gradle Sentry n'existe aujourd'hui (sourcemaps JS comprises). Le jeton Sentry est un secret
        géré par Cédric.
  - [ ] Tester toute l'app en build de release.
  - [ ] Contrôler les pourcentages dans Play Console, onglet App bundle explorer, sur chaque bundle.
- [ ] **Zero-Tap Sign-In Restoration, exigée à partir d'avril 2027.** Une app qui propose une connexion,
      même optionnelle, doit reconnecter l'utilisateur sur un nouveau téléphone (transfert ou
      sauvegarde cloud) sans qu'il ressaisisse quoi que ce soit, via l'API Restore Credentials
      (<https://developer.android.com/identity/sign-in/restore-credentials-implementation>).
      L'exigence ne vise que la partie authentifiée : un invité doit rester invité.
      **Mivro aujourd'hui** : app guest-first sans compte (ADR-004), donc hors périmètre (« apps that
      do not offer user accounts or login functionality are not affected »). **Dès que F6
      (Google/Apple) sera livré sur Android, Mivro entre dans le périmètre.** La page parle de « toute
      méthode d'authentification » et ne nomme ni Firebase Auth ni Apple.
  - [ ] ⚠️ À SPÉCIFIER AVEC CÉDRIC : en faire un critère d'acceptation de F6, ou décaler F6 sur Android.
        L'exemption est réservée aux contraintes réglementaires (finance, santé), ce qui est peu
        probable ici. La sortie « app privée » ne s'applique pas : Mivro est publique.
  - [ ] Prérequis techniques : Android 9+, Play services 24.22+, `androidx.credentials` 1.5.0+.
        La restore key est une clé WebAuthn, il faut donc un **serveur relying party** qui vérifie
        l'enregistrement et l'assertion, puis ouvre une session. Mivro n'a pas de backend (Firebase
        RTDB seul) : il faudra par exemple une Cloud Function qui émet un custom token Firebase Auth.
        Décision d'architecture, donc ADR.
  - [ ] Le module natif partagé `i0124_*` appartient à FDI et ne se reprend pas tel quel. Il faut
        choisir entre une lib RN existante et un module natif Mivro (dépendance à valider).
  - [ ] Côté app : créer la clé après la connexion, et au démarrage si elle manque. La demander au
        premier lancement sans session (Activity de lancement ou `BackupAgent`). La supprimer à la
        déconnexion et quand la session est invalidée.
  - [ ] Tester un vrai transfert d'un appareil à l'autre.

---

## Dette technique connue

- [x] ~~**Test sans marge de temps** (J-025)~~ → **FAIT (2026-09-26)** : timeout explicite de 15 s sur ce seul test (`LOADED_MACHINE_TIMEOUT_MS`), budget global de Jest inchangé.

- [x] ~~**POI rayon géant** (ex: Paris + Tokyo)~~ → **FAIT (2026-11-16, `fix/poi-rayon-geant`)** : rayon de recherche POI plafonné à 25 km (`MAX_POI_SEARCH_RADIUS_M`, le rayon de zone ne change pas) ; une `remark` « runtime error » d'Overpass en HTTP 200 est mappée vers `query_timeout` ou `server_error` ; plus de nouvelle tentative sur `query_timeout` ; l'état d'erreur de la liste affiche « Recherche impossible » et le message traduit du code, au lieu du message technique brut.
- [x] ~~**Vue carte POI sans état loading ni error**~~ → **FAIT (2026-11-16, `fix/poi-carte-etats`)** : `POIMapView` reçoit `isLoading` et `error` de `POIScreen` et affiche un bandeau en haut de la carte (chargement, erreur ou aucun lieu, mêmes textes et même priorité que la liste) ; la carte, le cercle et les marqueurs restent visibles et manipulables. `poiErrorKey` est partagé entre la liste et la carte (`features/POI/utils/`). Constat d'origine : une recherche en échec laissait une carte sans marqueur ni explication (ERR-003). Relevé avec « POI rayon géant ». (P2)
- [x] ~~**POI rayon minuscule** (participants à moins de ~200 m l'un de l'autre)~~ → **FAIT (2026-11-16, `fix/poi-rayon-minuscule`)** : rayon de recherche POI porté à 500 m au minimum (`MIN_POI_SEARCH_RADIUS_M`, le rayon de zone ne change pas) ; test d'intégration du hook avec le vrai `SearchPOIUseCase`, de 1 m à 4 900 km (JOURNAL J-065).
- [x] ~~**Rayon de zone nul**~~ → **FAIT (2026-11-16, `fix/rayon-zone-nul`)** : rayon de zone plancher à 500 m (`MIN_ZONE_RADIUS_M`, `CalculateMidpointUseCase`) ; schémas et gardes d'écran inchangés. Constat d'origine (participants à la même adresse) : `computeRadius` renvoie 0 ; la carte (`MapScreen`) et les POI (`POIScreen`) testent `!midpointRadius` et affichent « pas de calcul » alors que le calcul a eu lieu ; `midpointRadius` est `positive()` dans `MidpointSessionSchema` et `SharedSessionSchema`, donc un rayon 0 partagé serait rejeté à la lecture. Option retenue : rayon de zone minimal (cercle affiché) plutôt qu'une garde `=== undefined`. Relevé avec « POI rayon minuscule ». (P2)
- [x] ~~**Bouton « Réessayer » sur l'erreur POI**~~ → **FAIT (2026-12-10, `fix/poi-reessayer`)** : `EmptyState` reçoit une prop `action` (bouton sous la description, désactivé avec un indicateur pendant la relance) ; l'état d'erreur de `POIListView` et le bandeau d'erreur de `POIMapView` offrent « Réessayer », branché sur `refetch` de `usePOIQuery` dans `POIScreen` (`isFetching` pendant la relance, le message reste affiché). Pas de bouton sur `invalid_input` (`isRetryablePOIError`), où relancer la même requête échouerait de nouveau. Constat d'origine : l'état d'erreur de `POIListView` n'offrait aucune action. (P3)
- [x] **Jest ne rend pas la main sur les tests de hooks TanStack Query lancés seuls** — ✅ FAIT (2026-11-26, `fix/cause-gps-et-blocage-jest`) : cause trouvée, au démontage par RTL (après le `jest.useRealTimers()` de l'`afterEach` du fichier), TanStack arme un vrai timer de GC par requête (`gcTime`, 5 à 10 min) qui garde le process en vie. `src/test-utils/queryClientWrapper.tsx` suit les `QueryClient` qu'il crée et enregistre, dès son import, un `afterEach` qui lance `cleanup()` de RTL puis `clear()` sur chacun. `jest.setup.js` (protégé par le harness) n'est pas touché ; pas de `--forceExit`, pas de `gcTime` de prod modifié. Contrainte : un client par test, via `createTestQueryClient()` (`navigation.integration.test.tsx` et `App.test.tsx` alignés). Les 5 fichiers qui ne se terminaient pas sortent seuls en code 0. Constat d'origine (`usePOIQuery.test.ts`, `usePOIQuery.integration.test.ts`, `useGeocodeQuery.test.ts`…) : les tests passent, puis le process ne se termine jamais (sans `--forceExit`) ; `--detectOpenHandles` ne signale rien. Déjà présent avant `fix/poi-rayon-minuscule` (copie de `usePOIQuery.test.ts` de HEAD tuée au bout de 90 s) ; un test de use case sans TanStack (`SearchPOIUseCase.test.ts`) se termine normalement. Sans effet sur `npm run check` (plusieurs workers), mais bloque un `npx jest <fichier>` en boucle de travail. Pistes : le `gcTime` des requêtes (10 min fixé par `usePOIQuery`, valeur par défaut de TanStack pour `useGeocodeQuery`, qui n'en fixe pas), ou l'absence de nettoyage du `QueryClient` créé par `createQueryClientWrapper` (`queryClient.clear()` en `afterEach`). Relevé avec « POI rayon minuscule ». (P3)
- [ ] **Re-vérif device** : confirmer sur iPhone que (a) le champ fantôme F1 a disparu, (b) le footer carte tient en Dynamic Type 200 %. Vérifier aussi qu'aucun autre écran ne casse en 200 %.
- [x] ~~**Coverage non mesurée**~~ → **FAIT (2026-08-21, harness)** : mesurée à chaque `npm run check`. Global **95,5 % stmts / 85,6 % branches / 93,3 % funcs**, 1177 tests, 86 suites.
- [ ] **Atoms manquants** : `Button`, `Input`, `IconButton`, `Card`, `Spinner` n'existent pas — à créer via skill `create-atom` quand une feature les requiert.
- [ ] **Ports placeholders** : dossiers `src/services/infra/{eta,analytics}` encore vides — à remplir (V1 OSRM / PostHog). `realtime/` rempli par F4.
- [ ] **`SessionsScreen`** : squelette 72 l. — historique sessions à implémenter (AsyncStorage, cf. STORAGE).
- [ ] **react-native-maps shim** : `skipLibCheck` désactive le check des `.d.ts` libs — surveiller les régressions de types externes.
- [x] ~~**`borderWidth: 1` en dur**~~ → **FAIT (2026-08-21, harness)** : tokens `theme.borderWidth` (`none`/`hairline`/`thin`/`thick`) et `theme.size.marker` ajoutés ; la règle ESLint `local-rules/no-magic-style-values` interdit désormais tout nouveau magic number dans un `StyleSheet.create()`.
- [x] **`AvatarPicker` `fallbackName={avatar.emoji}`** — ✅ FAIT (2026-11-26, `fix/dette-f7`), option « documenter » : la prop est gardée, car elle est obligatoire dans l'atom `Avatar`, avec un commentaire qui la dit inatteignable pour un id de la grille ; 1 test de plus. Constat d'origine : fallback inatteignable pour un id connu (cosmétique / robustesse défensive). Relevé par la review F7 — à nettoyer ou documenter. (P3)
- [x] **`normalizePath` (F7 p2)** — ✅ FAIT (2026-11-26, `fix/dette-f7`) : seules les URI qui commencent par `file://` sont transformées (préfixe retiré en tête, puis `decodeURIComponent`) ; sur `URIError`, le chemin non décodé est rendu. Un chemin sans préfixe, comme ceux stockés dans `User.photoUri`, ressort intact. Constat d'origine : `ImagePickerProfilePhotoService.normalizePath` faisait `uri.replace('file://', '')` ; utiliser plutôt `decodeURIComponent(uri.replace(/^file:\/\//, ''))` pour gérer les chemins avec caractères encodés (espaces, accents). Relevé par la review F7 — durcissement. (P3)
- [x] **Contrat `IProfilePhotoService.deletePhoto` (F7 p2)** — ✅ FAIT (2026-11-26, `fix/dette-f7`) : la TSDoc dit que la méthode ne rejette jamais (best-effort) ; l'adapter protège aussi l'appel au crash reporter dans son `catch`. Constat d'origine : renforcer la TSDoc pour stipuler que la méthode **ne doit JAMAIS rejeter** (best-effort : un fichier absent / non supprimable ne casse pas la mise à jour du profil). Relevé par la review F7. (P3)
- [x] **`cameraType: 'front'` (F7 p2)** — ✅ FAIT (2026-11-26, `fix/dette-f7`) : caméra frontale gardée, choix produit de Cédric du 2026-11-26, consigné en commentaire dans l'adapter. Constat d'origine : choix de la caméra frontale par défaut dans `ImagePickerProfilePhotoService` = décision produit implicite → à confirmer avec Cédric. (P3)
- [x] ~~**Label midpoint hardcodé (I18N-002)**~~ → corrigé le 2026-11-02 : le marker midpoint de
      `POIMapView.tsx` passe par `t('mapView.midpointMarker')` (namespace `poi`, FR + EN), avec un
      test. Même correction pour `src/components/molecules/SessionMapView/SessionMapView.tsx`
      (`t('markers.midpoint')`, namespace `map`), où le libellé était toujours en dur.
- [x] ~~**Rules : `sessions/$sessionId` sans `$other: false` (F5, review — résiduel)**~~ → **FAIT (2026-11-16, `fix/regles-rtdb-niveau-session`)** : `$other` refusé au niveau session. En creusant, le vrai défaut était plus large : rien n'était accordé au niveau `sessions/$sessionId`, alors que le partage F5 y fait `get`, `onValue`, `update` (création) et `remove` (RGPD), et que le temps réel F4 lit le nœud `participants` → refus RTDB (les règles ne sont pas des filtres). Le niveau session accorde désormais la lecture, et l'écriture seulement pour créer (pas encore de `meta`) ou supprimer la session entière. Raisonnement par appel client dans `database.rules.README.md`. **Reste à Cédric** : `firebase deploy --only database`, puis vérification du partage sur deux appareils (RUNBOOK). (P2/P3)
- [x] **Immuabilité de `meta` contournable (F5, RGPD)** — ✅ FAIT (2026-11-26, `fix/regle-meta-immuable`), règle **provisoire** : `meta` passe de `".write": true` à `".write": "newData.hasChildren(['createdAt', 'expiresAt', 'ownerType', 'status'])"`, qui refuse toute écriture laissant manquer un des quatre champs de cycle de vie. La piste `newData.exists()` a été écartée : supprimer un seul champ laisse `meta` non vide ; `hasChildren` validé par Cédric le 2026-11-26. Écritures légitimes vérifiées une par une (création au niveau session, `updateMidpoint`, suppression de la session entière, purge Admin SDK ; re-partage toujours refusé). Test structurel : 7 → 8 tests dans `databaseRules.test.ts`. Risque résiduel documenté dans `database.rules.README.md` : supprimer la session entière puis la recréer avec un autre `expiresAt` reste possible, et `midpoint` n'exige pas `latitude` et `longitude` ensemble ; la vraie réponse reste Firebase Anonymous Auth (item « Firebase Anonymous Auth » ci-dessous ; forme de `midpoint` : item « Forme de `meta/midpoint` » ci-dessous). **Reste à Cédric** : `firebase deploy --only database`, puis vérification du partage sur deux appareils (RUNBOOK). Constat d'origine : `meta` a `.write: true` et les `.validate` ne s'appliquent pas à une suppression → un client qui connaît l'UUID peut supprimer `meta`, puis le réécrire avec un autre `expiresAt` (rallonger le TTL) ou un autre `status`. Piste sans auth : `".write": "newData.exists()"` sur `meta` (la suppression de la session entière passe par le niveau session) ; à trancher avec Cédric, car la vraie réponse reste Firebase Anonymous Auth. Relevé avec l'item ci-dessus. (P3)
- [x] **Firebase Anonymous Auth (F5, RGPD/sécurité)** — ✅ FAIT (2026-11-30, `fix/anonymous-auth`, **ADR-017**), décisions de Cédric (« on suit tes recos ») : identité anonyme paresseuse (`IAnonymousAuthService.ensureSignedIn`, avant chaque accès RTDB du partage et du suivi, jamais au démarrage ; échec → `auth_unavailable` FR + EN) ; champ `uid` immuable dans chaque membre et participant, clés inchangées ; `meta.ownerUid` immuable ; suppression de la session par le seul propriétaire ; membres et participants : création sous son `uid`, modification par cet `uid`, suppression aussi par le propriétaire ; lecture `auth != null`. Ferme « supprimer puis recréer » pour tout autre que le propriétaire. Risques restants (midpoint modifiable par tout connecté, lecture par qui a le lien, nœud fantôme rejoué par `onDisconnect`, `uid` perdu à la réinstallation) : `database.rules.README.md`. **Reste à Cédric** (RUNBOOK, « Anonymous Auth ») : activer le fournisseur Anonyme, build natif, vider `sessions`, `firebase deploy --only database`, vérifs sur deux appareils. Constat d'origine : le vrai durcissement des règles RTDB ; la règle provisoire `hasChildren` sur `meta` (2026-11-26) fermait la suppression champ par champ, pas la suppression de la session entière suivie d'une re-création sous le même id. (P2)
- [x] **Abonnement dont la connexion anonyme échoue (F4/F5, ERR-003)** — ✅ FAIT (2026-12-03, `fix/finitions-anonymous-auth`), choix de Cédric (« on suit tes recos ») : `onError?` optionnel sur les deux ports, appelé une fois (connexion anonyme refusée, écoute coupée par le serveur, `onValue` qui lève à l'attache), jamais après `unsubscribe` ; pas de nouvel essai automatique. `useSharedSessionSync` renvoie `{ subscriptionErrorCode, retry }` (session gardée affichée, sans purge) ; `useRealtimeTracking` renvoie `isSubscriptionFailed` et `retrySubscription` (échec via `trackingErrorCode`, GPS et publication prioritaires, consentement conservé, `status` laissé à `connecting`). `MapScreen` : message `map-sync-error` (`share:sync.error`, FR + EN) et un seul « Réessayer » pour les deux abonnements, sans `accessibilityHint` (décisions du 2026-12-03). Constat d'origine : `subscribeToSharedSession` et `subscribeToSession` n'attachent leur listener qu'une fois `ensureSignedIn()` réussi. Si la connexion échoue, l'échec est loggé et reporté, mais l'abonnement n'est jamais rattaché et l'UI n'est pas prévenue : les ports `subscribe*` n'ont pas de callback d'erreur. Côté suivi, la publication suivante remonte `auth_unavailable` si l'utilisateur partage sa position ; côté partage (`useSharedSessionSync`), et pour un spectateur sans consentement, rien ne s'affiche ni ne réessaie. Piste : un `onError` optionnel sur les deux ports, ou une nouvelle tentative de rattachement. Relevé sur `fix/anonymous-auth` (2026-11-30). (P3)
- [x] **Index `memberUids` pour réserver `meta.midpoint` aux membres (F5, sécurité)** — ✅ FAIT (2026-12-03, `fix/index-member-uids`, **ADR-019**), choix de Cédric (« on suit tes recos ») : index `sessions/<id>/memberUids/<uid>` = `memberId`, **à côté de `meta`** et non dedans (écart à la piste d'origine : sous `meta`, la règle « propriétaire seul » le bloquerait et `meta` est écrite en bloc) ; entrée acceptée seulement si `members/<valeur>/uid === <uid>` ; `meta/midpoint` et `meta/midpointRadius` écrits par le propriétaire ou un membre indexé, et seulement si `meta/ownerUid` existe ; `meta` existante réécrite par son seul propriétaire (ferme aussi l'effacement du midpoint par réécriture à l'identique). `joinSharedSession` et `removeMember` écrivent ou retirent membre + entrée en une mise à jour multi-chemins. Les deux anciens trous passent en `assertFails` dans `databaseRules.rules.test.ts`, + 9 cas (index, propriétaire, membre non indexé ou retiré). Rupture des anciens builds acceptée sans migration. Risque restant : un inconnu qui a le lien peut rejoindre puis déplacer le midpoint (il apparaît alors dans les membres). **Reste à Cédric** (RUNBOOK, « Index `memberUids` ») : `npm run test:rules` (passé vert le 2026-12-04), installer le nouveau build, **puis** `firebase deploy --only database`, puis vérifier sur deux appareils. Constat d'origine : depuis ADR-017, `meta.midpoint` et `meta.midpointRadius` restaient modifiables par tout utilisateur connecté qui connaît l'id de la session. (P3)
- [x] **Re-jonction d'un membre non indexé (F5, robustesse)** — ✅ FAIT (2026-12-10, `fix/robustesse-f5`), choix de Cédric (« on suit tes recos ») : nouvelle méthode de port `indexMember(sessionId, memberId)` (best-effort, ne rejette jamais), qui écrit `memberUids/<uid>` = `memberId` seul ; `JoinSessionUseCase` l'appelle pour un membre déjà présent, avant la relecture et `updateMidpoint`. Un refus (nœud membre d'un autre uid, session supprimée entre-temps) laisse `updateMidpoint` trancher ; le rollback ne retire jamais un membre antérieur à la jonction. Cas émulateur ajoutés à `databaseRules.rules.test.ts` (à lancer par Cédric : `npm run test:rules`). Constat d'origine — revue du lot `memberUids` (2026-12-04) : un invité déjà dans `members` sans entrée `memberUids` (rejoint avant le déploiement d'ADR-019) n'est pas réécrit à la jonction (`JoinSessionUseCase`, `alreadyMember`), son `updateMidpoint` est refusé et la jonction échoue jusqu'à l'expiration de la session ; remède actuel : le propriétaire termine la session, en crée une nouvelle et envoie le nouveau lien. Piste : quand `alreadyMember` est vrai, écrire `memberUids/<uid> = memberId` seul (la règle l'accepte), en vérifiant que le rollback ne retire pas un membre qui existait avant la jonction ; test dans `JoinSessionUseCase.test.ts` et cas émulateur. Sans urgence tant qu'il n'y a pas d'utilisateur en production. (P4)
- [ ] **`removeMember` retire l'entrée d'index de l'appelant (F5, à reprendre avec l'écran de retrait)** — revue du lot `memberUids` (2026-12-04) : `FirebaseSessionShareService.removeMember` retire `memberUids/<uid de l'appelant>`, pas celle du membre retiré. Correct aujourd'hui (seul appelant : le rollback de l'invité). Un futur écran où le propriétaire retire un membre laisserait l'entrée du membre en place (sans droit, la règle revérifie `members/<id>/uid`) : il faudra alors passer l'`uid` du membre retiré. (P4)
- [x] **Délai de garde sur toute la jonction (F5, ERR-003)** — ✅ FAIT (2026-12-10, `fix/garde-jonction`), choix de Cédric (« on suit tes recos ») : nouvelle méthode de port `ensureConnected` (lecture de `.info/connected`, helper partagé avec `deleteSharedSession`), appelée par `JoinSessionUseCase` après sa première lecture et avant toute écriture (hors ligne → `network`, rien en file ; après la lecture et non avant, parce que les SDK natifs ferment une connexion inactive depuis environ une minute et que seule une opération serveur la rouvre : revue du 2026-12-10) ; jonction entière sous `JOIN_TIMEOUT_MS` (15 s → `network`) ; après le délai, plus aucune écriture, et `removeMember` best-effort si l'écriture d'un nouveau membre était partie (jamais pour un membre déjà présent) ; `checkEligibility` sous le même délai (l'écran propose alors le choix, fail-open). Limite acceptée : un délai qui expire après l'envoi d'`updateMidpoint` peut laisser un midpoint qui compte encore le membre retiré. Comportement réel de `get` hors ligne avec RNFirebase à vérifier sur appareil. Constat d'origine : revue de `fix/robustesse-f5` (2026-12-10) : hors ligne, le client RTDB met les écritures en file et leur promesse reste en attente. `indexMember`, `joinSharedSession` et `removeMember` peuvent donc bloquer `JoinSessionUseCase` (et l'indicateur de chargement de `JoinSessionScreen`) jusqu'au retour du réseau ; la TSDoc du port le dit désormais (« pending while offline »). Piste : le même garde que `deleteSharedSession` (`.info/connected` puis délai de 15 s, échec en `network`), appliqué à la jonction entière plutôt qu'à chaque appel. (P3)
- [x] **`expectNoPortWrite` ne couvre pas `indexMember` (F5, tests)** — ✅ FAIT (2026-12-10, `fix/garde-jonction`) : ligne ajoutée au helper, et au helper équivalent de `JoinSessionUseCase.test.ts`. Constat d'origine : revue de `fix/robustesse-f5` (2026-12-10) : le helper de `JoinSessionScreen.test.tsx` (« the check never wrote anything through the port ») ne vérifie pas `indexMember`, nouvelle méthode d'écriture du port. Pas de bug aujourd'hui (`checkEligibility` ne l'appelle pas), mais une régression future passerait inaperçue. Correctif : ajouter `expect(mockSessionShareService.indexMember).not.toHaveBeenCalled();` au helper, au prochain lot qui touche ce fichier. (P4)
- [x] **Échecs `network` attendus envoyés à Sentry (F5, bruit)** — ✅ FAIT (2026-12-14, `fix/sentry-bruit-hors-ligne`), choix de Cédric (« on suit tes recos, warning pour le point 3 ») : seuls les échecs que `FirebaseSessionShareService` fabrique lui-même changent de niveau, via une sous-classe privée de `SessionShareError` (`ExpectedNetworkError`, port inchangé). Fin de session refusée hors ligne → un breadcrumb `share`, plus d'événement ; délai de 15 s de `deleteSharedSession` et jonction refusée hors ligne (`ensureConnected`) → événement de niveau `warning`. Les erreurs Firebase brutes classées `network` par `mapError` gardent leur événement `error` : hors ligne, RTDB ne rejette pas, une telle erreur est anormale (la piste « ne plus rapporter `network` » aurait masqué ces cas). Corrigé au passage : `invalid_data` lu par `fetchSharedSession` était reporté deux fois (`parseSession`, puis le `catch` de l'appelant) ; `report` ignore désormais une erreur déjà reportée. `FirebaseRealtimeService` n'est pas touché : il ne fabrique aucune erreur `network`, toutes viennent de Firebase. Overpass et Nominatim : item P4 ci-dessous. Constat d'origine : revue de `fix/garde-jonction` (2026-12-10) : `ensureConnected` et `deleteSharedSession` passent chaque refus hors ligne au `report` de `FirebaseSessionShareService`, qui ne filtre que `auth_unavailable`. Aucune donnée personnelle n'est envoyée, mais chaque tentative hors ligne crée un événement Sentry pour un cas attendu. Piste : ne plus rapporter `network` dans `report`, pour toutes les méthodes de l'adapter à la fois, en vérifiant qu'aucun échec réseau inattendu n'en dépend pour être vu. (P4)
- [ ] **Échecs réseau d'Overpass et de Nominatim envoyés à Sentry en `error` (POI, géocodage, bruit)** — vu pendant `fix/sentry-bruit-hors-ligne` (2026-12-14) : quand `fetch` rejette (hors ligne, DNS, coupure), `OverpassPOIService.searchNearby` et `NominatimGeocodeService` (`search`, `reverseGeocode`) envoient l'erreur brute à `captureException`, en `error`, avant de lever `network`. Un hors ligne ordinaire crée donc un événement à chaque recherche ou autocomplétion. Piste : même règle que le partage (POLICIES, Observabilité), un breadcrumb ou un `warning` pour l'échec réseau attendu, en gardant `error` pour une réponse illisible (`parse failed`) et les erreurs HTTP serveur. ⚠️ À trancher avec Cédric : breadcrumb ou `warning`. (P4)
- [x] **Codes d'erreur de la fin de session non verrouillés par le typage (F5, I18N)** — ✅ FAIT (2026-12-03, `fix/finitions-anonymous-auth`) : type `EndSessionErrorCode` et `toEndSessionErrorCode` dans `ISessionShareService.ts` ; `useSessionShare.endSession` ramène tout autre code à `unknown` avant `setEndError` ; `endErrorCode` typé `EndSessionErrorCode | null` (store et hook) ; le test passe à `Record<EndSessionErrorCode, true>`. Constat d'origine : `locales.errorCodes.test.ts` vérifie les clés `share.end.errors.*` pour une liste écrite à la main (`not_configured`, `network`, `permission_denied`, `auth_unavailable`, `unknown`), typée `Partial<Record<SessionShareErrorCode, true>>`. Si `deleteSharedSession` se met à lever un autre code, `tsc` ne le verra pas et la clé manquante passera. Piste : un type `EndSessionErrorCode` exposé par le port, repris par le test en `Record<EndSessionErrorCode, true>`. Relevé sur `fix/anonymous-auth` (2026-11-30). (P3)
- [x] **Forme de `meta/midpoint` (F5)** — ✅ FAIT (2026-12-03, `fix/finitions-anonymous-auth`) : `".validate": "newData.hasChildren(['latitude', 'longitude'])"` sur `midpoint`, figé par `databaseRules.test.ts` (le contenu écrit par `updateMidpoint` reste accepté). Vérification sur l'émulateur toujours rattachée à l'item « Tests des règles RTDB ». **Reste à Cédric** : le déploiement unique des règles (RUNBOOK, « Anonymous Auth »). Constat d'origine : rien n'oblige `latitude` et `longitude` à être présents ensemble dans `meta/midpoint` (déjà vrai avant la règle `hasChildren` du 2026-11-26). Piste : `".validate": "newData.hasChildren(['latitude', 'longitude'])"` sur `midpoint`. Comportement à vérifier sur l'émulateur, avec l'item « Tests des règles RTDB ». Validé par Cédric le 2026-11-26. (P3)
- [x] **Jonction sur une session supprimée (F5, RGPD)** — ✅ FAIT (2026-11-26, `fix/jonction-session-supprimee`) : quand la relecture qui suit l'écriture du membre renvoie `null`, `JoinSessionUseCase` (étape 4) lève `not_found` sans appeler `updateMidpoint` (plus de repli sur le roster local) ; pour un nouveau membre seulement, il appelle d'abord `removeMember`, nouvelle méthode du port `ISessionShareService`, best-effort, qui ne rejette jamais (l'adapter Firebase fait `remove()` sur `members/$memberId` et remonte l'échec au crash reporter). Un membre déjà présent n'est pas supprimé (ce n'est pas cet appel qui l'a écrit). L'invité voit le message `not_found` existant (`share:errors.not_found`), sans nouvelle string. Option retenue par Cédric (« on suit tes recos », 2026-11-26) : suppression best-effort du membre dans le lot. Tests : +6 dans `JoinSessionUseCase.test.ts` (le test de repli sur le roster local est inversé), +5 dans `FirebaseSessionShareService.test.ts`. Fenêtre résiduelle, non fermable sans transaction ni Auth : une suppression qui tombe **entre** la relecture et `updateMidpoint` laisse un `meta = { midpoint, midpointRadius }` orphelin, sans adresse (seulement une coordonnée dérivée), ignoré par la purge ; et un échec de `removeMember` laisse le `members/$memberId`. Détail : `database.rules.README.md` (« Risque résiduel »). Constat d'origine : relevé par le reviewer le 2026-11-26 (`fix/regle-meta-immuable`), nœud orphelin sans `expiresAt` gardant l'adresse de départ exacte de l'invité. (P2)
- [x] **Copie locale d'une session partagée terminée (F5, RGPD)** — ✅ FAIT (2026-11-26, `fix/jonction-invite-fin-de-session`), option retenue par Cédric : vider la copie locale et avertir l'invité. Nœud distant disparu → `useSharedSessionSync` appelle `clearShared`, `resetSession`, puis `onEndedRemotely` ; `MapScreen` arrête le suivi (`stop()`) et affiche l'alerte « Session terminée » (`share:ended`). Le propriétaire n'a que `clearShared`, sans alerte. Reste à Cédric : cas T9 du plan temps réel sur appareil. Constat d'origine : quand le nœud distant disparaît (réinitialisation par le propriétaire, purge à l'expiration), `useSharedSessionSync` purge le store partagé mais laisse la session locale, avec les adresses de départ des autres membres, jusqu'à la réinitialisation ou la fermeture de l'app (store non persisté). Sa republication est déjà refusée (`isSharedCopy`, `fix/regles-rtdb-niveau-session`), ainsi que son suivi temps réel ; mais rien n'avertit l'invité que la session est terminée tant qu'il ne tente pas de partager sa position : « Partager ma position » puis « Accepter » affiche alors « Cette session est terminée. » (`MapScreen` affiche les erreurs du temps réel depuis `fix/erreurs-temps-reel-carte`, 2026-11-19). ⚠️ À SPÉCIFIER AVEC CÉDRIC : vider la session locale de l'invité dès la fin distante (avec un message « session terminée ») ou la laisser affichée. (P3)
- [x] **Bouton « Terminer la session » côté propriétaire (F5)** — ✅ FAIT (2026-11-27, `fix/fin-de-session-proprietaire`), options retenues par Cédric (« on suit tes recos », 2026-11-26) : bouton sur `MapScreen` près de « Partager » (`map-btn-end-session`), visible pour le propriétaire d'une session partagée seulement ; alerte native de confirmation (« Annuler », « Terminer » destructif) ; « Terminer » arrête le suivi temps réel (`stop()`) puis appelle la nouvelle méthode `useSessionShare.endSession`, qui **attend** `deleteSharedSession` puis fait `clearShared` et `resetSession`. Échec de la suppression distante → erreur traduite sous le résumé (`share:end.errors.*`), session locale et store partagé gardés pour réessayer ; le suivi reste arrêté. `useCreateSessionFlow.reset` est inchangé (best-effort, toujours sans appelant). Côté propriétaire, l'événement `null` de RTDB ne fait que `clearShared` (pas d'alerte, pas de second `resetSession`). Correctif de revue (2026-11-27) : drapeau `isEnding` du store partagé qui fait ignorer le `null` local de la compensation de latence, et adapter qui échoue en `network` hors ligne (`.info/connected`) ou après 15 s. Reste à Cédric : cas T9 du plan temps réel sur appareil, désormais provoqué par ce bouton (plus de suppression dans la console RTDB). Constat d'origine : `useCreateSessionFlow.reset` n'avait aucun appelant, le nœud distant ne disparaissait que par la purge à expiration et T9 ne se provoquait qu'en supprimant `sessions/<id>` dans la console RTDB. Relevé par le reviewer sur `fix/jonction-invite-fin-de-session` (2026-11-26). (P2)
- [x] **Brouillon vide recréé après une fin de session distante (F5, UX)** — ✅ FAIT (2026-11-30, `fix/finitions-f5`) : décision de Cédric, « brouillon vide = aucune session » côté Carte. `MapScreen` affiche « Aucune session active » pour une session sans participant, quel que soit son statut ; l'effet de création du brouillon de `useCreateSessionFlow` est inchangé. Exception, choix validé par Cédric le 2026-11-30 : tant que le propriétaire peut terminer la session partagée (`canEndSession || isEnding`, avec `canEndSession = isShared && isOwner`), il garde l'écran d'avant, pour que « Terminer la session » et son message d'échec ne disparaissent pas tant que la session distante existe. Constat d'origine : après `resetSession` déclenché par `useSharedSessionSync` (nœud distant disparu, côté invité), l'onglet Création, qui reste monté, recrée un brouillon vide ; `MapScreen` affiche alors « Calcul en attente » au lieu de « Aucune session active ». Vaut aussi côté propriétaire après « Terminer la session » (`fix/fin-de-session-proprietaire`) : `endSession` appelle le même `resetSession`, et l'effet de `useCreateSessionFlow` (`session === null` → `createSession()`) recrée le brouillon dès que l'onglet Création est monté. Le test d'intégration de `MapScreen` voit « Aucune session active » parce qu'il rend `MapScreen` seul, sans l'onglet Création. Relevé par le reviewer sur `fix/jonction-invite-fin-de-session` (2026-11-26). (P3)
- [x] **Propriétaire qui ouvre son propre lien d'invitation (F5, RGPD)** — ✅ FAIT (2026-11-27, `fix/fin-de-session-proprietaire`), option retenue par Cédric (« on suit tes recos », 2026-11-26) : simple ouverture de la session locale, sans rejoindre et sans message. `JoinSessionScreen` détecte le cas (`isShared && isOwner` et même `sessionId` dans `useSharedSessionStore`) et redirige vers l'onglet Carte, sans choix du point de départ ni `joinSessionUseCase` ; `useSessionShare.join` porte la même garde (retourne `true` sans effet, `isOwner` reste à `true`). Constat d'origine : `join` rejoignait la session dont l'appareil était propriétaire et appelait `setShared(mêmeId, lien, false)` ; `isOwner` passait à false, ce qui retirait au propriétaire le droit de supprimer la session distante, et `useSharedSessionSync` gardait le chemin propriétaire (rôle lu à l'abonnement), donc pas de purge de la copie locale à la fin distante. Relevé par le reviewer sur `fix/jonction-invite-fin-de-session` (2026-11-26). (P2)
- [ ] **Faux `ISessionShareService` partagé reproduisant l'ordre des événements RTDB (F5, tests)** : avec la compensation de latence de RTDB, une écriture sur un nœud écouté (`remove()`, `update()`) déclenche d'abord l'événement local sur l'abonnement (`null` pour une suppression), avant la réponse du serveur ; en cas de refus, le SDK renvoie ensuite les données restaurées. Aujourd'hui, chaque test reconstruit cet ordre à la main (handler capturé dans `subscribeToSharedSession`, puis `deleteSharedSession` qui appelle le handler avec `null` avant de rejeter ou de rester en attente : `useSessionShare.test.tsx`, `MapScreen.integration.test.tsx`). Piste : un faux partagé dans `src/test-utils/`, avec un abonnement en mémoire qui émet l'événement local puis applique le verdict du serveur (succès, refus avec restauration, attente), à utiliser dans les tests des hooks qui écrivent sur un nœud écouté. Le faux doit aussi reproduire `ShareSessionUseCase` : l'id partagé est celui de la session locale, donc un repartage après une purge revient sous le même id (piège de la 4e revue, où un test qui repartageait sous un id neuf masquait une erreur de fin de session réaffichée). Relevé par le reviewer sur `fix/fin-de-session-proprietaire` (2026-11-27). (P3)
- [x] **Langue du géocodage inversé (F1/F5, I18N)** — ✅ FAIT (2026-11-30, `fix/finitions-f5`) : les deux hooks passent `getCurrentLanguage()` (nouveau dans `src/i18n/currentLanguage.ts` : `i18n.resolvedLanguage`, sinon `FALLBACK_LANGUAGE`), lue au moment de l'appel, à `GetCurrentLocationUseCase`. Le géocodage direct (autocomplétion) reste hors périmètre. Constat d'origine : `language: 'fr'` est en dur dans `useCreateSessionFlow.ts` (ajout par GPS) et `useJoinStartPoint.ts` (point de départ GPS de la jonction) : un utilisateur EN reçoit une adresse en français. Corriger les deux fichiers ensemble, avec la langue i18n courante. Relevé sur `fix/jonction-invite-fin-de-session` (2026-11-26). (P3)
- [x] **Jonction : session vérifiée après le choix du point de départ (F5, UX)** — ✅ FAIT (2026-11-30, `fix/finitions-f5`) : décision de Cédric, « vérifier avant le choix ». Les règles (introuvable, expirée, fermée, complète, membre déjà présent jamais refusé pour `full`) sont dans une seule fonction pure, `evaluateJoinEligibility` (`services/domain/sharing/joinEligibility.ts`), utilisée par `JoinSessionUseCase.execute` (qui garde ses contrôles : la session peut changer entre-temps) et par `JoinSessionUseCase.checkEligibility` (lecture seule). `useJoinEligibility` (`features/Sharing/hooks/`) la lance à l'ouverture de `JoinSessionScreen` : vue « vérification », puis choix du point de départ, ou vue d'erreur `share:errors.*` (« Réessayer » relance la vérification). Erreur réseau ou inattendue → choix proposé quand même (`join` revérifie). Constat d'origine : `JoinSessionScreen` demande le point de départ avant de savoir si la session existe ; un lien introuvable, expiré, terminé ou complet n'est signalé qu'au moment de rejoindre (messages `share:errors.*` existants). Hors périmètre de `fix/jonction-invite-fin-de-session` (2026-11-26). Question « lire `meta` avant la vue de choix, ou garder l'ordre actuel » tranchée par Cédric le 2026-11-30 : vérifier avant. (P3)
- [x] **Propriétaire d'une session partagée vidée, sans `midpoint` calculé (F5, UX)** — ✅ FAIT (2026-12-10, `fix/robustesse-f5`) : le bouton « Terminer la session » est construit une fois (`endSessionButton`) et rendu aussi sous « Calcul en attente », avec son message d'échec (`map-end-session-error`), pour le propriétaire seulement. Constat d'origine : `MapScreen` garde l'écran d'avant pour ce propriétaire (`canEndSession || isEnding`, cf. item « Brouillon vide » ci-dessus), mais si la session n'a pas de `midpoint`, l'écran rendu est « Calcul en attente » (`notComputed`), vue qui ne rend pas le bouton « Terminer la session ». Comportement antérieur à `fix/finitions-f5`, non traité par ce lot. Relevé par le testeur sur `fix/finitions-f5` (2026-11-30). (P3)
- [ ] **Capteur `locales.keys` : seule la forme `const { t } = useTranslation('ns')` est acceptée (harness, I18N)** : le test de cohérence des clés i18n refuse `const { i18n } = useTranslation()`, d'où le module `src/i18n/currentLanguage.ts` (`getCurrentLanguage()`, lu hors React) pour la langue du géocodage inversé. ⚠️ À SOUMETTRE À CÉDRIC (harness hors de portée de l'agent, ADR-016) : élargir le capteur à cette forme, ou garder le contournement par module. Relevé par le testeur sur `fix/finitions-f5` (2026-11-30). (P3)
- [x] **Erreur de suivi effacée par le prochain instantané (F4, ERR-003)** — ✅ FAIT (2026-11-19, `fix/erreur-suivi-durable`) : `trackingErrorCode` à part de `status`, effacé à la première publication réussie, au retrait du consentement, au redémarrage et à l'arrêt ; `MapScreen` l'affiche en priorité, le bouton reste « Arrêter le partage ». Constat d'origine : `useRealtimeStore.status` porte à la fois la santé de l'abonnement et les erreurs du GPS ou de la publication. Une erreur du watch (`timeout`, `unavailable`, localisation refusée) s'affiche sur la carte, puis le prochain instantané des participants pose `connected` et l'efface, alors que ma position n'est plus publiée et que le bouton dit toujours « Arrêter le partage ». Piste : séparer `connectionStatus` et `trackingError`. Relevé par la revue de `fix/erreurs-temps-reel-carte` (2026-11-19). (P2)
- [ ] **Annonce VoiceOver d'un refus répété (A11Y)** : retenter « Partager ma position » → « Accepter » sur une session terminée repose le même message ; il reste affiché, mais n'est pas réannoncé (l'annonce suit le changement de texte). Piste : annoncer aussi depuis `handleAcceptConsent` quand le statut reste `error` après `start()`. À confirmer lors de la vérification sur appareil. (P3)
- [x] **Cause GPS remplacée par une cause réseau dans l'erreur de suivi (F4)** — ✅ FAIT (2026-11-26, `fix/cause-gps-et-blocage-jest`), option retenue par Cédric : la cause GPS l'emporte, un seul champ `trackingErrorCode`. Une erreur GPS remplace toujours le code affiché ; l'échec d'une publication lancée avant la dernière erreur GPS ne la remplace plus ; l'échec d'une publication lancée après la remplace (un échantillon est arrivé, le GPS est revenu). `useRealtimeTracking` : ref `gpsErrorLaunchRef`, `reportTrackingError(error, causeLaunch, source)`, `clearTrackingError()`, remise à zéro dans `stopWatch()`. Assertion « keeps a GPS error… » resserrée sur `'unavailable'`. Constat d'origine : `trackingErrorCode` n'a qu'un code pour deux causes ; pendant une coupure GPS, l'échec d'une publication encore en vol remplace `unavailable` (ou `permission_blocked`) par `network`. L'erreur reste affichée, mais avec la mauvaise cause. Relevé par le reviewer sur `fix/erreur-suivi-durable` (2026-11-19). Question tranchée par Cédric le 2026-11-26 (un seul champ, la cause GPS l'emporte, plutôt que deux champs) ; l'assertion du test « keeps a GPS error when an older failure settles before a pre-GPS-error publish succeeds », à l'époque `not.toBeNull()`, est resserrée. (P3)
- [x] ~~**Re-partage d'une session déjà partagée → erreur affichée à tort (F5, ERR-003)** : le bouton « Partager » de `MapScreen` n'est désactivé que pendant `isSharing` ; un second appui relançait `ShareSessionUseCase` → `createSharedSession` sur le même id, que les règles refusent (`meta` existe, `createdAt` immuable) → `permission_denied`, alerte d'échec et store partagé en `error` alors que la session fonctionne.~~ **FAIT 2026-11-16 (`fix/regles-rtdb-niveau-session`)** — option retenue par Cédric : une session déjà partagée (store partagé sur le même id, propriétaire ou membre ayant rejoint) réutilise son lien et rouvre la share sheet, sans écrire en base (`useSessionShare.share()`, 5 tests).
- [ ] **`expiresAt` sans purge automatique (F5, RGPD)** : `meta.expiresAt` est **vérifié à l'ouverture** (join refusé si expiré) mais **n'efface aucune donnée** côté serveur tant que la purge n'est pas déployée → les nœuds de sessions expirées **persistent** dans RTDB. Le code existe (`purgeExpiredSessions`, `functions/index.js`) ; reste le **déploiement par Cédric** (plan Blaze), cf. RUNBOOK « Filet RGPD ». Entrée corrigée le 2026-12-10 (elle disait la Cloud Function « à planifier »). (P2)
- [x] ~~**`test:ci` ne passe pas `--coverage`**~~ → **FAIT (2026-08-21, harness)** : `test:ci` = `jest --ci --coverage`, les `coverageThreshold` sont donc réellement bloquants dans `npm run check`. A nécessité de couvrir les 4 callbacks `tabBarIcon` de `BottomTabsNavigator` (seul seuil qui échouait : `src/navigations/` functions 42,85 % < 50 %).

---

## Harness v2 (2026-09-26) — mise en service (Cédric)

Procédure détaillée : `RUNBOOK.md > Harness`. Décision : ADR-016.

- [x] ~~Appliquer `EN-ATTENTE.md` en session déverrouillée~~ → **FAIT (2026-09-28)** : J-036 à
      J-039 et J-041 à J-046 corrigés, déverrouillage vérifié en réel ; self-test à 393 assertions au 2026-10-05.
- [x] ~~`npm run harness:relock`~~ → **FAIT (2026-10-05)** : premier verrou généré.
- [x] ~~EN-ATTENTE §5 à §8 (J-048 à J-050)~~ → appliqués le 2026-10-05 ; la 9e revue rouvre
      J-048 et J-049 (J-051).
- [x] ~~EN-ATTENTE §3, §4 et §5 (J-051 sandbox, J-052)~~ → appliqués le 2026-10-08 en session
      déverrouillée ; self-test à 418 assertions (427 après §6 et §7), stage `push` vert sous sandbox, `lock` compris (relock du 2026-10-08).
- [x] ~~Relock après §3 à §5~~ → fait le 2026-10-08.
- [x] ~~**Bloque la PR #3** : revue, commit, push~~ → PR #3 mergée (`7d6c33c`). `battery` est
      requise au merge par le ruleset, et les PR #4 à #7 ont été mergées sous ce ruleset. Reste à
      passer J-052 RÉSOLU dans le journal.
- [x] ~~Cédric : `"sandbox": { "allowUnsandboxedCommands": false }` dans `~/.claude/settings.json`~~
      → posé le 2026-10-08, constaté (`dangerouslyDisableSandbox` désactivé en session).
- [x] ~~EN-ATTENTE §6 et §7 (J-053, J-054)~~ → appliqués le 2026-10-08 en session déverrouillée :
      `scratch_repo` échoue fermé, invariant `HEAD`/branches à la sortie du self-test, GitHub refusé
      au réseau du sandbox (`deniedDomains`), quatre routes du trousseau refusées par la garde.
      Self-test à 427/0 sous sandbox (424 en terminal ou en CI).
- [x] ~~Cédric : `npm run harness:relock` après §6 et §7~~ → fait le 2026-10-08.
- [x] ~~Cédric : relever les permissions réelles du jeton de `GH_TOKEN`~~ → relevées le 2026-10-28
      (J-057) : `mivro-claude`, dépôt `Mivro` seul, sans _Administration_, _Contents_ et _Pull
      requests_ en écriture, expire le 2027-01-26. Il ne peut pas lever la protection, mais peut
      merger une PR verte sous le ruleset (0 approbation). GitHub reste refusé au sandbox (J-057),
      ce qui couvre ce risque depuis la session.
- [ ] Cédric, avant le 2027-01-26 : régénérer le jeton `mivro-claude` (ou le laisser expirer si
      `GH_TOKEN` sort du shell de `claude`).
- [ ] Optionnel, Cédric (J-057) : lancer `claude` sans `GH_TOKEN` ni `GIT_ASKPASS` (lisibles par
      l'agent, inutiles tant que GitHub est refusé), par exemple `env -u GH_TOKEN -u GIT_ASKPASS claude`,
      ou hors du terminal VS Code. Tes commandes `!` utiliseraient alors le jeton du trousseau.
- [x] ~~Session déverrouillée : `EN-ATTENTE.md` §1 (contrôle positif de la sonde réseau du
      self-test)~~ → appliqué au lot 2 du chantier, le 2026-10-12 (`bfe83ba`).
- [ ] Cédric : vérifier dans `/sandbox` qu'aucune approbation de session ne rouvre `github.com`
      (la sonde du self-test le mesure à chaque run sous sandbox).
- [x] ~~EN-ATTENTE §2 et §4 (J-051)~~ → appliqués le 2026-10-05 ; self-test à 395 assertions.
- [x] ~~`npm run harness:relock` après §2 et §4~~ → **FAIT (2026-10-05)**.
- [ ] Première CI : vérifier vert le pas `self-test counts a dead call (J-051)` (preuve Bash 5 de
      J-048), puis passer J-048 RÉSOLU.
- [x] ~~Commit de `harness/en-attente-5-8`, push et PR vers `develop`~~ → mergée par la PR #3 (`7d6c33c`).
- [x] ~~**J-040 lot 1**~~ → mergé dans `develop` le 2026-10-08 (PR #1, `4242ada`).
- [x] ~~**J-040 lot 1 bis**~~ → `compression` 1.8.2 mergé le 2026-10-08 (PR #2), branche du
      harness rebasée, relock fait : stage `push` entièrement vert.
- [x] **J-040 lot 3** : capteur `audit` à avis acceptés, posé le 2026-10-05.
- [x] ~~**J-040 lot 4**~~ : le 2026-10-26, quatre nouveaux avis « high » bloquaient le pre-push. Ils
      sont corrigés dans les plages déclarées, par le lockfile seul : `zod` 4.6.7, `body-parser`
      1.20.9, `launch-editor` 2.14.2, `undici` 6.29.1.
- [x] ~~**J-040 lot 5**~~ : le 2026-11-02, deux nouveaux avis « high » bloquaient le pre-push. Ils
      sont corrigés dans les plages déclarées, par le lockfile seul. `joi` passe en 17.13.9
      (GHSA-4528-x5fx-h6hg). `decode-uri-component` (GHSA-qr28-fpjm-wq7f) était atteint par le deep
      linking `mivro://`, via `query-string` : la mise à jour de `@react-navigation/*` (core 7.24.0,
      qui n'utilise plus `query-string`) le fait disparaître, au lieu de l'accepter.
- [x] ~~**J-040 lot 6**~~ : le 2026-12-03, huit nouveaux avis bloquaient le pre-push de
      `fix/finitions-anonymous-auth`. Ils sont corrigés dans les plages déclarées, par le lockfile
      seul (`npm update ws websocket-driver cross-spawn`, branche `chore/audit-ws-websocket-driver`) :
      `ws` 7.5.14 et 6.2.7, `websocket-driver` 0.8.3 (avec `websocket-extensions` 0.3.0),
      `cross-spawn` 7.1.2. Rien d'accepté dans `scripts/audit-accepted.json`.
- [x] ~~Session déverrouillée : retirer de `scripts/audit-accepted.json` l'avis
      `GHSA-vfj7-8cjw-p6xm`~~ → retiré le 2026-11-02 (lot 5) ; verrou refait par Cédric le même jour (`33a25dd`).
- [x] ~~**J-040 lot 7**~~ : le 2026-12-24, les 5 avis acceptés réexaminés avant leur expiration du
      2027-01-05 (branche `fix/audit-metro-image-size`). metro 0.84.6, par le lockfile seul, ne
      dépend plus de `image-size` : 2 avis fermés. `@grpc/grpc-js` et `domutils` (3 avis) renouvelés
      jusqu'au 2027-04-05.
- [ ] **Avant le 2027-04-05** : réexaminer les 3 avis restants de J-040. Regarder si
      `@react-native-firebase` impose `@firebase/firestore` 4.21.0+ et si `react-native-svg` accepte
      un `css-select` qui utilise `domutils` 4.1.0+ ; sinon le pre-push rougit le 2027-04-06.
- [ ] ⚠️ À SPÉCIFIER AVEC CÉDRIC : montée React Native 0.85 → 0.86+ (ne ferme plus aucun avis de
      J-040 depuis le lot 7) — ADR, rebuild natif, reanimated, worklets, maps, firebase.
- [ ] Merger `develop` dans `main`. La protection est posée depuis le 2026-10-26 par le ruleset
      `protect-develop-main` (au lieu de `scripts/setup-branch-protection.sh`) : `main` et `develop`,
      sans bypass, PR requise (0 approbation), checks `battery`, `security`, `harness-guard`, ni
      force-push ni suppression. `develop` est la branche par défaut (requis par `harness-guard`).
- [x] ~~Première revue réelle~~ → constaté le 2026-10-05 : `.git/mivro-review` écrit après
      l'`APPROVED`, et le pre-commit l'a accepté (commit « EN-ATTENTE §2 et §4 (J-051) », `4f7d1ba` après rebase).
- [x] ~~**J-022** : capteur des affirmations factuelles des docs~~ → RÉSOLU le 2026-11-05 : `docrefs`
      et `docfacts` (2026-11-02), puis `docclaims`, `docmetrics`, `contract` et le test des clés i18n
      (lot D de la finition), modèle vierge du contrat versionné (lot E).
- [x] ~~Finition du harness, lots A à E~~ (EN-ATTENTE §2a, §3, §4, fin de J-022) → commits locaux le
      2026-11-05. `EN-ATTENTE.md` ne garde que les limites assumées (§5 à §7).
- [x] ~~Harness refusé en écriture au noyau~~ → `sandbox.filesystem.denyWrite` posé le 2026-11-05
      (J-064), prouvé dans la session et par le self-test.
- [ ] Optionnel, suggestions de la revue de J-064 (non implémentées) : un capteur qui rougit, en
      session verrouillée, quand `git diff HEAD --name-only` touche un chemin protégé (arbre à
      moitié mis à jour après `pull`/`switch`/`stash` sous le sandbox) ; un hook PostToolUse:Bash qui
      signale `unable to unlink` ou `unable to create file` ; un cas du self-test qui exige que
      chaque chemin du harness au sens de J-045 hors liste soit nommé dans EN-ATTENTE.
- [x] ~~Cédric : `npm run harness:relock` hors Claude Code après la finition~~ → fait le
      2026-11-09 ; J-055 et J-056 passent RÉSOLU.
- [ ] Cédric : commit du verrou, push, PR vers `develop` (label `harness-change`) et fusion si la
      CI est verte.
- [x] **Tests des règles RTDB** — ✅ FAIT (2026-12-03, `test/regles-rtdb-emulateur`, ADR-018) :
      `src/services/infra/realtime/databaseRules.rules.test.ts`, lancée par `npm run test:rules`
      (hors `npm run check`), couvre les cas ci-dessous. Écart au constat d'origine : le
      re-partage par le propriétaire avec la **même** `meta` est **accepté** (les champs figés
      acceptent une valeur identique) ; seul un re-partage avec de nouvelles dates est refusé.
      La suite a trouvé un bug de production, corrigé dans le même lot (J-072) : `publishLocation`
      armait `onDisconnect` sur un nœud absent, refusé à chaque envoi ; la position est
      désormais écrite d'abord, et `leaveSession` attend les envois en vol. Passage de Cédric le
      2026-12-03 : 46/46.
      **Reste à Cédric** : `npm run test:rules` à chaque changement de règles, avant le
      déploiement (le sandbox de l'agent ne peut pas lancer `firebase-tools`). Constat
      d'origine : `databaseRules.test.ts` ne fige que la forme de `database.rules.json`. À évaluer
      sur l'émulateur : lecture et suppression de la session entière acceptées, création
      `update({ meta, members })` acceptée avec et sans `participants` déjà présents, écriture en
      bloc sur une session refusée, partagée ou non (depuis ADR-017, 2026-11-30), nœud frère refusé, et la séquence client
      `createSharedSession` puis `createSharedSession` sur le même id (re-partage, refusé). Et la
      séquence création par A → suppression par A → création par B sur le même id : **acceptée** par
      les règles (`meta` n'existe plus), à figer comme comportement connu ; suppression par B
      **refusée** depuis ADR-017 ; c'est le client qui
      refuse de republier une copie de session partagée (`isSharedCopy`, 2026-11-16). Et la
      séquence suivi F4 actif → suppression de la session par le propriétaire → point GPS
      suivant de l'invité : l'écriture `participants/$pid` recrée un nœud sans `meta`
      (**acceptée** par les règles, et ignorée par la purge `purgeExpiredSessions`) ; c'est le
      client qui arrête le suivi d'une copie terminée (`useRealtimeTracking`, 2026-11-16) — à
      figer avec le nœud absent après la fin distante. Et la séquence suppression de la
      session → jonction de l'invité : côté client, c'est fermé depuis le 2026-11-26 (item
      « Jonction sur une session supprimée », `fix/jonction-session-supprimee` : relecture `null`
      → `not_found`, plus d'`updateMidpoint`, puis `removeMember` ; depuis le 2026-11-30, un
      `updateMidpoint` refusé sur une session supprimée entre-temps mène à la même sortie) ; reste
      à figer sur l'émulateur que `remove()` de `members/$memberId` par son `uid` est
      **accepté** sur une session supprimée
      (les règles acceptent toujours l'écriture orpheline du membre ; un `meta` réduit à
      `{ midpoint, midpointRadius }` sur une session supprimée est **refusé** depuis ADR-017).
      Identité (ADR-017, 2026-11-30), à figer aussi : lecture sans `auth` refusée ; nœud membre ou
      participant créé sous un autre `uid` refusé ; modification du nœud d'un autre refusée ;
      suppression par le propriétaire acceptée ; `ownerUid` réécrit refusé ; `onDisconnect` sans
      `uid` refusé sur un nœud neuf.
      Nouvelle dépendance et Java : décision de Cédric. (P2)

## Harness d'agent (2026-08-21) — points ouverts

Mise en place : capteurs computationnels (`check:arch`, `check:diff`, hooks `PostToolUse` /
`PreToolUse`, pre-push), migration des règles mécanisables de `CLAUDE.md` vers ESLint /
dependency-cruiser / Jest, capteur inférentiel (`reviewer` + `DONE-CONTRACT`).
Détail : `docs/harness/INVENTAIRE.md` · échecs et arbitrages : `docs/harness/JOURNAL-ECHECS.md`.

- [x] ~~**A11Y-001 — le thème échoue WCAG AA sur 15 paires**~~ → **FAIT (2026-08-24)**. Le rebrand
      indigo de `develop` en avait réglé 4 ; les 11 restantes ont été corrigées : `text.success` et
      `text.warning` au step 700, `text.error` sombre au nouveau step 400, remplissages brand et
      danger au step 600, et nouveau token `text.onAccent` (encre) car le teal accent est trop
      lumineux pour porter du blanc (2,17:1 → 7,87:1). `PENDING_DESIGN_DECISION` est vide :
      **44 paires vérifiées, 0 dette** (J-012).
- [x] ~~**A11Y-003 — 46 `accessibilityHint` manquants**~~ → **FAIT (2026-11-16, branche
      `fix/a11y-003-hints`)** (J-013). Liste validée par Cédric élément par élément : hints FR/EN
      posés par `t()` ou par prop, icône d'onglet rendue décorative (le bouton porte déjà le
      libellé), libellé redondant du thème retiré, prop optionnelle sur `EmptyState`, bouton × de
      `ParticipantCard` corrigé (il annonçait le nom et l'adresse, jamais « supprimer »).
      À l'intégration de `develop` (2026-12-10), les hints de `JoinSessionScreen` sont reportés à
      son nouveau chemin `features/Session/screens/`, plus celui de la progressbar de vérification
      née entre-temps (`join.checkingAccessibilityHint`).
- [ ] **Activer `react-native-a11y/has-accessibility-hint` en `error`** : la règle passe à 0
      signalement, mais la config de lint relève du harness → session déverrouillée, Cédric. (P2)
- [x] ~~**Restes relevés pendant A11Y-003**~~ → **FAIT (2026-11-16, branche `fix/a11y-003-hints`)** :
  - `POIMapView` : le libellé du marker POI annonce la catégorie traduite
    (`` t(`categories.${…}`) ``), comme POICard ;
  - `ParticipantCard` : **sans objet** — le `cardLabel` joint deux données (nom, adresse) par une
    virgule, il n'y a aucun mot à traduire ;
  - `POIScreen` : le bouton retour de l'en-tête a ses clés `poi:header.back` / `header.backHint` ;
  - EN : `addressHint`, `useGpsHint` et `profile:avatarPicker.selectHint` passés à la 3ᵉ personne.
- [x] ~~**Libellés de catégorie au singulier** (P3)~~ → ✅ **FAIT (2026-12-14,
      `fix/categorie-singulier`)** : nouvelles clés `poi:categoryName.*` (FR + EN) pour un lieu,
      utilisées par POICard, l'en-tête de POIDetailSheet et les marqueurs de POIMapView ; les
      filtres gardent `categories.*` au pluriel. Capteur `locales.poiCategories.test.ts`. Reste la
      vérification sur appareil (Cédric).
- [x] ~~**Notice GPS de `CreateSessionScreen` non annoncée (A11Y)**~~ → ✅ **FAIT (2026-12-11,
      `fix/a11y-notice-gps`)** : la notice `create-gps-notice`, l'erreur GPS `create-gps-error` et
      l'erreur de midpoint `midpoint-error` sont annoncées par `announceForAccessibility` sur iOS
      et portent `accessibilityLiveRegion="polite"` pour Android, comme sur `JoinSessionScreen`.
      La même erreur rencontrée deux fois de suite est annoncée deux fois sur iOS ; sur Android,
      l'erreur de midpoint, qui reste montée, n'est pas relue si son texte est identique (limite
      acceptée, comme sur la jonction). Reste le test appareil, dont la relecture par TalkBack de
      la notice et de l'erreur GPS, remontées à chaque appui. Relevé sur
      `fix/jonction-invite-fin-de-session` (2026-11-26).
- [x] ~~**DOC-004 inapplicable**~~ → **FAIT (2026-08-24)** : Docusaurus 3 dans `docs-site/` +
      TypeDoc à la racine. `npm run docs` (11 s) régénère l'API depuis les TSDoc puis construit le
      site, liens morts en erreur ; joué en 4ᵉ garde du pre-push. 96 tags `@module` obsolètes
      (`presentation/`, `core/`, `infrastructure/`) réalignés sur les chemins réels (J-011).
- [ ] **E2E Maestro toujours fictif** : `e2e/` est vide alors que 6 scénarios sont documentés dans
      `POLICIES.md`. À écrire, ou à retirer de la doc. (P2)
- [x] ~~**Couplage `components/` → `features/`**~~ → **FAIT (2026-08-24)** : vérification d'usage
      faite, aucun des 6 composants concernés n'était partagé. Les 5 composants POI sont passés dans
      `features/POI/components/` et `AddressAutocomplete` dans `features/Session/components/`. Les
      exemptions `pathNot` de `.dependency-cruiser.js` sont **supprimées**, la règle inter-features
      couvre désormais aussi `components/`, et une règle
      `feature-components-presentational` interdit la DI dans un composant de feature (J-014).
- [x] **Marqueurs live illisibles sur la carte** (J-021, J-067) : corrigé le 2026-11-19
      (`fix/marqueurs-live-contraste`). Le marqueur hors ligne échouait aussi, en clair
      (`border.strong` ≈ 2,2:1 sur la tuile). Le marqueur live n'utilise plus que quatre tokens
      `map.live*`, identiques dans les deux thèmes (≈ 4,4:1 au minimum, sur la tuile claire). Paires du test de contraste
      appliquées le 2026-11-19 (ancien EN-ATTENTE §8). Reste à Cédric : la vérification sur
      appareil en mode sombre.
- [ ] **Règle ESLint « interactive.\* n'est pas un avant-plan »** (J-020) : une règle locale
      interdisant `theme.color.interactive.*` en valeur de `color=` / `tintColor=` / `borderColor`
      attraperait la confusion de rôle qui a produit 12 régressions de contraste. À évaluer : la
      distinction passe parfois par une variable intermédiaire, donc angles morts possibles. (P2)
- [ ] **Molecules mono-feature restantes** : `AvatarPicker` (Profile), `BiometricLockScreen`
      (Biometric), `LiveParticipantsList` + `RealtimeConsentModal` (Sharing), `SessionMapView`
      (Session) vivent encore dans le kit global. Aucune ne viole de règle — à déplacer si on veut
      la taxonomie complète. (P3)
- [ ] **`src/navigations/` branches à exactement 50 %** : pile sur le seuil, donc fragile. Un
      `if` non couvert de plus fera rougir `npm run check`. (P3)
- [ ] **`src/components/organisms/` vide** : la règle `organisms-no-upper` est posée mais sans
      maillon à garder pour l'instant. (P3)

---

## Décisions en attente (input Cédric requis)

- [x] ⚠️ **Avatars F7** : ~~SVG vectoriels custom **ou** emoji-based ?~~ → **tranché : emoji-based** (passe 1, 2026-06-20, ADR-012).
- [ ] ⚠️ **Firebase F4** : projet `mivro-40125` (RTDB europe-west1) **fourni et câblé** (URL/env/rules/`firebase.json`) ; restent les **fichiers de config natifs** (`GoogleService-Info.plist` iOS, `google-services.json` Android), le **déploiement des rules** et `pod install` — voir la checklist « Reste à Cédric » de la section F4. _(Code F4 livré/testé/reviewé ; transport acté ADR-006.)_
- [x] ⚠️ **F5 universal links** : ~~MVP en scheme `mivro://` seul, ou config domaine (AASA/assetlinks) dès maintenant ?~~ → **tranché : scheme `mivro://` seul** pour le MVP (pas d'universal links — exigent domaine vérifié + hébergement AASA/assetlinks). Reportés post-MVP. (F5, 2026-06-20)
- [x] ⚠️ **F8 « compte requis »** : ~~verrou biométrique réservé aux comptes ou ouvert aux guests ?~~ → **tranché (MVP) : opt-in pour TOUT utilisateur, guest inclus** — la contrainte « compte requis » du backlog est relâchée car F6 (Auth) reste bloqué par les comptes dev. **Réversible** : à re-durcir quand F6 existera. Pas d'ADR dédié (décision MVP). (F8, 2026-06-29)
- [ ] ⚠️ **Comptes dev F6** : Google Cloud + Apple Developer prêts ?
- [ ] ⚠️ **PostHog** : VPS d'auto-hébergement provisionné ?
- [x] ⚠️ **Fin de session par le propriétaire (F5)** : ~~quel écran porte le bouton « Terminer la session » ?~~ → **tranché (2026-11-26, « on suit tes recos ») : `MapScreen`**, près de « Partager », avec confirmation native et nouvelle méthode `useSessionShare.endSession` (livré le 2026-11-27, `fix/fin-de-session-proprietaire`).
- [x] ⚠️ **Finitions F5** : ~~Carte et brouillon vide ; jonction vérifiée avant ou après le choix du point de départ ?~~ → **tranché (2026-11-30)** : « brouillon vide = aucune session » (sauf propriétaire qui peut encore terminer la session partagée), et « vérifier avant le choix » (fail-open sur erreur de lecture). Détail : items cochés de la « Dette technique connue ».
- [x] ⚠️ **Firebase Anonymous Auth** : ~~identité, clés ou champ `uid`, lecture, midpoint, moment de connexion, sessions existantes ?~~ → **tranché (2026-11-30, « on suit tes recos »)** : dix décisions consignées dans ADR-017 (champ `uid`, `meta.ownerUid`, connexion paresseuse, lecture `auth != null`, midpoint ouvert aux connectés, `sessions` vidé au déploiement).
- [ ] ⚠️ **Capteur `locales.keys` et `useTranslation()` sans namespace** : autoriser `const { i18n } = useTranslation()` dans le capteur, ou garder `src/i18n/currentLanguage.ts` ? Détail : item P3 de la « Dette technique connue » (2026-11-30, `fix/finitions-f5`).
- [x] ~~⚠️ **Bundle id** : iOS reste `com.cedricpineau.midpoint`~~ → **obsolète (vérifié 2026-08-24)** : les deux plateformes sont sur `com.cedricpineau.mivro`. La migration a déjà eu lieu.
