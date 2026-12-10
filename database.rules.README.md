# Firebase Realtime Database — Security Rules (`database.rules.json`)

Règles RTDB pour les features F4 (temps réel) et F5 (partage de session).
Déploiement (ordre et prérequis : `docs/context/RUNBOOK.md`) :

```bash
firebase deploy --only database
```

## Modèle actuel : identité anonyme (ADR-017, 2026-11-30)

Depuis la branche `fix/anonymous-auth`, chaque client du partage et du suivi a une **identité
anonyme Firebase** (`uid`). Les adapters `FirebaseSessionShareService` et
`FirebaseRealtimeService` appellent `IAnonymousAuthService.ensureSignedIn()` avant toute lecture,
écriture ou abonnement : connexion paresseuse, jamais au démarrage. Un échec de connexion devient
`auth_unavailable` côté client. L'identité reste invisible pour l'utilisateur (guest-first,
ADR-004).

- **Racine** : `".read": false` / `".write": false` → aucun listing global des sessions.
- **Lecture** : `sessions/$sessionId` est lisible par **tout utilisateur connecté**
  (`auth != null`). Le lien `mivro://session/{id}` reste la clé de lecture.
- **Propriétaire** : `meta.ownerUid`, fixé à la création (égal à `auth.uid`), immuable. Seul le
  propriétaire peut supprimer la session entière.
- **Membres et participants** : chaque nœud porte un champ `uid` immuable. Les clés ne changent
  pas (`user.id` pour un membre, id local pour un participant). Les membres que le propriétaire
  écrit à la création (ses amis sans l'app) portent l'`uid` du propriétaire.
- **Index des membres** (ADR-019, 2026-12-03) : `memberUids/$uid` = `memberId` du membre que cet
  `uid` a écrit en rejoignant. Seul un membre indexé (ou le propriétaire) peut déplacer le
  midpoint ; une fois créée, `meta` n'est réécrite que par son propriétaire.
- **`$other`** : `".validate": false` à chaque niveau → **tout champ inconnu est refusé**.

### Forme des données

Alignée sur les schémas Zod (`src/entities/SharedSession.ts`, `src/entities/RealtimeParticipant.ts`) :

```text
sessions/$sessionId/
  meta/                          createdAt, expiresAt, ownerType, status, ownerUid (immuables)
                                 midpoint { latitude, longitude }? (les deux ensemble),
                                 midpointRadius? (modifiables)
  members/$memberId/             uid (immuable), displayName, avatarId?,
                                 startLocation { latitude, longitude, formattedAddress }
  memberUids/$uid                memberId (chaîne) dont le nœud membre porte ce uid (ADR-019) ;
                                 pas d'entrée pour le propriétaire
  participants/$participantId/   uid (immuable), latitude, longitude, heading, speed,
                                 isOnline, updatedAt (serverTimestamp)
```

Bornes : latitude ∈ [-90, 90], longitude ∈ [-180, 180], heading ∈ [0, 360], speed ≥ 0,
`midpointRadius` ≥ 0 ; `displayName` et `formattedAddress` non vides ; `ownerType` ∈
`guest`/`account` ; `status` ∈ `open`/`closed`.

### Les règles RTDB ne sont pas des filtres

Une lecture ou une écriture à un chemin est refusée en bloc si aucune règle ne l'accorde **à ce
chemin ou au-dessus**, même si chaque enfant est accessible. Et un `.write` accordé à un niveau
vaut pour toute sa descendance : c'est pourquoi le niveau `sessions/$sessionId` n'accorde plus que
la suppression par le propriétaire. Les `.validate` ne sont **pas** évalués sur une suppression.

## Table appel client → chemin → règle

Chaque appel ci-dessous est précédé de `ensureSignedIn()`.

| Appel client                                                                                                     | Chemin                                                              | Règle qui l'autorise                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createSharedSession` — `update()` multi-chemins aplati : `meta` + un `members/<id>` par membre                  | `sessions/$sessionId/meta`, `sessions/$sessionId/members/$memberId` | `meta/.write` : connecté, cinq champs de cycle de vie présents, et `meta` absente ou réécrite par son propriétaire (ADR-019) ; `ownerUid` = `auth.uid` à la création (`.validate`) ; chaque membre : nœud absent et `newData.uid === auth.uid` (les amis sans l'app portent l'`uid` du propriétaire). Ni `participants` ni `memberUids` ne sont touchés                                                                     |
| `joinSharedSession` — `update()` multi-chemins au niveau session : `members/<memberId>` + `memberUids/<uid>`     | `members/$memberId`, `memberUids/$uid`                              | membre : nœud absent et `newData.uid === auth.uid`, ou déjà présent (re-jonction) et `data.uid === auth.uid` ; index (ADR-019) : `$uid === auth.uid`, valeur = ce `memberId`, dont le nœud (écrit dans la même mise à jour) porte ce `uid`                                                                                                                                                                                  |
| `fetchSharedSession` — `get()`                                                                                   | `sessions/$sessionId`                                               | `.read: auth != null`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `subscribeToSharedSession` — `onValue()`                                                                         | `sessions/$sessionId`                                               | `.read: auth != null` ; listener attaché seulement une fois l'identité obtenue                                                                                                                                                                                                                                                                                                                                              |
| `subscribeToSession` (F4) — `onValue()`                                                                          | `sessions/$sessionId/participants`                                  | `.read: auth != null` (hérité du niveau session) ; même attachement différé                                                                                                                                                                                                                                                                                                                                                 |
| `updateMidpoint` — `update(meta, { midpoint, midpointRadius })`                                                  | `meta/midpoint`, `meta/midpointRadius`                              | `.write` propre à chaque champ (ADR-019, 2026-12-03) : connecté, `meta/ownerUid` présent, et propriétaire **ou membre indexé** (`memberUids/<auth.uid>` nomme un membre qui porte cet `uid`, lu sur les données en base) ; `midpoint` porte `latitude` et `longitude`. Refusé sur une session supprimée (`meta` absent) ; le client relit alors la session et, si elle est `null`, retire son membre et renvoie `not_found` |
| `removeMember` — `update()` multi-chemins : `members/<memberId>` et `memberUids/<uid>` à `null`                  | `members/$memberId`, `memberUids/$uid`                              | membre : son `uid`, ou le propriétaire (`meta.ownerUid === auth.uid`) ; index : son titulaire, ou le propriétaire ; un nœud déjà absent passe (no-op). Seul appelant : le rollback de `JoinSessionUseCase`                                                                                                                                                                                                                  |
| `deleteSharedSession` — `remove()`                                                                               | `sessions/$sessionId`                                               | niveau session : suppression seulement, par le propriétaire, ou session déjà absente (no-op accepté)                                                                                                                                                                                                                                                                                                                        |
| `publishLocation` — `update(ref, { uid, … })` d'abord, puis `onDisconnect(ref).update({ isOnline: false, uid })` | `participants/$participantId`                                       | nœud absent : `newData.uid === auth.uid` ; ensuite `data.uid === auth.uid`. Une écriture différée est contrôlée dès qu'elle est armée, **champ par champ** contre les données en base : armée sur un nœud absent, elle est refusée même si elle porte `uid` (`isOnline` est vu sans `uid`). D'où l'ordre : la position crée le nœud, puis l'armement passe par `data.uid === auth.uid` (J-072)                              |
| `leaveSession` — `onDisconnect(ref).cancel()` puis `remove()`                                                    | `participants/$participantId`                                       | son `uid`. Annulation en échec : remontée au crash reporter, suppression tentée quand même                                                                                                                                                                                                                                                                                                                                  |
| Re-partage d'une session déjà partagée                                                                           | `meta`                                                              | **refusé** à tout autre que le propriétaire (ADR-019) et, pour lui, si une date change (`createdAt`, `expiresAt` figés) ; **accepté à l'identique** pour le propriétaire, et efface alors `midpoint` / `midpointRadius` (`meta` remplacé en entier). Le client ne le tente pas, il réutilise le lien                                                                                                                        |
| Purge `purgeExpiredSessions` (`functions/index.js`)                                                              | `sessions/$sessionId`                                               | Admin SDK, qui ignore les règles                                                                                                                                                                                                                                                                                                                                                                                            |

Règles, en forme abrégée (`data.uid` pour `data.child('uid').val()` ; texte exact dans
`database.rules.json`) :

```text
sessions/$sessionId/.read:   "auth != null"
sessions/$sessionId/.write:  "auth != null && !newData.exists()
                              && (!data.exists() || data.child('meta/ownerUid').val() === auth.uid)"
meta/.write:                 "auth != null && newData.hasChildren(['createdAt', 'expiresAt',
                              'ownerType', 'status', 'ownerUid'])
                              && (!data.exists() || data.ownerUid === auth.uid)"   // ADR-019
meta/midpoint/.write et meta/midpointRadius/.write (ADR-019) :
  auth != null && meta/ownerUid existe && (
       meta/ownerUid === auth.uid                                               // propriétaire
    || (memberUids/<auth.uid> est une chaîne
        && members/<memberUids/<auth.uid>>/uid === auth.uid)                    // membre indexé
  )
memberUids/$uid/.write:      "auth != null && ($uid === auth.uid
                              || (!newData.exists() && meta/ownerUid === auth.uid))"
memberUids/$uid/.validate:   chaîne non vide, sans '/', et (dans newData)
                              members/<valeur>/uid === $uid
members/$memberId/.write et participants/$participantId/.write :
  auth != null && (
       (data.exists() && data.uid === auth.uid)                                 // son nœud
    || (!data.exists() && (!newData.exists() || newData.uid === auth.uid))      // création sous son uid
    || (!newData.exists() && meta/ownerUid === auth.uid)                        // suppression par le propriétaire
  )
members/$memberId/.validate et participants/$participantId/.validate : "newData.hasChild('uid')"
meta/midpoint/.validate:     "newData.hasChildren(['latitude', 'longitude'])"   // 2026-12-03
```

### Champs `meta` immuables

`createdAt`, `expiresAt`, `ownerType`, `status` et `ownerUid` sont **immuables après leur première
écriture** (`.validate` : `!data.exists() || data.val() === newData.val()`), et **ne peuvent pas
être supprimés un par un** : la règle `meta/.write` exige les cinq champs après toute écriture
(règle `hasChildren` du 2026-11-26, étendue à `ownerUid` le 2026-11-30). Un client ne peut donc ni
rallonger `expiresAt` (TTL RGPD), ni rouvrir une session (`status`), ni usurper `ownerType` ou
`ownerUid`. Restent **modifiables** : `meta/midpoint` et `meta/midpointRadius` (recalcul
collaboratif à chaque jonction), par le propriétaire et les membres indexés seulement (ADR-019).
Depuis le 2026-12-03, une `meta` existante n'est plus réécrite que par son propriétaire.

Le test structurel `src/services/infra/realtime/databaseRules.test.ts` fige la chaîne exacte de
chaque règle d'écriture et vérifie que la liste des champs exigés par `hasChildren` est égale à
celle des champs immuables.

## Ce qui est fermé depuis le 2026-11-30

- **Supprimer puis recréer** : seul le propriétaire peut supprimer la session entière. Plus
  personne d'autre ne peut l'effacer pour la recréer sous le même id avec un autre `expiresAt`.
- **Écraser ou supprimer le nœud d'un autre** : un membre ou un participant ne modifie que son
  propre nœud ; seul le propriétaire peut, en plus, supprimer ceux des autres.
- **Écriture en bloc** sur une session (par exemple un `set()` qui effacerait `participants`) :
  refusée pour tous, le niveau session n'accordant plus que la suppression par le propriétaire.
- **`meta` orphelin après une course à la jonction** : `updateMidpoint` sur une session supprimée
  n'est plus une recréation de `meta`, il est **refusé** (`meta` absent : les cinq champs exigés,
  dont `ownerUid`, manquent). Le client ne l'appelle pas si sa relecture voit déjà la session
  supprimée ; si la suppression tombe entre la relecture et `updateMidpoint`, il intercepte le
  refus, relit la session et, si elle est `null`, nettoie son membre et renvoie `not_found`
  (`JoinSessionUseCase`, 2026-11-30).
- **`midpoint` incomplet** (2026-12-03, `fix/finitions-anonymous-auth`) : les règles des enfants
  ne valident que les enfants écrits, donc `{ latitude }` seul passait et laissait un midpoint
  sans longitude. `meta/midpoint/.validate` exige désormais
  `newData.hasChildren(['latitude', 'longitude'])` ; chaque coordonnée garde sa règle de bornes.
  Le contenu écrit par `updateMidpoint` reste accepté (`databaseRules.test.ts`, `midpoint shape`).
  Supprimer `midpoint` entier reste permis (`.validate` ne s'applique pas à une suppression ;
  le champ est optionnel).

## Ce qui est fermé depuis le 2026-12-03 (ADR-019, `fix/index-member-uids`)

- **Midpoint déplacé par un inconnu** : `meta/midpoint` et `meta/midpointRadius` ne sont plus
  écrits que par le propriétaire ou par un membre indexé (`memberUids/<uid>` nomme un nœud membre
  qui porte cet `uid`). Une entrée sans membre, vers le membre d'un autre `uid`, ou écrite pour un
  autre `uid` est refusée ; un membre retiré dont l'entrée resterait perd son droit.
- **Midpoint effacé par une réécriture de `meta` à l'identique** : une `meta` existante n'est
  réécrite que par son propriétaire. Les deux anciens trous sont passés en `assertFails` dans
  `databaseRules.rules.test.ts`.
- **`meta` réduite au midpoint sur une session supprimée** : reste refusée, le `.write` propre
  de `midpoint` exigeant `meta/ownerUid` présent.

## ⚠️ Risques restants (acceptés, ADR-017, ADR-019)

- **Un inconnu qui a le lien peut rejoindre, puis déplacer le midpoint** : la lecture et la
  jonction restent ouvertes à tout utilisateur connecté. L'index l'oblige seulement à apparaître
  dans les membres, donc à être vu des autres (ADR-019).
- **Même `uid` qui rejoint deux fois** : `memberUids/<uid>` nomme le dernier membre ; le rollback
  de ce dernier retire l'entrée, et le membre précédent ne peut plus déplacer le midpoint.
- **Le propriétaire peut réécrire `meta` à l'identique**, ce qui efface `midpoint` et
  `midpointRadius`. Le client ne le fait pas (il réutilise le lien).
- **Lecture par tout utilisateur connecté qui a le lien** : réserver la lecture aux membres est
  impossible sans restructurer la jonction (un invité lit la session avant d'en être membre).
- **Nœud fantôme** : si l'annulation de `onDisconnect` échoue dans `leaveSession`, ou si un
  participant perd le réseau avant de voir la fin de session, le serveur rejoue
  `{ isOnline: false, uid }` à la déconnexion. Sur une session supprimée, cela recrée
  `sessions/<id>/participants/<pid>` sans `meta` : ignoré par la purge (qui saute les sessions sans
  `meta`), supprimable par ce seul `uid`, et **n'importe quel utilisateur connecté peut alors
  recréer une `meta` sous cet id** (le nœud `meta` est absent, donc la création est permise).
  Une troisième cause, un départ pendant un envoi en vol (l'armement arrivait après
  l'annulation et survivait à la suppression), est fermée côté client : `leaveSession` attend
  les envois en vol du même nœud avant d'annuler (J-072).
- **Membre orphelin après une course à la jonction** : si la session est supprimée pendant
  qu'un invité la rejoint, son `members/$memberId` (et, depuis ADR-019, son entrée
  `memberUids/$uid`) est quand même écrit (nœud absent, `uid` à lui). Le client les supprime en
  best-effort (`removeMember`, une seule mise à jour), que la suppression soit vue à la relecture
  ou au refus de `updateMidpoint` (2026-11-30). Reste un seul cas : `removeMember` qui échoue
  (réseau coupé). Le nœud garde alors son adresse de départ exacte, et seul son `uid` peut le
  supprimer (le propriétaire n'a plus de `meta`). L'entrée d'index orpheline ne donne aucun droit
  sur le midpoint (`meta/ownerUid` absent).
- **`uid` perdu à la réinstallation** : l'ancien nœud membre ou participant n'est alors plus
  modifiable que par sa suppression côté propriétaire.
- **Re-création après une fin légitime** : une fois la session supprimée par son propriétaire ou
  par la purge, un utilisateur connecté qui a le lien peut créer une nouvelle `meta` sous le même
  id (sous son propre `ownerUid`). Il n'y retrouve aucune donnée des anciens membres. Le client ne
  republie jamais une copie de session partagée (`isSharedCopy`).
- **Tests sur l'émulateur hors `npm run check`** (ADR-018) : `databaseRules.test.ts` fige le
  texte des règles, `databaseRules.rules.test.ts` les évalue sur l'émulateur, mais seulement via
  `npm run test:rules`, que rien ne force avant un déploiement. À lancer avant chaque
  `firebase deploy --only database`. Les comportements acceptés ci-dessus (re-création après la
  fin, écritures orphelines) y sont figés comme connus ; la jonction d'un utilisateur quelconque
  suivie de son midpoint est le cas nominal de la jonction (aucun test ne distingue un inconnu
  d'un invité légitime : les règles ne le peuvent pas).

## ⚠️ Expiration (`expiresAt`) — purge SERVEUR requise

`expiresAt` n'est qu'une **donnée** : les règles RTDB ne suppriment **rien**
automatiquement et **ne refusent pas la lecture d'un nœud expiré**. Le client
(`JoinSessionUseCase`) vérifie l'expiration à la jointure et rejette (`expired`),
mais **le nœud expiré persiste en base**. La suppression effective en fin de
session repose sur le **propriétaire** (« Terminer la session », `deleteSharedSession`)
et sur la purge serveur.

La purge serveur est écrite (`purgeExpiredSessions`, `functions/index.js`, Cloud Function
planifiée) mais son déploiement exige le plan Blaze (RUNBOOK, « Filet RGPD »). Tant qu'elle n'est
pas déployée, des nœuds expirés peuvent rester en base au-delà de 24 h / 7 j → **dette RGPD
connue** à traiter avant la beta.
