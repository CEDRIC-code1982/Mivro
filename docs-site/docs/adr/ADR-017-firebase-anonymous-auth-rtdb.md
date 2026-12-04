# ADR-017 : Identité anonyme Firebase pour les règles RTDB du partage et du suivi

Date : 2026-11-30
Statut : Accepté
Auteur : Cédric Pineau

## Contexte

Le partage de session (F5) et le suivi temps réel (F4) écrivent dans la Realtime Database sous
`sessions/$sessionId`. Jusqu'au 2026-11-30, les règles (`database.rules.json`) ne connaissaient
aucune identité : la seule protection était le `$sessionId`, un UUID non devinable transmis par le
lien `mivro://session/{id}` (_capability URL_).

- **Nœuds ouverts.** `members/$memberId` et `participants/$participantId` avaient
  `".write": true` : quiconque connaissait l'id pouvait écraser ou supprimer le point de départ ou
  la position d'un autre.
- **Supprimer puis recréer.** Le niveau `sessions/$sessionId` accordait la suppression de la
  session entière à tout client, puis sa re-création dès que `meta` n'existait plus. Un client
  pouvait donc effacer une session et la recréer sous le même id avec un `expiresAt` de son choix.
  La règle provisoire `hasChildren` du 2026-11-26 fermait la suppression champ par champ de `meta`,
  pas ce trou un cran plus haut.
- **Écritures orphelines.** L'accord de création au niveau session descendait jusqu'à `meta` :
  un invité qui rejoignait une session au moment où elle était supprimée pouvait laisser un
  `meta = { midpoint, midpointRadius }` sans `expiresAt`, ignoré par la purge.

Sans identité, les règles ne peuvent pas distinguer le créateur d'une session des autres clients.
ADR-004 avait écarté Firebase Anonymous Auth pour le MVP local, en la gardant « envisageable plus
tard pour durcir les Security Rules RTDB ». C'est ce durcissement.

## Décision

Une **identité anonyme Firebase** (`@react-native-firebase/auth`, fournisseur « Anonyme ») sert
d'identité technique au backend partagé. Elle reste invisible pour l'utilisateur : le modèle
guest-first d'ADR-004 est inchangé.

1. **Connexion paresseuse.** Port `IAnonymousAuthService` (`services/domain/auth`), adapter
   `FirebaseAnonymousAuthService` (`services/infra/auth`). `ensureSignedIn()` renvoie l'`uid`,
   réutilise l'utilisateur courant et partage une seule connexion en vol. Les deux adapters RTDB
   l'appellent avant chaque lecture, écriture ou abonnement. Rien ne se connecte au démarrage de
   l'app.
2. **Échec typé.** Un échec de connexion devient `auth_unavailable` (partage et suivi), affiché en
   FR et en EN dans les écrans d'erreur existants, avec « Réessayer ». La tentative ratée n'est pas
   mise en cache.
3. **Champ `uid` dans chaque nœud.** Chaque `members/$memberId` et `participants/$participantId`
   porte un champ `uid` immuable, égal à l'`uid` de celui qui l'a créé. Les clés ne changent pas
   (`user.id`, ids locaux). Les membres que le propriétaire écrit à la création (ses amis sans
   l'app) portent l'`uid` du propriétaire.
4. **`meta.ownerUid`.** Fixé à la création (égal à `auth.uid`), immuable, exigé dans `meta`.
5. **Règles** :
   - lecture de la session : `auth != null` ;
   - niveau `sessions/$sessionId` : suppression seulement, par le propriétaire (`ownerUid`) ou sur
     une session déjà absente ;
   - un nœud membre ou participant ne se crée que sous son propre `uid`, ne se modifie que par
     cet `uid`, et se supprime par cet `uid` ou par le propriétaire de la session (branche
     propriétaire limitée à la suppression) ;
   - `meta.midpoint` et `meta.midpointRadius` restent modifiables par tout utilisateur connecté
     (réservés au propriétaire et aux membres indexés depuis le 2026-12-03, ADR-019).
6. **`leaveSession`** annule l'`onDisconnect` avant de supprimer le nœud du participant. Si
   l'annulation échoue, l'échec est remonté et la suppression est tentée quand même.
7. **Déploiement.** Build natif avec l'authentification d'abord, puis vidage de `sessions` dans
   la console, puis `firebase deploy --only database`. Les anciens builds cessent de fonctionner :
   il n'y a pas d'utilisateur en production.

Table appel client → règle, et détail des risques : `database.rules.README.md`. Procédure de
déploiement : `docs/context/RUNBOOK.md`.

## Raisons

- **Seule fermeture du trou « supprimer puis recréer »** : sans identité, aucune règle ne sait
  qui a créé la session.
- **Un champ plutôt qu'une clé** : garder les clés `user.id` et ids locaux évite de réécrire la
  jonction, la fin de session et les tests qui en dépendent. Le champ immuable suffit aux règles.
- **Connexion paresseuse** : l'app reste utilisable hors ligne et sans Firebase pour tout ce qui
  n'est pas partagé (création, midpoint, POI). Aucun compte anonyme n'est créé pour un
  utilisateur qui ne partage jamais.
- **Ouverture vers F6** : un compte anonyme Firebase peut être lié plus tard à Google ou Apple en
  gardant son `uid` (`linkWithCredential`). Les sessions et nœuds existants restent alors à lui.

## Compromis

- **Nouvelle dépendance native** (`@react-native-firebase/auth`), ajoutée à
  `scripts/allowed-dependencies.json` par Cédric, avec `pod install`.
- **Prérequis console** : le fournisseur « Anonyme » doit être activé. Sans lui,
  `signInAnonymously` est refusé et tout le partage affiche `auth_unavailable`.
- **Rupture des données** : les sessions écrites avant ce changement n'ont ni `ownerUid` ni
  `uid`. Elles ne sont plus modifiables et doivent être vidées au déploiement.
- **Rupture des builds** : un build sans l'authentification n'a plus aucun accès à la base.

## Risques restants (acceptés)

- **Midpoint modifiable par tout utilisateur connecté** qui connaît l'id : `meta.midpoint` et
  `midpointRadius` ne sont pas réservés aux membres. Les fermer demande un index des membres
  (`memberUids`), écarté pour ce lot (TODO P3). **Fermé le 2026-12-03 par ADR-019** (index
  `sessions/<id>/memberUids/<uid>`, hors de `meta`), qui ferme aussi l'effacement du midpoint par
  une réécriture de `meta` à l'identique.
- **Lecture par tout utilisateur connecté qui a le lien** : le lien reste la clé de lecture.
- **Nœud fantôme** : si l'annulation de `onDisconnect` échoue, ou si un participant perd le réseau
  avant de voir la fin de session, le serveur rejoue `{ isOnline: false, uid }` et recrée un nœud
  `participants/$participantId` sous une session supprimée. Ce nœud sans `meta` est ignoré par la
  purge, et n'importe quel utilisateur connecté peut alors recréer une `meta` sous cet id.
- **`uid` perdu à la réinstallation** : un ancien nœud membre ou participant n'est alors plus
  modifiable que par sa suppression côté propriétaire.

## Alternatives écartées

- **Re-clé des nœuds par `auth.uid`** (`members/$uid`, `participants/$uid`) : règles plus simples
  (`$memberId === auth.uid`), mais les amis sans l'app, écrits par le propriétaire, ne peuvent pas
  avoir de clé à leur `uid`, et la jonction, la fin de session et le suivi seraient à réécrire.
- **Lecture réservée aux membres** : impossible sans restructurer la jonction. Un invité doit lire
  la session (vérification avant le choix du point de départ, `fetchSharedSession`) avant d'en
  être membre.
- **Index `memberUids` dans `meta`** pour réserver le midpoint aux membres : règle de plus sur
  chaque jonction et chaque départ, et une liste à tenir à jour en même temps que `members`.
  Reporté (TODO P3). Repris par ADR-019 le 2026-12-03, avec l'index placé à côté de `meta` et non
  dedans.
- **Connexion au démarrage** : crée une identité pour chaque installation, même sans partage, et
  ajoute un appel réseau au lancement, sans gain pour les règles.
- **Garder le modèle _capability URL_** : laisse ouverts les écrasements de nœuds et le trou
  « supprimer puis recréer ».

## Ouverture

**F6 (Google / Apple)** : lier le compte anonyme au fournisseur choisi plutôt que d'en créer un
nouveau, pour garder l'`uid` et donc la propriété des sessions et des nœuds en cours. À décider
dans l'ADR de F6.
