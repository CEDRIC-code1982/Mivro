# POLICIES.md — Mivro

> Politiques et références extraites de `CLAUDE.md` lors de la mise en place du
> harness d'agent (2026-08-21). **Rien n'a été supprimé, tout a été déplacé ici.**
>
> `CLAUDE.md` ne garde que ce qu'aucun outil ne peut vérifier. Les règles
> mécanisables vivent désormais dans `.eslintrc.js`, `.dependency-cruiser.js`,
> `jest.config.js`, `scripts/check-diff.sh` et les hooks `.claude/settings.json`.
> Voir `docs/harness/INVENTAIRE.md` pour la répartition complète.

---

## STATE MANAGEMENT

Pattern retenu : **Zustand + TanStack Query**
Pourquoi pas Redux : trop verbeux pour solo dev, même avec RTK.

### Zustand — état client global

| Store                 | Rôle                                            |
| --------------------- | ----------------------------------------------- |
| `useSessionStore`     | Session en cours (participants, midpoint, POIs) |
| `useAuthStore`        | Utilisateur connecté / guest                    |
| `useRealtimeStore`    | Positions GPS temps réel des participants       |
| `usePreferencesStore` | Dark mode, langue, biométrie (persisted MMKV)   |

Règles :

- Un store par domaine (pas un god-object)
- Actions explicites (setMidpoint, addParticipant)
- Sélecteurs mémoïsés
- Types stricts, zéro any

### TanStack Query — état serveur/async

| Hook               | Cache | Retry |
| ------------------ | ----- | ----- |
| `useGeocodeQuery`  | 1 min | 2x    |
| `usePOIQuery`      | 5 min | 2x    |
| `useETAQuery` (V1) | 30s   | 2x    |

Règles :

- QueryClient configuré dans `di/container.ts`
- Invalidation après changement de session
- Erreurs catchées et remontées à l'UI

---

## STORAGE

| Type de donnée                   | Storage                   | Raison                                 |
| -------------------------------- | ------------------------- | -------------------------------------- |
| Auth tokens (JWT, refresh)       | **react-native-keychain** | Secure enclave / Keystore              |
| Préférences utilisateur          | **MMKV**                  | Rapide, persisté, supporte chiffrement |
| Cache POI / géocodage            | **MMKV**                  | Performance > AsyncStorage             |
| Photos profil (binaire local)    | FileSystem                | MVP local, S3 en V1                    |
| Sessions complétées (historique) | **AsyncStorage**          | Volume modéré, non sensible            |

⚠️ AsyncStorage **non chiffré** sur Android par défaut → ne JAMAIS y stocker de secrets.

---

---

## OBSERVABILITÉ

### Sentry — Crash reporting

- Initialisation dans `App.tsx` (ou `index.js`)
- Port `ICrashReporter` → `SentryCrashReporter`
- `beforeSend` : scrubber les coordonnées GPS, emails, tokens
- Source maps uploadées en CI sur build release
- Échec attendu ≠ défaut (2026-12-14) : un échec que l'adapter fabrique lui-même pour un cas
  prévu (refus hors ligne, délai dépassé) ne part pas en événement `error`. Breadcrumb seul quand
  le cas est ordinaire (fin de session hors ligne), événement `warning` quand il reste utile de le
  compter (jonction refusée hors ligne, serveur muet au-delà du délai). Une erreur brute venue du
  SDK ou du réseau garde son événement `error`. Une même erreur n'est reportée qu'une fois.
  Appliqué au partage de session (`FirebaseSessionShareService`) ; Overpass et Nominatim restent
  à aligner (TODO P4).

### PostHog auto-hébergé — Analytics produit

- Instance auto-hébergée (RGPD compliant, données EU)
- Port `IAnalyticsService` → `PostHogAnalytics`
- Events trackés : feature usage, parcours utilisateur, erreurs UX
- **JAMAIS** : positions GPS exactes, identités, contenus utilisateur
- Opt-out utilisateur respecté (paramètre dans usePreferencesStore)

---

## LOCALISATION TEMPS RÉEL

Backend : Firebase Realtime Database (free tier MVP)
Lib GPS : @react-native-community/geolocation
Lib background (V1) : react-native-background-geolocation

### Projet Firebase (F4 — câblé 2026-06-20)

- **Projet** : `mivro-40125` — Realtime Database région **europe-west1** (EU → RGPD OK).
- **URL** : `https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/` exposée via `FIREBASE_DATABASE_URL` (`.env` / `.env.example`, typée `react-native-config`). **Publique, pas un secret.**
- ⚠️ Une instance RTDB **hors `us-central1`** exige l'URL explicite : `FirebaseRealtimeService.db()` fait `getDatabase(getApp(), url)` (fallback `getDatabase(getApp())` si vide).
- **Rules** : `database.rules.json` (+ `database.rules.README.md`) ; `firebase.json` → `database.rules.json`. Racine fermée ; depuis le 2026-11-30, identité anonyme Firebase exigée (ADR-017) : lecture `auth != null`, champ `uid` immuable dans chaque membre et participant, `meta.ownerUid` immuable, suppression de la session par le seul propriétaire. Depuis le 2026-12-03 (ADR-019) : index `sessions/{id}/memberUids/{uid}` = `memberId`, midpoint écrit par le propriétaire ou un membre indexé, `meta` réécrite par son seul propriétaire.
- **Code + rules prêts.** Restent à Cédric : `GoogleService-Info.plist` (iOS) + `google-services.json` (`android/app/`), déploiement des rules (`firebase deploy --only database`), `pod install`. Voir `docs/context/TODO.md`. _(⚠️ obsolète : les deux fichiers de config sont en place depuis le 2026-08-24 ; il ne reste que `firebase deploy --only database` — voir `RUNBOOK.md > Configuration Firebase`.)_

### Structure Firebase

```
sessions/{sessionId}/participants/{participantId}/
  uid         : string (identité anonyme, immuable — ADR-017)
  latitude    : number
  longitude   : number
  updatedAt   : timestamp (serverTimestamp)
  speed       : number (km/h)
  heading     : number (0-360°)
  isOnline    : boolean
```

### Port IRealtimeService

- `subscribeToSession(sessionId, onUpdate) → unsubscribe`
- `publishLocation(sessionId, participantId, location)`
- `leaveSession(sessionId, participantId)`

### Optimisations batterie (obligatoires)

- Update GPS 5s si speed > 5 km/h
- Update 30s si à l'arrêt
- Désactivation si app en arrière-plan (MVP)
- Background tracking en V1

---

---

## TESTS

### Seuils bloquants en CI

| Couche                                                                         | Seuil |
| ------------------------------------------------------------------------------ | ----- |
| `src/entities/` `src/services/domain/` `src/services/utils/` `src/theme/`      | 90%   |
| `src/services/infra/`                                                          | 70%   |
| `src/features/` `src/components/` `src/state/` `src/hooks/` `src/navigations/` | 50%   |
| Global                                                                         | 70%   |

### Règles

- Chaque UseCase = 1 fichier `*.test.ts` dédié
- Stores Zustand testés via actions + sélecteurs
- TanStack Query testé avec QueryClient de test
- Firebase mocké via `IRealtimeService` (port)
- jest-mock-extended pour mocks typés (zéro any)

### E2E Maestro

```
create-session.yaml     | search-poi.yaml
share-session.yaml      | auth-biometric.yaml
realtime-tracking.yaml  | eta-display.yaml
```

---

---

## DOCUMENTATION

```
docs-site/docs/
├── intro.md
├── architecture/
│   ├── overview.md
│   ├── phase-1-mobile.md
│   ├── phase-2-auto-carplay.md
│   └── phase-3-watch.md
├── guides/
│   ├── getting-started.md
│   ├── swap-api-provider.md
│   ├── add-new-screen.md
│   ├── add-new-poi-category.md
│   ├── add-new-language.md
│   ├── realtime-setup.md
│   ├── design-system.md
│   └── accessibility.md
├── adr/
│   ├── ADR-001-nominatim-vs-google.md
│   ├── ADR-002-clean-architecture.md
│   ├── ADR-003-expo-vs-rn-cli.md
│   ├── ADR-004-guest-first-auth.md
│   ├── ADR-005-zustand-vs-redux.md
│   ├── ADR-006-firebase-realtime.md
│   ├── ADR-007-new-architecture.md
│   ├── ADR-008-mmkv-storage.md
│   ├── ADR-009-external-apis-scaling.md
│   ├── ADR-010-sentry-posthog.md
│   ├── ADR-011-rename-midpoint-to-mivro.md
│   ├── ADR-012-emoji-avatars-vs-svg.md
│   ├── ADR-013-profile-photo-filesystem-vs-base64.md
│   ├── ADR-014-feature-first-services-layout.md
│   ├── ADR-015-feature-local-components.md
│   ├── ADR-016-harness-trust-boundary.md
│   ├── ADR-017-firebase-anonymous-auth-rtdb.md
│   ├── ADR-018-rtdb-rules-emulator-tests.md
│   └── ADR-019-rtdb-member-uids-index.md
└── api/                       # Généré par TypeDoc
```

### Format ADR

```
# ADR-XXX : Titre
Date     : YYYY-MM-DD
Statut   : Accepté | Supersédé | Déprécié
Contexte : Pourquoi cette décision
Décision : Ce qui a été choisi
Raisons  : Arguments retenus
Compromis: Trade-offs acceptés
Alternatives écartées : Avec raisons
```

---

## RGPD

- Consentement GPS AVANT tout accès localisation
- Consentement partage temps réel EXPLICITE et SÉPARÉ :
  _"Acceptes-tu de partager ta position avec les participants ?"_
- Position Firebase supprimée à la fin de chaque session
- Aucune position stockée en base persistante
- Suppression compte = clear MMKV + AsyncStorage + Keychain + Firebase
- Liens de partage expirables : 24h guest / 7j compte
- PostHog auto-hébergé → données EU
- Sentry → scrubber des données sensibles dans `beforeSend`

---

---

## ROADMAP MACRO (post-MVP — référence)

### Phase 1 MVP (S01-S12)

| Semaines | Livrable                                                                     |
| -------- | ---------------------------------------------------------------------------- |
| S01-02   | Setup complet (infra + stores + Firebase + Sentry + PostHog + Design System) |
| S03-04   | Saisie + Geocoding Nominatim                                                 |
| S05-06   | Midpoint + Carte statique react-native-maps                                  |
| S07-08   | POI Overpass + toggle liste/carte                                            |
| S09-10   | Temps réel Firebase + carte participants + vue liste a11y                    |
| S11      | Partage deep link                                                            |
| S12      | Profil + Biométrie + 70% coverage + TestFlight + Play Beta                   |

### Phase 2 V1

Background GPS | ETA OSRM | Géofencing | Tablette | ES+DE | S3

### Phase 3

Android Auto + CarPlay (ADR obligatoire avant)

### Phase 4

watchOS + WearOS (ADR obligatoire avant)

### Phase 5

Monétisation

---

---

## PROPOSITIONS D'AMÉLIORATIONS (proactif)

Format imposé :

```
💡 AMÉLIORATION : [titre]
   Contexte    : [pourquoi maintenant]
   Proposition : [quoi faire]
   Effort      : XS | S | M | L | XL
   Impact      : Faible | Moyen | Élevé
   Cible       : MVP | V1 | V2 | Hors scope
```

Domaines à surveiller :
Performance · Sécurité · A11y · UX · Architecture · Tests · i18n
TypeScript · Documentation · Batterie (GPS) · Coût Firebase · Vie privée

### Code Review en fin de feature

- **JUNIOR** : explication pas à pas
- **SENIOR** : trade-offs, architecture, maintenabilité

---

## ROADMAP DÉTAILLÉE — archive de `CLAUDE.md` v8.9

> La liste vivante est `docs/context/TODO.md` ; les blockers externes sont dans
> `docs/context/RUNBOOK.md` ; l'historique livré est dans `docs/context/PROGRESS.md`.
> Ce qui suit est conservé tel quel pour ne rien perdre du détail par feature.

## ROADMAP COMPLÈTE (jusqu'à finalisation MVP)

### ✅ Fait

| Sprint  | Livrable                                                                                                  | Commit(s) clés                          |
| ------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| S01-02  | Setup RN, navigation, stores Zustand+MMKV, Sentry                                                         | `7cdacc9` `c8dcb29` `a1065f2` `0e92689` |
| S03-04  | Geocoding Nominatim + Geolocation GPS + reverse                                                           | `593ae51` `1ff8ad6`                     |
| F1      | Saisie 2-5 points + autocomplete + GPS (CreateSessionScreen)                                              | `0e2db7c`                               |
| F2      | Midpoint (centroïde + rayon) + carte react-native-maps                                                    | `cf70fce` `eb022c9`                     |
| F3      | POI Overpass + écran liste/carte toggle                                                                   | `0bca95f` `4804539`                     |
| QA P0   | Fix 7 bugs critiques device QA                                                                            | `f520911`                               |
| QA P1   | Accessibilité & robustesse (VoiceOver, erreurs réseau, GPS)                                               | `786a4e9` `ed7b0ee` `c01e29c`           |
| F7 (P1) | Profil : `displayName` + 20 avatars emoji (passe 1)                                                       | `0ade2e2`                               |
| F7 (P2) | Profil : photo (picker + FileSystem) — F7 complète (ADR-013)                                              | `ebf1215`                               |
| F4      | Temps réel Firebase (RTDB) — code+rules+projet EU câblés, testé, reviewé                                  | `1c73eeb` `c9a76d1` (2026-06-29)        |
| F5      | Partage de session — deep link `mivro://` + join collaboratif live, testé 1021, reviewé                   | `d112edb` (2026-06-29)                  |
| F8      | Biométrie — verrou Face ID/Touch ID opt-in (guest inclus), anti-lockout double filet, testé 1133, reviewé | non commité (2026-06-29)                |
| ADR     | ADR rattrapage — ADR-001→005, 007→010 et 014 écrits ; série ADR-001→016 complète depuis 2026-10-05        | `3eaa6d4` (2026-07-14)                  |

Atoms livrés : `Text`, `Screen`, `TabBarIcon`, `CategoryChip`, `Avatar`
Molecules livrés : `ParticipantCard`, `EmptyState`, `AddressAutocomplete`, `AvatarPicker`, `SessionMapView`, `POICard`, `POIDetailSheet`, `POIListView`, `POIMapView`, `POIScreenHeader`

> ⚠️ Divergence à corriger : le README/anciennes notes mentionnaient des atoms `Button`/`Input`/`IconButton`/`Card`/`Spinner` — **ils n'existent pas encore**. À créer au besoin via le skill `create-atom`.

### 🔜 Sprint en cours / suivant — plus aucune feature sans blocker

**F8 Biométrie** ✅ (2026-06-29) : **code complet, testé (1133 tests) + reviewé APPROVED** (1 tour : 1 bloquant + 1 majeur + 2 mineurs corrigés). Non commité. Verrou **Face ID / Touch ID / empreinte**, **opt-in pour TOUT utilisateur (guest inclus)** — « compte requis » relâché car F6 bloqué (réversible quand F6 existera). Port `IBiometricService` + adapter `KeychainBiometricService` (secret sentinelle `BIOMETRY_ANY_OR_DEVICE_PASSCODE`, jamais loggé) + hook `useBiometricLock` (re-lock background/inactive + active ; **anti-lockout double filet** : fallback passcode device + échappatoire applicative) + molecule `BiometricLockScreen` (overlay) + gate `BiometricLockGate` dans `App.tsx` + toggle `ProfileScreen`. i18n `biometric` FR+EN ; natif iOS `NSFaceIDUsageDescription` + Android `USE_BIOMETRIC`. ⚠️ Restent à Cédric : tests device (Face ID/Touch ID, fallback passcode, échappatoire, masquage app-switcher) — voir `docs/context/TODO.md`.
**F5 Partage de session** ✅ (2026-06-29, `d112edb`) : deep link **`mivro://session/{id}`** + **join collaboratif live** ; étend le modèle Firebase F4 (`meta` + `members`). ⚠️ Restent à Cédric : redéployer les rules étendues, `pod install`, rebuild natif, tester le deep link + join multi-devices.
**F4 Temps réel Firebase** ✅ (2026-06-29, `1c73eeb` `c9a76d1`) : transport tranché = Firebase RTDB (**ADR-006**), projet EU `mivro-40125` (europe-west1, RGPD OK) câblé. ⚠️ Restent à Cédric : `GoogleService-Info.plist` (iOS) + `google-services.json` (Android), déploiement des rules, `pod install`. _(⚠️ obsolète : les deux fichiers de config sont en place depuis le 2026-08-24 ; il ne reste que `firebase deploy --only database` — voir `RUNBOOK.md > Configuration Firebase`.)_
**F7 Profil entièrement livrée** ✅ (`0ade2e2` + `ebf1215`) : avatars emoji (ADR-012) + photo FileSystem (ADR-013). Reste la **vérif device**.
**Plus aucune feature livrable sans blocker externe** : il ne reste que **F6 Auth** (comptes dev Google/Apple), **PostHog** (VPS auto-hébergé) et **Beta TestFlight/Play** (signing + clés prod) — toutes en ⚠️ PAUSE OBLIGATOIRE. L'**ADR rattrapage** est fait (2026-07-14, `3eaa6d4`) : la série ADR-001→016 est complète.
⚠️ Restent à re-vérifier sur device (QA P1) : layout Dynamic Type 200 % et champ fantôme F1 (fixes posés).

### 📋 Backlog priorisé

Ordre recommandé : **Fix QA P1 → F7 → F4 → F5 → F8 → F6 → ADR → PostHog → Beta**. _(Fix QA P1, F7, F4, F5, **F8 et ADR rattrapage faits** — F4/F5/F8 attendent la vérif device par Cédric. Il ne reste que des features à blocker externe : F6 comptes dev, PostHog VPS, Beta signing.)_
Pour chaque feature : objectif · couches · composants · dépendances · décisions tranchées · done · complexité.

---

#### Fix QA P1 — Accessibilité & robustesse

- **Objectif** : corriger les 5 bugs P1 du QA device.
- **Couches** : presentation (a11y, layout), infrastructure (mapping erreurs réseau).
- **Tâches** :
  - VoiceOver Map : annoncer la carte (`accessibilityLabel`) + rendre le bouton "Vue liste" accessible (A11Y-003/006).
  - Layout texte 200% : fixer les cassures de mise en page (A11Y-004).
  - Message erreur réseau Nominatim : distinguer "erreur réseau" de "aucun résultat" (ERR-001/003).
  - EmptyState "aucun résultat" caché par un autre texte → fixer z-index / layout.
  - GPS mode avion : afficher une erreur si le reverse geocode échoue (ERR-001).
- **Done** : les 5 points validés, `npm run check` vert, cas testés.
- **Complexité** : S (M pour VoiceOver Map).

#### F7 — Profil — ✅ FAIT (2026-06-20, passes 1 & 2 ; ADR-012 + ADR-013 ; reste vérif device)

- **Objectif** : permettre à l'user de personnaliser son identité. `ProfileScreen.tsx` (232 l.) existe déjà → enrichir, pas créer de zéro.
- **Couches** : presentation (principalement) + `UpdateProfileUseCase` (core).
- **Composants à créer** : grille avatars (atom/molecule), intégration photo picker, édition `displayName`.
- **Avatar** : grille de 20 avatars prédéfinis (SVG ou emoji-based).
- **Photo** : photo picker (`react-native-image-picker`), resize 200×200, stockée FileSystem (cf. STORAGE).
- **Nom** : édition `displayName` → update `useAuthStore`.
- **Dépendances** : `react-native-image-picker` (permissions caméra/galerie iOS + Android).
- **Décisions tranchées** : avatars prédéfinis EN PLUS de la photo optionnelle.
- **Done** : profil éditable, persisté MMKV, avatar affiché dans `ParticipantCard`.
- **Complexité** : M.

#### F4 — Temps réel Firebase (S09-10) — ✅ FAIT (2026-06-20 ; code+tests+review APPROVED ; ADR-006 ; projet Firebase EU `mivro-40125` câblé ; reste fichiers config natifs + déploiement rules + pod install par Cédric)

- **Objectif** : voir les positions GPS live des participants sur la carte.
- **Couches** : core (`IRealtimeService` port + `TrackParticipantsUseCase` + entité `RealtimeParticipant`), infrastructure (`FirebaseRealtimeService` → `src/services/infra/realtime/`), presentation (`useRealtimeStore`).
- **Store** : `useRealtimeStore` (Zustand, **NON persisté** — RGPD).
- **Dépendances** : `@react-native-firebase/app` + `@react-native-firebase/database`.
- **Décisions tranchées** : Realtime Database (pas Firestore) pour le MVP ; positions éphémères ; TTL court ; suppression en fin de session ; opti batterie (5s en mouvement / 30s à l'arrêt / off en background — cf. LOCALISATION TEMPS RÉEL).
- **Done** : 2 devices voient leurs positions bouger en temps réel ; vue liste a11y alternative (A11Y-006).
- **Complexité** : L.
- **⚠️ Reste à Cédric** (PAUSE « transport » levée, projet `mivro-40125` EU câblé) : enregistrer les apps iOS/Android dans la Console → `GoogleService-Info.plist` (iOS) + `google-services.json` (`android/app/`), déployer les rules (`firebase deploy --only database`), `pod install`. _(⚠️ obsolète : les deux fichiers de config sont en place depuis le 2026-08-24 ; il ne reste que `firebase deploy --only database` — voir `RUNBOOK.md > Configuration Firebase`.)_

#### F5 — Partage deep link (S11) — ✅ FAIT (2026-06-20 ; code + tests 1021 + review APPROVED ; reste device par Cédric)

- **Objectif** : inviter des amis à rejoindre une session.
- **Couches** : core (`SharedSession`, `ISessionShareService`, `ShareSessionUseCase` + `JoinSessionUseCase`), infrastructure (`FirebaseSessionShareService` → RTDB EU, étend le modèle F4), presentation (`useSharedSessionStore`, `useSessionShare`, `useSharedSessionSync`, `JoinSessionScreen`, `navigation/linking.ts`).
- **Deep linking** : scheme **`mivro://`** ; config `@react-navigation` linking + natif (iOS `CFBundleURLTypes`, Android `<intent-filter>`).
- **Décisions tranchées** : lien valide 24h (guest) / 7j (compte) — cf. RGPD ; join = **participant collaboratif** (midpoint recalculé) → session live ; **scheme `mivro://` seul, pas d'universal links au MVP** (AASA/assetlinks reportés — exigent domaine vérifié + hébergement ; consigné en dette `docs/context/TODO.md`, pas d'ADR dédié — décision MVP réversible).
- **Done** : ouvrir `mivro://session/{id}` rejoint la session ✅.
- **Complexité** : M.
- **⚠️ Reste à Cédric** : redéployer les rules étendues (`firebase deploy --only database`), `pod install`, rebuild natif, tester l'ouverture du lien (`xcrun simctl openurl booted mivro://session/<id>` / `adb shell am start -a android.intent.action.VIEW -d "mivro://session/<id>"`) + join multi-devices + recalcul live + suppression en fin de session.

#### F8 — Biométrie (S12) — ✅ FAIT (2026-06-29 ; code + tests 1133 + review APPROVED ; reste vérif device par Cédric)

- **Objectif** : protéger l'accès à l'app par Face ID / Touch ID / empreinte.
- **Couches** : core (port `IBiometricService` + `BiometricError`/types), infrastructure (`KeychainBiometricService` → `src/services/infra/security/`), presentation (hook `useBiometricLock`, molecule `BiometricLockScreen`, gate `BiometricLockGate` dans `App.tsx`, toggle `ProfileScreen`) + `usePreferencesStore.biometricEnabled` (flag MMKV).
- **Dépendances** : `react-native-keychain` (déjà installé) — secret sentinelle `ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE` + `WHEN_UNLOCKED_THIS_DEVICE_ONLY` (jamais loggé).
- **Décisions tranchées** : opt-in ; **« compte requis » relâché → ouvert à TOUT utilisateur (guest inclus)** car F6 bloqué — **réversible** quand F6 existera (pas d'ADR dédié, décision MVP). Anti-lockout **double filet** (fallback passcode device natif + échappatoire applicative `disableLockAndContinue` après 3 échecs / auto-désactivation si biométrie indispo). Re-lock dès `inactive`/`background` (masque l'app-switcher) ET au retour `→ active`.
- **Done** : toggle dans Profile + déverrouillage biométrique au lancement + re-lock au retour d'arrière-plan ✅. DI câblé, i18n `biometric` FR+EN, natif iOS `NSFaceIDUsageDescription` + Android `USE_BIOMETRIC`. ~140 tests / **1133** au total, reviewé APPROVED (1 tour).
- **Complexité** : S.
- **⚠️ Reste à Cédric** : tests device (Face ID / Touch ID / empreinte, fallback passcode device, échappatoire anti-lockout, masquage app-switcher) — voir `docs/context/TODO.md`. Dette P3 : edge iOS re-lock parasite `→active` sur `previous==='inactive'` (alerte permission Face ID au 1er run) à vérifier device.

#### F6 — Auth Google / Apple

- **Objectif** : connexion via Google / Apple Sign-In. Signatures no-op déjà présentes dans `useAuthStore`.
- **Couches** : presentation + `useAuthStore` + éventuel usecase d'auth.
- **Dépendances** : `@react-native-google-signin/google-signin` + `@invertase/react-native-apple-authentication`.
- **Décisions tranchées** : guest-first conservé (cf. ADR-004) ; auth optionnelle.
- **Done** : login Google + Apple fonctionnels, état persisté.
- **Complexité** : M.
- **⚠️ PAUSE OBLIGATOIRE** : comptes développeur requis (Google Cloud OAuth client + Apple Developer / Sign in with Apple capability).

#### ADR rattrapage — ✅ FAIT (2026-07-14, `3eaa6d4`)

- **Objectif** : documenter rétroactivement les décisions déjà prises.
- **Fait** : ADR-001 → ADR-005 et ADR-007 → ADR-010 écrits le 2026-07-14 (`3eaa6d4`), avec ADR-014 ; ADR-006 (F4), ADR-011, ADR-012 et ADR-013 existaient déjà ; ADR-015 (2026-08-24), ADR-016 (2026-10-05) et ADR-017 (2026-11-30, Firebase Anonymous Auth) ont suivi, puis ADR-018 et ADR-019 (2026-12-03, règles RTDB : tests sur l'émulateur, index `memberUids`). La série ADR-001 → ADR-019 est complète dans `docs-site/docs/adr/` (arborescence : section DOCUMENTATION). Détail : `docs/context/PROGRESS.md` > « ADR rattrapage ».
- **Format** : voir DOCUMENTATION > Format ADR.

#### PostHog analytics

- **Objectif** : analytics produit RGPD-compliant.
- **Couches** : core (`IAnalyticsService` port), infrastructure (`PostHogAnalytics` → `src/services/infra/analytics/`), presentation (opt-out dans `usePreferencesStore`).
- **Décisions tranchées** : auto-hébergé (VPS, données EU) ; JAMAIS de GPS exact / identités / contenus ; opt-out respecté.
- **Done** : events feature-usage trackés, opt-out fonctionnel.
- **Complexité** : M.
- **⚠️ PAUSE OBLIGATOIRE** : setup infra serveur (instance PostHog auto-hébergée + clé projet).

#### TestFlight + Play Beta (S12)

- **Objectif** : distribution beta iOS + Android.
- **Tâches** : clé API Google Maps Android production, build signing, provisioning profiles, upload stores.
- **Done** : build distribuable sur TestFlight + Play Console (piste interne), coverage global ≥ 70%.
- **Complexité** : L.
- **⚠️ PAUSE OBLIGATOIRE** : secrets de signing + clés API prod.

---
