# RUNBOOK — tâches externes (côté Cédric)

> Procédures pour les chantiers **bloqués par un compte / une infra / un device**.
> Tout le reste (code) est fait. Identifiants réels du projet :
>
> - **Bundle ID (iOS + Android)** : `com.cedricpineau.mivro`
> - **Projet Firebase** : `mivro-40125` — RTDB région **`europe-west1`**
> - **Deep link** : `mivro://` (id `com.mivro.deeplink`), format `mivro://session/{id}`
> - **RN** 0.85.2 (New Architecture), `@react-native-firebase` v25 (API modulaire)
> - **Team Apple** : `W7N4H92U5V` — figée par `scripts/check-native.py` (Xcode la réécrit en silence)

---

## Harness — ce que toi seul peux faire (ADR-016)

L'agent ne peut plus modifier le harness par les voies connues : hooks, capteurs, configs
lint/test/archi, CI et hooks git (liste : `scripts/harness-protected.txt`). Le garde Bash est une
liste noire, il aura toujours des angles morts (J-042). Ce qui passerait quand même et touche un
fichier de la liste rend le verrou rouge, en local comme en CI, et `harness-guard` exige ton label. Toute évolution passe par toi.

### Mise en service (une fois)

1. ~~**Générer le verrou**~~ : fait le 2026-10-05.
2. ~~**PR de `harness/en-attente-5-8` vers `develop`**~~ : mergée par la PR #3 (`7d6c33c`).
   `harness-guard.yml` est sur `develop`, branche par défaut, donc `harness-guard` tourne sur les PR.
3. ~~**J-040**~~ : lots 1 et 1 bis mergés le 2026-10-08 (PR #1, #2), relock fait.
4. ~~Merger `harness/en-attente-5-8` dans `develop`~~ (PR #3), puis **`develop` dans `main`** par PR.
   Les deux branches portent alors `harness-guard.yml`.
5. ~~**Activer la protection**~~ : posée le 2026-10-26 par le ruleset GitHub
   `protect-develop-main`, **au lieu de** `scripts/setup-branch-protection.sh` (ne plus le lancer : il
   empilerait une protection classique sur le ruleset). Sur `main` et `develop` : aucun bypass, PR
   requise (0 approbation), checks `battery`, `security` et `harness-guard`, ni force-push ni
   suppression. `develop` est la branche par défaut, car `harness-guard` tourne sur
   `pull_request_target`, qui lit le workflow de la branche par défaut. Le label `harness-change`
   existe (il a servi sur la PR #4).
6. ~~**Autoriser `pull_request_target`**~~ : fait le 2026-12-07 (J-074). Depuis le 2026-12-02,
   GitHub bloque cet événement par défaut sur les dépôts publics : `harness-guard` finissait en
   « Startup failure », sans démarrer. La politique Actions `allow-harness-guard` du dépôt
   l'autorise **pour le seul** `.github/workflows/harness-guard.yml`. Elle vit dans les réglages
   GitHub (Settings → Actions → Policies), pas dans le code. Ne pas l'étendre à tous les workflows :
   la règle est une liste d'autorisation, elle bloquerait `pull_request` et `push`, donc
   `check.yml`. Pour la vérifier :

   ```bash
   gh api repos/CEDRIC-code1982/Mivro/actions/policies
   ```

   Pour la recréer, si elle disparaît, envoyer ce corps par
   `gh api -X POST -H "X-GitHub-Api-Version: 2026-03-10" repos/CEDRIC-code1982/Mivro/actions/policies --input <fichier>` :

   ```json
   {
     "name": "allow-harness-guard",
     "enforcement": "active",
     "conditions": {
       "workflow_path": { "include": [".github/workflows/harness-guard.yml"], "exclude": [] }
     },
     "rules": [
       {
         "type": "restrict_action_events",
         "parameters": { "allowed_events": ["pull_request_target"] }
       }
     ]
   }
   ```

À partir de là, toute PR qui touche le harness exige que tu poses le label `harness-change`.

### Mode chantier (J-055) : finir le harness d'une traite

Pour un chantier du harness, on ne déverrouille pas à chaque correctif : on ouvre **une** session
déverrouillée, et l'agent y travaille seul jusqu'à la fin.

1. Lance la session dans un terminal, avec la commande du paragraphe suivant, plus
   `--permission-mode acceptEdits`. **Écris ensuite dans cette fenêtre de terminal**, pas dans le
   panneau de VS Code : c'est une autre session, qui n'a pas la variable.
2. L'agent applique EN-ATTENTE lot par lot. Chaque lot passe une revue `reviewer`, puis un commit
   local, sans push. Le capteur `lock` s'abstient au lieu de rougir, mais seulement dans cette
   session. Ton terminal et la CI restent stricts, et le pre-push aussi, **à condition de pousser
   depuis un terminal hors Claude Code**. Un `! git push` tapé dans la session de chantier hérite
   de son déverrouillage. La CI rattraperait la dérive, mais pousse toujours d'ailleurs.
3. En fin de chantier, l'agent te donne une liste unique : `npm run harness:relock` (tape
   `RELOCK`), push, PR, merge.
4. Relance ensuite une session normale, sans la variable : le harness est reverrouillé.

### Déverrouiller une session (procédure complète)

La variable doit être posée **au lancement** de Claude Code : les hooks héritent de
l'environnement du processus, pas d'un `export` lancé depuis une commande Bash de l'agent. Une
variable posée dans le bloc `env` des settings est ignorée exprès.

1. **Dans un terminal**, hors VS Code :

   ```bash
   cd ~/Developer/Personnel/Mivro
   MIVRO_HARNESS_UNLOCK=1 "$(ls -d ~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary/claude | sort -V | tail -1)" --permission-mode default
   ```

   Le `ls | sort -V | tail -1` prend la dernière version de l'extension : son chemin change à
   chaque mise à jour. `--permission-mode default` est nécessaire : en mode auto, le classifieur de
   Claude Code refuse à l'agent toute écriture dans ses propres contrôles, même déverrouillé.
   Optionnel, dans `~/.zshrc`, pour ne plus taper la ligne :

   ```bash
   mivro-unlock() {
     cd ~/Developer/Personnel/Mivro || return
     MIVRO_HARNESS_UNLOCK=1 "$(ls -d ~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary/claude | sort -V | tail -1)" --permission-mode default "$@"
   }
   ```

2. **Session neuve plutôt que `--continue`** : `EN-ATTENTE.md` contient le changement exact, une
   session neuve ne recharge pas tout l'historique et coûte bien moins cher.
3. **Demande** : « applique EN-ATTENTE §N ». Approuve chaque édition d'un fichier du harness.
4. **Quitte la session**, puis, dans le terminal : `npm run harness:relock` et tape `RELOCK`.
5. **Retour en session normale** (VS Code) : l'agent relance la revue, et le commit suit sur ta
   demande.

### Au quotidien

- **Intégrer une base dont le harness a changé se fait hors de Claude Code** (J-064) : `git pull`,
  `git switch`, `git rebase`, une avance rapide ou un `git stash` qui doit réécrire un fichier de
  `scripts/harness-protected.txt` échoue sous le sandbox, et peut laisser l'arbre à moitié mis à
  jour (le produit à la nouvelle version, le harness à l'ancienne). Lance-les dans ton terminal ;
  si l'agent en voit une échouer sur `unable to unlink` ou `unable to create file` (Operation not
  permitted), il s'arrête et te le dit.
- **Le shell de l'agent tourne sous sandbox** (`.claude/settings.json`, J-051) : il ne lit ni
  `~/.ssh` ni `~/.config/gh`, donc `gh` (sans sa config) et un `git push` en SSH n'y passent pas.
  Le push et le merge restent les tiens. Le proxy refuse les domaines inconnus, et depuis le
  2026-10-08 GitHub est refusé explicitement (`sandbox.network.deniedDomains`, J-054). Le
  self-test le mesure par un `curl` vers `api.github.com`. Une commande refusée à tort se règle avec `/sandbox`. Depuis le 2026-10-08,
  `"sandbox": { "allowUnsandboxedCommands": false }` est posé dans `~/.claude/settings.json` :
  l'agent ne peut plus relancer une commande hors sandbox.
- **Le jeton GitHub reste lisible par le trousseau** (J-054) : la garde refuse les routes connues,
  et le réseau du sandbox refuse GitHub, mais une route inconnue reste possible. Ce refus réseau est
  la barrière : l'ouverture de `github.com` a été essayée puis refermée le 2026-10-28 (J-057), car un
  jeton lisible depuis la session y devenait une route de push sans garde ni confirmation.
- **Un capteur est faux, ou une règle manque** : l'agent le décrit (fichier, changement exact). Tu
  lances une session `MIVRO_HARNESS_UNLOCK=1 claude` pour qu'il l'applique, puis
  `npm run harness:relock`, puis commit, PR et label `harness-change`.
- **Dépendance npm, ajout ou simple mise à jour de version** : c'est ta décision. `package.json` et
  les lockfiles sont du harness depuis J-045. Si l'agent lance `npm install`, le verrou rougit et le
  hook Stop le lui signale ; il te décrit le besoin. Pour un nouveau paquet, ajoute-le dans
  `scripts/allowed-dependencies.json`, puis relock.
- **Nouvelle identité native** (team, bundle id) : modifie les constantes de
  `scripts/check-native.py`, puis relock.
- **Fin de tour avec ⚠️ capteurs rouges** : le hook Stop a laissé passer l'agent après 3 tentatives
  infructueuses. Lis ce qu'il a écrit avant de faire confiance à l'état du dépôt.

### Durcissement optionnel

Ne pas laisser de jeton GitHub à portée de l'agent : lancer `claude` sans `GH_TOKEN` ni
`GIT_ASKPASS` (`env -u GH_TOKEN -u GIT_ASKPASS claude`, ou hors du terminal VS Code). Tes commandes
`!` utilisent alors le jeton du trousseau. Si un jeton reste dans l'environnement, qu'il soit
fine-grained, limité à `Mivro`, sans _Administration_ : c'est le cas de `mivro-claude`, relevé le
2026-10-28, qui expire le 2027-01-26. Avec _Contents: write_, il peut encore merger
une PR verte sous le ruleset actuel (0 approbation) : seul le refus réseau du sandbox l'en empêche
(J-057).

---

## F4 / F5 — Configuration Firebase

Identifiants réels du projet, source de vérité :

| Élément                 | Valeur                                                                |
| ----------------------- | --------------------------------------------------------------------- |
| Projet Firebase         | `mivro-40125` (RTDB `europe-west1`)                                   |
| Numéro de projet        | `145975054406`                                                        |
| Bundle id iOS / Android | `com.cedricpineau.mivro` (identique sur les deux plateformes)         |
| URL RTDB                | `https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/` |

**Coût** : plan **Spark (gratuit)** suffisant pour la RTDB. Le plan **Blaze** n'est requis que pour
les Cloud Functions (purge RGPD, voir « Filet RGPD » plus bas).

---

### ✅ Déjà en place (vérifié le 2026-08-24)

**Ne pas refaire ces étapes.** Elles sont décrites ici pour pouvoir être rejouées après un
`git clone` : les deux fichiers de config sont gitignorés, donc absents d'un dépôt frais.

| Élément                               | État                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------- |
| App iOS enregistrée dans Firebase     | ✅ bundle `com.cedricpineau.mivro`                                          |
| `ios/Mivro/GoogleService-Info.plist`  | ✅ présent, **référencé dans la cible Xcode** et dans Copy Bundle Resources |
| App Android enregistrée dans Firebase | ✅ package `com.cedricpineau.mivro`                                         |
| `android/app/google-services.json`    | ✅ présent, plugin Google Services `4.4.2` déjà câblé                       |
| `.env`                                | ✅ présent, porte `FIREBASE_DATABASE_URL`                                   |
| `.firebaserc`                         | ✅ présent, alias `default` → `mivro-40125`                                 |

⚠️ **Piège si tu dois re-télécharger le plist** : il ne suffit pas de le déposer dans le Finder,
mais il ne faut **pas non plus** le re-glisser dans Xcode si la référence existe déjà — Xcode
créerait une **seconde** `PBXFileReference` pour le même fichier et le build échouerait sur
`Multiple commands produce .../Mivro.app/GoogleService-Info.plist`.

Pour vérifier l'état de la référence avant de toucher à quoi que ce soit :

```bash
grep -c 'GoogleService-Info.plist' ios/Mivro.xcodeproj/project.pbxproj   # 4 = déjà référencé
```

Si le compteur vaut 0 (dépôt fraîchement cloné, plist re-téléchargé) : ouvrir
`ios/Mivro.xcworkspace` — le **workspace**, pas le projet — glisser le `.plist` sur le dossier
**Mivro** du navigateur de projet, cocher **Copy items if needed** et la cible **Mivro**, puis
vérifier que le fichier apparaît dans cible Mivro → **Build Phases** → **Copy Bundle Resources**.
La référence doit porter `path = "Mivro/GoogleService-Info.plist"` : un chemin relatif au groupe
racine, qui vaut `ios/`.

Pour recréer les fichiers manquants après un clone : les re-télécharger depuis Console Firebase →
⚙️ **Paramètres du projet** → **Général** → « Vos applications », et `[ -f .env ] || cp .env.example .env`.

---

### ✅ Règles RTDB déployées (2026-08-24)

`firebase login` puis `firebase deploy --only database` ont été exécutés. Les règles publiées sont
**structurellement identiques** à `database.rules.json` — vérifié par comparaison du JSON de la
console avec le fichier du dépôt.

Surface d'écriture effective, auditée après déploiement :

| Chemin                                      | Accès                      |
| ------------------------------------------- | -------------------------- |
| racine                                      | `.read`/`.write` = `false` |
| `/sessions/$sessionId/meta`                 | ouvert                     |
| `/sessions/$sessionId/members/$memberId`    | ouvert                     |
| `/sessions/$sessionId/participants/$partId` | ouvert                     |

Les trois chemins ouverts vivent sous un `$sessionId` qui est un UUID non devinable : c'est le
modèle **capability URL** assumé pour le MVP sans auth. Détail dans `database.rules.README.md`.

### ✅ Redéployer les règles RTDB (branche `fix/regles-rtdb-niveau-session`, 2026-11-16)

> ✅ Remplacé par le déploiement « Anonymous Auth » ci-dessous, puis par celui de l'index
> `memberUids` (2026-12-04) : `database.rules.json` contient ces règles. La vérification sur deux
> appareils est reprise par les sections ⏳ plus bas.

Les règles déployées le 2026-08-24 n'accordent rien au niveau `sessions/$sessionId`. Or le partage
F5 y lit la session entière (`get`, `onValue`), la crée (`update` de `meta` + `members`) et la
supprime (`remove`), et le temps réel F4 lit le nœud `participants` : ces appels sont refusés, car
les règles RTDB ne sont pas des filtres. La branche ouvre ce niveau en lecture, n'y autorise
l'écriture que pour créer ou supprimer une session entière, et refuse tout nœud frère (`$other`).
Le re-partage, que ces règles refusent, est corrigé côté client sur la même branche : une session
déjà partagée réutilise son lien sans écrire en base. Une fois la branche fusionnée :

```bash
firebase deploy --only database
```

Puis, sur deux appareils : créer un partage, le rejoindre par le lien, voir les positions en temps
réel, **appuyer une seconde fois sur « Partager »** côté propriétaire puis côté invité (la share
sheet se rouvre avec le même lien, sans alerte d'erreur), puis, **pendant que l'invité partage sa
position**, appuyer sur « Terminer la session » côté propriétaire (carte), puis « Terminer » :
la session doit disparaître de la console RTDB et
aucun nœud `sessions/<id>` ne doit réapparaître après le point GPS suivant de l'invité. L'invité
voit l'alerte « Session terminée » (`share:ended`), son suivi s'arrête et sa copie locale de la
session est vidée.

| Chemin après redéploiement    | Accès                                                        |
| ----------------------------- | ------------------------------------------------------------ |
| `/sessions/$sessionId`        | lecture ouverte ; écriture = création ou suppression entière |
| `/sessions/$sessionId/$other` | refusé                                                       |

### ✅ Redéployer les règles RTDB (branche `fix/regle-meta-immuable`, 2026-11-26)

> ✅ Remplacé par le déploiement « Anonymous Auth » ci-dessous, puis par celui de l'index
> `memberUids` (2026-12-04) : `database.rules.json` contient ces règles. La vérification sur deux
> appareils est reprise par les sections ⏳ plus bas.

Le nœud `meta` passe de `".write": true` à
`".write": "newData.hasChildren(['createdAt', 'expiresAt', 'ownerType', 'status'])"` : un client
ne peut plus supprimer `meta/expiresAt` ou `meta/status` pour les réécrire ensuite (TTL rallongé,
session rouverte). Règle provisoire, en attendant Firebase Anonymous Auth ; raisonnement et risque
résiduel dans `database.rules.README.md`. Si le redéploiement du 2026-11-16 ci-dessus n'est pas
encore fait, un seul déploiement couvre les deux. Une fois la branche fusionnée :

```bash
firebase deploy --only database
```

Puis, sur deux appareils : **créer** un partage côté propriétaire, le **rejoindre** par le lien
côté invité, et vérifier que le midpoint est recalculé et affiché chez les deux (écriture de
`meta/midpoint` + `meta/midpointRadius`, qui doit passer sans `permission_denied`).

| Chemin après redéploiement  | Accès                                                                         |
| --------------------------- | ----------------------------------------------------------------------------- |
| `/sessions/$sessionId/meta` | écriture seulement si `createdAt`, `expiresAt`, `ownerType`, `status` restent |

### ⏳ Anonymous Auth : fournisseur, build natif, vidage, règles (branches `fix/anonymous-auth`, 2026-11-30, et `fix/finitions-anonymous-auth`, 2026-12-03)

> **État au 2026-12-04** : règles déployées (2026-12-03, puis de nouveau avec l'index `memberUids`
> le 2026-12-04) ; build natif installé (avec le build `memberUids`, 2026-12-04). Restent à
> confirmer : fournisseur Anonyme activé (étape 1), vidage de `sessions`
> (étape 3), vérification sur deux appareils (étape 5).

Les règles exigent désormais une identité anonyme Firebase (ADR-017) : lecture `auth != null`,
`meta.ownerUid` et champ `uid` dans chaque membre et participant. Depuis le 2026-12-03, elles
exigent aussi `latitude` et `longitude` ensemble dans `meta/midpoint`. **Un seul déploiement**
couvre le tout, une fois `fix/finitions-anonymous-auth` fusionnée ; il **remplace** aussi les deux
redéploiements ci-dessus (✅ remplacés) : `database.rules.json` les contient. `@react-native-firebase/auth`
est déjà ajouté (liste autorisée, `npm install`, `pod install`, relock : fait le 2026-11-30).

**L'ordre compte.** Les règles refusent tout client non connecté : un build sans l'authentification
perd l'accès à la base dès le déploiement (pas d'utilisateur en production, rupture acceptée).

1. **Activer le fournisseur Anonyme** — console Firebase, projet `mivro-40125`, connecté avec le
   compte `cedric.pineau007` : **Authentication** (bouton « Commencer » si c'est la première
   fois) → onglet **Sign-in method** → **Anonyme** → activer → **Enregistrer**. Sans cette étape,
   `signInAnonymously` est refusé et tout le partage affiche « Connexion au service … impossible ».
2. **Build natif** avec l'authentification, sur chaque appareil de test (une fois les deux
   branches fusionnées) :

   ```bash
   npm run ios
   npx react-native run-android
   ```

   Sur iOS, depuis la fusion de `fix/ios-sdk-27` (2026-12-07), les pods sont des frameworks
   statiques (J-078) : lancer `cd ios && pod install && cd ..` avant le premier build, puis
   **Clean Build Folder** (⇧⌘K) dans Xcode. Sans ce `pod install`, le build échoue sur
   `FirebaseAuth-Swift.h` ou sur des en-têtes non modulaires de `RNFBApp`.

3. **Vider `sessions`** — console Firebase → **Realtime Database** → **Données** → nœud
   `sessions` → supprimer. Les sessions écrites avant n'ont ni `ownerUid` ni `uid` : plus personne
   ne pourrait les modifier ni les supprimer sous les nouvelles règles.
4. **Déployer les règles**, une seule fois (Anonymous Auth et forme de `midpoint` ensemble) :

   ```bash
   firebase deploy --only database
   ```

5. **Vérifier sur deux appareils** (liste « Anonymous Auth » de « Vérifs device » plus bas) :
   créer, partager, rejoindre, suivre, terminer ; puis l'échec d'authentification en mode avion,
   et la coupure réseau pendant une session partagée.

| Chemin après redéploiement                      | Accès                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `/sessions/$sessionId` (lecture)                | tout utilisateur connecté                                                                  |
| `/sessions/$sessionId` (écriture)               | suppression seulement, par le propriétaire (`meta.ownerUid`)                               |
| `/sessions/$sessionId/meta`                     | tout connecté, cinq champs immuables (dont `ownerUid`) ; `midpoint` seul modifiable        |
| `/sessions/$sessionId/{members,participants}/…` | création sous son `uid`, modification par cet `uid`, suppression aussi par le propriétaire |

Détail par appel client et risques restants : `database.rules.README.md`.

### ⏳ Index `memberUids` : tests, build, puis règles (branche `fix/index-member-uids`, 2026-12-03)

> **État au 2026-12-07** : étapes 1 à 3 faites (tests verts, build installé, règles déployées ;
> PR #11 fusionnée dans `develop` le 2026-12-07). Reste l'étape 4, la vérification sur deux appareils.

Les règles réservent désormais le midpoint au propriétaire et aux membres indexés
(`sessions/<id>/memberUids/<uid>`), et la réécriture de `meta` à son propriétaire (ADR-019).
Aucune migration : **les anciens builds cassent** (pas d'utilisateur en production, rupture
acceptée).

**L'ordre compte**, dans les deux sens :

- règles en ligne actuelles + nouveau build : la jonction écrit `memberUids`, que ces règles
  refusent (`$other`) → **jonction refusée en bloc** ;
- nouvelles règles + ancien build : l'invité n'a pas d'entrée d'index → son `updateMidpoint` est
  refusé, la jonction échoue après l'écriture du membre.

Les deux ordres cassent donc la jonction pendant la fenêtre entre build et déploiement, mais
pas avec les mêmes dégâts :

- nouveau build sur les anciennes règles : la mise à jour multi-chemins est refusée en bloc,
  **rien n'est écrit**, il suffit de rejoindre à nouveau une fois les règles déployées ;
- ancien build sur les nouvelles règles : le membre est écrit, puis son `updateMidpoint` refusé.
  La session existant toujours, `JoinSessionUseCase` relance l'erreur sans retirer le membre : il
  reste un **membre non indexé**, que la re-jonction ne répare pas (voir plus bas), et la session
  doit être terminée.

D'où l'ordre retenu, dont l'échec se rattrape : tests, build sur tous les appareils de test,
**puis** déploiement aussitôt, **puis** vérification.

1. **Tests des règles sur l'émulateur** (le sandbox de l'agent ne peut pas les lancer ;
   55 cas, passés verts le 2026-12-04) :

   ```bash
   npm run test:rules
   ```

2. **Installer le nouveau build** (une fois la branche fusionnée) sur chaque appareil de test :

   ```bash
   npm run ios
   npx react-native run-android
   ```

3. **Déployer les règles** :

   ```bash
   firebase deploy --only database
   ```

4. **Vérifier sur deux appareils** : créer et partager (propriétaire), rejoindre par le lien
   (invité) → le midpoint est recalculé chez les deux, sans `permission_denied` ; dans la console
   RTDB, `sessions/<id>/memberUids/<uid de l'invité>` vaut son `memberId`, et le propriétaire n'a
   pas d'entrée.

Pas de vidage de `sessions` nécessaire : une session en cours garde ses données, mais un invité
qui l'a rejointe avant le déploiement n'a pas d'entrée d'index et ne peut plus déplacer son
midpoint. **Le rejoindre à nouveau ne répare rien**, même sur le nouveau build : son `memberId`
est déjà dans les membres, la jonction ne réécrit donc ni le membre ni l'entrée d'index
(`JoinSessionUseCase.ts`, `alreadyMember`), son `updateMidpoint` est refusé et la jonction échoue
à chaque essai jusqu'à l'expiration de la session. Remède : le propriétaire termine la session
(ce qui la purge aussi de son appareil), en crée une nouvelle et envoie le nouveau lien.

### ⏳ Reste à faire

Rebuild natif — `react-native-config` lit `.env` au moment du build, pas au reload Metro.

```bash
npm run ios
npx react-native run-android
```

Enfin, suivre les lignes **F4** et **F5** de la matrice de test plus bas. Test minimal : deux
appareils dans la même session, bouger l'un fait bouger son marqueur chez l'autre en 1-2 s.

---

## F6 — Auth Google / Apple

**État du code** : prêt. `src/entities/User.ts` modélise déjà `AuthenticatedUser`
(`provider: 'google' | 'apple'`, `email`). `useAuthStore` expose `signInWithGoogle()` /
`signInWithApple()` qui **throw** (`not implemented yet`). Il reste : SDK natifs + config
consoles + un adapter `AuthService` branché dans le conteneur DI.

### Coûts / prérequis comptes

- **Google** : gratuit (plan Spark suffit pour le social login). Utilise le projet GCP
  **déjà lié à Firebase** (`mivro-40125`) — pas de nouveau compte payant.
- **Apple** : **Apple Developer Program, 99 €/an** (obligatoire, sert aussi à TestFlight).
- ⚠️ **Règle App Store 4.8** : si tu proposes Google Sign-In sur iOS, tu **dois** aussi
  proposer Apple Sign-In. Les deux vont donc ensemble sur iOS.

### 1. Console Firebase

1. Console Firebase → **Authentication** → _Sign-in method_.
2. Activer **Google** (choisir l'email de support).
3. Activer **Apple**.

### 2. Dépendances

```bash
npm i @react-native-firebase/auth @react-native-google-signin/google-signin \
      @invertase/react-native-apple-authentication
cd ios && pod install && cd ..
```

### 3. Google — config native

- **Web Client ID** : GCP Console → _APIs & Services_ → _Credentials_ → OAuth 2.0 client
  « Web client (auto created by Google Service) ». C'est ce qu'on passe à
  `GoogleSignin.configure({ webClientId })`.
- **Android** : ajouter les empreintes **SHA-1 + SHA-256** (debug ET release) au projet
  Firebase, puis **re-télécharger `google-services.json`**.
  ```bash
  cd android && ./gradlew signingReport   # copie les SHA-1/SHA-256
  ```
- **iOS** : ajouter le **`REVERSED_CLIENT_ID`** (lu dans `GoogleService-Info.plist`) comme
  URL scheme dans `ios/Mivro/Info.plist` (à côté du scheme `mivro://` déjà présent).

### 4. Apple — config native

1. Xcode → cible Mivro → _Signing & Capabilities_ → **+ Sign In with Apple**.
2. Apple Developer portal → _Identifiers_ → App ID `com.cedricpineau.mivro` → cocher
   **Sign In with Apple**.
3. (Firebase gère le flux natif iOS avec juste le provider activé + le bundle ID.)

### 5. Branchement code (session dev dédiée, via l'équipe d'agents)

- Créer `src/services/domain/auth/IAuthService.ts` (interface `signInWithGoogle/Apple`, `signOut`).
- Créer `src/services/infra/auth/FirebaseAuthService.ts` (adapter).
- Enregistrer dans `src/services/serviceContainer.ts` (bloc « Swap provider »).
- Remplacer les `throw` de `useAuthStore.signInWithGoogle/Apple` par des appels à l'adapter.
- Tests : `useAuthStore` + intégration `ProfileScreen`.

---

## PostHog — analytics auto-hébergé

**État du code** : rien de branché. À faire derrière un port `AnalyticsService` (DI), pour
pouvoir swapper Cloud ↔ self-host en 1 ligne.

### ⚠️ À décider avant : self-host vs PostHog Cloud EU

Le **self-host** (« hobby deploy ») fait tourner une stack lourde (ClickHouse, Kafka,
Redis, Postgres) via Docker Compose sur **1 serveur** ; PostHog le supporte en
communauté seulement et recommande le Cloud. **PostHog Cloud EU** est hébergé en
Europe (RGPD) et t'évite le VPS. Pour un MVP, le Cloud EU est souvent le meilleur rapport
effort/risque. Le self-host ne se justifie que si la souveraineté totale des données est
une exigence dure.

### Self-host (hobby deploy)

1. **VPS** Ubuntu 22.04, mini **4 vCPU / 16 Go RAM** recommandé (le minimum absolu 4 Go
   rame vite), + un **domaine** pointant dessus (TLS auto via le script).
2. Installer Docker + Docker Compose.
3. Déploiement one-liner :
   ```bash
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/PostHog/posthog/HEAD/bin/deploy-hobby)"
   ```
   → répond domaine + email, crée l'admin, provisionne TLS.
4. Récupérer **Project API key** + l'**URL host** (ton domaine).

### Intégration RN (identique Cloud ou self-host)

```bash
npm i posthog-react-native @react-native-async-storage/async-storage react-native-device-info
cd ios && pod install && cd ..
```

- Client `PostHog` avec `{ host: 'https://<ton-domaine-ou-eu.posthog.com>', apiKey }`.
- Ajouter la clé/host dans `.env` (+ `.env.example`) via `react-native-config`.
- Brancher derrière `AnalyticsService` dans le conteneur DI.
- **RGPD** : opt-in explicite avant tout event ; ne jamais logger de PII.

---

## Beta — TestFlight (iOS) + Play (Android)

### iOS — TestFlight

Prérequis : **Apple Developer Program (99 €/an)**.

1. **App Store Connect** → _My Apps_ → **+** → créer l'app (bundle `com.cedricpineau.mivro`).
2. **Signing** : le plus simple = Xcode _Automatic signing_ (cert de distribution +
   provisioning profile gérés par Xcode). Pour une équipe → `fastlane match`.
3. Incrémenter le _build number_, `Product → Archive` en config **Release** →
   _Distribute App_ → _App Store Connect_ → _Upload_ (ou app **Transporter**, ou
   `fastlane pilot upload`).
4. Onglet **TestFlight** :
   - **Internal testers** (≤ 100) : dispo immédiatement, **pas de review**.
   - **External testers** (≤ 10 000) : passe une **Beta App Review** (rapide).

### Android — Play (Internal testing)

Prérequis : **Google Play Console (25 $ une fois)**.

1. Créer l'app dans la console (bundle `com.cedricpineau.mivro`).
2. **Signing** :
   ```bash
   keytool -genkeypair -v -keystore mivro-upload.keystore \
     -alias mivro -keyalg RSA -keysize 2048 -validity 10000
   ```
   - Activer **Play App Signing** (Google détient la clé de signature finale ; toi la clé
     d'_upload_).
   - Mettre les creds du keystore dans **`~/.gradle/gradle.properties`** (⚠️ **jamais**
     commité) et référencer un `signingConfigs.release` dans `android/app/build.gradle`.
3. Construire l'AAB signé :
   ```bash
   cd android && ./gradlew bundleRelease
   # → app/build/outputs/bundle/release/app-release.aab
   ```
4. Play Console → _Testing_ → **Internal testing** → _Create release_ → uploader l'AAB →
   ajouter les testeurs (liste d'emails / groupe) → partager le **lien d'opt-in**.

---

## Vérifs device — F4 / F5 / F7 / F8 + QA P1

### Prérequis avant tout test

1. Fichiers de config Firebase **en place** (gitignorés) :
   `android/app/google-services.json` et `ios/Mivro/GoogleService-Info.plist`.
   ✅ Vérifiés présents et référencés le 2026-08-24 — voir « Configuration Firebase ».
2. `.env` contient `FIREBASE_DATABASE_URL=https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/`.
3. **Déployer les bonnes règles RTDB** (⚠️ pas les règles all-deny), après avoir activé le
   fournisseur **Anonyme** et installé un build avec l'authentification (ordre : « Anonymous
   Auth » plus haut ; c'est le même déploiement unique, pas un second) :
   ```bash
   firebase use mivro-40125
   firebase deploy --only database        # publie database.rules.json
   ```
4. Build device :
   ```bash
   # iOS (device branché)
   cd ios && pod install && cd .. && npx react-native run-ios --device
   # Android (device en debug USB)
   npx react-native run-android
   ```

### Matrice de test

| Feature           | À vérifier sur device                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **F4** temps réel | 2 devices dans la même session → bouger l'un fait bouger son marqueur chez l'autre en ~1-2 s ; tuer l'app → le participant disparaît (onDisconnect).                                                                                                                      |
| **F5** partage    | Device A crée un partage → lien `mivro://session/{id}` → ouvrir sur Device B → rejoint comme participant → **midpoint recalculé** → liste des membres OK. Tester l'**expiration** (24 h guest / 7 j compte) et la **suppression RGPD** (owner reset → session supprimée). |
| **F7** profil     | Choisir un avatar emoji ; choisir une **photo** (accorder PUIS refuser la permission caméra/galerie → message d'erreur propre) ; éditer le nom ; **texte système à 200 %** → pas de clipping.                                                                             |
| **F8** biométrie  | Activer le verrou → mettre l'app en arrière-plan → retour → prompt Face ID/Touch ID ; **échouer 3×** → bouton d'échappement (désactiver & continuer) ; device **sans biométrie enrôlée** → repli **code de l'appareil** ; tuer/relancer → reste verrouillée.              |
| **QA P1**         | VoiceOver annonce les marqueurs de la carte ; texte 200 % sans coupure ; **couper le réseau** → recherche Nominatim affiche un **message d'erreur réseau** (pas d'échec silencieux) ; recherche vide → **EmptyState visible** ; mode avion → erreur GPS gérée.            |

### Finitions F5 (`fix/finitions-f5`, 2026-11-30)

À passer avec le plan de test temps réel (cas T9 : fin de session provoquée par le bouton
« Terminer la session »).

- [ ] Ouvrir le lien d'une session **terminée** ou **expirée** → message d'erreur directement,
      sans passer par le choix du point de départ.
- [ ] Téléphone en **anglais** : ajout par GPS (onglet Création) et point de départ GPS de la
      jonction → adresse en anglais.
- [ ] Après « Terminer la session » (propriétaire) ou une fin vue par l'invité → la Carte affiche
      « Aucune session active » (et non « Calcul en attente »).

### Anonymous Auth (`fix/anonymous-auth`, 2026-11-30)

Après le déploiement ci-dessus (fournisseur, build, vidage, règles), sur deux appareils :

- [ ] **Créer** une session et la **partager** (propriétaire) → dans la console RTDB, `meta`
      porte `ownerUid` et chaque membre porte `uid` ; **Authentication → Users** liste un
      utilisateur anonyme.
- [ ] **Rejoindre** par le lien (invité) → le midpoint est recalculé chez les deux, sans
      `permission_denied`.
- [ ] **Suivre** : partager sa position des deux côtés → chaque marqueur bouge chez l'autre ;
      `participants/<id>` porte `uid`.
- [ ] **Terminer** la session (propriétaire, bouton « Terminer la session ») → le nœud
      `sessions/<id>` disparaît, l'invité voit « Session terminée ».
- [ ] **Échec d'authentification** : sur une installation **neuve** (l'identité anonyme est
      gardée d'un lancement à l'autre ; une fois créée, le mode avion donne une erreur réseau, pas
      celle-ci), mode avion, ouvrir un lien d'invitation → la vérification échoue en silence et
      le choix du point de départ s'affiche (fail-open) → saisir une adresse, « Rejoindre » →
      « Connexion au service de partage impossible. Vérifie ta connexion et réessaie. » avec
      « Réessayer » ; couper le mode avion, « Réessayer » → la jonction passe.
- [ ] Téléphone en **anglais** : même cas → « Could not connect to the sharing service. Check
      your connection and try again. »
- [ ] **Coupure réseau pendant une session partagée** (`fix/finitions-anonymous-auth`,
      2026-12-03) : les deux appareils dans la session, positions partagées, mode avion sur l'un →
      **aucun** message « La session n'est plus synchronisée » ni bouton « Réessayer » ne doit
      apparaître : l'identité anonyme est gardée et RTDB attend le réseau sans couper l'écoute ;
      la session reste affichée. Couper le mode avion → roster, midpoint et marqueurs se remettent
      à jour seuls. Le message et « Réessayer » ne viennent que d'un vrai échec d'abonnement
      (connexion anonyme refusée, écoute coupée par le serveur) : pas de geste simple pour le
      provoquer à la main, il est couvert par les tests (adapters, hooks, `MapScreen`).

### Filet RGPD (avant la beta, pas avant les tests)

Déployer la Cloud Function de purge des sessions expirées (**nécessite le plan Blaze**) :

```bash
cd functions && npm install && cd ..
firebase deploy --only functions          # purgeExpiredSessions (horaire, europe-west1)
```
