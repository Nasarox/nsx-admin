# nsx-admin

**A complete staff menu for ArcaneMP servers (HMP Foundations), built with [nsx-menu](https://github.com/Nasarox/nsx-menu).**

🇫🇷 [Version française](README.md)

▶️ **Showcase video:** [LIEN_YOUTUBE](https://youtu.be/JK2zwZpCcNQ)
💬 **Discord (support, updates):** [LIEN_DISCORD](https://discord.com/invite/56vvV4zt3F)

This repository holds two resources:

| Resource | Purpose |
|---|---|
| `nsx-admin` | The staff menu (F3 or `/admin`). |
| `nsx-staff` | Noclip on a key (F2), with an "Invisible" banner on the staff member's screen. |

---

## Features

- **Staff duty:** off duty, no tool is available and noclip refuses to start. Online staff are told when someone goes on or off duty.
- **Noclip** on F2, invisible to other players, on duty only.
- **Player sheet:** character, account, ping, area and groups. From the sheet:
  - go to the player, bring them to you, send them back to where they were;
  - freeze them;
  - heal, revive or kill them.
- **Return to my position** after a teleport.
- **Saved positions** and teleport by coordinates.
- **Reports** (`/report`): on-duty staff are notified, take the report, go to the player and close it.
- **Player record:** staff notes, warnings, kicks and bans.
- **Sanctions:** warn, kick and ban, with ready-made or custom reasons. Sanctions can be sent to Discord.
- **Private messages** and **server announcements** as notifications.
- **Events:** spawn NPCs or creatures in front of you, make them follow or stop, ride them, put a player on them.
- Access from the menu to **inventory**, **disguises**, **spells**, **groups**, **jobs**, **galleons**, **environment** (weather, time, season), **bans** and the **audit log**.

Every action goes through `hmp-admin`, which checks the permission again, writes the audit and applies its rules.
Each grade's capabilities decide which tools are shown.

> The menu text is in French.

## Requirements

- An ArcaneMP server with **HMP Foundations 0.18.0** or later: `hmp-core`, `hmp-admin`, `hmp-ui`.
- **[nsx-menu](https://github.com/Nasarox/nsx-menu) 1.2.0** or later.
- Optional:
  - `hmp-npcs` for event NPCs;
  - `hmp-banking` for galleons;
  - `hmp-inventory` for the inventory;
  - `hmp-spells` for spells;
  - `hmp-webhooks` for Discord.

## Installation

### 1. Copy the resources

1. Install [nsx-menu](https://github.com/Nasarox/nsx-menu) first.
2. Download the zip of the latest version from **[Releases](https://github.com/Nasarox/nsx-admin/releases)**.
3. Copy the `nsx-admin` and `nsx-staff` folders into your server's `resources/` folder. You should end up with `resources/nsx-admin/package.json` and `resources/nsx-staff/package.json`.

### 2. Turn off hmp-admin's own menu

nsx-admin replaces hmp-admin's menu. Leaving the old one on would let staff skip duty, and both menus would compete for `/admin`.

In `data/hmp-admin.json`, set:

```json
"command": "",
"silenceCommand": "",
```

In its current version, hmp-admin turns an empty command back into `admin`, so **one line** must change in `resources/hmp-admin/dist/server.js`. Find:

```js
config2.command = String(env.HMP_ADMIN_COMMAND || config2.command || "admin").trim().toLowerCase();
```

Replace it with:

```js
// [NSX] an empty command ("") turns hmp-admin's menu off
config2.command = String(env.HMP_ADMIN_COMMAND ?? config2.command ?? "admin").trim().toLowerCase();
```

Only the `||` become `??`.
**Redo this change after every Foundations update**, or hmp-admin takes `/admin` back.

### 3. Give staff their permissions

The tools follow hmp-admin's capabilities, granted per grade in `roleRules` of `data/hmp-admin.json`.
nsx-admin adds two capabilities that you grant yourself:
- `admin.announce` for server announcements;
- `admin.events` for event spawns.

Example:

```json
"roleRules": [
  { "group": "admin", "minimumGrade": 1, "capabilities": ["admin.view", "admin.kick", "admin.teleport", "admin.freeze", "admin.warn", "admin.announce", "admin.noclip"] },
  { "group": "admin", "minimumGrade": 2, "capabilities": ["admin.groups", "admin.jobs", "admin.inventory", "admin.appearance", "admin.spells", "admin.banking", "admin.treasury", "admin.audit", "admin.environment", "admin.events"] },
  { "group": "admin", "minimumGrade": 3, "capabilities": ["admin.ban", "admin.reconcile"] }
]
```

### 4. Start

Restart the server, then, in game, with a staff account:
1. Open the menu with **F3** or `/admin`.
2. Tick **En service staff** (on duty).
3. Noclip is on **F2**.

Each staff member can change these keys in Options > Controls.

### 5. Optional: sanctions on Discord

Add a `moderation` destination under `destinations` in `data/hmp-webhooks.json`:

```json
"moderation": {
  "enabled": true,
  "provider": "discord",
  "urlEnv": "HMP_WEBHOOKS_MODERATION_URL",
  "username": "Moderation",
  "avatarUrl": "",
  "minIntervalMs": 1500,
  "queueLimit": 40,
  "maxAttempts": 4,
  "retryBaseMs": 1000,
  "requestTimeoutMs": 10000
}
```

Then set these environment variables on the server:

```
HMP_WEBHOOKS_ENABLED=true
HMP_WEBHOOKS_MODERATION_URL=https://discord.com/api/webhooks/…
```

**Never** put the webhook URL in a file you share.

## Configuration

- `data/nsx-admin.json`: keys, reasons, ban durations, reports, announcements, events and more. See the [nsx-admin documentation](nsx-admin/README.md#configuration--datansx-adminjson) (in French).
- `data/nsx-staff.json`:

| Key | Default | Purpose |
|---|---|---|
| `noclipKey` | `"f2"` | Default noclip key. |
| `cooldownMs` | `600` | Minimum time between two toggles. |
| `indicator` | `true` | "Invisible" banner and veil on the staff member's screen during noclip. |
| `hints` | Space, Shift, Ctrl, Alt | Key reminders under the banner; match them to hmp-admin's `noclip` config. |
| `permissionRefreshMs` | `60000` | Permission re-check: a removed grade turns the key off. |

The full documentation (every tool, the capability each one needs, exports for other resources) is in [nsx-admin/README.md](nsx-admin/README.md), in French.

## Good to know

- **Revive:** without a dedicated death resource, nsx-admin revives through hmp-admin. Depending on the game, the character may stay lying down. A resource named `nsx-death` that exports `revive` is used first.
- **Reports** are kept in memory: restarting the resource clears them.

## License

The NSX code is under the **MIT license**: use it, change it and share it, including on servers that make money. Keep the copyright notice.

`nsx-staff/dist/arcanum/tokens.css` comes from HMP Foundations and stays under the MafiaHub license (not for sale). The fonts are under the OFL. Details: [THIRD-PARTY.md](THIRD-PARTY.md).

Not affiliated with Warner Bros., Hogwarts Legacy or MafiaHub.
