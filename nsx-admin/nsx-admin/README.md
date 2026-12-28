# nsx-admin

Les outils d'`hmp-admin` dans un menu `nsx-menu`, dans la charte Arcanum.

- **Ouverture :** `/admin`, ou **F3** pour le staff. La touche se change dans Options > Contrôles, rubrique Staff. Appuyer de nouveau ferme le menu.
- **L'ancien menu d'hmp-admin est désactivé** (voir « Service staff »).
- **Aucune action n'est faite ici.** Chaque choix appelle l'export d'`hmp-admin`, qui revérifie la permission, écrit l'audit et applique ses règles. Les capacités du staff décident seulement des outils affichés.

## Service staff

Hors service, le menu ne montre que la case **En service staff** : aucun outil n'est accessible, et le noclip de la touche F2 (nsx-staff) refuse de s'activer.

- **Prise de service :** les outils apparaissent, et tout le staff connecté reçoit « X a pris son service staff. ».
- **Fin de service :** les outils se verrouillent, le noclip s'arrête, et le staff reçoit « X a arrêté son service staff (durée). ».
- **Fin automatique :** le service s'arrête à la déconnexion, ou si le grade d'administration est retiré.
- **Contrôle côté serveur :** chaque action est refusée hors service, même depuis un client modifié.
- **Pour les autres ressources :** `Imports.get("nsx-admin").isOnDuty(playerId)` et `.onDuty()`, qui donne la liste `{ playerId, name, since }`. `.openSheet(staffId, joueurId)` ouvre directement la fiche d'un joueur ; droits et service sont vérifiés. `.spawns.describe(entityId, position?)` décrit un PNJ ou une créature apparus par « Événement » (ou `null`), et `.spawns.act(staffId, entityId, action)` agit dessus (`follow`, `stop`, `here`, `revive`, `remove`) : `.spawns.ride(joueurId, entityId)` fait monter un joueur sur une créature ouverte aux joueurs. `.returns` (snapshot, keep, keepBrought, has, brought, goBack, sendBack) partage les retours avec une autre ressource (par exemple un menu contextuel).

L'ancien menu d'hmp-admin (`command`) et sa commande `/silence` (`silenceCommand`) sont désactivés dans `data/hmp-admin.json` : ils contourneraient le service.
Pour qu'une commande vide désactive vraiment le menu, une ligne d'`hmp-admin/dist/server.js` doit être modifiée (commentaire `[NSX]`) : voir l'étape « hmp-admin » de l'installation.
**Après une mise à jour des Foundations, refaites cette modification**, sinon hmp-admin reprend `/admin`.

## Outils

| Section | Outils | Capacité |
|---|---|---|
| Mes outils | Noclip invisible (case à cocher) | `admin.noclip` |
| | Positions : points enregistrés (infirmerie…), coordonnées `x y z`, enregistrer ou supprimer un point | `admin.teleport` |
| | Revenir à ma position : après « Aller à lui », un signalement, une position ou des coordonnées (même zone) | `admin.teleport` |
| Staff | Signalements (`/report`) : prendre en charge, aller au joueur, clore | `admin.view` (aller au joueur : `admin.teleport`) |
| | Staff en service : qui, depuis quand | `admin.view` |
| Joueurs connectés → joueur | Fiche : personnage, compte, identité, ping, zone, groupes | `admin.view` |
| | Aller à lui, l'amener ici, le renvoyer à sa place, envoyer sur une carte, marcher vers moi, me suivre, arrêter | `admin.teleport` |
| | Figé, collision avec les joueurs | `admin.freeze` |
| | Santé : soigner, réanimer (avec nsx-death s'il est installé, sinon par hmp-admin), tuer (second appui) | `admin.freeze` |
| | Dossier du joueur : notes du staff (ajout, suppression, gardées dans `data/nsx-admin-notes.json`), avertissements, expulsions, bannissements | `admin.view` (expulsions : `admin.audit`, bans : `admin.ban`) |
| | Message privé : notification au joueur seul, signée de votre nom ou « Le staff » | `admin.view` |
| | Avertir | `admin.warn` |
| | Expulser (raison, second appui pour confirmer) | `admin.kick` |
| | Bannir (durée et raison, second appui pour confirmer) | `admin.ban` |
| | Inventaire (recherche, quantité, donner ou retirer) | `admin.inventory` |
| | Déguisement | `admin.appearance` |
| | Sorts personnels | `admin.spells` |
| | Groupes, emploi, banque (formulaires) | `admin.groups`, `admin.jobs`, `admin.banking` |
| | Galions : donner ou retirer, montant et raison | `admin.banking` |
| Événement | Faire apparaître des PNJ (hmp-npcs : attitude, nombre, taille, vie, comportement au repos) ou des créatures (`Beast.create` : sauvage, capturable, montable par les joueurs, nom) devant soi ; les suivre, les arrêter, les monter, y faire monter un joueur, les retirer, tout retirer | `admin.events` (à ajouter dans `roleRules` d'hmp-admin) |
| Annonce serveur | Message et style (Information, Important), envoyé en notification à tous les joueurs | `admin.announce` |
| Environnement | Météo, heure, saison, vitesse de l'horloge, date, ambiance, mode silence, réinitialisation | `admin.environment` |
| Bannissements | Liste et révocation | `admin.ban` |
| Transactions en attente | Terminer, compenser ou marquer comme échouée | `admin.reconcile` |
| Journal d'audit | Dernières actions | `admin.audit` |

**Saisie :**
- Les listes et curseurs se règlent avec ← →. Pour la météo, l'heure, la saison et la vitesse, Entrée applique le choix.
- Une raison personnalisée s'écrit dans le menu : champ « Raison », puis « … avec cette raison ».
- La recherche d'objet se tape dans le champ « Rechercher » de l'Inventaire : la recherche se relance sur le serveur, l'opération et la quantité choisies sont gardées.
- Les déguisements, les sorts à accorder et les longues listes de joueurs ont une ligne « Rechercher… » en tête (↑ depuis la première ligne).
- Expulser, bannir et réinitialiser l'environnement demandent un second appui sur Entrée.
- Restent dans une fenêtre hmp-ui : les formulaires de plusieurs champs (groupes, emploi, banque, date, autre carte) et la raison d'un sort, d'une révocation ou d'une transaction. Le menu se met en pause derrière.
- Le menu rouvre sur la dernière ligne choisie.

**Actions longues :** les actions comme la téléportation ou le voyage partent en arrière-plan. Le menu reste utilisable et une notification annonce la fin. La même action ne peut pas être relancée tant que la première n'est pas terminée.

## Configuration : `data/nsx-admin.json`

| Clé | Rôle |
|---|---|
| `command` | Commande d'ouverture (`admin`). Une chaîne vide désactive la commande. |
| `key` | Touche par défaut pour le staff (`f3`). Une chaîne vide n'en crée aucune. |
| `reasons.warn`, `reasons.kick`, `reasons.ban` | Raisons proposées, 12 au plus. Le champ « Raison » permet toujours d'en écrire une autre. |
| `banDurations` | Durées de ban, `{ "label", "hours" }`. `0` signifie définitif. |
| `searchResults` | Résultats affichés pour une recherche d'objet (10 à 150). |
| `historySize` | Lignes affichées pour l'audit, les bans et les transactions (5 à 64). |
| `dutyRequired` | `true` : service staff obligatoire pour toute action. `false` : outils toujours accessibles. |
| `dutyNotify` | `true` : tout le staff connecté est prévenu des prises et fins de service. |
| `reports.command` | Commande des joueurs (`report`). Vide : pas de signalements. |
| `reports.cooldownSeconds` | Délai entre deux signalements d'un même joueur (60). |
| `reports.maxOpenPerPlayer` | Signalements en attente par joueur (3). |
| `announceDurationMs` | Durée d'affichage d'une annonce (3000 à 30000). |
| `galleons.currency`, `galleons.max` | Monnaie hmp-banking des galions et montant maximal par opération. |
| `positionsFile` | Fichier des points de téléportation (`data/nsx-admin-positions.json`, créé au premier usage ; avec nsx-death, il commence par son infirmerie). |
| `notesFile` | Fichier des notes du staff, par compte (`data/nsx-admin-notes.json`). |
| `privateMessageMs` | Durée d'affichage d'un message privé (4000 à 30000). |
| `events.maxPerSpawn`, `events.maxActive` | Apparitions par appui (1 à 10) et en même temps (60 par défaut). |
| `discordDestination` | Destination hmp-webhooks des sanctions (`moderation`). Vide : aucun envoi. |

## Signalements

`/report <message>` (ou `/report` seul, qui ouvre une fenêtre) envoie un signalement. Le staff **en service** est prévenu ; le joueur reçoit une confirmation, même si personne n'est en service. Les signalements sont gardés en mémoire : un redémarrage de la ressource les efface.

## Sanctions sur Discord

Avertissements, expulsions, bannissements et révocations partent dans la destination `moderation` d'hmp-webhooks (`data/hmp-webhooks.json`). L'URL du webhook ne se met **jamais** dans un fichier : elle se lit dans une variable d'environnement du serveur.

```
HMP_WEBHOOKS_ENABLED=true
HMP_WEBHOOKS_MODERATION_URL=https://discord.com/api/webhooks/…
```

Sans ces variables, rien n'est envoyé et le menu fonctionne normalement.
