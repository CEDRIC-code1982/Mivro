# ADR-019 : Index `memberUids` : midpoint réservé aux membres, `meta` à son propriétaire

Date : 2026-12-03
Statut : Accepté
Auteur : Cédric Pineau

## Contexte

ADR-017 a lié chaque nœud du partage à une identité anonyme Firebase (`uid`), mais a laissé
deux trous connus dans `meta`, figés en `assertSucceeds` par la suite sur l'émulateur
(ADR-018) :

- **Midpoint ouvert** : `meta/midpoint` et `meta/midpointRadius` étaient modifiables par tout
  utilisateur connecté qui connaît l'id de la session, membre ou non.
- **Effacement par réécriture** : un utilisateur connecté qui avait lu la session pouvait
  réécrire `meta` à l'identique (les champs figés acceptent une valeur égale, `ownerUid` compris).
  Le nœud était remplacé, et `midpoint` et `midpointRadius` effacés.

Les règles ne savaient pas dire « ce `uid` est membre de la session » : les membres sont rangés
sous leur `memberId` (`user.id`), pas sous leur `uid`, et une règle RTDB ne peut pas parcourir
`members` pour y chercher un `uid`. ADR-017 renvoyait la fermeture à un index `memberUids`
(TODO P3).

## Décision

Validée par Cédric (« on suit tes recos », 2026-12-03).

1. **`meta` réécrite par son seul propriétaire.** `meta/.write` gagne
   `(!data.exists() || data.child('ownerUid').val() === auth.uid)` : tout utilisateur connecté
   peut créer une `meta` absente, seul le propriétaire peut la réécrire une fois créée.
2. **Index `sessions/<id>/memberUids/<uid>` = `memberId`**, à côté de `meta`, `members` et
   `participants`.
   - `.write` : le titulaire de l'entrée (`$uid === auth.uid`), ou le propriétaire pour la
     supprimer.
   - `.validate` : chaîne non vide, sans `/`, et `members/<valeur>/uid === $uid` (évalué sur
     les nouvelles données, donc l'entrée et le membre qu'elle nomme peuvent être écrits ensemble).
   - Le propriétaire n'a pas d'entrée : sa clause le couvre.
3. **`meta/midpoint` et `meta/midpointRadius` ont leur propre `.write`**, identique pour les
   deux : connecté, `meta/ownerUid` présent, et soit propriétaire, soit membre indexé
   (`memberUids/<auth.uid>` est une chaîne et `members/<cette valeur>/uid === auth.uid`, lus
   sur les données en base). La condition `meta/ownerUid` présent empêche ce `.write` propre de
   recréer une `meta` réduite au midpoint sur une session supprimée.
4. **Client** (`FirebaseSessionShareService`) : `joinSharedSession` écrit `members/<memberId>`
   et `memberUids/<uid>` en une seule mise à jour multi-chemins au niveau de la session ;
   `removeMember` (seul appelant : le rollback de `JoinSessionUseCase`) retire les deux de la même
   façon. `updateMidpoint` ne change pas : c'est la règle qui décide.
5. **Écart à ADR-017 et au TODO**, qui plaçaient l'index dans `meta` : sous `meta`, la règle
   « propriétaire seul » du point 1 bloquerait l'entrée de l'invité, et `meta` est écrite en bloc
   à la création (`createSharedSession`), ce qui effacerait l'index.
6. **Pas de migration.** Les anciens builds cessent de pouvoir déplacer le midpoint (pas d'entrée
   d'index). Il n'y a pas d'utilisateur en production.
7. **Déploiement** : installer le nouveau build sur les appareils de test, **puis**
   `firebase deploy --only database` (procédure : `docs/context/RUNBOOK.md`).

## Raisons

- **Le recalcul reste collaboratif** : c'est l'invité qui recalcule et écrit le midpoint à sa
  jonction (`JoinSessionUseCase`). Il n'a pas besoin que l'app du propriétaire soit ouverte.
- **L'index pointe vers un membre réel** : la règle suit la valeur jusqu'au nœud membre et
  compare son `uid`. Une entrée sans membre, ou vers le membre d'un autre `uid`, est refusée, et
  un membre retiré dont l'entrée resterait perd son droit, sans nettoyage côté client.
- **Une seule écriture atomique** : membre et index ne peuvent pas diverger après une jonction
  ou un rollback.
- **Hors de `meta`** : l'index échappe à la règle « propriétaire seul » et aux réécritures de
  `meta`.

## Compromis

- **Rupture des anciens builds**, sans migration : un invité sur un ancien build n'a pas
  d'entrée d'index, son `updateMidpoint` est refusé ; une `meta` réécrite par un non-propriétaire
  aussi. Un invité qui a rejoint une session avant le déploiement ne se répare pas en la
  rejoignant à nouveau sur le nouveau build : déjà membre (`alreadyMember`), il n'est pas réécrit,
  son entrée d'index n'est donc jamais créée et la jonction échoue jusqu'à l'expiration de la
  session. Le propriétaire doit terminer la session (ce qui la purge aussi de son appareil), en
  créer une nouvelle et envoyer le nouveau lien.
- **Fenêtre entre build et déploiement** : la jonction casse dans les deux ordres, mais pas avec
  les mêmes dégâts. Les règles en ligne avant ce lot refusent tout chemin inconnu sous la session
  (`$other`), donc `memberUids` : la mise à jour multi-chemins du nouveau build est refusée en
  bloc, rien n'est écrit, et une nouvelle jonction après le déploiement réussit. À l'inverse, les
  nouvelles règles acceptent le membre écrit par un ancien build puis refusent son
  `updateMidpoint` ; la session existant toujours, `JoinSessionUseCase` relance l'erreur sans
  retirer le membre, qui reste non indexé jusqu'à la fin de la session. D'où l'ordre retenu, dont
  l'échec se rattrape : installer, puis déployer sans attendre, puis tester.
- **Même `uid` qui rejoint deux fois** : l'entrée nomme le dernier membre. Le rollback de ce
  dernier retire l'entrée, et le membre précédent perd alors le droit de déplacer le midpoint.
- **Le propriétaire peut toujours réécrire `meta` à l'identique**, ce qui efface le midpoint. Le
  client ne le fait pas : il réutilise le lien.
- **Chemin calculé dans une règle** (`members.child(memberUids.child(auth.uid).val())`) : RTDB
  l'accepte, les cas qui l'exercent dans `databaseRules.rules.test.ts` sont passés verts sur
  l'émulateur le 2026-12-04 (`npm run test:rules`). L'alternative « valeur `true` » ci-dessous
  n'est donc pas nécessaire.

## Risques restants (acceptés)

- **Un inconnu qui a le lien peut toujours rejoindre** (la lecture et la jonction restent
  ouvertes à tout utilisateur connecté), puis déplacer le midpoint. L'index l'oblige seulement à
  apparaître dans les membres, donc à être vu par les autres.
- Les autres risques d'ADR-017 (lecture par qui a le lien, nœud fantôme, `uid` perdu à la
  réinstallation) ne changent pas. Liste à jour : `database.rules.README.md`.

## Alternatives écartées

- **Midpoint écrit par le propriétaire seul** : règle plus simple, sans index. Mais l'invité ne
  pourrait plus écrire le midpoint qu'il recalcule en rejoignant ; il faudrait que l'app du
  propriétaire soit ouverte et recalcule à chaque jonction.
- **Index dans `meta`** (`meta/memberUids/<uid>`, piste d'ADR-017) : bloqué par la règle
  « propriétaire seul » de `meta`, et effacé par toute écriture de `meta` en bloc.
- **Valeur `true` et nettoyage côté client** (`memberUids/<uid> = true`) : règle sans chemin
  calculé, mais l'entrée ne prouve pas qu'un membre existe, et un membre retiré garde son droit
  tant que le client n'a pas retiré l'entrée. Gardée en repli si RTDB refusait le chemin calculé.
