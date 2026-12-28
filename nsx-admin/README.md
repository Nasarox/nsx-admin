# nsx-admin

**Menu staff complet pour les serveurs ArcaneMP (HMP Foundations), construit avec [nsx-menu](https://github.com/Nasarox/nsx-menu).**

🇬🇧 [English version](README.en.md)

▶️ **Vidéo de présentation :** [LIEN_YOUTUBE](https://youtu.be/JK2zwZpCcNQ)
💬 **Discord (aide, nouveautés) :** [LIEN_DISCORD](https://discord.com/invite/56vvV4zt3F)

<!-- Ajoutez ici une capture : ![nsx-admin](docs/apercu.png) -->

Ce dépôt contient deux ressources :

| Ressource | Rôle |
|---|---|
| `nsx-admin` | Le menu staff (F3 ou `/admin`). |
| `nsx-staff` | Le noclip sur une touche (F2), avec un bandeau « Invisible » à l'écran du staff. |

---

## Ce que ça fait

- **Service staff :** hors service, aucun outil n'est accessible et le noclip refuse de s'activer. Le staff connecté est prévenu des prises et fins de service.
- **Noclip** sur F2, invisible pour les autres joueurs, seulement en service.
- **Fiche joueur :** personnage, compte, ping, zone et groupes. Depuis la fiche :
  - aller vers lui, l'amener à soi, le renvoyer à sa place ;
  - le figer ;
  - le soigner, le réanimer ou le tuer.
- **Revenir à ma position** après une téléportation.
- **Positions enregistrées** et téléportation par coordonnées.
- **Signalements** (`/report`) : le staff en service est prévenu, prend en charge, va sur place et clôt.
- **Dossier du joueur :** notes du staff, avertissements, expulsions et bannissements.
- **Sanctions :** avertir, expulser, bannir avec des raisons prêtes ou libres. Les sanctions peuvent être envoyées sur Discord.
- **Message privé** et **annonce serveur** en notification.
- **Événements :** faire apparaître des PNJ ou des créatures devant soi, les faire suivre ou arrêter, les monter, y faire monter un joueur.
- Accès depuis le menu à l'**inventaire**, aux **déguisements**, aux **sorts**, aux **groupes**, à l'**emploi**, aux **galions**, à l'**environnement** (météo, heure, saison), aux **bannissements** et au **journal d'audit**.

Chaque action passe par `hmp-admin` : il revérifie la permission, écrit l'audit et applique ses règles.
Les capacités de chaque grade décident des outils affichés.

Interface en français.

## Prérequis

- Un serveur ArcaneMP avec **HMP Foundations 0.18.0** ou plus récent : `hmp-core`, `hmp-admin`, `hmp-ui`.
- **[nsx-menu](https://github.com/Nasarox/nsx-menu) 1.2.0** ou plus récent.
- Facultatif :
  - `hmp-npcs` pour les PNJ d'événement ;
  - `hmp-banking` pour les galions ;
  - `hmp-inventory` pour l'inventaire ;
  - `hmp-spells` pour les sorts ;
  - `hmp-webhooks` pour Discord.

## Installation

### 1. Copier les ressources

1. Installez d'abord [nsx-menu](https://github.com/Nasarox/nsx-menu).
2. Téléchargez le zip de la dernière version dans **[Releases](https://github.com/Nasarox/nsx-admin/releases)**.
3. Copiez les dossiers `nsx-admin` et `nsx-staff` dans le dossier `resources/` du serveur. Vous devez obtenir `resources/nsx-admin/package.json` et `resources/nsx-staff/package.json`.

### 2. Désactiver l'ancien menu d'hmp-admin

nsx-admin remplace le menu d'hmp-admin. Le laisser actif permettrait de contourner le service staff, et les deux menus se disputeraient `/admin`.

Dans `data/hmp-admin.json`, mettez :

```json
"command": "",
"silenceCommand": "",
```

Dans sa version actuelle, hmp-admin remplace une commande vide par `admin`. Il faut donc changer **une ligne** dans `resources/hmp-admin/dist/server.js`. Cherchez :

```js
config2.command = String(env.HMP_ADMIN_COMMAND || config2.command || "admin").trim().toLowerCase();
```

Remplacez-la par :

```js
// [NSX] une commande vide ("") désactive le menu d'hmp-admin
config2.command = String(env.HMP_ADMIN_COMMAND ?? config2.command ?? "admin").trim().toLowerCase();
```

Seuls les `||` deviennent des `??`.
**Après chaque mise à jour des Foundations, refaites cette modification**, sinon hmp-admin reprend `/admin`.

### 3. Donner les droits au staff

Les outils suivent les capacités d'hmp-admin, données par grade dans `roleRules` de `data/hmp-admin.json`.
nsx-admin ajoute deux capacités à donner vous-même :
- `admin.announce` pour l'annonce serveur ;
- `admin.events` pour les apparitions d'événement.

Exemple :

```json
"roleRules": [
  { "group": "admin", "minimumGrade": 1, "capabilities": ["admin.view", "admin.kick", "admin.teleport", "admin.freeze", "admin.warn", "admin.announce", "admin.noclip"] },
  { "group": "admin", "minimumGrade": 2, "capabilities": ["admin.groups", "admin.jobs", "admin.inventory", "admin.appearance", "admin.spells", "admin.banking", "admin.treasury", "admin.audit", "admin.environment", "admin.events"] },
  { "group": "admin", "minimumGrade": 3, "capabilities": ["admin.ban", "admin.reconcile"] }
]
```

### 4. Démarrer

Redémarrez le serveur, puis, en jeu, avec un compte staff :
1. Ouvrez le menu avec **F3** ou `/admin`.
2. Cochez **En service staff**.
3. Le noclip est sur **F2**.

Chaque staff peut changer ces touches dans Options > Contrôles.

### 5. Facultatif : sanctions sur Discord

Ajoutez une destination `moderation` dans `destinations` de `data/hmp-webhooks.json` :

```json
"moderation": {
  "enabled": true,
  "provider": "discord",
  "urlEnv": "HMP_WEBHOOKS_MODERATION_URL",
  "username": "Modération",
  "avatarUrl": "",
  "minIntervalMs": 1500,
  "queueLimit": 40,
  "maxAttempts": 4,
  "retryBaseMs": 1000,
  "requestTimeoutMs": 10000
}
```

Puis définissez ces variables d'environnement sur le serveur :

```
HMP_WEBHOOKS_ENABLED=true
HMP_WEBHOOKS_MODERATION_URL=https://discord.com/api/webhooks/…
```

Ne mettez **jamais** l'URL du webhook dans un fichier que vous partagez.

## Configuration

- `data/nsx-admin.json` : touches, raisons, durées de ban, signalements, annonces, événements, etc. Voir la [documentation de nsx-admin](nsx-admin/README.md#configuration--datansx-adminjson).
- `data/nsx-staff.json` :

| Clé | Défaut | Rôle |
|---|---|---|
| `noclipKey` | `"f2"` | Touche par défaut du noclip. |
| `cooldownMs` | `600` | Délai minimal entre deux bascules. |
| `indicator` | `true` | Bandeau « Invisible » et voile à l'écran du staff pendant le noclip. |
| `hints` | Espace, Maj, Ctrl, Alt | Rappel des touches sous le bandeau, à aligner sur la config `noclip` d'hmp-admin. |
| `permissionRefreshMs` | `60000` | Relecture des permissions : un grade retiré coupe la touche. |

La documentation complète (tous les outils, la capacité de chacun, les exports pour d'autres ressources) est dans [nsx-admin/README.md](nsx-admin/README.md).

## Bon à savoir

- **Réanimation :** sans ressource de mort dédiée, nsx-admin réanime par hmp-admin. Selon le jeu, le personnage peut rester allongé. Une ressource qui exporte `revive` sous le nom `nsx-death` est utilisée en priorité.
- **Signalements :** ils sont gardés en mémoire. Un redémarrage de la ressource les efface.

## Licence

Le code NSX est sous **licence MIT** : vous pouvez l'utiliser, le modifier et le partager, y compris sur un serveur qui gagne de l'argent. Gardez la mention de copyright.

`nsx-staff/dist/arcanum/tokens.css` vient d'HMP Foundations et reste sous la licence MafiaHub (interdit à la vente). Les polices sont sous licence OFL. Détails : [THIRD-PARTY.md](THIRD-PARTY.md).

Ce projet n'est affilié ni à Warner Bros., ni à Hogwarts Legacy, ni à MafiaHub.
