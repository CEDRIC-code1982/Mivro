# PROGRESS.md — Mivro

> Journal de progression. Mis à jour à la fin de CHAQUE feature (cf. CLAUDE.md > AUTO-MAINTENANCE).
> Dernière mise à jour : 2026-12-24 (avis d'audit : metro 0.84.6, 3 avis renouvelés).
> Avant : 2026-12-14, échecs `network` attendus du partage : moins de bruit Sentry.
> Avant : 2026-12-14, libellé de catégorie au singulier pour un lieu.
> Avant : 2026-12-11, messages de l'écran de création annoncés au lecteur d'écran.
> Avant : 2026-12-10, bouton « Réessayer » sur l'erreur de recherche POI.
> Avant : 2026-12-10, garde de la jonction : hors ligne et délai de 15 s.
> Avant : 2026-12-10, robustesse F5 : re-jonction d'un membre non indexé, fin de session sans midpoint.
> Avant : 2026-12-10, intégration de `develop` dans `fix/a11y-003-hints`.
> Avant : 2026-12-07, intégration de `fix/ios-sdk-27` dans `develop`, journal renuméroté J-076 et J-077 ;
> pods iOS en frameworks statiques pour FirebaseAuth, J-078. Avant : 2026-12-04, finitions de docs
> obsolètes. Avant : 2026-12-03, index `memberUids`, ADR-019 ; tests des règles RTDB sur
> l'émulateur, ADR-018 ; correctif `publishLocation`, J-072.

## Avis d'audit acceptés (2026-12-24, branche `fix/audit-metro-image-size`)

Les 5 avis de `scripts/audit-accepted.json` expiraient le 2027-01-05 ; le pre-push aurait rougi le
lendemain (J-040, lot 7).

- **Corrigés** : les 2 avis `image-size`. metro passe de 0.84.3 à 0.84.6 par le lockfile seul et ne
  dépend plus de ce paquet. `package.json` ne change pas. Sur une copie du projet, les bundles
  release iOS et Android sont identiques à l'octet près avant et après.
- **Renouvelés jusqu'au 2027-04-05** (décision de Cédric) : `@grpc/grpc-js` et les 2 avis
  `domutils`. Aucune version corrigée n'est atteignable et ce code n'est jamais chargé par l'app.
- **Reste à Cédric** : démarrer le serveur Metro (`npm start`) et lancer l'app une fois avec
  metro 0.84.6 ; le sandbox de l'agent ne peut pas ouvrir de port.

## Échecs `network` attendus du partage (2026-12-14, branche `fix/sentry-bruit-hors-ligne`)

Reste P4 du TODO : chaque refus hors ligne de `FirebaseSessionShareService` (jonction, fin de
session) partait dans Sentry en événement `error`, comme une vraie panne.

- **Adapter** : sous-classe privée `ExpectedNetworkError` (code `network`, même `name`, non
  exportée ; port et domaine inchangés), levée par `assertConnected` et par le délai de 15 s de
  `deleteSharedSession`. `report` la lit : fin de session refusée hors ligne → breadcrumb `share`
  (niveau `info`), plus d'événement ; jonction refusée hors ligne (`ensureConnected`) et délai
  dépassé → événement de niveau `warning`. Les erreurs Firebase brutes classées `network` par
  `mapError` gardent leur événement `error` (hors ligne, RTDB ne rejette pas).
- **Double report** : `invalid_data` lu par `fetchSharedSession` partait deux fois (dans
  `parseSession`, puis dans le `catch`, car `mapError` rend une `SessionShareError` telle quelle).
  `report` garde un `WeakSet` des erreurs déjà reportées. Le chemin `subscribeToSharedSession`
  garde son report unique.
- **Hors périmètre** : `FirebaseRealtimeService` ne fabrique aucune erreur `network` ; Overpass et
  Nominatim, qui envoient aussi le hors ligne en `error`, ont leur item P4. Règle générale ajoutée à
  `POLICIES.md` (Observabilité).
- **Tests** : les cas hors ligne et délai vérifient le breadcrumb ou le niveau `warning` ; deux
  nouveaux cas (erreur Firebase brute « Client is offline » toujours reportée en `error`,
  `invalid_data` reçu par un abonnement reporté une fois).
- **Reste à Cédric** : vérifier dans Sentry, après une fin de session hors ligne, qu'un breadcrumb
  remplace l'événement, et que la jonction refusée hors ligne arrive en `warning`.

## Libellé de catégorie au singulier (2026-12-14, branche `fix/categorie-singulier`)

Reste P3 du TODO : un seul lieu s'affichait et s'annonçait « Le Comptoir, Cafés », car les
composants réutilisaient `poi:categories.*`, les libellés au pluriel des filtres.

- **Clés** : nouveau bloc `poi:categoryName.<catégorie>` en FR et en EN, une clé par valeur de
  `POICategorySchema` (« Restaurant », « Café », « Parc »… ; `sport` devient « Salle de sport » /
  « Sports center », puisqu'il couvre `leisure=fitness_centre` et `leisure=sports_centre`).
- **Composants** : `POICard` (texte et libellé d'accessibilité), l'en-tête de `POIDetailSheet` et
  le libellé d'accessibilité des marqueurs de `POIMapView` passent sur `categoryName.*`. Les
  filtres de `POIScreenHeader` gardent `categories.*` au pluriel. Les commentaires de `POICard.tsx`
  et `POIDetailSheet.tsx` sont passés en anglais.
- **Tests** : nouveau capteur `src/i18n/locales.poiCategories.test.ts` (36 cas : `categoryName.*`
  et `categories.*` présents et non vides pour chaque catégorie, dans les deux langues), car
  `locales.keys.test.ts` ne voit pas les clés construites à l'exécution. Les tests de `POICard`,
  `POIDetailSheet` et `POIMapView` attendent le singulier.
- **Reste à Cédric** : vérification sur appareil (liste, fiche, marqueur avec VoiceOver).

## Messages de l'écran de création annoncés (2026-12-11, branche `fix/a11y-notice-gps`)

Reste P3 du TODO : sur `CreateSessionScreen`, la notice « adresse non résolue » n'était annoncée
ni sur iOS ni sur Android, alors que celle de la jonction l'est. L'erreur GPS et l'erreur de
midpoint du même écran avaient le même défaut et sont traitées dans le même lot.

- **iOS** : VoiceOver ignore `accessibilityLiveRegion`. Un `useEffect` par message (notice GPS,
  erreur GPS, erreur de midpoint) appelle `AccessibilityInfo.announceForAccessibility` quand
  `Platform.OS === 'ios'`, sur le modèle de `JoinSessionScreen`. Les effets dépendent de l'objet
  d'état et non du seul texte : les hooks posent un nouvel objet à chaque échec, si bien que la
  même erreur rencontrée deux fois de suite est annoncée deux fois.
- **Android** : le `Text` de chaque message porte `accessibilityLiveRegion="polite"`. L'erreur de
  midpoint reste montée : une seconde erreur au texte identique n'est pas relue (limite acceptée,
  comme sur la jonction). La notice et l'erreur GPS sont démontées puis remontées à chaque appui :
  reste à vérifier sur appareil que TalkBack lit une live region qui apparaît déjà remplie (même
  motif conditionnel que `MapScreen` et `ProfileScreen`).
- **Limite connue** (revue du lot) : les effets dépendent aussi du texte traduit, si bien qu'un
  changement de langue pendant qu'un message est affiché le fait relire, même depuis un autre
  onglet. Comportement identique à `JoinSessionScreen`, accepté.
- **Texte annoncé** : chaque message est calculé une fois et sert à l'affichage comme à l'annonce,
  si bien que les deux ne peuvent pas diverger. Les testID (`create-gps-notice`,
  `create-gps-error`, `midpoint-error`) sont inchangés. Les commentaires du fichier sont passés en
  anglais.
- **Tests** : `CreateSessionScreen.integration.test.tsx` (5 cas : notice annoncée avec le texte
  affiché, rien si l'adresse est résolue, erreur GPS et erreur de midpoint annoncées deux fois sur
  deux échecs, aucune annonce sur Android) ; `POIMapView.test.tsx` gagne le cas « erreur non
  typée » relevé par la revue de `fix/poi-reessayer` (bouton « Réessayer » présent, message
  générique).
- **À vérifier sur appareil** (Cédric) : VoiceOver et TalkBack, « Utiliser ma position » en mode
  avion (notice), puis avec la permission de localisation refusée (erreur GPS).

## Bouton « Réessayer » sur l'erreur POI (2026-12-10, branche `fix/poi-reessayer`)

Reste P3 du TODO : une recherche de lieux en échec ne laissait aucune action à l'utilisateur, à
part quitter l'écran et y revenir.

- **`EmptyState`** : nouvelle prop facultative `action` (`EmptyStateAction` : libellé, `onPress`,
  hint, `isLoading`), rendue en bouton sous la description (cible de 48, paire
  `interactive.brand` / `onBrand`). Pendant `isLoading`, le bouton est désactivé
  (`accessibilityState` `disabled` et `busy`) et affiche un indicateur. Le conteneur n'est pas
  `accessible`, sinon il masquerait le bouton au lecteur d'écran.
- **Liste et carte** : `POIListView` passe l'action à son état d'erreur ; le bandeau d'erreur de
  `POIMapView` porte un bouton « Réessayer » à côté du groupe de statut (frère et non enfant, pour
  la même raison). Les deux reçoivent `onRetry` et `isRetrying` de `POIScreen`.
- **Codes concernés** : `isRetryablePOIError` (`utils/poiErrorKey.ts`) écarte seulement
  `invalid_input`, où la même requête échouerait de nouveau. `rate_limited` garde le bouton : la
  relance est manuelle.
- **Relance** : `POIScreen` appelle `refetch()` de `usePOIQuery`. Avec React Query v5, le statut
  reste `error` pendant la relance et `isLoading` reste faux : c'est `isFetching` qui désactive le
  bouton, et le message d'erreur reste affiché jusqu'à la réponse.
- **i18n** : `poi:errors.retry` (« Réessayer » / « Try again ») et `poi:errors.retryHint`, FR et EN.
  Le hint FR dit « point de rencontre », comme le sous-titre et le hint de statut de l'écran.
- **Tests** : `EmptyState.test.tsx` (6 cas `action`), `poiErrorKey.test.ts`
  (`isRetryablePOIError`), `POIListView.test.tsx` et `POIMapView.test.tsx` (bouton sur chaque code
  relançable, absent sur `invalid_input` ou sans `onRetry`, désactivé pendant la relance, bouton
  hors du groupe de statut de la carte), `POIScreen.integration.test.tsx` (relance depuis la liste
  puis lieux affichés, relance depuis la carte, `isFetching`, `invalid_input`).
- **À vérifier sur appareil** (Cédric) : mode avion sur l'onglet Lieux (erreur réseau et bouton),
  réseau rétabli puis « Réessayer » (indicateur, puis lieux), même chose en vue carte, et VoiceOver
  qui atteint le bouton dans les deux vues.

## Garde de la jonction (2026-12-10, branche `fix/garde-jonction`)

Reste P3 de la revue de `fix/robustesse-f5` : hors ligne, le client RTDB met les écritures en
file et leur promesse reste en attente, si bien qu'une jonction pouvait bloquer l'indicateur de
chargement de `JoinSessionScreen` jusqu'au retour du réseau.

- **Hors ligne** : nouvelle méthode de port `ensureConnected` ; `FirebaseSessionShareService` lit
  `.info/connected` (helper privé `assertConnected`, partagé avec `deleteSharedSession`).
  `JoinSessionUseCase` l'appelle après sa première lecture, juste avant la première écriture :
  hors ligne → `network`, sans rien écrire. Après la lecture et non avant (revue du lot) : les SDK
  natifs ferment une connexion inactive depuis environ une minute et seule une opération serveur
  la rouvre, si bien qu'un invité resté plus d'une minute sur l'écran de choix aurait été refusé
  alors qu'il était en ligne. Hors ligne, l'échec arrive donc au plus tard au bout du délai.
- **Délai de garde** : toute la jonction est bornée par `JOIN_TIMEOUT_MS` (15 s, comme la
  suppression) → `network`. Après le délai, le use case n'émet plus aucune écriture ; si
  l'écriture d'un nouveau membre était partie, il émet `removeMember` (best-effort) pour la
  compenser. Un membre déjà présent n'est jamais retiré. Limite acceptée : un délai qui expire
  après l'envoi d'`updateMidpoint` peut laisser un midpoint qui compte encore le membre retiré.
- **Vérification avant le choix** : `checkEligibility` est bornée par le même délai ; son échec
  (`network`) laisse `useJoinEligibility` proposer le choix du point de départ (fail-open).
- **Tests** : `JoinSessionUseCase.test.ts` (4 cas hors ligne, 15 en fake timers : délai, retrait,
  nettoyage du timer, et chaque étape qui reprend après le délai sans rien écrire ; chacun des
  six gardes, retiré à la main, fait échouer un test), `FirebaseSessionShareService.test.ts`
  (`ensureConnected`) ; `expectNoPortWrite` de `JoinSessionScreen.test.tsx` couvre aussi
  `indexMember`.
- **À vérifier sur appareil** (Cédric) : mode avion avant la jonction (erreur réseau, au plus
  15 s), coupure pendant la jonction (erreur au bout de 15 s), et **attendre 70 s sur l'écran de
  choix avant « Rejoindre »** (la jonction doit passer). Le comportement de `get` hors ligne avec
  RNFirebase n'est pas documenté ; le délai le couvre dans tous les cas.

## Robustesse F5 (2026-12-10, branche `fix/robustesse-f5`)

Deux restes de la revue du lot `memberUids` et de `fix/finitions-f5` :

- **Re-jonction d'un membre non indexé** : un invité arrivé avant l'index `memberUids` (ADR-019)
  n'avait pas d'entrée, et la jonction échouait jusqu'à l'expiration de la session (midpoint
  refusé par les règles). Nouvelle méthode de port `indexMember` (best-effort, ne rejette
  jamais), implémentée par `FirebaseSessionShareService` : elle écrit `memberUids/<uid>` seul.
  `JoinSessionUseCase` l'appelle pour un membre déjà présent, avant la relecture. Un refus laisse
  `updateMidpoint` trancher ; le rollback ne retire jamais un membre antérieur à la jonction.
  Deux cas émulateur dans `databaseRules.rules.test.ts` (entrée seule acceptée puis midpoint ;
  entrée refusée sur une session supprimée), à lancer avec `npm run test:rules`.
- **Fin de session sans midpoint** : le propriétaire d'une session partagée vidée ou jamais
  calculée voyait « Calcul en attente » sans bouton « Terminer la session ». Le bouton est
  maintenant construit une fois et rendu aussi sur cet écran, avec son message d'échec. L'écran
  « Calcul en attente » devient défilant (`ScrollView`), pour que le bouton reste atteignable
  avec Dynamic Type à 200 % (A11Y-004, à vérifier sur appareil).
- **Correctifs de revue** : la TSDoc de `indexMember` et `removeMember` ne promet plus une
  résolution systématique (hors ligne, la promesse reste en attente) ; le délai de garde sur la
  jonction entière est reporté au TODO (P3).

## Intégration de `develop` dans `fix/a11y-003-hints` (2026-12-10)

La branche datait du 2026-11-16 ; `develop` avait avancé de plusieurs lots depuis. Conflits résolus :

- **`JoinSessionScreen`** a quitté `features/Sharing/` pour `features/Session/` côté `develop`.
  L'ancien fichier est supprimé, et les hints de la branche sont reportés sur le nouvel écran :
  progressbar de chargement (`join.loadingAccessibilityHint`), bouton « Voir la carte »
  (`join.openMapHint`). La progressbar de vérification, née sur `develop`, reçoit son hint
  (`join.checkingAccessibilityHint`, FR/EN).
- **`SessionMapView`** : la prop `accessibilityHint` de la branche est gardée ; les commentaires
  du marqueur live prennent la version de `develop` (correctif J-067 des tokens `map.live*`).
- **Test de navigation** : le `QueryClient` de test vient du helper `createTestQueryClient` de
  `develop` ; les assertions des icônes d'onglet restent celles de la branche (icônes décoratives,
  décision D1).
- **`share.json`** FR/EN : clés de `develop` (vérification, fin de session, synchro) plus les
  hints de la branche.
- **Sites sans hint venus de `develop`** (décision de Cédric) : nouvelle copie FR/EN pour le
  bouton « Réessayer » de l'abonnement temps réel (`MapScreen`, `share:sync.retryHint`) et le
  bandeau d'état de la carte POI (`POIMapView`, `poi:mapView.statusHint`). L'indicateur de fin de
  session, enfant du bouton « Terminer la session », perd son libellé (jamais lu, le bouton
  annonce l'attente par `busy`) ; clé `share:end.inProgress` supprimée (JOURNAL J-079). La règle
  `has-accessibility-hint` passe à 0 signalement sur `src/`.

## Restes P3 d'A11Y-003 (2026-11-16, branche `fix/a11y-003-hints`)

- **Marker POI** de la carte : il annonce la catégorie traduite (« Bistro A, Restaurants »), plus
  l'enum brut.
- **Bouton retour** de l'en-tête POI : clés propres `poi:header.back` / `header.backHint`, au lieu
  d'emprunter celles de l'état vide.
- **EN** : trois hints passés à la 3ᵉ personne (`addressHint`, `useGpsHint`,
  `avatarPicker.selectHint`).
- `cardLabel` de ParticipantCard classé sans objet. Le singulier des catégories est ajouté au TODO.

## A11Y-003 — hints d'accessibilité (2026-11-16, branche `fix/a11y-003-hints`, commité `c6303e1`)

Dette J-013 payée. Les 46 sites signalés par `react-native-a11y/has-accessibility-hint` ont été
inventoriés, puis tranchés un par un par Cédric : 38 en code produit, 8 dans les tests.

- **Hints FR/EN** posés par `t()` dans les écrans et les composants de feature, ou par une prop
  pour les atoms et molecules du kit. Il y a 33 nouvelles clés, au style maison : tutoiement,
  verbe à la 3ᵉ personne, sans répéter le libellé. Seuls 11 boutons avaient un libellé qui ne
  disait pas ce que fait l'action ; pour les autres sites, le hint est demandé par la règle.
- **Icône d'onglet décorative** : `TabBarIcon` n'a plus de libellé, c'est le bouton d'onglet qui
  le porte.
- **Carte de session** : la phrase de renvoi à « Vue liste » sort des libellés
  `mapLabel`/`liveMapLabel` et devient le hint de la carte.
- **Bug corrigé** sur le bouton × de `ParticipantCard` : il annonçait le nom et l'adresse, jamais
  « supprimer ». Il annonce maintenant « Supprimer {{name}} », avec un hint de retrait.
- **Reste** : passer la règle en `error`, ce qui relève du harness et donc de Cédric. Restes hors
  périmètre au TODO.

En marge, deux exigences Google Play 2027 sont ajoutées au TODO, adaptées à Mivro : R8/DEX en
février, Zero-Tap Sign-In Restoration en avril.

## Index `memberUids` : midpoint réservé aux membres (2026-12-03, branche `fix/index-member-uids`)

Ferme les deux trous connus d'ADR-017, figés en `assertSucceeds` par le lot précédent.
Décisions de Cédric (« on suit tes recos ») tracées par **ADR-019**.

- **Règles** (`database.rules.json`) :
  - `meta/.write` gagne `(!data.exists() || data.child('ownerUid').val() === auth.uid)` : une
    `meta` existante n'est réécrite que par son propriétaire (ferme l'effacement du midpoint par
    une réécriture à l'identique).
  - `meta/midpoint` et `meta/midpointRadius` ont leur propre `.write` : connecté,
    `meta/ownerUid` présent (pas de `meta` réduite au midpoint sur une session supprimée), et
    propriétaire ou membre indexé.
  - Nouveau nœud `sessions/<id>/memberUids/<uid>` = `memberId`, **à côté de `meta`** (écart à
    ADR-017 et au TODO : sous `meta`, la règle « propriétaire seul » l'aurait bloqué, et `meta`
    est écrite en bloc). Écrit par son titulaire, retiré aussi par le propriétaire ; valeur :
    chaîne non vide, sans `/`, qui nomme un membre portant ce `uid`.
- **Client** (`FirebaseSessionShareService`) : `joinSharedSession` écrit `members/<memberId>` +
  `memberUids/<uid>` en une mise à jour multi-chemins au niveau session ; `removeMember` (seul
  appelant : rollback de `JoinSessionUseCase`) retire les deux de même. Le propriétaire n'a pas
  d'entrée. `memberPath` supprimé (plus utilisé).
- **Tests** : `databaseRules.test.ts` 34 cas (structure, `meta`, `midpoint`, `memberUids`) ;
  `FirebaseSessionShareService.test.ts` 88 cas (mises à jour multi-chemins de la jonction et du
  retrait) ; `databaseRules.rules.test.ts` : les deux anciens trous passent en `assertFails`, + 9
  cas (index sans membre, vers le membre d'un autre `uid`, écrit pour un autre `uid`, valeur
  malformée, retrait par le propriétaire accepté, par un inconnu refusé ; midpoint refusé à un
  membre non indexé ou retiré, accepté au propriétaire), soit **55 cas, passés verts sur
  l'émulateur le 2026-12-04** (`npm run test:rules`, lancé par Cédric).
- **Mineurs du lot précédent** : test « attend tous les envois en vol du nœud, pas seulement le
  dernier » (`FirebaseRealtimeService.test.ts`) ; ligne `leaveSession` d'ARCHITECTURE.
- **Suite principale** : 98 suites, 1923 tests verts (`npx jest`, 2026-12-03).
- **Rupture acceptée sans migration** : un invité sur un ancien build n'a pas d'entrée d'index,
  son `updateMidpoint` est refusé. Un invité qui a rejoint avant le déploiement ne se répare pas en
  rejoignant à nouveau (déjà membre, rien n'est réécrit) : le propriétaire termine la session, en
  crée une nouvelle et envoie le nouveau lien. Risque restant : un inconnu qui a le lien peut rejoindre, puis
  déplacer le midpoint (il apparaît alors dans les membres). Limite : un même `uid` qui rejoint
  deux fois indexe le dernier membre, et le rollback de celui-ci retire l'entrée.
- **Reste à Cédric** (RUNBOOK, « Index `memberUids` ») : `npm run test:rules` (passé vert le
  2026-12-04), installer le nouveau build, **puis** `firebase deploy --only database`, puis vérifier sur deux appareils.

## Tests des règles RTDB sur l'émulateur Firebase (2026-12-03, branche `test/regles-rtdb-emulateur`)

Jusqu'ici, `databaseRules.test.ts` ne figeait que le texte de `database.rules.json`. Les six
points validés par Cédric (« on suit tes recos ») sont tracés par ADR-018.

- **Outillage (fichiers du harness, posés par Cédric)** : dépendance de dev
  `@firebase/rules-unit-testing` 5.0.2 (pair `firebase` ^12, satisfait par le `firebase` 12.15
  hissé ; la 6.x exige ^13), autorisée dans `scripts/allowed-dependencies.json` ; script
  `npm run test:rules` (`firebase emulators:exec --only database --project demo-mivro`, via le
  `firebase-tools` global) ; `jest.rules.config.js` (Node, `*.rules.test.ts`) ; la suite
  principale et `test:unit` ignorent `*.rules.test.ts` ; `scripts/harness.lock` rescellé.
- **Bug de production trouvé par la suite (J-072), corrigé dans ce lot** : `publishLocation`
  armait `onDisconnect().update({ isOnline: false, uid })` **avant** sa première écriture. Le
  serveur contrôle une écriture différée dès qu'elle est armée, champ par champ, contre les
  données en base : sur un nœud absent, `isOnline` est vu sans `uid` et `.write` le refuse, même
  si le merge porte `uid`. Comme `publishLocation` est la seule écriture qui crée le nœud, chaque
  publication échouait, propriétaire compris, depuis le déploiement des règles du 2026-12-03.
  Diagnostic par sept cas temporaires sur l'émulateur (préparation refusée sur un nœud neuf, la
  position seule acceptée, tout accepté une fois le nœud créé). Correctif retenu par Cédric
  (option a) : la position d'abord, puis `onDisconnect` armé. Fenêtre connue : le serveur
  oublie l'armement une fois exécuté, donc après chaque (re)connexion, une coupure entre
  l'écriture et l'armement laisse le participant affiché en ligne jusqu'à l'envoi suivant, ou
  indéfiniment si l'app meurt entre les deux. Écartés : `onDisconnect().set` (efface la dernière position à la déconnexion) et
  l'assouplissement des règles (nœud sans propriétaire). Test unitaire de l'ordre inversé, et
  nouveau cas : pas d'armement si l'écriture échoue.
- **Course envoi / départ (3e revue), corrigée** : avec le nouvel ordre, un départ pendant un
  envoi en vol pouvait annuler avant l'armement, qui survivait alors à la suppression (nœud
  fantôme à la coupure suivante). L'adapter garde les envois en vol par nœud, et
  `leaveSession` les attend, échecs compris, avant d'annuler. Trois tests unitaires.
- **Suite `databaseRules.rules.test.ts`** (46 cas) : refus hors connexion et hors `sessions` ;
  création multi-chemins de `createSharedSession`, `ownerUid` forcé, champs requis, valeurs et clés
  inconnues ; champs de `meta` figés, même pour le propriétaire ; forme de `midpoint` et rayon ;
  suppression de la session par le propriétaire seul ; membres et participants écrits sous leur
  `uid` seulement, retirés par eux ou par le propriétaire (clause propriétaire prouvée sur un nœud
  stampé d'un autre `uid`), `uid` effacé par son titulaire refusé ; `publishLocation` (la position,
  puis `onDisconnect` armé), et refus d'armer un `onDisconnect` sur un nœud neuf, avec ou sans
  `uid` ; séquences de l'item TODO
  (création sur des participants déjà là, re-partage, re-création après la fin, point GPS et
  membre orphelins, `meta` réduite au midpoint refusée).
- **Comportements connus figés en `assertSucceeds`** : un inconnu connecté peut déplacer le
  midpoint (le lot `memberUids` le basculera), ou l'effacer en réécrivant `meta` à l'identique ;
  re-création d'une session sous un id supprimé ; écritures orphelines après la fin.
- **Écart au TODO** : un re-partage par le propriétaire avec la même `meta` est accepté (et efface
  le midpoint) ; seul un re-partage avec de nouvelles dates est refusé. README corrigé.
- **Revue** : 1re passe CHANGES_REQUESTED (retrait par le propriétaire non prouvé, README du
  re-partage, compte de cas, raisons de refus dans les titres, cas `uid: null`), corrigée.
  Piste de test de mutation des règles notée dans ADR-018, pour Cédric.
- `databaseRules.test.ts` : en-tête mis à jour (la suite d'évaluation existe désormais).
- **`npm run test:rules`** lancé par Cédric (le sandbox de l'agent ne peut pas lancer
  `firebase-tools`, qui écrit dans `~/.config`) : 44/45 au premier passage, qui a montré J-072,
  puis 46/46 avec le correctif, le 2026-12-03.
- **Reste à Cédric** : `npm run test:rules` avant chaque déploiement des règles, push, puis le test temps réel sur appareil avec un build qui
  porte le correctif. Les règles ne changent pas : rien à redéployer.

## Audit npm, J-040 lot 6 — `ws`, `websocket-driver`, `cross-spawn` (2026-12-03, branche `chore/audit-ws-websocket-driver`)

Le capteur `audit` a bloqué le pre-push de `fix/finitions-anonymous-auth` sur huit avis publiés
en amont (GHSA-37g9-w4hg-h9qr, GHSA-7487-9gcw-9w8w, GHSA-9g4r-f5gq-qjrr, GHSA-c4gv-fww2-jp3r,
GHSA-ghv9-86vm-4v8m, GHSA-j7r2-xppq-m353, GHSA-v36f-rjg3-3v46, GHSA-v674-7268-hvqh). Correctif
ciblé validé par Cédric (« on suit tes recos ») : `npm update ws websocket-driver cross-spawn`,
lockfile seul, dans les plages déjà déclarées.

- `ws` 7.5.13 → 7.5.14 et 6.2.6 → 6.2.7 ; `websocket-driver` 0.7.5 → 0.8.3 (tire
  `websocket-extensions` 0.1.4 → 0.3.0) ; `cross-spawn` 7.0.6 → 7.1.2. Toutes transitives :
  `ws` via Metro, `react-native`, `react-devtools-core` et la CLI React Native, `cross-spawn` via
  ESLint, Jest (`execa`) et la CLI, `websocket-driver`
  via `@react-native-firebase/app` → SDK JS `firebase` → `@firebase/database` → `faye-websocket`
  (transport Node de ce SDK). Aucun paquet natif, aucun code applicatif touché.
- Écartés : `npm audit fix` complet (58 changements, dont `i18next` dans l'app), acceptation dans
  `audit-accepted.json`, build natif dédié.
- `scripts/harness.lock` rescellé par Cédric pour le nouveau lockfile.

## Finitions Anonymous Auth (2026-12-03, branche `fix/finitions-anonymous-auth`)

Trois items P3 nés de `fix/anonymous-auth`. Option 1 et sept choix de conception validés par
Cédric le 2026-12-03 (« on suit tes recos »). Pas d'ADR : finition dans le cadre d'ADR-017.

- **Ports d'abonnement** : `onError?` optionnel sur `ISessionShareService.subscribeToSharedSession`
  (`SharedSessionErrorHandler`) et `IRealtimeService.subscribeToSession` (`RealtimeErrorHandler`),
  relayé tel quel par `TrackParticipantsUseCase.subscribe`. Les deux adapters l'appellent une
  seule fois, avec l'erreur typée, quand la connexion anonyme échoue (`auth_unavailable`), quand
  le serveur coupe l'écoute (`cancelCallback`) ou quand `onValue` lève à l'attache ; jamais après
  `unsubscribe`. Le crash reporter reçoit chaque échec une fois, comme avant. Pas de nouvel essai
  automatique.
- **Session partagée** : `useSharedSessionSync` renvoie `{ subscriptionErrorCode, retry }`. Code en
  état local du hook (pas dans le store), effacé au nettoyage de l'effet, donc avant chaque nouvel
  abonnement ; `retry()` incrémente un compteur, dépendance de l'effet. Un abonnement impossible à
  poser (levée synchrone, `not_configured`) est traité pareil. La session reste affichée : ni
  purge, ni `clearShared`.
- **Suivi** : `useRealtimeTracking` renvoie `isSubscriptionFailed`, `isSubscriptionErrorShown` (l'échec d'abonnement est la cause affichée) et `retrySubscription`. L'échec
  passe par `trackingErrorCode` ; une erreur GPS ou de publication garde la priorité (règle GPS >
  réseau inchangée), et l'échec d'abonnement réapparaît quand elle s'efface. La reprise ne
  remplace que l'abonnement, sans rappeler `start()` : veille GPS, publication et consentement
  intacts.
- **Carte** : message `map-sync-error` (« La session n'est plus synchronisée. {{reason}} », clé
  `share:sync.error`, FR + EN, `reason` tiré de `share:errors.<code>`, annoncé sur iOS). Un seul
  bouton « Réessayer » (`map-btn-retry-subscription`, `common:errors.boundary.retry`) relance
  l'abonnement en échec, ou les deux ; il n'apparaît que si cet échec est la cause affichée (pas sous un message GPS prioritaire).
- **Décisions de Cédric (2026-12-03)** : pas d'`accessibilityHint` sur ce bouton (une seule clé
  nouvelle, le message au-dessus donne le contexte) ; le `status` du suivi reste `connecting`
  quand l'abonnement échoue, seul `trackingErrorCode` le signale.
- **Fin de session** : `EndSessionErrorCode` et `toEndSessionErrorCode` dans
  `ISessionShareService.ts` ; tout code hors de `not_configured`, `network`, `permission_denied`,
  `auth_unavailable` et `unknown` devient `unknown` avant `setEndError`. `endErrorCode` est typé
  `EndSessionErrorCode | null` dans `useSharedSessionStore` et `useSessionShare` ;
  `locales.errorCodes.test.ts` vérifie `share.end.errors` sur `Record<EndSessionErrorCode, true>`.
- **Règles** : `meta/midpoint` exige `hasChildren(['latitude', 'longitude'])` ; le contenu écrit par
  `updateMidpoint` reste accepté (`databaseRules.test.ts`).
- Tests : 1804 → 1913, 98 suites (adapters RTDB, `TrackParticipantsUseCase`,
  `ISessionShareService`, `useSharedSessionSync`, `useRealtimeTracking`, `useSessionShare`,
  `MapScreen`, `locales.errorCodes.test.ts`, `databaseRules.test.ts`).
- TODO : les trois items P3 cochés.
- Reste à Cédric (RUNBOOK, « Anonymous Auth ») : un seul `firebase deploy --only database` pour
  ADR-017 et la forme de `midpoint`, après le fournisseur Anonyme, le build natif et le vidage de
  `sessions` ; puis vérifs sur deux appareils.

## Firebase Anonymous Auth (2026-11-30, branche `fix/anonymous-auth`)

Item P2 du TODO (« Firebase Anonymous Auth »). Dix décisions validées par Cédric le 2026-11-30
(« on suit tes recos »), consignées dans **ADR-017**.

- **Port et adapter** : `IAnonymousAuthService` (`services/domain/auth/`, erreur typée
  `AnonymousAuthError`, code `auth_unavailable`) et `FirebaseAnonymousAuthService`
  (`services/infra/auth/`, `@react-native-firebase/auth`, API modulaire). `ensureSignedIn()`
  réutilise `auth.currentUser`, sinon `signInAnonymously` ; une seule connexion en vol, libérée
  une fois réglée (après un échec, l'essai suivant repart : « Réessayer » fonctionne) ; `uid`
  validé par Zod ; jamais loggé.
- **Connexion paresseuse** : une instance au container (`anonymousAuthService`), injectée dans
  `FirebaseRealtimeService` et `FirebaseSessionShareService`, qui l'appellent avant chaque accès
  RTDB. Aucun appel au démarrage. Les abonnements construisent la référence tout de suite, mais
  n'attachent le listener qu'une fois l'identité obtenue (désabonnement avant : attachement
  annulé).
- **Données** : champ `uid` dans chaque membre et participant écrit (clés inchangées), y compris
  l'écriture différée `onDisconnect` ; `meta.ownerUid` à la création ; les membres écrits par le
  propriétaire portent son `uid`. Schémas Zod de lecture étendus (`uid`, `ownerUid` optionnels).
- **`leaveSession`** annule l'`onDisconnect` avant `remove()` ; une annulation en échec est
  remontée, la suppression est tentée quand même.
- **Erreurs** : `auth_unavailable` ajouté à `RealtimeErrorCode` et `SessionShareErrorCode`
  (non reporté une seconde fois, l'adapter d'identité l'a déjà fait) ; clés
  `realtime:errors.auth_unavailable`, `share:errors.auth_unavailable` et
  `share:end.errors.auth_unavailable` (FR + EN), affichées par les écrans d'erreur existants.
- **Règles** (`database.rules.json`) : lecture `auth != null` ; niveau session limité à la
  suppression par `meta.ownerUid` (ou session absente) ; `ownerUid` exigé et immuable dans
  `meta` ; membres et participants : création sous son `uid`, modification par cet `uid`,
  suppression aussi par le propriétaire ; `uid` exigé et immuable. Ferme « supprimer puis
  recréer » pour tout autre que le propriétaire. Table appel client → règle et risques restants
  dans `database.rules.README.md`.
- **Dépendance** : `@react-native-firebase/auth` ajoutée par Cédric (liste autorisée,
  `npm install`, `pod install`, relock, 2026-11-30).
- **Complément après revue (2026-11-30)** : `JoinSessionUseCase` met `updateMidpoint` (étape 5)
  sous try/catch. Depuis ADR-017, `meta/.write` exige cinq champs dont `ownerUid` : une session
  supprimée entre la relecture et `updateMidpoint` ne recrée plus de `meta`, l'écriture est
  refusée, et le nœud membre de l'invité (son adresse exacte) restait en base. En cas d'échec,
  quel que soit le code, le use case relit la session : `null` → `removeMember` best-effort pour
  un nouveau membre puis `not_found` (même sortie qu'à l'étape 4, factorisée dans
  `abortDeletedSessionJoin`) ; session présente ou relecture en échec → erreur d'origine relancée.
  Nouvelle suite `src/i18n/locales.errorCodes.test.ts` : chaque code d'erreur a sa clé FR et EN
  dans `share.errors`, `realtime.errors` et `share.end.errors` (pour ce dernier, les seuls codes
  que la fin de session peut afficher). Ces clés sont construites dynamiquement, le lint ne les
  voit pas.
- Tests : 1651 → 1804, 96 → 98 suites (`FirebaseAnonymousAuthService.test.ts`, 16 tests ;
  `locales.errorCodes.test.ts` ; `databaseRules.test.ts` 8 → 20 ; adapters RTDB, entités,
  container, `JoinSessionUseCase`, `JoinSessionScreen`).
- TODO : item coché ; deux items P3 ajoutés (abonnement dont la connexion anonyme échoue, jamais
  rattaché et sans retour à l'UI ; index `memberUids` pour réserver `meta.midpoint` aux membres).
- Reste à Cédric (RUNBOOK, « Anonymous Auth ») : activer le fournisseur Anonyme, build natif,
  vider `sessions`, `firebase deploy --only database`, puis vérifs sur deux appareils.

## Finitions F5 (2026-11-30, branche `fix/finitions-f5`)

Trois items P3 du TODO, décisions de Cédric le 2026-11-30.

- **Carte, brouillon vide** (« brouillon vide = aucune session ») : `MapScreen` affiche
  « Aucune session active » pour une session sans participant, quel que soit son statut. Le
  brouillon vide recréé par l'onglet Création après une fin de session ne fait plus afficher
  « Calcul en attente ». Exception, validée par Cédric le 2026-11-30 : tant que le propriétaire
  peut terminer la session partagée (`canEndSession || isEnding`), il garde l'écran d'avant, pour
  ne pas perdre « Terminer la session ».
- **Langue du géocodage inversé** : `useCreateSessionFlow.addByGps` et
  `useJoinStartPoint.locateByGps` passent la langue i18n courante
  (`getCurrentLanguage()`, nouveau dans `src/i18n/currentLanguage.ts`, sans effet de bord à l'import contrairement à `index.ts` : `i18n.resolvedLanguage`, sinon
  `FALLBACK_LANGUAGE`), lue au moment de l'appel, au lieu de `'fr'`. Pas de `useTranslation()`
  pour cela : le capteur `locales.keys` n'accepte que la forme `const { t } = useTranslation('ns')`.
- **Jonction vérifiée avant le choix** (« vérifier avant le choix ») : fonction pure
  `evaluateJoinEligibility` (`services/domain/sharing/joinEligibility.ts`), utilisée par
  `JoinSessionUseCase.execute` (comportement inchangé) et par la nouvelle méthode
  `JoinSessionUseCase.checkEligibility`. Hook `useJoinEligibility` ; `JoinSessionScreen` affiche
  une vue « vérification » (`join-screen-checking`), puis le choix du point de départ, ou la vue
  d'erreur `share:errors.*` (« Réessayer » revérifie). Lecture en échec → choix proposé
  (fail-open). Nouvelles clés `share:join.checkingTitle`, `checkingDescription`,
  `checkingAccessibilityLabel`, `recheckHint` (FR + EN).
- Tests : +95 (`evaluateJoinEligibility`, `JoinSessionUseCase.checkEligibility`,
  `useJoinEligibility`, `getCurrentLanguage`, `useCreateSessionFlow`, `useJoinStartPoint`,
  `JoinSessionScreen`, `MapScreen`, navigation) ; 1556 → 1651, 93 → 96 suites. Pas d'ADR
  (aucune décision d'architecture nouvelle).
- TODO : les trois items cochés ; deux items P3 ajoutés, relevés par le testeur : propriétaire
  d'une session partagée vidée sans `midpoint` (« Calcul en attente », sans bouton « Terminer la
  session », antérieur au lot) et capteur `locales.keys` qui refuse
  `const { i18n } = useTranslation()` (à soumettre à Cédric).
- Reste à Cédric (RUNBOOK, « Vérifs device ») : lien de session terminée ou expirée → erreur sans
  choix du point de départ ; téléphone en anglais → adresses GPS en anglais ; après « Terminer la
  session » ou une fin vue par l'invité → « Aucune session active ».

## Fin de session côté propriétaire (2026-11-27, branche `fix/fin-de-session-proprietaire`)

Deux items déjà inscrits au TODO (« Bouton « Terminer la session » côté propriétaire » et
« Propriétaire qui ouvre son propre lien d'invitation », P2, relevés par le reviewer sur
`fix/jonction-invite-fin-de-session`). Options retenues par Cédric le 2026-11-26 (« on suit tes
recos »).

- **Hook** (`useSessionShare`) : nouvelle méthode `endSession(): Promise<boolean>`, avec
  `isEnding` et `endErrorCode` (distincts de `isBusy`/`errorCode`). Elle **attend**
  `deleteSharedSession`, puis fait `clearShared` et `resetSession` ; en cas d'échec, rien de
  local n'est touché et le code d'erreur est exposé. `isEnding` est lu dans le store partagé
  (correctif de revue, ci-dessous). `endErrorCode` aussi (revues 2 à 4) : effacé par
  `clearShared` et `setShared`. Garde : `false` sans erreur si rien n'est partagé, refus
  (`unknown`) pour un non-propriétaire ou une session sans `sessionId`. `useCreateSessionFlow.reset` est inchangé
  (best-effort, toujours sans appelant).
- **Garde de `join`** : si l'appareil est propriétaire du même `sessionId`, `join` retourne
  `true` sans effet ; `isOwner` reste à `true`.
- **`MapScreen`** : bouton « Terminer la session » (`map-btn-end-session`, style danger), visible
  si `isShared && isOwner`. Alerte native : « Annuler » (`common:actions.cancel`) ou
  « Terminer » (destructif), qui fait `stop()` puis `endSession()`. Pendant l'appel : bouton
  désactivé avec indicateur de chargement. Échec : message traduit sous le résumé
  (`map-end-session-error`, annoncé sur iOS), session gardée pour réessayer ; le suivi temps réel
  reste arrêté.
- **`JoinSessionScreen`** : le propriétaire qui ouvre son propre lien est redirigé vers l'onglet
  Carte, sans choix du point de départ ni jonction (`join-screen-own-session` le temps de la
  redirection).
- **`useSharedSessionSync`** : côté propriétaire, l'événement `null` de RTDB ne fait que
  `clearShared` (pas d'alerte, pas de second `resetSession`), et il est ignoré pendant
  `isEnding` (correctif de revue, ci-dessous).
- i18n `share` FR + EN : `end.*` (`action`, `actionHint`, `inProgress`, `confirmTitle`,
  `confirmMessage`, `confirm`, `errors.*`).
- Tests : +24 (`useSessionShare` +13, `MapScreen.integration` +8, `JoinSessionScreen` +3) ;
  Jest : 93 suites, 1499 → 1523 tests.
- **Revue du 2026-11-27 (CHANGES_REQUESTED), correctif validé par Cédric** :
  - **Bug** : tant qu'un listener RTDB est actif, la compensation de latence fait arriver
    l'événement `null` en local avant la réponse du serveur. Il vidait le store partagé et
    retirait le bouton avant qu'un échec ne puisse s'afficher. Hors ligne, `remove()` restait en
    attente sans fin.
  - **Drapeau** : `useSharedSessionStore` gagne `isEnding` + `setEnding` (`clearShared` le remet
    à faux). Un statut `ending` a été écarté : `setStatus` et `syncFromRemote` écrasent le statut.
    `endSession` pose le drapeau avant la suppression ; succès → `clearShared` + `resetSession` ;
    échec → `setEnding(false)` seul, store et abonnement intacts (si le serveur refuse, les
    données restaurées reviennent par le listener). `useSharedSessionSync` ignore le `null` côté
    propriétaire si `isEnding` est posé à son arrivée (`getState()`). `MapScreen` garde le bouton
    tant que `canEndSession || isEnding`.
  - **Hors ligne et délai** : `FirebaseSessionShareService.deleteSharedSession` lit
    `.info/connected` et rejette tout de suite en `network` hors ligne, sans rien mettre en file ;
    sinon `remove()` fait la course avec `DELETE_SESSION_TIMEOUT_MS` (15 s), qui rejette aussi en
    `network`.
  - **Fenêtre résiduelle** (TSDoc du port) : une suppression déjà en file peut s'appliquer à la
    reconnexion alors que l'échec a été affiché ; un nouvel essai réussit (supprimer un nœud
    absent passe).
  - Tests : +25 (adapter, store, `useSharedSessionSync`, `useSessionShare`, `MapScreen`) ;
    1523 → 1548. TODO : item P3 « Faux `ISessionShareService` partagé… » ajouté. Pas d'entrée
    JOURNAL-ECHECS (défaut attrapé par le reviewer, décision de Cédric).
  - Revues 2 à 4 : l'erreur de fin de session restait affichée sans bouton après une purge à
    expiration (onglet Carte monté), puis revenait sur un repartage, qui reprend l'id de la session
    locale. Elle vit désormais dans `useSharedSessionStore` (`endErrorCode`, `setEndError`) :
    effacée par `clearShared` et `setShared`, conservée par `syncFromRemote` et `setStatus` (refus
    serveur). `endSession` sans rien de partagé sort sans erreur. Test de `MapScreen` par le vrai
    bouton « Partager » (même id) ; +8 tests, 1556.
- TODO : les deux items cochés ; « Brouillon vide recréé après une fin de session distante »
  vaut aussi côté propriétaire après « Terminer » (même `resetSession`), noté dans l'item.
- Reste à Cédric : cas T9 du plan temps réel sur appareil, provoqué maintenant par le bouton
  (plus de suppression dans la console RTDB), et propriétaire qui ouvre son propre lien ; dire
  si `purgeExpiredSessions` est déployée (item « `expiresAt` sans purge automatique »).

## Jonction sur une session supprimée (2026-11-26, branche `fix/jonction-session-supprimee`)

Item déjà inscrit au TODO (« Jonction sur une session supprimée », relevé par le reviewer sur
`fix/regle-meta-immuable`). Si la session était supprimée (propriétaire ou purge) pendant qu'un
invité la rejoignait, `joinSharedSession` écrivait quand même `members/$memberId`, la relecture
renvoyait `null` et `JoinSessionUseCase` retombait sur le roster local puis appelait
`updateMidpoint` : il restait un nœud sans `expiresAt`, ignoré par `purgeExpiredSessions`, avec
l'adresse de départ exacte de l'invité. Lot validé par Cédric le 2026-11-26 (« on suit tes
recos »).

- **Use case** (`JoinSessionUseCase`, étape 4) : relecture `null` → `SessionShareError`
  `not_found`, sans `updateMidpoint` ni repli sur le roster local, que l'invité soit nouveau ou
  déjà membre. Une relecture qui échoue (réseau) propage toujours l'erreur du port.
- **Port** (`ISessionShareService.removeMember`) : nouvelle méthode, best-effort, documentée
  « ne rejette jamais ». Le use case l'appelle avant de lever, pour un nouveau membre seulement
  (un membre déjà présent n'a pas été écrit par cet appel).
- **Adapter** (`FirebaseSessionShareService.removeMember`) : `remove()` sur `members/$memberId`
  (accordé par la règle `.write: true` du nœud) ; sur échec, erreur mappée, loguée et remontée
  au crash reporter, sans rejeter, y compris si le reporter lève.
- **UI** : message `not_found` existant (`share:errors.not_found`), aucune nouvelle string.
- **Fenêtre résiduelle**, non fermable sans transaction ni Auth : une suppression entre la
  relecture et `updateMidpoint` laisse un `meta = { midpoint, midpointRadius }` orphelin (sans
  adresse, coordonnée dérivée), ignoré par la purge ; un échec de `removeMember` laisse le
  `members/$memberId`. Détail dans `database.rules.README.md` (« Risque résiduel »).
- Tests : +6 dans `JoinSessionUseCase.test.ts` (le test de repli sur le roster local est
  inversé, cas déjà membre ajouté), +5 dans `FirebaseSessionShareService.test.ts` ; Jest :
  93 suites, 1488 → 1499 tests.
- Reste à Cédric : vérification sur appareil avec le plan de test temps réel ; tests des règles
  sur l'émulateur (item TODO « Tests des règles RTDB »).

## Champs immuables de `meta` (2026-11-26, branche `fix/regle-meta-immuable`)

Item déjà inscrit au TODO (« Immuabilité de `meta` contournable »). Les `.validate`
d'immuabilité de `createdAt`, `expiresAt`, `ownerType` et `status` ne s'appliquent pas à une
suppression : avec `".write": true` sur `meta`, un client qui connaissait l'UUID pouvait écrire
`meta/expiresAt = null`, puis réécrire un `expiresAt` plus lointain (TTL RGPD rallongé), et de
même pour `status`.

- **Règle** (`database.rules.json`) : `sessions/$sessionId/meta` passe à
  `".write": "newData.hasChildren(['createdAt', 'expiresAt', 'ownerType', 'status'])"`. Toute
  écriture qui laisserait manquer un des quatre champs est refusée. La piste du TODO,
  `newData.exists()`, ne suffisait pas (supprimer un seul champ laisse `meta` non vide) ;
  `hasChildren` validé par Cédric le 2026-11-26.
- **Écritures légitimes** vérifiées une par une : création (`update({ meta, members })`, accordée
  au niveau session), `updateMidpoint` (les quatre champs restent), suppression de la session
  entière (niveau session), purge Admin SDK (ignore les règles) ; le re-partage reste refusé par
  l'immuabilité de `createdAt`.
- **Provisoire** : supprimer la session entière puis la recréer avec un autre `expiresAt` reste
  possible (même faille, un cran plus haut) ; la vraie réponse reste Firebase Anonymous Auth.
  Détail et risque résiduel dans `database.rules.README.md`.
- Tests : `databaseRules.test.ts` passe de 7 à 8 tests structurels (chaîne exacte de la règle,
  liste des champs exigés égale à celle des champs immuables) ; Jest : 93 suites, 1487 → 1488
  tests.
- Reste à Cédric : `firebase deploy --only database`, puis création et jonction d'un partage sur
  deux appareils (RUNBOOK).

## Dette F7 : chemins de photo, contrat de suppression, fallback d'avatar (2026-11-26, branche `fix/dette-f7`)

Quatre items de dette relevés par la review F7 (passe 2), déjà inscrits au TODO.

- **`normalizePath`** (`ImagePickerProfilePhotoService`) : seules les URI qui commencent par
  `file://` sont transformées. Le préfixe est retiré en tête, puis `decodeURIComponent` décode les
  caractères encodés (espaces, accents) ; sur `URIError`, le chemin non décodé est rendu. Un
  chemin sans préfixe ressort intact : les chemins stockés dans `User.photoUri` ne sont jamais
  retouchés.
- **Contrat de `deletePhoto`** : la TSDoc d'`IProfilePhotoService.deletePhoto` dit que la méthode
  ne rejette jamais (best-effort). L'adapter protège aussi l'appel au crash reporter dans son
  `catch`, pour qu'un reporter qui lève ne fasse pas rejeter la suppression.
- **`AvatarPicker`** : `fallbackName={avatar.emoji}` est gardé (la prop est obligatoire dans
  l'atom `Avatar`), avec un commentaire qui le dit inatteignable pour un id de la grille.
- **`cameraType: 'front'`** : gardé, choix produit de Cédric du 2026-11-26, consigné en
  commentaire dans l'adapter.
- Commentaires des trois fichiers applicatifs et des deux fichiers de test touchés passés en
  anglais.
- Tests : 14 de plus dans `ImagePickerProfilePhotoService.test.ts`, 1 dans
  `AvatarPicker.test.tsx` ; Jest : 93 suites, 1472 → 1487 tests.
- TODO : les quatre items de dette F7 cochés. L'immuabilité de `meta` (règle
  `".write": "newData.exists()"`) reste ouverte, pour un lot à part (livrée ensuite avec
  `hasChildren`, voir « Champs immuables de `meta` »).

## Cause GPS prioritaire dans l'erreur de suivi, Jest qui rend la main (2026-11-26, branche `fix/cause-gps-et-blocage-jest`)

Deux défauts déjà inscrits au TODO. Pendant une coupure GPS, l'échec d'une publication encore en
vol remplaçait la cause GPS (`unavailable`, `permission_blocked`) par `network`. Et `npx jest
<fichier>` ne se terminait jamais sur les tests qui utilisent un `QueryClient` de test.

- **Cause GPS prioritaire** (décision de Cédric du 2026-11-26 : un seul champ
  `trackingErrorCode`, la cause GPS l'emporte) — `useRealtimeTracking` :
  - une erreur GPS (callback du watch ou échec de son lancement) remplace toujours le code affiché ;
  - l'échec d'une publication lancée avant la dernière erreur GPS ne la remplace plus ;
  - l'échec d'une publication lancée après elle la remplace : un échantillon est arrivé, le GPS
    est revenu.
  - Mise en œuvre : ref `gpsErrorLaunchRef` (nombre de publications lancées à la dernière erreur
    GPS, `null` sans erreur GPS en cours), `reportTrackingError(error, causeLaunch, source)` avec
    `source: 'gps' | 'publish'`, `clearTrackingError()` (efface l'erreur et la ref), ref remise à
    `null` dans `stopWatch()`. Les règles d'effacement (publication réussie lancée après la cause,
    retrait du consentement, arrêt) sont inchangées.
- **Jest qui rend la main** : au démontage par RTL, qui passe après le `jest.useRealTimers()` de
  l'`afterEach` du fichier, TanStack arme un vrai timer de GC par requête (`gcTime` : 5 min par
  défaut, 10 min dans `usePOIQuery`), qui garde le process en vie.
  - `src/test-utils/queryClientWrapper.tsx` suit les clients créés par `createTestQueryClient()`
    et enregistre, dès son import, un `afterEach` qui lance `cleanup()` de RTL puis `clear()` sur
    chacun (`clearTrackedQueryClients`). L'ordre compte : vider avant le démontage laisserait
    celui-ci réarmer un timer.
  - `jest.setup.js` (protégé par le harness) n'est pas touché ; pas de `--forceExit`, pas de
    `gcTime` de prod modifié.
  - Contrainte : un client par test, créé par `createTestQueryClient()`.
    `navigation.integration.test.tsx` et `App.test.tsx` sont alignés.
  - Les 5 fichiers de test qui ne se terminaient pas sortent seuls, en code 0.
- Tests : 7 de plus dans `useRealtimeTracking.test.tsx` (45) ; Jest : 93 suites, 1465 → 1472
  tests. L'assertion « keeps a GPS error… » est resserrée sur `'unavailable'`.
- TODO : « Cause GPS remplacée par une cause réseau » et « Jest ne rend pas la main » cochés ;
  ajoutés, les deux mineurs du reviewer de `fix/jonction-invite-fin-de-session` : brouillon vide
  recréé après une fin de session distante (P3), propriétaire qui ouvre son propre lien
  d'invitation (P2, ⚠️ À SPÉCIFIER).
- Piège : un `QueryClient` créé par `new QueryClient()` échappe au nettoyage. Un client créé une
  seule fois pour tout le fichier (niveau module, fabrique de `jest.mock`) n'est suivi que jusqu'au
  premier `afterEach` : acceptable dans `App.test.tsx`, qui n'a qu'un test, mais un deuxième test
  pourrait de nouveau bloquer la sortie de Jest.

## Jonction d'un invité et fin de session côté invité (2026-11-26, branche `fix/jonction-invite-fin-de-session`)

Un appareil neuf ne pouvait pas rejoindre une session : sans profil, `join` échouait en `no_user`,
et le point de départ était lu dans la session locale (`no_location`), qu'un nouvel utilisateur
n'a pas. Et quand la session distante disparaissait, l'invité gardait la copie locale (adresses
des autres membres) sans en être averti.

- **Invité automatique** : `useSessionShare.join(sessionId, startLocation)` crée le profil invité
  (`signInAsGuest`, ADR-004) quand l'appareil n'a pas d'utilisateur. `no_user` ne reste qu'en
  garde-fou ; `no_location` est supprimé.
- **Point de départ choisi à la jonction** : `JoinSessionScreen` demande le point de départ (GPS ou
  adresse), l'affiche avec « Rejoindre » / « Changer », puis rejoint. Le membre publié porte ce
  point, jamais celui de la session locale.
  - Écran déplacé de `features/Sharing/screens/` vers
    `src/features/Session/screens/JoinSessionScreen/` : `no-cross-feature-private-import`
    interdisait à Sharing d'importer `AddressAutocomplete`. Il garde les hooks de Sharing (import
    de hook entre features autorisé, J-016). Route `RootNavigator` mise à jour.
  - Nouveau hook `src/features/Session/hooks/useJoinStartPoint.ts` : `startLocation`,
    `isLocating`, `gpsErrorCode`, `locateByGps`, `selectAddress`, `clearStartLocation`. Un
    compteur de requêtes ignore une position GPS arrivée après un autre choix.
  - `AddressAutocomplete` : prop `showNameField?: boolean` (vraie par défaut), à `false` sur la
    jonction, dont le chemin GPS est le bouton « Utiliser ma position » du composant.
  - La localisation en cours s'affiche dans la vue de choix (`accessibilityLiveRegion`, annonce
    VoiceOver sur iOS), pas sur un écran plein qui démonterait la saisie.
- **Mapper GPS partagé** : `src/services/domain/geolocation/gpsFailureCode.ts`
  (`toGpsFailureCode`, `GpsFailureCode`), utilisé par `useJoinStartPoint` et
  `useCreateSessionFlow`.
- **Fin de session côté invité** : `useSharedSessionSync({ onEndedRemotely })`. Nœud distant
  disparu : membre → `clearShared`, `resetSession`, puis le callback, auquel `MapScreen` répond par
  `stop()` du suivi et l'alerte `share:ended` ; propriétaire → `clearShared` seul, sans alerte.
  À cette date, le nœud ne disparaissait que par la purge à expiration (`purgeExpiredSessions`) :
  le chemin propriétaire était prêt mais sans interface (bouton « Terminer la session » livré le
  2026-11-27, `fix/fin-de-session-proprietaire`).
- **Corrections après revue** :
  - `share:ended.message` ne désigne plus l'organisateur : « Cette session est terminée ou a
    expiré… ».
  - `useSharedSessionSync` lit `isOwner` à l'abonnement (`getState()` dans le corps de l'effet),
    plus à l'arrivée de la suppression. `reset` appelle `clearShared()` (`isOwner` à false) avant
    l'événement null de RNFirebase : le propriétaire aurait reçu `stop()` et l'alerte sur son
    propre appareil (J-070). Test d'intégration avec le vrai `useCreateSessionFlow` ajouté.
  - `useJoinStartPoint.addressUnresolved` : true quand le GPS n'a pas pu résoudre l'adresse hors
    ligne, remis à false par `selectAddress`, `clearStartLocation` et une nouvelle demande.
    `JoinSessionScreen` affiche la notice `join-gps-notice` (`share:join.gpsAddressUnresolved`),
    annoncée par `announceForAccessibility` sur iOS et en live region sur Android.
- i18n `share` FR + EN : `join.*` (choix du point de départ, `gpsAddressUnresolved`),
  `startPointErrors.*`, `ended.*`.
- Tests : 81 de plus (Jest : 91 → 93 suites, 1384 → 1465 tests). Nouveaux fichiers
  `useJoinStartPoint.test.tsx` et `gpsFailureCode.test.ts` ; complétés : `JoinSessionScreen`,
  `useSessionShare`, `useSharedSessionSync`, `AddressAutocomplete`, `MapScreen` (intégration).
- TODO : item « copie locale d'une session terminée » coché ; ajoutés : la vérification de la
  session avant le choix du point de départ (⚠️ À SPÉCIFIER), le bouton « Terminer la session »
  (⚠️ À SPÉCIFIER), la langue du géocodage inversé, le hint manquant de `join-btn-open-map` et
  l'annonce de la notice GPS de `CreateSessionScreen` (A11Y).
- Défauts passés à travers le harness : J-069 (doc, `docclaims`), J-070 (course sur le rôle
  propriétaire, trouvée par le reviewer).
- Reste à Cédric : cas T2 (jonction d'un invité neuf) et T9 (fin de session vue par l'invité) du
  plan temps réel, sur appareil. Depuis le 2026-11-27 (`fix/fin-de-session-proprietaire`), T9 se
  provoque avec le bouton « Terminer la session » du propriétaire, sans passer par la console RTDB.

## Correctif iOS SDK 27 (2026-11-23, branche `fix/ios-sdk-27`)

Xcode 27.2 et le SDK iOS 27 cassaient Mivro à deux endroits :

- **Build** : une cible de déploiement inférieure à 15.0 devient une erreur, et des bundles de
  ressources de Pods gardaient celle de leur podspec (GoogleUtilities 12.0, leveldb 11.0, RNSVG 12.4,
  react-native-image-picker 9.0), que `react_native_post_install` ne relève pas. Le `post_install`
  du `Podfile` aligne désormais chaque cible de Pod sur `min_ios_version_supported` (15.1).
  `Podfile.lock` et `project.pbxproj` sont ceux réécrits par le `pod install` de Cédric
  (GoogleUtilities 8.1.2 → 8.1.5).
- **Lancement** : sans cycle de vie UIScene, l'app restait sur l'écran de lancement (« UIScene life
  cycle is required for apps built with this SDK »). `Info.plist` déclare un
  `UIApplicationSceneManifest` (une seule scène) ; la fenêtre et le démarrage de React Native passent
  de `AppDelegate` à un `SceneDelegate`, gardé dans `AppDelegate.swift` pour ne pas toucher au projet
  Xcode.

Liens `mivro://` (F5) : avec les scènes, un lien à froid arrive dans les options de connexion de la
scène ; il est repassé en `launchOptions[.url]`, où `RCTLinkingManager` le lit pour
`Linking.getInitialURL()`. Un lien à chaud arrive dans `scene(_:openURLContexts:)` et part vers
`RCTLinkingManager`. Si UIKit reconnecte une scène alors que React Native tourne encore, l'écran
déjà monté passe dans la nouvelle fenêtre (pas de seconde surface, qui rejouerait le lien du premier
lancement) et le lien reçu à la connexion est relayé comme un lien à chaud. L'ancien `AppDelegate` n'avait aucun relais `openURL` : un lien à chaud n'atteignait sans
doute jamais React Navigation depuis F5 (**J-076**). L'`AppDelegate` garde sa propriété `window`,
que le `SceneDelegate` affecte : React Native la lit encore (fermeture de LogBox en Debug).

Premier test appareil (iPhone 13, iOS 27.3, Debug) : le lien à chaud ouvre `JoinSession`, le lien
à froid non — l'app démarrait sur son onglet par défaut. Le `getInitialURL` par défaut de React
Navigation abandonne au bout de 150 ms, et le module natif `Linking` répond plus tard au démarrage
à froid (**J-077**). `linking.ts` fournit donc son propre `getInitialURL`, attendu jusqu'à 3 s
(`INITIAL_URL_TIMEOUT_MS`), qui rend `null` en cas d'échec ou de délai dépassé.

**Fusion de `develop` (2026-12-07)** : le pod Swift `FirebaseAuth` d'Anonymous Auth ne compilait
pas avec les pods en bibliothèques statiques (`FirebaseAuth-Swift.h` introuvable, **J-078**). Le
`Podfile` passe en frameworks statiques (`use_frameworks! :linkage => :static`,
`$RNFirebaseAsStaticFramework = true`, `use_modular_headers!` retiré) et tolère les en-têtes React
non modulaires dans les seules cibles `RNFB*`. Aucune version de pod ne change ; l'app se lie à
`Pods_Mivro.framework`. Build Xcode passé chez Cédric le 2026-12-07.

**Validé** : compilation et démarrage sur iPad, par Cédric ; liens à chaud et à froid (correctif
J-077) sur iPhone 13 ; le 2026-11-26, par Cédric, écran de chargement pendant la lecture du lien à
froid, fermeture de LogBox en Debug, liens et rotation sur iPad. **Reste à tester sur appareil** :
la scène reconnectée (non déclenchable à la demande), le lien à froid Android et la pile temps réel
(`TODO.md`).

## Erreur de suivi durable sur la carte (2026-11-19, branche `fix/erreur-suivi-durable`)

`useRealtimeStore.status` portait à la fois la santé de l'abonnement et les échecs du partage de
ma position : une erreur du GPS ou de la publication s'affichait, puis le prochain instantané des
autres participants posait `connected` et l'effaçait, alors que ma position n'était plus publiée.

- `useRealtimeStore` : `trackingErrorCode` et `setTrackingError`, à part de `status` et
  `errorCode` ; remis à `null` par `startTracking` et `stopTracking`. Commentaires traduits en
  anglais.
- `useRealtimeTracking` : les erreurs du watch GPS (callback et lancement) et de la publication
  posent l'erreur de suivi ; elle s'efface à la première publication réussie et au retrait du
  consentement. Un échec de publication arrivé après l'arrêt ou un changement de session est ignoré.
- `MapScreen` affiche l'erreur de suivi en priorité, sinon l'erreur de connexion ; le bouton reste
  « Arrêter le partage » pendant l'erreur (décision de Cédric : le suivi reprend seul si le GPS
  revient).
- 11 tests de plus (store 3, hook 5, `MapScreen` 3) ; les tests d'erreur GPS du hook vérifient
  désormais l'erreur de suivi.
- Courses des publications en vol (MINEURS du reviewer) : le résultat d'une publication est ignoré
  si le watch a été arrêté depuis son lancement (arrêt, redémarrage sur la même session,
  changement de session, retrait du consentement), et son succès n'efface pas une erreur posée
  après son lancement (une coupure GPS signalée pendant qu'elle était en vol reste affichée).
  4 tests de plus, qui rougissent sans le correctif.
- Publications qui se chevauchent (MINEUR du reviewer) : une erreur n'est effacée que par le succès
  d'une publication lancée après sa cause (numéro de lancement) ; le succès d'une publication
  récente efface donc l'échec d'une plus ancienne, et un échec arrivé après le succès d'une
  publication plus récente est ignoré. Le seuil retenu ne recule jamais (`Math.max`) : un échec
  ancien arrivé en retard ne permet pas à une publication partie avant une coupure GPS de
  l'effacer. 4 tests de plus, qui rougissent sans le correctif.
- TODO P3 « ⚠️ À SPÉCIFIER » : pendant une coupure GPS, un échec de publication remplace la cause
  GPS par la cause réseau (un seul code pour deux causes).

## Erreurs du temps réel affichées sur la carte (2026-11-19, branche `fix/erreurs-temps-reel-carte`)

`useRealtimeTracking` posait ses erreurs dans `useRealtimeStore` (`status: 'error'`, `errorCode`),
mais aucun écran ne les montrait (ERR-003) : un invité qui acceptait de partager sa position dans
une session partagée terminée ne voyait rien se passer.

- `MapScreen` affiche `realtime:errors.<code>` sous le résumé du pied de carte, en `text.error`,
  avec le rôle `alert` ; repli sur `realtime:errors.unknown` pour un code inconnu ou absent. Lu
  depuis le statut et non depuis la session suivie, qu'un démarrage refusé remet à `null`.
- Le message disparaît dès que le statut quitte `error` (redémarrage ou arrêt du suivi).
- Annonce : VoiceOver par `announceForAccessibility` (iOS), TalkBack par la région live (Android).
- Un refus de la localisation pendant le suivi n'emprunte plus le texte du refus du service temps
  réel : `useRealtimeTracking` le traduit en `permission_blocked` (« Active-la dans les réglages »),
  comme `useCreateSessionFlow` (JOURNAL J-068).
- 8 tests d'intégration de `MapScreen`, 4 du hook ; commentaires de `MapScreen.tsx` traduits en anglais.
- Restent au TODO : l'erreur de suivi effacée par le prochain instantané, l'annonce d'un refus répété.
- Hors périmètre : le sort de la session locale de l'invité (« ⚠️ À SPÉCIFIER AVEC CÉDRIC »).

## Marqueurs live de la carte — contraste sur les tuiles (2026-11-19, branche `fix/marqueurs-live-contraste`)

Les marqueurs live de `SessionMapView` utilisaient des tokens calés sur les surfaces du thème,
alors que les tuiles de carte restent claires en mode sombre (J-021) : ~1,78:1 en ligne en mode
sombre, et ~2,2:1 hors ligne en mode clair, défaut trouvé en cours de tâche (J-067).

- Quatre tokens `map.liveOnline`, `map.liveOnlineFill`, `map.liveOffline`, `map.liveOfflineFill`,
  identiques dans les deux thèmes ; ≈ 4,4:1 au minimum (4,36:1, en ligne sur la tuile claire).
- Le marqueur live (halo, bordure, point) n'utilise plus qu'eux ; 2 tests (thème clair et
  sombre), qui échouent sur l'ancien composant.
- Commentaires de `SessionMapView.tsx` traduits en anglais.
- Paires du test de contraste appliquées le 2026-11-19 en session déverrouillée (ancien
  EN-ATTENTE §8) : 12 paires `map.live*` et un test de complétude des tokens `map.*`, 103 tests.

## Règles RTDB — accès au niveau de la session (2026-11-16, branche `fix/regles-rtdb-niveau-session`)

L'item TODO « `sessions/$sessionId` sans `$other: false` » cachait un défaut plus large : les règles
n'accordaient rien au niveau `sessions/$sessionId`. Or le partage F5 y fait `get`, `onValue`,
`update` (création) et `remove` (suppression RGPD), et le temps réel F4 lit le nœud `participants`.
Les règles RTDB n'étant pas des filtres, ces appels sont refusés avec les règles déployées ; les
tests unitaires ne le voyaient pas, Firebase y étant mocké. Correction :

- **Lecture** ouverte au niveau session (rien de plus que les trois nœuds déjà lisibles).
- **Écriture** au niveau session seulement pour créer la session partagée (pas encore de `meta`)
  ou la supprimer en entier ; une écriture en bloc sur une session partagée reste refusée.
- **`$other` refusé** : aucun nœud frère de `meta`, `members` et `participants`.
- Règles des nœuds enfants inchangées. Raisonnement par appel client dans
  `database.rules.README.md`.
- Test structurel `databaseRules.test.ts` ; l'évaluation réelle demande l'émulateur Firebase
  (TODO, décision de Cédric).
- **Re-partage** (client) : un second appui sur « Partager » republiait la session, ce que les
  règles refusent → alerte d'échec sur une session qui fonctionne. `useSessionShare.share()`
  réutilise désormais le lien d'une session déjà partagée (propriétaire ou invité) et rouvre la
  share sheet, sans écrire en base (5 tests).
- **Session terminée non republiable** (client) : la création étant accordée tant que `meta`
  n'existe pas, un invité pouvait republier, après la suppression ou la purge de la session, sa
  copie locale avec les adresses des autres et un nouveau TTL. Une session chargée depuis le
  partage est désormais marquée (`MidpointSession.isSharedCopy`) et `share()` refuse de la
  publier (erreur `closed`, « Cette session est terminée. ») ; 5 tests.
- **Suivi temps réel d'une session terminée** (client) : après la fin distante, le suivi F4 de
  l'invité continuait à publier sa position, ce qui recréait sous l'id supprimé un nœud sans
  `meta`, hors de portée de la purge. `useRealtimeTracking` arrête le suivi d'une copie de
  session partagée dès que le store partagé ne la porte plus (nœud de position retiré) et refuse
  de le démarrer sur une copie terminée (erreur `closed`) ; 4 tests. Un consentement donné sans
  suivi actif (après ce refus) est retiré, pour que le bouton n'affiche pas « Arrêter le
  partage » sans rien publier ; 2 tests. Ce refus arrête d'abord tout suivi en cours, pour que
  le consentement ne s'applique pas à une autre session restée suivie ; 1 test. Au passage, le
  refus de
  `share()` faute de deux participants met aussi le store partagé en erreur (1 test complété).
- Relevé au passage : l'immuabilité de `meta` se contourne en supprimant `meta` puis en le
  réécrivant (TODO P3).
- **Reste à Cédric** : `firebase deploy --only database`, puis partage testé sur deux appareils.

## Vue carte POI — états loading, error et empty (2026-11-16, branche `fix/poi-carte-etats`)

`POIMapView` ne recevait ni `isLoading` ni `error` : pendant la recherche, ou après un échec, la vue
carte des POI montrait une carte sans marqueur ni explication (ERR-003). Correction :

- **Bandeau d'état en haut de la carte** : « Recherche des lieux... » avec un indicateur pendant le
  chargement, « Recherche impossible » et le message traduit du code d'erreur en cas d'échec,
  « Aucun lieu trouvé » quand la recherche ne renvoie rien. Même priorité que la liste (chargement >
  erreur > vide), mêmes clés i18n, aucune clé ajoutée. La carte, le cercle et les marqueurs restent
  affichés et manipulables autour du bandeau.
- **A11y** : l'erreur est annoncée comme alerte (`accessibilityRole="alert"`), le chargement et le
  vide passent par une live region polie ; fond opaque `surface.primary`, donc le contraste AA du
  texte ne dépend pas des tuiles de la carte.
- **`poiErrorKey` partagé** (`features/POI/utils/poiErrorKey.ts`), utilisé par la liste et la carte,
  avec ses propres tests.
- Tests : bandeau par état, priorités, erreur typée et non typée, marqueurs visibles sous l'erreur,
  `box-none` ; intégration `POIScreen` en vue carte (chargement et erreur).

## « Rayon de zone nul » — rayon de zone plancher à 500 m (2026-11-16, branche `fix/rayon-zone-nul`)

Avec des participants à la même adresse, `computeRadius` renvoyait 0 : la carte (`MapScreen`) et les
POI (`POIScreen`) testent `!midpointRadius` et affichaient « pas de calcul » alors que le calcul
avait eu lieu, et un rayon 0 partagé aurait été rejeté à la lecture (`positive()` dans
`MidpointSessionSchema` et `SharedSessionSchema`). Correction :

- **Rayon de zone porté à 500 m au minimum** (`MIN_ZONE_RADIUS_M`, `CalculateMidpointUseCase`) : le
  cercle est visible et couvre la zone où sont cherchés les lieux (même valeur que le plancher de
  recherche POI, qui reste en place). Un rayon calculé au-dessus de 500 m ne change pas.
- Schémas Zod et gardes d'écran inchangés : un rayon 0 n'est plus produit.
- Tests : points identiques, participants à ~100 m, rayon juste au-dessus du plancher, rayon accepté
  par les deux schémas, log du rayon plancher.

## POI « rayon minuscule » — rayon de recherche plancher à 500 m (2026-11-16, branche `fix/poi-rayon-minuscule`)

Symétrique du « rayon géant » : avec des participants à moins de ~200 m l'un de l'autre, le rayon
de zone passait sous 100 m et `SearchPOIUseCase` rejetait la recherche (`invalid_input`) → « Recherche
impossible / Erreur inattendue ». Corrections :

- **Rayon de recherche porté à 500 m au minimum** (`MIN_POI_SEARCH_RADIUS_M`, `usePOIQuery`, ~6 min à
  pied) : au-dessus de la borne de 100 m du use case, et assez large pour trouver des lieux. Le rayon
  envoyé à la recherche est donc borné entre 500 m et 25 km ; le rayon de zone ne change pas.
- **Test d'intégration hook + vrai use case** (`usePOIQuery.integration.test.ts`, seul le service
  POI mocké) de 1 m à 4 900 km : la jonction que les tests unitaires mockaient (JOURNAL J-065).

Hors périmètre, au TODO : rayon de zone nul (participants à la même adresse), qui affiche « pas de
calcul » sur la carte et les POI (P2, règle produit à fixer).

## POI « rayon géant » — erreur typée et rayon plafonné (2026-11-16, branche `fix/poi-rayon-geant`)

Avec des participants très éloignés (Paris + Tokyo, rayon de zone ~4 900 km), la liste affichait
« Erreur inattendue » suivi du message technique anglais. Le hook passait le rayon de zone tel quel
à la recherche : au-dessus de 100 km, `SearchPOIUseCase` la rejetait (`invalid_input`, « Radius must
not exceed 100000m ») sans appeler Overpass — c'est le cas du QA ; entre 25 et 100 km, Overpass
expirait. Corrections :

- **Rayon de recherche plafonné à 25 km** (`MAX_POI_SEARCH_RADIUS_M`, `usePOIQuery`), ce qui règle
  les deux cas. Le rayon de zone (cercle de la carte, partage) ne change pas.
- **`remark` d'Overpass lue** : une réponse HTTP 200 dont la `remark` signale un `runtime error` lève
  `query_timeout` (« timed out ») ou `server_error` (autre, ex. mémoire), au lieu d'afficher « Aucun
  lieu trouvé ». Une `remark` sans erreur est ignorée.
- **Pas de nouvelle tentative sur `query_timeout`** : elle ne faisait qu'allonger le chargement
  (jusqu'à ~75 s).
- **État d'erreur de `POIListView`** : titre « Recherche impossible » (`errors.title`) et message
  traduit du code ; repli `errors.unknown`. `errors.query_timeout` reformulé (« Sélectionne moins de
  catégories ou réessaie plus tard »).

Hors périmètre, au TODO : états loading et error de la vue carte (P2), bouton « Réessayer » (P3),
rayon de zone inférieur à 100 m, rejeté de la même façon par le use case (P2, JOURNAL J-065).

## Harness v2 — frontière de confiance (2026-09-26, branche `harness/beton`, non commité)

L'audit red-team de ce jour a montré qu'on pouvait contourner le harness de bout en bout : il pouvait
se réécrire lui-même, `--no-verify` était pré-approuvé, et il n'y avait ni CI ni protection de
`develop`. Réponse en quatre couches (**ADR-016**, journal **J-026 à J-035**) :

- **gardes** `PreToolUse` Bash et Edit ;
- **verrou** `scripts/harness.lock` ;
- **hook Stop** et **verdict reviewer scellé** au pre-commit ;
- **CI GitHub Actions** (`battery`, `security`, `harness-guard`) et protection de branche prête à
  être appliquée.

Une **table unique de capteurs** (`scripts/sensors.sh`, reprise de SmartBLE) alimente
`npm run check`, le Stop, le pre-push et la CI.

Nouveaux capteurs :

- identité native (J-023) ;
- liste blanche des dépendances ;
- références du journal ;
- shellcheck du harness ;
- parité des catalogues i18n FR/EN (31 cas) ;
- `JSON.parse` et `Response.json()` qui renvoient `unknown`.

**2026-09-28, session déverrouillée.** Les constats de la revue (J-036 à J-039, J-041) sont
corrigés :

- `harness-guard` passe sous `pull_request_target` ;
- le verdict est lu dans le dernier message du reviewer, vérifié dans le binaire 2.1.283 ;
- le garde Bash est réécrit ;
- `check-diff` refuse les configs imbriquées et échoue fermé.

Le déverrouillage est vérifié en réel. `check:harness` compte 427 assertions sous sandbox (424 en terminal ou en CI) après les revues successives et la première CI (J-036 à J-054 ; sandbox Bash de Claude Code actif depuis le 2026-10-08 ; §2 et §4 de J-051 appliqués le 2026-10-05 ;
harness défini par zones produit, comparées sans casse). Le verrou est généré (2026-10-05) et le stage `check` est vert. Les septième et huitième revues
(J-047 à J-050 : casse des chemins absolus, Read des secrets, options Prettier/ESLint, juge
`audit`) sont appliquées. Le stage `push` est entièrement vert depuis le 2026-10-08 (J-040 : lots 1 et 1 bis
mergés, PR #1 et #2) ; des avis restent acceptés nommément, avec une date d'expiration (liste à jour : J-040). Mise en service : RUNBOOK > « Harness ».

**2026-11-02, J-022 en partie.** Trois règles des docs deviennent des capteurs `fast` : l'index du
journal suit ses sections (`docrefs`) ; le RUNBOOK ne prescrit plus un script qu'un document
déclare remplacé, et aucune case ouverte du TODO ou du RUNBOOK ne nomme une branche `harness/*`
déjà mergée (`docfacts`, `scripts/check-docs-facts.sh`). Rejouées sur les docs d'avant `507b275`,
elles attrapent les quatre cas réels relevés par les revues de J-057.

## ADR rattrapage — série ADR-001→014 complète (2026-07-14)

Documentation rétroactive des décisions d'architecture manquantes, au format imposé
(Contexte / Décision / Raisons / Compromis / Alternatives écartées), dans
`docs-site/docs/adr/` :

- **ADR-001** Nominatim + Overpass (OSM) vs Google — géocodage/POI
- **ADR-002** Clean Architecture + Ports/Adapters (principes ; forme actualisée par ADR-014)
- **ADR-003** React Native CLI (bare) vs Expo
- **ADR-004** Auth « guest-first » (compte optionnel)
- **ADR-005** Zustand + TanStack Query vs Redux
- **ADR-007** New Architecture (Fabric + TurboModules)
- **ADR-008** MMKV + Keychain + AsyncStorage (stockage par sensibilité)
- **ADR-009** Montée en charge des APIs externes (usage OSM → self-host)
- **ADR-010** Observabilité Sentry + PostHog (orientés vie privée)
- **ADR-014** _(bonus)_ Réorganisation feature-first + `services/` + tests co-localisés — documente le refactor du 2026-07-13 et actualise ADR-002 (forme).

ADR-006/011/012/013 existaient déjà. La série est désormais **complète et sans trou**.
Aucun code touché ; commits sur `develop`.

## Refactor archi — layer-first → feature-first + `services/` + tests co-localisés (2026-07-13)

**Objectif** : aligner l'organisation des dossiers sur `p0153_lineguard_studio_mobile` (feature-first + couche `services/{domain,infra,utils}` + `serviceContainer`, state Zustand centralisé), **en ajoutant** des **tests co-localisés** (chaque `*.test` à côté de son sujet). **Périmètre = dossiers uniquement** : stack inchangée (Zustand/Zod/TanStack), adapters classes conservés, **Atomic Design gardé** (DS-004). Zéro changement de comportement.

**Fait** (refactor purement structurel, `git mv` → historique préservé, `npm run check` vert, **1133 tests** intacts) :

- `core/{entities,theme,utils}` → `src/entities/`, `src/theme/`, `src/services/utils/`.
- `core/{usecases,ports}` → `src/services/domain/<domaine>/` (par domaine : midpoint, geocode, geolocation, poi, sharing, realtime, user, biometric, storage, crash).
- `infrastructure/` → `src/services/infra/` ; `di/container.ts` → `src/services/serviceContainer.ts` ; `di/queryClient.ts` → `src/services/queryClient.ts`.
- `presentation/stores` → `src/state/` ; `presentation/navigation` → `src/navigations/` ; `presentation/App.tsx` → `src/App.tsx`.
- `presentation/screens` + hooks de feature → `src/features/{Session,POI,Sharing,Profile,Biometric}/{screens/<Nom>/,hooks/}` ; hooks transverses (`useDebounce`, `useCrashReporter`) → `src/hooks/` ; `poiIcons` → `features/POI/utils/`.
- `presentation/components` → `src/components/` (arbo Atomic Design inchangée).
- **Tests** : tous déplacés de `src/__tests__/**` à côté de leur sujet ; intégration en `*.integration.test.tsx` ; helpers → `src/test-utils/` ; E2E Maestro → `e2e/` (racine).
- **Config** : alias `@core/@infrastructure/@presentation` remplacés par `@features @services @components @state @entities @theme @hooks @navigations @test-utils` (tsconfig + babel + jest) ; seuils de coverage jest remappés sur les nouvelles couches.
- **Docs** : CLAUDE.md v8.9, ARCHITECTURE.md réécrit (overview + arbre + règle de dépendance + alias).

**Reporté (non bloquant)** : barrels `features/<F>/index.ts` (imports en chemin direct pour l'instant).

## F8 — Verrou biométrique (Face ID / Touch ID / empreinte) — livrée + testée + reviewée APPROVED (2026-06-29, non commitée)

**Décision produit (MVP, réversible)** : verrou biométrique **opt-in pour TOUT utilisateur, guest inclus** — la contrainte « compte requis » du backlog est **relâchée** car F6 (Auth) reste bloqué par les comptes dev. À re-durcir quand F6 existera (pas d'ADR dédié — décision MVP consignée en TODO « Décisions en attente »).

**Architecture (keychain confiné à l'infra)** : `react-native-keychain` n'est importé QUE par l'adapter ; core et presentation passent par le port `IBiometricService` (DI) → testable sans device (port mocké), swap = 1 ligne DI.

- **Core** : port `IBiometricService` (`getSupportedType`, `isEnrolled`, `authenticate(reason)`, `enableLock`, `disableLock`) + types `BiometricType` (`face`/`fingerprint`/`iris`) + `BiometricErrorCode` (`not_available`/`not_enrolled`/`cancelled`/`failed`/`unknown`) + erreur typée `BiometricError`.
- **Infra** : `KeychainBiometricService` (`src/infrastructure/security/`) — pose un **secret sentinelle** en `ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE` + `ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY` (le passcode device sert de **secours natif** anti-lockout) ; `authenticate` relit la sentinelle (déclenche le prompt natif) et compare **sans jamais logger la valeur** (LOG-001) ; mappe `BIOMETRY_TYPE` natif → `BiometricType` ; mapping erreurs **heuristique sur le message natif** (la lib ne fournit pas de codes typés au rejet) ; reçoit le `crashReporter` (report sauf annulation/échec attendus).
- **Presentation** :
  - Store : `usePreferencesStore.biometricEnabled` (bool, **persisté MMKV**) + `setBiometricEnabled`.
  - Hook `useBiometricLock` : détecte `supportedType`, gère `isLocked` au lancement, **re-lock dès `inactive`/`background`** (masque le contenu dans l'app-switcher) **ET** au retour `→ active` ; expose `unlock`, `enableLock`/`disableLock` (auth de confirmation à l'activation), et l'**échappatoire anti-lockout** `disableLockAndContinue` + `showDisableEscape` (après 3 échecs ou biométrie inutilisable) ; **auto-désactivation** si la biométrie n'est plus enrôlée/dispo au montage. Sélecteurs Zustand atomiques (évite la boucle de rendu v5).
  - Molecule `BiometricLockScreen` (`molecules/BiometricLockScreen/`) : overlay plein écran bloquant, **auto-prompt différé jusqu'à `supportedType` connu** (libellé correct Face ID/Touch ID), message d'erreur i18n, bouton « Désactiver le verrou et continuer » (échappatoire), a11y `accessibilityViewIsModal`/live region.
  - Gate : `App.tsx` définit `BiometricLockGate` (consomme `useBiometricLock`) enveloppant l'arbre ; quand verrouillé, masque l'arbre aux lecteurs d'écran (`importantForAccessibility="no-hide-descendants"` Android + `accessibilityElementsHidden` iOS) et rend l'overlay par-dessus.
  - Toggle opt-in dans `ProfileScreen`.
- **DI** : `biometricService` (`KeychainBiometricService`, reçoit le `crashReporter`) câblé dans `di/container.ts` (swap = 1 ligne).
- **i18n** : namespace `biometric` FR + EN (titre/sous-titre du verrou, types, erreurs typées, échappatoire). Zéro string hardcodée.
- **Natif** : iOS `NSFaceIDUsageDescription` (Info.plist) ; Android `<uses-permission android:name="android.permission.USE_BIOMETRIC" />` (AndroidManifest).
- **Fichiers clés** : `core/ports/IBiometricService.ts`, `infrastructure/security/KeychainBiometricService.ts`, `presentation/hooks/useBiometricLock.ts`, `presentation/components/molecules/BiometricLockScreen/`, `presentation/stores/usePreferencesStore.ts`, `presentation/App.tsx`, `presentation/screens/ProfileScreen.tsx`, `di/container.ts`, `i18n/index.ts`, `i18n/locales/{fr,en}/biometric.json`, `ios/Mivro/Info.plist`, `android/app/src/main/AndroidManifest.xml`.
- **Tests** : ~140 cas F8 ; suite globale **1133 tests** (85 suites) verts, `npm run check` vert, seuils de coverage respectés. Keychain mocké via le port `IBiometricService` (zéro `any`). Nouveaux fichiers : `IBiometricService.test.ts`, `infrastructure/security/` (adapter), `useBiometricLock.test.tsx`, `BiometricLockScreen.test.tsx` ; modifiés : `usePreferencesStore.test.ts`, `ProfileScreen.test.tsx` (intégration toggle).

**Corrections de review appliquées (après 1 tour) — 1 bloquant + 1 majeur + 2 mineurs** :

1. **(bloquant) anti-lockout double filet** : `BIOMETRY_ANY` seul enfermait l'utilisateur si la biométrie devenait indisponible (enrôlement retiré / lockout « too many attempts ») → ajout du **fallback passcode device** (`BIOMETRY_ANY_OR_DEVICE_PASSCODE`) **ET** d'une échappatoire applicative (`disableLockAndContinue` + auto-désactivation si biométrie inutilisable au montage + bouton après 3 échecs).
2. **(majeur) masquage app-switcher** : le re-lock ne se faisait qu'au retour `→ active`, exposant le contenu dans la vignette du multitâche → re-lock avancé dès `inactive`/`background` (avant le snapshot OS).
3. **(mineur) a11y du gate** : masquer l'arbre sous-jacent aux lecteurs d'écran quand verrouillé (`importantForAccessibility`/`accessibilityElementsHidden`).
4. **(mineur) prompt différé** : l'auto-prompt partait avant que `supportedType` soit résolu → libellé générique ; différé jusqu'à `supportedType !== null` pour afficher « Face ID »/« Touch ID ».

**Reste à Cédric** : tester sur **device réel** (Face ID / Touch ID / empreinte ; simulateur iOS : Features → Face ID → Enrolled/Matching), fallback passcode device, échappatoire anti-lockout, masquage de l'app-switcher (voir TODO.md). Point edge iOS à vérifier (re-lock parasite `previous==='inactive'` au 1er lancement) consigné en dette.

## F5 — Partage de session (deep link + join collaboratif live) — livrée + testée + reviewée APPROVED (2026-06-20, non commitée)

**Décision produit** : join = **participant collaboratif** (l'invité ajoute son point de départ → midpoint **recalculé** → tous voient le nouveau midpoint + positions live F4) → **session collaborative live** synchronisée via Firebase RTDB. Session partagée sur **Firebase RTDB** (étend la structure F4 sans toucher au nœud `participants`). Lien = `mivro://session/{sessionId}`. Expiration 24h (guest) / 7j (compte), encodée dans `meta.expiresAt`, vérifiée à l'ouverture.

**Modèle Firebase étendu** (distinct des positions live F4) :

```text
sessions/{sessionId}/
  meta/                 { createdAt, expiresAt, ownerType: guest|account, status: open|closed, midpoint?, midpointRadius? }
  members/{memberId}/   { displayName, avatarId?, startLocation: { latitude, longitude, address? } }  ← points de DÉPART
  participants/{id}/    positions GPS live (F4 — jamais altéré par F5)
```

**Fichiers clés**

- core entités : `src/core/entities/SharedSession.ts` (meta + members, Zod ; `computeExpiresAt` 24h/7j, `buildShareLink`, TTL constants `SHARE_TTL_GUEST_MS`/`SHARE_TTL_ACCOUNT_MS`)
- core port : `src/core/ports/ISessionShareService.ts` (`shareSession`/`joinSession`/`subscribeToSharedSession`/`deleteSharedSession` + `SessionShareError` typée)
- core usecases : `src/core/usecases/ShareSessionUseCase.ts`, `JoinSessionUseCase.ts` (vérif expiration/statut, ajout membre, **recalcul midpoint** via `CalculateMidpointUseCase` avec relecture du roster anti-race)
- infra adapter : `src/infrastructure/realtime/FirebaseSessionShareService.ts` (API modulaire v25, réutilise l'URL EU, validation Zod, error mapping, LOG-001, **n'altère jamais** le nœud F4 `participants`)
- presentation : `src/presentation/stores/useSharedSessionStore.ts` (non persisté, `isOwner`), `hooks/useSessionShare.ts` (share natif + Alert succès/erreur), **`hooks/useSharedSessionSync.ts`** (abonnement live RTDB monté dans `MapScreen`, désabonnement au démontage/changement de sessionId), `screens/JoinSessionScreen.tsx` (loading/success/error, a11y), `navigation/linking.ts` (scheme `mivro://`) ; bouton Partager sur `MapScreen` ; action `loadSharedSession` sur `useSessionStore` ; suppression RGPD du nœud (`deleteSharedSession`) au reset par le PROPRIÉTAIRE dans `useCreateSessionFlow`
- i18n : `src/i18n/locales/{fr,en}/share.json` (namespace `share`)
- DI : `sessionShareService` + `shareSessionUseCase` + `joinSessionUseCase`
- natif : `ios/Mivro/Info.plist` (`CFBundleURLTypes` scheme `mivro`), `android/app/src/main/AndroidManifest.xml` (`<intent-filter>` scheme `mivro`)
- rules : `database.rules.json` (+ `sessions/$sessionId/meta` + `members/$memberId`)

**Qualité** : ~143 cas F5 ajoutés ; suite globale **1021 tests** (81 suites) verts, `npm run check` vert ; coverage core 100 % / infra ~98 % / presentation ~94 %.

**5 corrections de review appliquées (après 1 tour)** : (1) **join live** — l'invité ne voyait pas les mises à jour collaboratives → ajout du hook `useSharedSessionSync` (abonnement RTDB monté dans `MapScreen`) ; (2) **suppression RGPD** — le nœud Firebase n'était jamais supprimé → `deleteSharedSession` déclenché explicitement au reset par le **propriétaire** (un joiner ne purge que son local) ; (3) **gestion d'erreurs** — `JoinSessionScreen` distingue `expired`/`not_found`/`closed` et états loading/error ; (4) **anti-race** — `JoinSessionUseCase` **relit le roster** avant de recalculer le midpoint (évite le lost-update quand deux invités rejoignent simultanément) ; (5) **rules** — `sessions/$sessionId/meta` + `members/$memberId` validés (forme alignée Zod, `$other` refusé aux feuilles).

**Reste à Cédric** : redéployer les rules étendues (`firebase deploy --only database`), `pod install`, rebuild natif (scheme deep link), tester l'ouverture du lien (`xcrun simctl openurl booted mivro://session/<id>` / `adb shell am start -a android.intent.action.VIEW -d "mivro://session/<id>"`) + join multi-devices + recalcul live + suppression en fin de session (voir TODO.md).

## Tableau des sprints

| Sprint         | Période (commits)  | Statut     | Commit(s)                     |
| -------------- | ------------------ | ---------- | ----------------------------- |
| Setup          | 2026-04-27 → 04-30 | ✅ Fait    | `0600f76` → `7cdacc9`         |
| S01-02         | 2026-04-30 → 05-01 | ✅ Fait    | `c8dcb29` `a1065f2` `0e92689` |
| Rename         | 2026-05-07         | ✅ Fait    | `8dbaba3` `8d6425e`           |
| S03-04         | 2026-05-07         | ✅ Fait    | `593ae51` `1ff8ad6`           |
| F1             | 2026-05-08         | ✅ Fait    | `0e2db7c`                     |
| S05-06 (F2)    | 2026-05-08         | ✅ Fait    | `cf70fce` `eb022c9`           |
| S07-08 (F3)    | 2026-05-10 → 05-11 | ✅ Fait    | `0bca95f` `4804539`           |
| QA P0          | 2026-05-25         | ✅ Fait    | `f520911`                     |
| QA P1          | 2026-06-15         | ✅ Fait    | `786a4e9` `ed7b0ee` `c01e29c` |
| F7 Profil (P1) | 2026-06-20         | ✅ Fait    | `0ade2e2`                     |
| F7 Profil (P2) | 2026-06-22         | ✅ Fait    | `ebf1215`                     |
| F4 Temps réel  | 2026-06-24 → 06-25 | ✅ Fait    | `1c73eeb` `c9a76d1`           |
| F5 Partage     | 2026-06-29         | ✅ Fait    | `d112edb`                     |
| F8 Biométrie   | 2026-06-29         | ✅ Fait\*  | non commité                   |
| F6 Auth        | —                  | 📋 Backlog | —                             |
| ADR rattrapage | 2026-07-14         | ✅ Fait    | `3eaa6d4`                     |
| PostHog        | —                  | 📋 Backlog | —                             |
| Beta           | —                  | 📋 Backlog | —                             |

F7 (passes 1 & 2) est désormais **commitée** (`0ade2e2`, `ebf1215`). F4 et F5 sont désormais **commitées** (`1c73eeb`+`c9a76d1` pour F4, `d112edb` pour F5 ; `3385acf` ajoute le `.gitignore` des configs natives Firebase + une Cloud Function de purge RGPD).
\*F8 Biométrie : code applicatif **livré + testé (1133 tests) + reviewé APPROVED** (après 1 tour de corrections), pas encore commité au moment de cette mise à jour. **Restent à Cédric** : vérif sur device réel (Face ID/Touch ID/empreinte, fallback passcode, échappatoire anti-lockout, masquage app-switcher) — voir TODO.md.
\*F4 Temps réel Firebase : code applicatif **livré + testé (867 tests) + reviewé APPROVED** (après 1 tour de corrections review), pas encore commité au moment de cette mise à jour. Le **projet Firebase EU (`mivro-40125`, europe-west1) est désormais fourni et câblé** (URL, env var, rules, `firebase.json` — voir « Câblage Firebase EU » + ADR-006) : la PAUSE « transport » est levée. **Restent à Cédric** : enregistrer les apps iOS/Android (fichiers `GoogleService-Info.plist` / `google-services.json`), déployer les rules, `pod install`, puis vérif device (voir TODO.md).
\*F5 Partage de session : code applicatif + config native + rules **livrés + testés (1021 tests) + reviewés APPROVED** (après 1 tour de corrections review), pas encore commité. Bâti sur F4 (RTDB EU), étend le modèle Firebase (`meta` + `members`) sans toucher au nœud `participants`. **Restent à Cédric** : redéployer les rules étendues, `pod install`, rebuild natif, tester l'ouverture du deep link + join multi-devices (voir TODO.md). Prochaine feature sans blocker : **F8 Biométrie** (F6 Auth bloqué par comptes dev).

---

## Détail des features livrées

### Setup + S01-02 — Fondations (`7cdacc9` → `0e92689`)

- Init RN 0.85.2, New Architecture ON, bundle id `com.cedricpineau.midpoint`.
- Navigation : `RootNavigator` (native-stack) + `BottomTabsNavigator`.
- Stores Zustand (`useAuthStore`, `usePreferencesStore`, `useSessionStore`) + persistance MMKV chiffrée (`MMKVStorageService`, `getEncryptionKey`, `zustand-mmkv-adapter`).
- Entités core (Zod) + DI container (`src/di/container.ts`, `queryClient.ts`).
- Observabilité Sentry (`SentryCrashReporter` + `sanitizers.ts` scrubbing RGPD).
- **Fichiers clés** : `di/container.ts`, `infrastructure/storage/*`, `infrastructure/crash/*`, `presentation/stores/*`.

### S03-04 — Geocoding + Geolocation (`593ae51`, `1ff8ad6`)

- `NominatimGeocodeService` (port `IGeocodeService`) + `useGeocodeQuery` (TanStack, cache 1 min, retry 2×).
- `RNGeolocationService` (port `IGeolocationService`) + reverse geocoding.
- Use cases `SearchAddressUseCase`, `GetCurrentLocationUseCase`.
- **Fichiers clés** : `infrastructure/geocode/`, `infrastructure/geolocation/`, `hooks/useGeocodeQuery.ts`.

### F1 — Création de session (`0e2db7c`)

- `CreateSessionScreen` : saisie 2-5 points, `AddressAutocomplete` (+ `AddressResultItem`), bouton GPS.
- Orchestration via `useCreateSessionFlow`, debounce saisie (`useDebounce`).
- **Fichiers clés** : `screens/CreateSessionScreen.tsx`, `molecules/AddressAutocomplete/`, `hooks/useCreateSessionFlow.ts`.

### F2 — Midpoint + carte (`cf70fce`, `eb022c9`)

- `CalculateMidpointUseCase` + utils `geo/centroid`, `geo/radius`, `geo/distance` (Haversine).
- `MapScreen` + `SessionMapView` (react-native-maps) : markers participants + cercle de zone.
- `useMidpointCalculation` (calcul + persistance store).
- **Fichiers clés** : `usecases/CalculateMidpointUseCase.ts`, `core/utils/geo/*`, `molecules/SessionMapView/`.

### F3 — POI Overpass (`0bca95f`, `4804539`)

- `OverpassPOIService` (port `IPOIService`) + `SearchPOIUseCase` + `usePOIQuery` (cache 5 min, retry 2×).
- `POIScreen` avec toggle liste/carte : `POIListView`, `POIMapView`, `POICard`, `POIDetailSheet` (@gorhom/bottom-sheet), `POIScreenHeader`, `CategoryChip`, `poiIcons`.
- **Fichiers clés** : `infrastructure/poi/OverpassPOIService.ts`, `screens/POIScreen.tsx`, `molecules/POI*`.

### QA P0 — 7 bugs critiques device (`f520911`)

- Correction de 7 bugs bloquants remontés au QA device (voir `01-checklist-qa-technique.md`).

### QA P1 — accessibilité & robustesse (2026-06-15)

- **VoiceOver** : `SessionMapView` annonce la carte (prop `accessibilityLabel` + `accessible`/`role=image`), hint « Vue liste » clarifié dans `MapScreen`.
- **Erreur réseau** : `AddressAutocomplete` mappe `GeocodeError.code` → messages i18n dédiés (`geocode_network`/`rate_limited`/`server`), qui existaient mais étaient inutilisés.
- **GPS hors-ligne** : `GetCurrentLocationUseCase` renvoie `{ location, addressResolved }`; `useCreateSessionFlow` expose `gpsNotice`; `CreateSessionScreen` affiche une notice non-bloquante.
- **EmptyState / layout 200 %** : backdrop autocomplete 0.5→0.7, corps du sheet `flex:1`, compteur F1 `flexWrap` (à re-vérifier device).
- **Fichiers clés** : `AddressAutocomplete.tsx`, `SessionMapView.tsx`, `MapScreen.tsx`, `GetCurrentLocationUseCase.ts`, `useCreateSessionFlow.ts`, `CreateSessionScreen.tsx`, i18n `create`/`map`.
- **Tests** : +8 (network/rate-limited messages, map accessible, addressResolved true/false, gpsNotice). Total 603, `npm run check` vert.

### F7 — Profil, passe 1 (2026-06-20, non commité)

Première passe de la feature Profil : édition du `displayName` + sélection d'un avatar parmi **20 avatars emoji prédéfinis**. Le **photo picker est reporté en passe 2** (étape native, voir TODO).

- **Décision tranchée** : avatars **emoji-based** (pas de SVG vectoriel, pas de dépendance native), rendus via `<Text>` sur un fond coloré tiré de la palette du Design System. Lève la décision en attente « Avatars F7 : SVG ou emoji ». Voir ADR-012.
- **Core** :
  - `entities/Avatar.ts` — `AvatarSchema`, `AvatarIdSchema` (enum de 20 ids), liste `AVATARS` (emoji + `backgroundColor` palette), `getAvatarById` (lookup O(1), `safeParse` défensif → `undefined` si id inconnu), types `Avatar` / `AvatarId` / `PredefinedAvatar`.
  - `usecases/UpdateProfileUseCase.ts` — use case **pur** (pas de port, pas d'effet de bord) : `execute(current, patch)` valide le patch (`UpdateProfileInputSchema` : `displayName` trim 1..50, `avatarId` optionnel) puis re-valide le `User` complet via `UserSchema`. Câblé dans `di/container.ts` (`updateProfileUseCase`).
  - `entities/User.ts` et `entities/MidpointSession.ts` (participant) portent désormais un `avatarId?` (validé par `AvatarIdSchema`).
- **Presentation** :
  - Store : `useAuthStore.updateProfile(input)` (persisté MMKV) délègue à `UpdateProfileUseCase` ; exposé via le hook `useAuth`.
  - Atom `Avatar` (`atoms/Avatar/`) : rend l'emoji sur fond coloré, ou une initiale en fallback (`fallbackName`).
  - Molecule `AvatarPicker` (`molecules/AvatarPicker/`) : grille `radiogroup` accessible (A11Y-003).
  - `ParticipantCard` **refactorée** pour consommer l'atom `Avatar` → déduplication de la logique d'initiale.
  - `ProfileScreen` enrichi (édition nom + grille avatars).
- **i18n** : namespace `profile` complété FR + EN (`displayName.*`, `avatarPicker.*`, `avatarNames.*` pour les 20 ids).
- **Fichiers clés** : `core/entities/Avatar.ts`, `core/usecases/UpdateProfileUseCase.ts`, `core/entities/User.ts`, `core/entities/MidpointSession.ts`, `atoms/Avatar/`, `molecules/AvatarPicker/`, `molecules/ParticipantCard/`, `screens/ProfileScreen.tsx`, `stores/useAuthStore.ts`, `hooks/useAuth.ts`, `di/container.ts`, `i18n/locales/{fr,en}/profile.json`.
- **Tests** : 7 fichiers touchés (~80 cas) — nouveaux : `Avatar.test.ts` (entité), `UpdateProfileUseCase.test.ts`, `Avatar.test.tsx` (atom), `AvatarPicker.test.tsx`, `ProfileScreen.test.tsx` (intégration) ; modifiés : `ParticipantCard.test.tsx`, `useAuthStore.test.ts`. `npm run check` vert (**661 tests**), seuils de coverage respectés.
- **Reporté en passe 2** : photo picker (`react-native-image-picker` — npm install + pod install + permissions Info.plist/AndroidManifest) ; `avatarId` ajouté à `Participant` mais **pas encore peuplé** à la création de session (`useCreateSessionFlow`) — `ParticipantCard` l'affichera dès qu'il sera fourni.

### F7 — Profil, passe 2 : photo (2026-06-20, non commité)

Seconde passe de F7 : ajout d'une **photo de profil optionnelle** (galerie / caméra), en plus des avatars emoji. F7 est désormais **entièrement livrée**.

- **Libs ajoutées** : `react-native-image-picker` + `@dr.pogodin/react-native-fs` (npm install + `pod install` OK).
- **Architecture (découplage natif via port)** :
  - Port `IProfilePhotoService` (core) + adapter `ImagePickerProfilePhotoService` (infra, `src/infrastructure/media/`), reçoit le `crashReporter` par constructeur, câblé dans le container (`profilePhotoService`).
  - Hook `useProfilePhoto` (presentation) : orchestre pick → persist `photoUri` → cleanup, expose loading/error.
  - La presentation **n'importe jamais** les libs natives : tout passe par le port → testable sans device (mocks typés image-picker + FS).
- **Stockage FileSystem** (cf. CLAUDE.md > STORAGE, acté en **ADR-013**) : photo resize **200×200** (resize natif du picker via `maxWidth/maxHeight`) copiée dans `Documents/profile-photos/<uuid>.jpg` ; **seul le chemin** est stocké dans `User.photoUri` (Zod) et persisté MMKV. Cleanup best-effort de l'ancien fichier au remplacement / à la suppression.
- **Core** : `User.photoUri?` (Zod, `min(1)`) sur les deux variantes guest/auth ; `UpdateProfileUseCase` gère set (chemin) / clear (`photoUri: null` → champ retiré).
- **Presentation** :
  - Atom `Avatar` étendu : priorité de rendu **photo (`<Image>`) > emoji (`avatarId`) > initiale**.
  - `ProfileScreen` : boutons galerie / caméra / supprimer + états loading / erreur (via `useProfilePhoto`).
  - `useCreateSessionFlow` : le participant ajouté via GPS « ma position » reçoit l'`avatarId` (emoji) du user courant — **jamais la photo** (cohérence légère + vie privée).
- **Permissions natives** : iOS `NSCameraUsageDescription` + `NSPhotoLibraryUsageDescription` (Info.plist) ; Android `CAMERA` (la galerie utilise le Photo Picker système, sans permission de lecture).
- **i18n** : namespace `profile.photo` FR + EN (boutons, loading, erreurs typées).
- **Fichiers clés** : `core/ports/IProfilePhotoService.ts`, `infrastructure/media/ImagePickerProfilePhotoService.ts`, `hooks/useProfilePhoto.ts`, `core/entities/User.ts`, `core/usecases/UpdateProfileUseCase.ts`, `atoms/Avatar/`, `screens/ProfileScreen.tsx`, `hooks/useCreateSessionFlow.ts`, `di/container.ts`, `i18n/locales/{fr,en}/profile.json`, `ios/.../Info.plist`, `android/.../AndroidManifest.xml`.
- **Tests** : ~133 cas F7 au total ; suite globale **718 tests** (63 suites) verts, seuils de coverage respectés. Nouveaux/étendus : entité `User.photoUri`, `UpdateProfileUseCase` clear, adapter (mock image-picker + FS), hook `useProfilePhoto`, atom `Avatar` (photo), intégration `ProfileScreen`.
- **Reste** : vérification sur device (permissions réelles, resize effectif, persistance du chemin après kill, cleanup FS réel, ouverture du picker) — voir TODO.md.

---

### F4 — Temps réel Firebase (multi-participants live) — livrée + testée + reviewée APPROVED (2026-06-20, non commité)

> Transport tranché : **Firebase Realtime Database** (`@react-native-firebase/app` + `/database` v25, **API modulaire**) — décision actée en **ADR-006**. Code applicatif **livré + testé (867 tests) + reviewé APPROVED** (1 tour de corrections review appliqué). Le **projet Firebase EU est désormais fourni et câblé** (`mivro-40125`, europe-west1 ; URL, env var, rules, `firebase.json` — voir « Câblage Firebase EU » ci-dessous). Restent à Cédric les fichiers de config natifs (`GoogleService-Info.plist` iOS / `google-services.json` Android), le déploiement des rules et `pod install`. Aucun faux fichier de config n'a été créé.

- **Core** :
  - Entité `RealtimeParticipant` (Zod strict) : `participantId`, `latitude`, `longitude`, `updatedAt` (epoch ms serveur), `speed` (km/h), `heading` [0,360), `isOnline`. + `RealtimeLocationUpdate` (sous-ensemble publié par le device).
  - Port `IRealtimeService` : `subscribeToSession → unsubscribe`, `publishLocation`, `leaveSession` + `RealtimeError` typée (`not_configured`/`network`/`permission_denied`/`invalid_data`/`unknown`).
  - `TrackParticipantsUseCase` : orchestre subscribe/publish/leave, valide les entrées (Zod sur la position), **aucune dépendance infra**.
  - Port `IGeolocationService` étendu : `watchPosition(onSample, onError?, options?) → clearWatch` + types `PositionSample` (coordonnées + speed km/h + heading), `WatchPositionOptions`.
- **Infrastructure** :
  - `FirebaseRealtimeService` (`infrastructure/realtime/`) : implémente le port via l'API modulaire (`getDatabase/ref/onValue/onDisconnect/update/remove/serverTimestamp`). Structure exacte `sessions/{sessionId}/participants/{participantId}`. **Valide chaque entrée lue via Zod** (TS-004, entrées invalides ignorées + reportées), try/catch partout (ERR-001), mapping erreurs → `RealtimeError`, crashReporter, logs LOG-001 **sans coordonnées brutes**. `onDisconnect → isOnline=false` armé après l'écriture, avec `{ isOnline: false, uid }` (ordre d'origine « avant », inversé par J-072) ; `leaveSession` annule l'`onDisconnect` puis `remove` le nœud (RGPD).
  - `RNGeolocationService.watchPosition` : normalise la vitesse native m/s → km/h, borne le cap [0,360), valide via Zod, expose une fonction d'arrêt (`clearWatch`).
- **Presentation** :
  - `useRealtimeStore` (Zustand, **NON persisté** — RGPD) : map `participantId → RealtimeParticipant`, `status` (idle/connecting/connected/error), `hasSharingConsent`, actions start/stop/setParticipants/setStatus/setSharingConsent. `stopTracking` purge l'état (aucune position en mémoire).
  - Hook `useRealtimeTracking` : relie `geoloc.watchPosition → publish` et `subscribe → store`. **Opti batterie** : publication throttlée 5s si speed>5 km/h / 30s à l'arrêt ; **coupée si l'app passe en arrière-plan (AppState)**. La publication n'a lieu **que si `hasSharingConsent=true`** (RGPD) ; l'abonnement (voir les autres) reste autorisé sans consentement. `stop()` → `leaveSession` (remove du nœud). N'importe jamais firebase (passe par le port + DI).
  - UI : `SessionMapView` étendu avec des **markers live distincts** (halo online/offline) des points de départ ; molecule `LiveParticipantsList` (vue liste a11y A11Y-006 : nom, statut online/offline, distance au midpoint) ; molecule `RealtimeConsentModal` (consentement RGPD **explicite et séparé**). `MapScreen` orchestre : bouton « Partager / Arrêter », modal de consentement, markers live + section liste live dans la modal a11y, `leaveSession` au démontage.
- **DI** : `IRealtimeService → FirebaseRealtimeService` + `TrackParticipantsUseCase` câblés dans `di/container.ts` (swap = 1 ligne).
- **i18n** : namespace `realtime` FR + EN (consentement, statut online/offline, liste, actions, a11y, erreurs typées). Zéro string hardcodée.
- **Config native (préparée pour Cédric)** :
  - iOS `Podfile` : ajout de `use_modular_headers!` (requis par les pods Swift Firebase).
  - Android : classpath `com.google.gms:google-services:4.4.2` (`android/build.gradle`) + `apply plugin: "com.google.gms.google-services"` (`android/app/build.gradle`).
  - iOS init Firebase : **aucun `[FIRApp configure]` manuel** — RNFirebase v25 auto-configure via `GoogleService-Info.plist` au build (AppDelegate inchangé).
- **Fichiers clés** : `core/entities/RealtimeParticipant.ts`, `core/ports/IRealtimeService.ts`, `core/ports/IGeolocationService.ts` (watchPosition), `core/usecases/TrackParticipantsUseCase.ts`, `infrastructure/realtime/FirebaseRealtimeService.ts`, `infrastructure/geolocation/RNGeolocationService.ts`, `presentation/stores/useRealtimeStore.ts`, `presentation/hooks/useRealtimeTracking.ts`, `presentation/components/molecules/{LiveParticipantsList,RealtimeConsentModal}/`, `presentation/components/molecules/SessionMapView/SessionMapView.tsx`, `presentation/screens/MapScreen.tsx`, `di/container.ts`, `i18n/locales/{fr,en}/realtime.json`, `ios/Podfile`, `android/build.gradle`, `android/app/build.gradle`.
- **Tests** : ~168 cas F4 ajoutés (+2 pour les branches de `db()`, voir « Câblage Firebase EU ») ; suite globale **867 tests** (71 suites) verts, seuils de coverage respectés. Firebase mocké via le port `IRealtimeService`, `watchPosition` mocké via le port geoloc (zéro `any`). Nouveaux fichiers : `RealtimeParticipant.test.ts`, `IRealtimeService.test.ts`, `TrackParticipantsUseCase.test.ts`, `infrastructure/realtime/` (adapter), `useRealtimeStore.test.ts`, `useRealtimeTracking.test.tsx`, `LiveParticipantsList.test.tsx`, `RealtimeConsentModal.test.tsx` ; modifiés : `RNGeolocationService.test.ts` (watchPosition), `SessionMapView.test.tsx` (markers live), `MapScreen.test.tsx` (orchestration). `npm run check` vert.
- **Bug corrigé (1)** : **boucle de rendu Zustand v5** — un sélecteur de `useRealtimeStore` renvoyant un **nouvel objet** à chaque appel provoquait des re-renders infinis (« Maximum update depth exceeded »). Corrigé en mémoïsant la dérivation (`useMemo`) / en sélectionnant des références stables. Voir « Appris ».
- **3 corrections de review** appliquées (après 1 tour) : (1) le **watch GPS** est désormais **conditionné au consentement** (`hasSharingConsent`) — on n'arme plus le capteur GPS tant que l'utilisateur n'a pas consenti au partage, pas seulement la publication ; (2) + (3) corrections de robustesse/cohérence remontées par la review (mapping erreurs / cycle de vie du watch).
- **tsc** : `npx tsc --noEmit` à **0 erreur** ; lint + prettier verts sur les fichiers touchés.
- **Reste** : **PAUSE OBLIGATOIRE Cédric** — enregistrer les apps iOS/Android + fournir `GoogleService-Info.plist` (iOS) + `google-services.json` (android/app/), déployer les rules, `pod install` (iOS), puis vérif device (live multi-appareils + opti batterie réelle). Voir « Câblage Firebase EU » ci-dessous + TODO.md.

#### Câblage Firebase EU (2026-06-20)

Le projet Firebase a été **fourni et câblé** côté code (la PAUSE OBLIGATOIRE « transport » est levée ; restent des actions console/natives pour Cédric — voir TODO.md). Livré + testé (**867 tests**) + reviewé APPROVED.

- **Projet** : `mivro-40125` — Realtime Database région **europe-west1** (EU → **RGPD OK**). URL : `https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/`.
- **Env var** : `FIREBASE_DATABASE_URL` ajoutée à `.env` / `.env.example` (URL **publique, pas un secret**) et **typée** dans `src/types/react-native-config.d.ts` (`react-native-config`). `FirebaseRealtimeService.db()` cible l'instance EU **explicitement** : `getDatabase(getApp(), url)`, avec **fallback `getDatabase(getApp())`** si l'env est vide (tests/CI).
- **Security Rules** : `database.rules.json` (+ `database.rules.README.md`) — **racine fermée** (`.read`/`.write` = `false`), `sessions/$sessionId/participants/$participantId` **read+write autorisés** avec validation de forme alignée sur `RealtimeParticipantSchema` (lat/lon/heading/speed bornés, `isOnline` bool, `updatedAt` présent), `$other` **refusé**. Modèle **MVP sans auth** : protection par `$sessionId` = UUID non devinable (capability URL). Durcissement futur documenté = **Firebase Anonymous Auth** (dette de sécurité connue et assumée).
- **`firebase.json`** : `database.rules → database.rules.json`.
- **Fichiers** : `.env`, `.env.example`, `src/types/react-native-config.d.ts`, `src/infrastructure/realtime/FirebaseRealtimeService.ts`, `database.rules.json`, `database.rules.README.md`, `firebase.json`.
- **Tests** : suite globale **867 tests** verts (+2 vs 865 : couvre les 2 branches de `db()` — URL EU explicite vs fallback env vide). `npm run check` vert.
- **Piège appris** : une **instance RTDB hors `us-central1`** (ici `europe-west1`) **exige l'URL explicite** passée à `getDatabase(getApp(), url)` — sans elle, le SDK cible l'instance par défaut `us-central1` (inexistante ici) et les lectures/écritures échouent silencieusement. Voir « Appris ».

---

## Historique des commits (annoté)

```
(F8 Biométrie — livrée/testée 1133/reviewée APPROVED, PAS encore commitée)
3385acf  2026-06-30  chore(firebase) gitignore configs natives + Cloud Function purge RGPD
d112edb  2026-06-29  feat(f5)        partage session collaboratif (deep link) ← F5
c9a76d1  2026-06-25  feat(f4)        wire projet Firebase EU + rules RTDB  ← F4 (câblage EU)
1c73eeb  2026-06-24  feat(f4)        tracking multi-participants RTDB      ← F4 (ADR-006)
ebf1215  2026-06-22  feat(f7)        profile photo (picker + FileSystem) ← F7 p2 (ADR-013)
0ade2e2  2026-06-20  feat(f7)        profile name + emoji avatars      ← F7 p1 (ADR-012)
c01e29c  2026-06-15  fix(qa-p1)      autocomplete au-dessus du clavier ← QA P1
ed7b0ee  2026-06-15  fix(qa-p1)      bottom sheet portal + footer map  ← QA P1
786a4e9  2026-06-15  fix(qa-p1)      a11y + erreurs réseau + GPS notice ← QA P1
f520911  2026-05-25  fix(qa-p0)      7 bugs critiques device
4804539  2026-05-11  feat(poi-ui)    POI screen liste/carte           ← F3
0bca95f  2026-05-10  feat(poi)       Overpass POI service             ← F3
eb022c9  2026-05-08  feat(f2)        carte markers + cercle de zone   ← F2
cf70fce  2026-05-08  feat(midpoint)  centroïde + rayon                ← F2
0e2db7c  2026-05-08  feat(f1)        CreateSessionScreen + GPS        ← F1
1ff8ad6  2026-05-07  feat(geolocation) GPS + reverse geocoding        ← S03-04
593ae51  2026-05-07  feat(geocode)   Nominatim + TanStack Query       ← S03-04
8d6425e  2026-05-07  fix(babel)      export-namespace-from (zod v4)
8dbaba3  2026-05-07  chore           rename MidPoint → Mivro           ← ADR-011
0e92689  2026-05-01  feat(observability) Sentry crash reporting       ← S01-02
a1065f2  2026-05-01  feat(stores)    Zustand + MMKV + entités core     ← S01-02
c8dcb29  2026-04-30  feat(navigation) bottom tabs + stack             ← S01-02
7cdacc9  2026-04-30  chore           initial setup v0.1.0
8ae32d6  2026-04-30  docs            CLAUDE.md
a18979a  2026-04-30  chore           init RN 0.85.2
38abaa0  2026-04-30  first commit
0600f76  2026-04-27  Initial commit
```

---

## Métriques actuelles (mesurées le 2026-12-14 pour les tests, le 2026-09-26 pour le reste)

| Métrique                           | Valeur                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------- |
| Fichiers code (`src/`, hors tests) | 124                                                                    |
| Suites de tests                    | 99                                                                     |
| Tests (cas) — `npm run check`      | 2062                                                                   |
| Entités core                       | 9                                                                      |
| Ports                              | 10 (+`IAnonymousAuthService`, 2026-11-30)                              |
| Use cases                          | 9                                                                      |
| Adapters infrastructure            | 10 (+`FirebaseAnonymousAuthService`) (+2 placeholders : eta/analytics) |
| Stores Zustand                     | 5                                                                      |
| Hooks custom                       | 12 (+`useBiometricLock`)                                               |
| Atoms / Molecules / Templates      | 5 / 13 / 1 (+`BiometricLockScreen`)                                    |
| Écrans                             | 6                                                                      |
| Namespaces i18n × langues          | 10 × 2 (FR/EN) (+`biometric`)                                          |

> F8 : +port `IBiometricService` (adapter `KeychainBiometricService`, infra/security), +store flag `usePreferencesStore.biometricEnabled`, +hook `useBiometricLock`, +molecule `BiometricLockScreen`, +gate `BiometricLockGate` dans `App.tsx`, +namespace i18n `biometric`. (F5 avait ajouté `SharedSession`, `ISessionShareService`/`FirebaseSessionShareService`, `ShareSession`/`JoinSession`, `useSharedSessionStore`, `useSessionShare` & `useSharedSessionSync`, `JoinSessionScreen`, `navigation/linking.ts`, namespace `share`.) Restent vides : `infrastructure/{eta,analytics}/`.
> Coverage F8 (review) : core / infra / presentation au-dessus des seuils CI (core 90 / infra 70 / presentation 50 / global 70).
> Couverture **réellement appliquée** depuis le 2026-08-21 : `test:ci` = `jest --ci --coverage`, donc les `coverageThreshold` de `jest.config.js` bloquent `npm run check`. Mesure du 2026-08-24 : **95,5 % stmts / 85,7 % branches / 93,3 % funcs**. ⚠️ `coverage/coverage-summary.json` n'est toujours pas écrit (pas de `coverageReporters` dans `jest.config.js`) — à ajouter si on veut mécaniser la mise à jour de ce tableau.

---

## Appris / pièges rencontrés

- **Zod v4 + Babel** : nécessite le plugin `@babel/plugin-transform-export-namespace-from` (fix `8d6425e`).
- **react-native-maps + `exactOptionalPropertyTypes`** : incompatibilité → `skipLibCheck: true` + shim `src/types/react-native-maps.d.ts` (alias tsconfig).
- **`@gorhom/bottom-sheet`** : utilisé pour `POIDetailSheet` (attention au `BottomSheetTextInput` si saisie dans une sheet).
- **react-native-reanimated 4** : plugin Babel requis (worklets) — vérifier `babel.config.js`.
- **Rename MidPoint → Mivro** : conflit App Store (ADR-011) ; le bundle id iOS a depuis été migré vers `com.cedricpineau.mivro` (comme l'`applicationId` Android, vérifié 2026-08-24), le MMKV id est passé à `mivro-storage`.
- **Sentry `beforeSend`** : scrubbing obligatoire des coordonnées GPS / emails / tokens (`sanitizers.ts`) — RGPD.
- **i18n clés mortes** : les messages `errors.geocode_*` existaient en FR/EN mais n'étaient jamais utilisés (l'UI affichait `noResults`). Penser à vérifier que les clés d'erreur sont bien câblées à l'UI.
- **Fallback silencieux trompeur** : `GetCurrentLocationUseCase` masquait l'échec du reverse geocode derrière une adresse « lat, lon ». Un use case qui « dégrade » doit **remonter le fait** (drapeau) pour que l'UI puisse informer l'utilisateur.
- **Avatars emoji plutôt que SVG (F7)** : pour le MVP, des avatars emoji rendus via `<Text>` évitent toute dépendance native / asset bundling, tout en restant accessibles (label par avatar). Décision actée en ADR-012.
- **Use case pur sans port** : `UpdateProfileUseCase` ne prend aucun port (transformation pure `User + patch → User`). Pas besoin d'injecter un port quand il n'y a pas d'I/O — mais on le câble quand même dans le container pour rester cohérent et faciliter un futur port (ex : sync serveur).
- **Double validation Zod défensive** : `UpdateProfileUseCase` valide le patch ET re-valide le `User` complet (`UserSchema`) — la discriminated union guest/auth peut casser si on patche naïvement. `getAvatarById` fait du `safeParse` pour tolérer un `avatarId` inconnu venant du storage (robustesse, pas de throw).
- **Découpler les libs natives derrière un port (F7 p2)** : `react-native-image-picker` / `@dr.pogodin/react-native-fs` ne sont importés QUE par l'adapter `ImagePickerProfilePhotoService` (infra). La presentation passe par `IProfilePhotoService` (DI) → testable sans device (mocks typés), et un futur backend (upload S3) ne touche pas l'UI. Le contrat « ne pas faire fuiter de type natif au-delà de l'infra » est ce qui rend la couche substituable.
- **Stocker un chemin, pas un binaire (F7 p2)** : la photo de profil est copiée sur le FileSystem (`Documents/profile-photos/<uuid>.jpg`) et seul le **chemin** est persisté MMKV (`User.photoUri`). Évite de gonfler le store (pas de base64), survit aux redémarrages (≠ URI `tmp/` du picker qui peut être purgée). Voir ADR-013.
- **Cleanup FileSystem best-effort (F7 p2)** : `deletePhoto` (suppression de l'ancien fichier au remplacement / à la suppression) **ne doit jamais rejeter** — un fichier déjà absent ou non supprimable ne doit pas faire échouer la mise à jour du profil. Contrat écrit dans la TSDoc et `normalizePath` durci le 2026-11-26 (`fix/dette-f7`).
- **`BottomSheet` ≠ `BottomSheetModal`** (@gorhom) : `BottomSheet` n'est PAS un portail — placé dans un `ScrollView`, il se positionne dans le flux du scroll et son contenu « fermé » s'affiche en bas du contenu (champ fantôme F1). Pour un sheet par-dessus un écran scrollable, utiliser `BottomSheetModal` + `BottomSheetModalProvider` (rendu en portail racine). `present()`/`dismiss()` au lieu de `snapToIndex(0)`/`close()`, `onDismiss` au lieu de `onClose`, pas de prop `index`.
- **RNFirebase v25 = API modulaire** : importer `getDatabase/ref/onValue/onDisconnect/update/remove/serverTimestamp` directement depuis `@react-native-firebase/database` (tree-shakable, recommandé v22+). Pas de `[FIRApp configure]` manuel : la config se fait via `GoogleService-Info.plist` / `google-services.json` au build. Les types du SDK suffisent : **`tsc` compile à 0 erreur sans les fichiers de config** (ils ne sont nécessaires qu'au runtime).
- **Pods Swift Firebase → frameworks statiques** (depuis le 2026-12-07, **J-078**) : le `Podfile` déclare `$RNFirebaseAsStaticFramework = true` et `use_frameworks! :linkage => :static`, et tolère les en-têtes React non modulaires dans les cibles `RNFB*` (`post_install`). Le `use_modular_headers!` de F4 (sans lui, `pod install` échouait : « Swift pod cannot yet be integrated as a static library… ») est retiré : il ne suffit plus depuis le pod Swift `FirebaseAuth` (`FirebaseAuth-Swift.h` introuvable au build). Après un changement du `Podfile` : `pod install` puis Clean Build Folder.
- **`onDisconnect` APRÈS l'écriture** (RTDB, corrigé le 2026-12-04 : ce piège disait « AVANT » jusqu'à J-072) : le serveur vérifie un `onDisconnect().update()` au moment où il est armé, contre les règles ; sur un nœud encore absent, il le voit sans `uid` et le refuse. `publishLocation` écrit donc la position d'abord, puis arme `onDisconnect(ref).update({ isOnline: false, uid })`, et n'arme rien si l'écriture échoue (JOURNAL-ECHECS J-072). Fenêtre connue : une coupure entre l'écriture et l'armement laisse le participant en ligne jusqu'à l'envoi suivant (indéfiniment si l'app meurt entre les deux). `leaveSession` attend les envois en vol du même nœud, puis `cancel()` l'onDisconnect et `remove()` le nœud (sinon le onDisconnect ré-écrirait un nœud qu'on vient de supprimer — RGPD).
- **Opti batterie côté presentation, pas dans l'adapter geoloc** : `watchPosition` (infra) émet brut ; le throttling 5s/30s + la coupure en arrière-plan (AppState) vivent dans `useRealtimeTracking`. Garde l'adapter simple et substituable ; la politique batterie reste une décision applicative.
- **RGPD — consentement de partage séparé et non persisté** : `hasSharingConsent` vit dans `useRealtimeStore` (non persisté). On peut **voir** les autres sans consentement (abonnement), mais on ne **publie** jamais sa position tant qu'il est `false`. Choix par session, jamais stocké. **Corrigé en review** : on ne se contente pas de bloquer la publication — le **watch GPS lui-même n'est armé que si le consentement est donné** (ne pas allumer le capteur sans raison ni consentement).
- **Boucle de rendu Zustand v5 (sélecteur renvoyant un nouvel objet)** : avec Zustand v5, un sélecteur qui **construit un nouvel objet/array à chaque appel** (ex : `s => ({ ...derived })` ou `Object.values(map)`) casse l'égalité référentielle → React re-render en boucle (« Maximum update depth exceeded »). Bug rencontré sur `useRealtimeStore` (F4). Fix : sélectionner des **références stables** (sélecteurs atomiques) et **mémoïser** la dérivation côté composant (`useMemo`), ou passer un comparateur (`useShallow`). Régression silencieuse jusqu'au montage du composant — d'où l'intérêt des tests d'intégration.
- **Firebase confiné à l'infra (F4)** : `@react-native-firebase/*` n'est importé que par `FirebaseRealtimeService`. Le `tsc` compile à 0 erreur **sans** les fichiers de config natifs (nécessaires seulement au runtime), et le core/presentation restent testables via le port mocké. Transport substituable (swap = 1 ligne DI). Décision actée en ADR-006.
- **Instance RTDB hors `us-central1` → URL explicite obligatoire (câblage Firebase EU)** : pour la conformité RGPD, l'instance Realtime Database est en **`europe-west1`**. Le SDK Firebase cible **par défaut l'instance `us-central1`** ; pour une instance dans une autre région, il **faut passer l'URL explicite** à `getDatabase(getApp(), 'https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/')`. Sans ça, lectures/écritures partent vers une instance inexistante (échec silencieux / erreurs réseau). L'URL est exposée via `FIREBASE_DATABASE_URL` (publique, pas un secret) ; `db()` fait un **fallback** `getDatabase(getApp())` quand l'env est vide (tests/CI), d'où les 2 branches testées.
- **Collaboratif live = un abonnement à câbler explicitement (F5)** : « partager une session » ne suffit pas à la rendre live chez l'invité. Publier le roster sur RTDB ne fait rien tant que personne ne **s'abonne** ; le hook `useSharedSessionSync` (monté dans `MapScreen`) appelle `subscribeToSharedSession` et rebranche `loadSharedSession` à chaque update (roster + midpoint recalculé). Penser au **désabonnement** au démontage / au changement de `sessionId`, et à des sélecteurs Zustand **stables** (cf. piège boucle de rendu F4). Oubli classique : l'écran s'ouvre mais ne « bouge » jamais.
- **Suppression RGPD à déclencher explicitement, et seulement par le propriétaire (F5)** : `expiresAt` n'efface **rien** par lui-même (pas de TTL serveur — il faudra une Cloud Function, cf. TODO). La purge du nœud Firebase se fait via `deleteSharedSession`, appelée **uniquement par le propriétaire** (`useSharedSessionStore.isOwner`) au reset de session ; un simple **joiner** ne purge que son état local (il n'est pas propriétaire des données partagées). Distinguer ces deux rôles évite qu'un invité supprime la session des autres — ou qu'on oublie de supprimer côté propriétaire.
- **Relecture du roster anti lost-update (F5)** : `JoinSessionUseCase` ajoute le membre puis **relit le roster complet** avant de recalculer le midpoint, plutôt que de recalculer sur sa copie locale. Sans cette relecture, deux invités qui rejoignent quasi simultanément écraseraient mutuellement le midpoint (lost-update : chacun ne voit que son propre ajout). La relecture ramène l'état serveur courant avant le `CalculateMidpointUseCase`.
- **Étendre un modèle Firebase sans casser l'existant (F5 sur F4)** : F5 ajoute `sessions/{id}/meta` + `members/{id}` **à côté** du nœud `participants` (positions live F4), sans jamais l'altérer. `members` = points de **départ** (roster collaboratif) ; `participants` = positions GPS **live**. Deux services distincts (`ISessionShareService` ≠ `IRealtimeService`) sur la même session, deux nœuds disjoints → pas de couplage, et les rules valident chaque feuille séparément.
- **Deep link scheme `mivro://` seul pour le MVP (F5)** : `linking.ts` déclare `prefixes: ['mivro://']` + `session/:sessionId → JoinSession`, branché sur `NavigationContainer`. Config native : iOS `CFBundleURLTypes`, Android `<intent-filter>`. Pas d'universal links (AASA/assetlinks) au MVP — ils exigent un domaine vérifié et de l'hébergement de fichiers d'association ; reportés (cf. TODO « Décisions en attente »). Un lien `mivro://` n'ouvre pas l'app si elle n'est pas installée — acceptable au MVP.
- **`BIOMETRY_ANY` seul = lockout (F8)** : protéger un secret keychain par `ACCESS_CONTROL.BIOMETRY_ANY` **seul** enferme l'utilisateur si la biométrie devient inutilisable (enrôlement retiré, lockout « too many attempts », capteur HS) — il ne peut plus jamais déverrouiller. Fix **double filet** : (1) `BIOMETRY_ANY_OR_DEVICE_PASSCODE` → le **passcode device** sert de secours natif ; (2) **échappatoire applicative** (`disableLockAndContinue` : retire la sentinelle + le flag PUIS déverrouille ; proposée après 3 échecs ou si la biométrie est durablement inutilisable ; auto-désactivation au montage si `getSupportedType()` renvoie `null` alors que le verrou est actif). Ne **jamais** poser un verrou biométrique sans chemin de sortie garanti.
- **Masquer dès `inactive`/`background`, pas seulement au retour (F8)** : pour empêcher que le contenu sensible apparaisse dans la **vignette de l'app-switcher** (snapshot pris par l'OS quand l'app quitte le premier plan), il faut re-verrouiller **avant** ce snapshot, c.-à-d. dès `AppState === 'inactive' || 'background'` — pas seulement au retour `→ active`. Re-locker uniquement au retour expose le contenu dans le multitâche.
- **Keychain ne fournit pas de codes d'erreur typés (F8)** : `react-native-keychain` **rejette avec un message natif libre** (pas de code structuré) — distinguer annulation utilisateur (`cancelled`, ≠ échec, à ne pas comptabiliser vers l'échappatoire), `not_enrolled`, `not_available`, `failed` (« too many attempts »/« not recognized ») et `unknown` repose sur une **heuristique de substring sur le message** (incluant `code: 13` pour le bouton négatif Android). Fragile par nature (dépend du wording natif/OS) ; centralisé dans `toBiometricError` et couvert par tests. À surveiller sur device réel.
- **Auth biométrique via relecture d'un secret sentinelle (F8)** : il n'y a pas d'API « authentifie-moi » pure dans keychain ; on **pose** une valeur sentinelle protégée biométrie (`setGenericPassword` à l'activation) et on la **relit** (`getGenericPassword`) pour déclencher le prompt natif — succès = valeur relue conforme. La sentinelle n'a aucune valeur secrète métier et n'est **jamais loggée** (LOG-001). `disableLock` (`resetGenericPassword`) doit être **idempotent et best-effort** (ne jamais throw) pour ne pas casser le flux de désactivation/échappatoire.
- **Prompt biométrique différé jusqu'au type connu (F8)** : tirer l'auto-prompt au montage de l'écran de verrouillage **avant** d'avoir résolu `getSupportedType()` affiche le libellé générique (« la biométrie ») au lieu de « Face ID »/« Touch ID ». Différer le 1er prompt jusqu'à `supportedType !== null`. Si aucun type ne se résout, c'est le hook qui auto-désactive le verrou (anti-lockout) — pas d'auto-prompt à tirer.
- **Un composant de feature fixe la feature de l'écran qui l'utilise (F5, 2026-11-26)** : `no-cross-feature-private-import` interdit d'importer le composant d'une autre feature, mais pas ses hooks (J-016). Un écran qui a besoin d'`AddressAutocomplete` (Session) et des hooks de Sharing vit donc dans Session. Après un déplacement, chercher l'ancien chemin dans les docs de contexte, y compris l'arborescence en bloc de code, que `docclaims` ne lit pas (J-069).
- **`onDisconnect` armé sur un nœud encore absent (Anonymous Auth, 2026-11-30)** : les règles vérifient l'écriture différée dès qu'elle est armée. Au premier `publishLocation`, le nœud participant n'existe pas encore : `onDisconnect(ref).update({ isOnline: false })` seul serait refusé (`.validate` exige `uid`, et un nœud neuf doit porter `newData.uid === auth.uid`). L'écriture différée porte donc `uid` elle aussi.
- **Promesse partagée libérée hors du `finally` (Anonymous Auth, 2026-11-30)** : dans `FirebaseAnonymousAuthService.ensureSignedIn`, la connexion en vol est libérée par `attempt.then(release, release)`, pas par un `finally` de la fonction asynchrone. Un `throw` synchrone avant le premier `await` exécuterait ce `finally` **avant** l'affectation de `this.pending`, et une promesse rejetée resterait en cache pour toujours (« Réessayer » bloqué).
- **Un `.write` propre sur un enfant rouvre ce que le parent fermait (index `memberUids`, 2026-12-03)** : RTDB accorde une écriture dès qu'un `.write` du chemin l'accorde, du parent à l'enfant. En donnant à `meta/midpoint` son propre `.write`, la contrainte `hasChildren` de `meta/.write` ne protégeait plus d'une `meta` réduite au midpoint sur une session supprimée : il a fallu ajouter `meta/ownerUid` présent à la règle de l'enfant. Les conditions d'existence du parent se recopient dans l'enfant.
- **Un nouveau nœud sous la session casse les anciennes règles (index `memberUids`, 2026-12-03)** : le `$other` refusé au niveau session rejette tout chemin inconnu. Un build qui écrit `memberUids` est donc refusé en bloc par les règles en ligne tant qu'elles ne sont pas redéployées ; l'ancien build est refusé par les nouvelles. Ordre : build installé, puis déploiement aussitôt (RUNBOOK).
