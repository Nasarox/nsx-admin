"use strict";
// nsx-admin (serveur) : les outils d'hmp-admin dans un menu nsx-menu.
//
// Cette ressource ne fait aucune action elle-même : chaque choix appelle l'export d'hmp-admin correspondant
// (actions, moderation, players, audit). hmp-admin revérifie donc la permission, écrit l'audit et applique ses
// règles (hiérarchie des groupes, bans sur identité vérifiée…). Les capacités ne servent ici qu'à n'afficher
// que les outils autorisés.
//
// Service staff : hors service, le menu ne propose que la case « En service staff » et toute action est refusée
// ici, sur le serveur (voir guard et still). Le noclip de nsx-staff consulte l'export isOnDuty.

const fs = require("node:fs");
const path = require("node:path");

const RESOURCE = "nsx-admin";
const CONFIG_PATH = path.resolve("data", "nsx-admin.json");

const DEFAULTS = {
    // Commande d'ouverture (l'ancien menu hmp-admin reste sur la commande de data/hmp-admin.json)
    command: "admin",
    // Touche d'ouverture pour le staff (Options > Contrôles, rubrique Staff). "" : aucune touche
    key: "f3",
    reasons: {
        warn: ["Comportement inapproprié", "Non-respect des règles", "Langage offensant", "Anti-jeu"],
        kick: ["Comportement inapproprié", "Absent trop longtemps", "Anti-jeu", "Demande du joueur"],
        ban: ["Triche", "Harcèlement", "Récidive après avertissements", "Exploitation de bug"],
    },
    banDurations: [
        { label: "1 heure", hours: 1 },
        { label: "24 heures", hours: 24 },
        { label: "3 jours", hours: 72 },
        { label: "7 jours", hours: 168 },
        { label: "30 jours", hours: 720 },
        { label: "Définitif", hours: 0 },
    ],
    // Nombre de résultats affichés pour une recherche d'objets ou de sorts
    searchResults: 60,
    // Lignes affichées pour l'audit, les bans et les transactions en attente
    historySize: 32,
    // Service staff obligatoire pour toute action ; false : outils toujours accessibles (ancien fonctionnement)
    dutyRequired: true,
    // Prévenir tout le staff connecté des prises et fins de service
    dutyNotify: true,
    // /report : commande des joueurs, délai entre deux signalements, signalements ouverts par joueur
    reports: { command: "report", cooldownSeconds: 60, maxOpenPerPlayer: 3 },
    // Annonce serveur : durée d'affichage de la notification
    announceDurationMs: 10000,
    // Galions : monnaie d'hmp-banking utilisée et montant maximal par opération
    galleons: { currency: "galleons", max: 1000000 },
    // Points de téléportation enregistrés par le staff
    positionsFile: "data/nsx-admin-positions.json",
    // Notes staff sur les joueurs (par compte)
    notesFile: "data/nsx-admin-notes.json",
    // Message privé staff -> joueur : durée d'affichage
    privateMessageMs: 12000,
    // Événements : apparitions par appui (1 à 10) et en même temps (PNJ + créatures)
    events: { maxPerSpawn: 10, maxActive: 60 },
    // Destination hmp-webhooks des sanctions (avertissement, expulsion, ban, révocation). "" : aucun envoi
    discordDestination: "moderation",
};

function loadConfig() {
    let file = {};
    try {
        if (fs.existsSync(CONFIG_PATH)) file = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) || {};
    } catch (error) {
        console.warn(`[${RESOURCE}] ${CONFIG_PATH} illisible, valeurs par défaut utilisées : ${error.message}`);
    }
    const config = { ...DEFAULTS, ...file, reasons: { ...DEFAULTS.reasons, ...(file.reasons || {}) } };
    for (const kind of ["warn", "kick", "ban"]) {
        const list = Array.isArray(config.reasons[kind]) ? config.reasons[kind] : DEFAULTS.reasons[kind];
        config.reasons[kind] = list.map((entry) => String(entry).trim()).filter(Boolean).slice(0, 12);
    }
    config.banDurations = (Array.isArray(config.banDurations) ? config.banDurations : DEFAULTS.banDurations)
        .filter((entry) => entry && typeof entry.label === "string" && Number.isFinite(Number(entry.hours)) && Number(entry.hours) >= 0)
        .slice(0, 12);
    if (!config.banDurations.length) config.banDurations = DEFAULTS.banDurations;
    config.searchResults = Math.max(10, Math.min(150, Math.trunc(Number(config.searchResults)) || DEFAULTS.searchResults));
    config.historySize = Math.max(5, Math.min(64, Math.trunc(Number(config.historySize)) || DEFAULTS.historySize));
    config.command = String(config.command || "").trim().toLowerCase().replace(/^\//, "");
    config.key = String(config.key || "").trim().toLowerCase();
    config.dutyRequired = config.dutyRequired !== false;
    config.dutyNotify = config.dutyNotify !== false;
    const reports = { ...DEFAULTS.reports, ...(file.reports || {}) };
    config.reports = {
        command: String(reports.command || "").trim().toLowerCase().replace(/^\//, ""),
        cooldownSeconds: Math.max(0, Math.min(3600, Number(reports.cooldownSeconds) || 0)),
        maxOpenPerPlayer: Math.max(1, Math.min(20, Math.trunc(Number(reports.maxOpenPerPlayer)) || DEFAULTS.reports.maxOpenPerPlayer)),
    };
    config.announceDurationMs = Math.max(3000, Math.min(30000, Number(config.announceDurationMs) || DEFAULTS.announceDurationMs));
    const galleons = { ...DEFAULTS.galleons, ...(file.galleons || {}) };
    config.galleons = { currency: String(galleons.currency || "galleons").trim().toLowerCase(), max: Math.max(1, Math.min(1e9, Math.trunc(Number(galleons.max)) || DEFAULTS.galleons.max)) };
    config.positionsFile = String(config.positionsFile || DEFAULTS.positionsFile);
    config.notesFile = String(config.notesFile || DEFAULTS.notesFile);
    const events = { ...DEFAULTS.events, ...(file.events || {}) };
    config.events = {
        maxPerSpawn: Math.max(1, Math.min(10, Math.trunc(Number(events.maxPerSpawn)) || DEFAULTS.events.maxPerSpawn)),
        maxActive: Math.max(1, Math.min(250, Math.trunc(Number(events.maxActive)) || DEFAULTS.events.maxActive)),
    };
    config.privateMessageMs = Math.max(4000, Math.min(30000, Number(config.privateMessageMs) || DEFAULTS.privateMessageMs));
    config.discordDestination = String(config.discordDestination ?? "").trim();
    return config;
}

const config = loadConfig();

// ---------------------------------------------------------------- imports (gardés en cache : chaque Imports.get écrit dans le log)
const importCache = new Map();
function lib(name, required = true) {
    if (importCache.has(name)) return importCache.get(name);
    let value = null;
    try {
        value = Imports.get(name) || null;
    } catch (error) {
        if (required) console.error(`[${RESOURCE}] ${name} introuvable : ${error && error.message ? error.message : error}`);
    }
    if (value) importCache.set(name, value);
    return value;
}
const Admin = () => lib("hmp-admin");
const Menu = () => lib("nsx-menu");
const Ui = () => lib("hmp-ui");

// ---------------------------------------------------------------- petits outils
const text = (value) => String(value ?? "").trim();
const errorText = (error) => (error && error.message ? error.message : String(error));
const two = (value) => String(value).padStart(2, "0");
const date = (value) => (value ? new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "Jamais");
const short = (value, max = 48) => {
    const s = text(value);
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

function notify(player, description, tone = "success", title) {
    try {
        Ui().notify(player, { ...(title ? { title } : {}), description, tone, duration: tone === "error" ? 7000 : 4500 });
    } catch (_) {
        try {
            player.sendChat?.(`[admin] ${description}`);
        } catch (_) {
        }
    }
}

function failed(player, error) {
    notify(player, errorText(error), "error", "Action refusée");
}

// Fenêtre de saisie hmp-ui ; null si annulée
async function prompt(player, title, fields, submitLabel = "Valider") {
    try {
        return (await Ui().input(player, { title, fields, submitLabel })) || null;
    } catch (error) {
        failed(player, error);
        return null;
    }
}

const REASON_FIELD = (required, fallback) => ({
    name: "reason",
    label: required ? "Raison" : "Raison (facultative)",
    type: "textarea",
    required,
    ...(fallback ? { default: fallback } : {}),
    placeholder: "Note pour le journal d'audit…",
});

async function askReason(player, title, fallback) {
    const result = await prompt(player, title, [REASON_FIELD(true, fallback)], "Continuer");
    const reason = result ? text(result.reason) : "";
    return reason || null;
}

// Remplace les éléments d'un sous-menu s'il existe encore (menu fermé ou liste rechargée entre-temps : ignoré)
function put(menu, id, items) {
    if (!menu || !menu.isOpen()) return;
    if (id !== null && !menu.getItem(id)) return;
    const owner = ownerOf(menu);
    menu.setItems(id, owner ? guard(owner, items) : items);
}

// Une action longue (téléportation, voyage…) ne bloque pas le menu : elle part en arrière-plan.
// La même action sur la même cible ne peut pas être relancée avant la fin de la première.
const busy = new Set();
function launch(player, key, work, success) {
    const id = `${player.id}:${key}`;
    if (busy.has(id)) {
        notify(player, "Cette action est déjà en cours.", "warning");
        return;
    }
    busy.add(id);
    Promise.resolve()
        .then(work)
        .then((result) => {
            const message = typeof success === "function" ? success(result) : success;
            if (message) notify(player, message, "success");
        }, (error) => failed(player, error))
        .finally(() => busy.delete(id));
}

// ---------------------------------------------------------------- noms affichés
const TRUST = { verified: "vérifiée", asserted: "déclarée" };
const trustLabel = (trust) => TRUST[trust] || String(trust || "inconnue");

// Pseudo Discord déclaré par le client du joueur (ArcaneMP ne donne pas le pseudo Steam, seulement son numéro).
// Non vérifié par le serveur : à afficher, jamais à utiliser pour des droits.
function discordNameOf(playerId) {
    try {
        const player = PlayerManager.getById(playerId);
        const name = player ? text(player.discordName) : "";
        return name ? name.replace(/[\u0000-\u001f\u007f|]+/g, " ").trim().slice(0, 32) : "";
    } catch (_) {
        return "";
    }
}

// Complète le résumé d'hmp-admin : nom RP, pseudo Discord, et l'étiquette affichée dans les listes
function identify(summary) {
    const rpName = summary.character && text(summary.character.name) ? text(summary.character.name) : "";
    const discord = discordNameOf(summary.playerId);
    return {
        ...summary,
        rpName,
        discord,
        // Nom utilisé dans les messages et les titres
        name: rpName || summary.nickname,
        // « Nom RP | Discord » ; sans Discord, le nom RP seul ; sans personnage, le Discord ou le pseudo ArcaneMP
        tag: rpName ? (discord ? `${rpName} | ${discord}` : rpName) : discord || summary.nickname,
    };
}

// Le joueur #id est-il toujours la même personne qu'au chargement de sa fiche ?
async function still(actor, target) {
    if (!onDuty(actor)) throw dutyError();
    const now = await Admin().players.get(actor, target.playerId);
    if (now.account.id !== target.account.id || (now.character?.id ?? null) !== (target.character?.id ?? null)) {
        const error = new Error(`La session #${target.playerId} n'est plus ${target.name || target.nickname}. Rouvrez la liste des joueurs.`);
        error.code = "HMP_ADMIN_TARGET_CHANGED";
        throw error;
    }
    return target.playerId;
}

// ---------------------------------------------------------------- listes fixes
const SEASONS = [
    { label: "Printemps", value: "spring" },
    { label: "Été", value: "summer" },
    { label: "Automne", value: "autumn" },
    { label: "Hiver", value: "winter" },
];
const WEATHER_PROFILES = [
    "Clear", "Default_PHY", "Announce", "Astronomy", "Intro_01", "MKT_Nov11", "LightClouds_01", "LightRain_01", "Rainy",
    "Misty_01", "MistyOvercast_01", "Overcast_01", "Overcast_Heavy_01", "Overcast_Windy_01", "Stormy_01", "StormyLarge_01",
    "FIG_07_Storm", "TestStormShort", "TestWind", "HighAltitudeOnly", "ForbiddenForest_01", "Sanctuary_Bog",
    "Sanctuary_Coastal", "Sanctuary_Forest", "Sanctuary_Grasslands", "Summer_Overcast_Heavy_01", "Overcast_Heavy_Winter_01",
    "Winter_Misty_01", "Winter_Overcast_01", "Winter_Overcast_Windy_01", "Snow_01", "Snow_Const", "SnowLight_01", "SnowShort",
];
const CLOCK_SPEEDS = [0, 0.25, 0.5, 1, 2, 5, 10, 30, 60];
const DESTINATIONS = [
    { id: "overland", label: "Overland (monde ouvert)", destination: { map: "/Game/Levels/Overland/Overland" } },
    { id: "gringotts", label: "Gringotts (introduction)", destination: { place: "intro.gringotts" } },
    { id: "vault", label: "Coffre de Gringotts (introduction)", destination: { place: "intro.vault" } },
    { id: "cliffside", label: "Falaise (introduction)", destination: { place: "intro.cliffside" } },
];
const AUDIT_STATUS = { completed: ["Terminée", "success"], failed: ["Échouée", "danger"], pending: ["En attente", "warning"] };

function weatherValues(current, baseline) {
    const extras = [current, baseline].map(text).filter((value, index, all) => value && !WEATHER_PROFILES.includes(value) && all.indexOf(value) === index);
    return [...extras, ...WEATHER_PROFILES].map((profile) => ({
        label: profile === current ? `${profile} (actuelle)` : profile === baseline ? `${profile} (de base)` : profile,
        value: profile,
    }));
}

function prettyId(id) {
    return id.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

function inventoryMatches(query) {
    const inventory = lib("hmp-inventory", false);
    if (!inventory || !inventory.items || typeof inventory.items.list !== "function") throw new Error("hmp-inventory n'est pas disponible.");
    const q = text(query).toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    return inventory.items.list().flatMap((item) => {
        const label = item.label || item.nativeId || item.name;
        const names = [label, item.name, item.nativeId, ...(item.aliases || [])].filter(Boolean).map((value) => String(value).toLowerCase());
        const haystack = [...names, item.category, item.holder].filter(Boolean).join(" ").toLowerCase();
        if (terms.some((term) => !haystack.includes(term))) return [];
        const rank = !q ? 2 : names.includes(q) ? 0 : names.some((value) => value.startsWith(q)) ? 1 : 2;
        return [{ label, value: item.name, detail: [item.native ? "Natif" : "Personnalisé", item.category, item.nativeId || item.name].filter(Boolean).join(" · "), rank }];
    }).sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
}

function spellMatches(query, granted, operation) {
    const spells = lib("hmp-spells", false);
    if (!spells || !spells.catalog) throw new Error("hmp-spells n'est pas disponible.");
    const q = text(query).toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    const current = new Set(granted);
    const definitions = operation === "revoke"
        ? [...current].flatMap((lockId) => {
            const definition = spells.catalog.get(lockId);
            return definition ? [definition] : [{ name: lockId, lockId }];
        })
        : spells.catalog.list(q);
    const seen = new Set();
    return definitions.flatMap((definition) => {
        if (seen.has(definition.lockId)) return [];
        if (operation === "grant" && current.has(definition.lockId)) return [];
        const haystack = `${definition.name} ${definition.lockId}`.toLowerCase();
        if (terms.some((term) => !haystack.includes(term))) return [];
        seen.add(definition.lockId);
        return [{ label: definition.name, value: definition.lockId }];
    }).sort((a, b) => a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------- menu principal
const handles = new Map(); // playerId -> handle nsx-menu
const opening = new Set();

// Joueur propriétaire d'un menu (le handle reçu dans un ctx est une copie : on compare les tokens)
function ownerOf(menu) {
    for (const [playerId, handle] of handles) {
        if (handle.token === menu.token) return playerOf(playerId);
    }
    return null;
}
function playerOf(playerId) {
    try {
        return PlayerManager.getById(playerId) || (PlayerManager.getAll() || []).find((p) => p.id === playerId) || null;
    } catch (_) {
        return null;
    }
}

// ---------------------------------------------------------------- service staff
const duty = new Map(); // playerId -> { since, name }
const idOf = (player) => (typeof player === "number" ? player : player && player.id);
const onDuty = (player) => !config.dutyRequired || duty.has(idOf(player));

function dutyError() {
    const error = new Error("Prenez votre service staff pour utiliser les outils d'administration.");
    error.code = "NSX_ADMIN_OFF_DUTY";
    return error;
}

function elapsed(ms) {
    const minutes = Math.floor(ms / 60000);
    if (minutes < 1) return "moins d'une minute";
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${two(minutes % 60)}`;
}

async function staffName(player) {
    try {
        return identify(await Admin().players.get(player, player.id)).name;
    } catch (_) {
        return player.nickname || `Joueur #${player.id}`;
    }
}

// Tout le staff connecté (capacité admin.view), y compris celui qui change de service
async function notifyStaff(message) {
    if (!config.dutyNotify) return;
    for (const player of PlayerManager.getAll() || []) {
        try {
            if (await Admin().permissions.has(player, "admin.view")) notify(player, message, "inform", "Service staff");
        } catch (_) {
        }
    }
}

async function startDuty(player) {
    if (duty.has(player.id)) return;
    duty.set(player.id, { since: Date.now(), name: player.nickname || `Joueur #${player.id}` });
    const name = await staffName(player);
    const entry = duty.get(player.id);
    if (!entry) return;
    entry.name = name;
    console.log(`[${RESOURCE}] ${name} (#${player.id}) prend son service staff`);
    await notifyStaff(`${name} a pris son service staff.`);
}

// reason : "manual" (case décochée) ou "disconnect"
async function stopDuty(player, reason = "manual") {
    const entry = duty.get(idOf(player));
    if (!entry) return;
    duty.delete(idOf(player));
    const length = elapsed(Date.now() - entry.since);
    console.log(`[${RESOURCE}] ${entry.name} (#${idOf(player)}) arrête son service staff après ${length}${reason === "disconnect" ? " (déconnexion)" : ""}`);
    if (reason !== "disconnect") {
        // Fin de service : le noclip s'arrête avec lui
        try {
            if (Admin().noclip.isActive(player.id)) await Admin().actions.noclip(player, "Fin du service staff");
        } catch (error) {
            console.warn(`[${RESOURCE}] Noclip non coupé à la fin du service de #${player.id} : ${errorText(error)}`);
        }
    }
    await notifyStaff(`${entry.name} a arrêté son service staff (${length}${reason === "disconnect" ? ", déconnexion" : ""}).`);
}

// Hors service, chaque handler du menu refuse d'agir : c'est ici, sur le serveur, que l'accès est contrôlé.
// La case du service elle-même n'est jamais bloquée.
const GATED = ["onSelect", "onChange", "onOpen"];
function guard(player, items) {
    if (!Array.isArray(items)) return items;
    return items.map((item) => {
        if (!item || typeof item !== "object" || item.id === "duty") return item;
        const out = { ...item };
        for (const key of GATED) {
            const handler = item[key];
            if (typeof handler !== "function") continue;
            out[key] = (...args) => {
                if (onDuty(player)) return handler(...args);
                notify(player, dutyError().message, "warning", "Hors service");
                const ctx = args[args.length - 1];
                try {
                    ctx.close("api");
                } catch (_) {
                }
                return undefined;
            };
        }
        if (Array.isArray(item.items)) out.items = guard(player, item.items);
        return out;
    });
}

function dutyItems(player, caps) {
    if (!config.dutyRequired) return [];
    const entry = duty.get(player.id);
    const items = [
        { type: "separator", label: "Service" },
        {
            type: "checkbox", id: "duty", label: "En service staff", icon: "shield", checked: Boolean(entry),
            right: entry ? `depuis ${new Date(entry.since).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : undefined,
            description: entry
                ? "Décochez pour quitter votre service : les outils se verrouillent, votre noclip s'arrête et le staff est prévenu."
                : "Cochez pour prendre votre service et accéder aux outils d'administration. Tout le staff connecté est prévenu.",
            onChange: async (checked, ctx) => {
                try {
                    if (checked) await startDuty(player);
                    else await stopDuty(player, "manual");
                } catch (error) {
                    failed(player, error);
                }
                if (ctx.menu.isOpen()) ctx.menu.setItems(null, guard(player, rootItems(player, caps)));
            },
        },
    ];
    if (!entry) items.push({ type: "text", label: "Hors service : outils verrouillés", icon: "lock" });
    return items;
}

async function openAdmin(player) {
    const admin = Admin();
    const menuLib = Menu();
    if (!admin || !menuLib || !Ui()) {
        player.sendChat?.("[admin] Menu indisponible : hmp-admin, hmp-ui ou nsx-menu ne répond pas.");
        return;
    }
    const current = handles.get(player.id);
    if (current && current.isOpen()) {
        current.close("api");
        return;
    }
    if (opening.has(player.id)) return;
    opening.add(player.id);
    try {
        if (!(await admin.permissions.has(player, "admin.view"))) {
            const bootstrap = admin.status().bootstrapEnabled;
            notify(player, bootstrap
                ? "Votre identité n'a pas de rôle d'administration (l'accès de test d'hmp-admin passe par son ancien menu, désactivé)."
                : "Votre identité n'a pas de rôle d'administration.", "error", "Accès refusé");
            return;
        }
        const caps = new Set(await admin.permissions.capabilities(player));
        const handle = menuLib.open(player, {
            // Clé de la mémoire de position : le menu rouvre sur la dernière ligne choisie
            id: "nsx-admin",
            // Le staff doit pouvoir agir même inconscient (se réanimer, se soigner…)
            keepOnDeath: true,
            title: "Administration",
            subtitle: player.nickname || `Joueur #${player.id}`,
            icon: "shield",
            items: guard(player, rootItems(player, caps)),
            onClose: () => {
                if (handles.get(player.id) === handle) handles.delete(player.id);
            },
        });
        handles.set(player.id, handle);
    } catch (error) {
        failed(player, error);
    } finally {
        opening.delete(player.id);
    }
}

// ---------------------------------------------------------------- journal Discord des sanctions
// Passe par hmp-webhooks (destination `discordDestination`). Échec silencieux : un salon de logs ne bloque rien.
const SANCTION_COLORS = { warn: 0xe6c46a, kick: 0xe0924f, ban: 0xe06d5c, unban: 0x6fbf73 };
const SANCTION_TITLES = { warn: "Avertissement", kick: "Expulsion", ban: "Bannissement", unban: "Bannissement révoqué" };
function who(t) {
    const parts = [t.rpName || "Sans personnage", t.nickname];
    if (t.discord) parts.push(`Discord ${t.discord}`);
    return `${parts.join(" · ")} (compte #${t.account.id})`;
}
async function logSanction(kind, actor, details) {
    if (!config.discordDestination) return;
    const webhooks = lib("hmp-webhooks", false);
    if (!webhooks || typeof webhooks.send !== "function") return;
    try {
        const fields = [{ name: "Staff", value: short(await staffName(actor), 120), inline: true }];
        if (details.target) fields.unshift({ name: "Joueur", value: short(who(details.target), 200), inline: false });
        if (details.duration) fields.push({ name: "Durée", value: details.duration, inline: true });
        if (details.ban) fields.push({ name: "Bannissement", value: `#${details.ban}`, inline: true });
        if (details.account) fields.push({ name: "Compte", value: `#${details.account}`, inline: true });
        fields.push({ name: "Raison", value: short(details.reason || "—", 900), inline: false });
        webhooks.send(config.discordDestination, {
            title: SANCTION_TITLES[kind] || kind,
            color: SANCTION_COLORS[kind] || 0xc9a25a,
            fields,
            timestamp: new Date().toISOString(),
        });
    } catch (error) {
        console.warn(`[${RESOURCE}] Journal Discord : ${errorText(error)}`);
    }
}

// ---------------------------------------------------------------- signalements (/report)
// Gardés en mémoire : un redémarrage de la ressource les efface.
const reports = new Map(); // id -> { id, playerId, accountId, name, message, at, claimedBy, online }
let reportSeq = 0;
const lastReportAt = new Map(); // playerId -> horodatage

function ago(at) {
    const minutes = Math.floor((Date.now() - at) / 60000);
    if (minutes < 1) return "à l'instant";
    if (minutes < 60) return `il y a ${minutes} min`;
    return `il y a ${Math.floor(minutes / 60)} h ${two(minutes % 60)}`;
}

function notifyOnDuty(message, tone, title) {
    let count = 0;
    for (const playerId of duty.keys()) {
        const player = playerOf(playerId);
        if (!player) continue;
        notify(player, message, tone, title);
        count += 1;
    }
    return count;
}

async function submitReport(player, rawMessage) {
    let message = text(rawMessage).replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 300);
    if (!message) {
        const result = await prompt(player, "Signaler un problème au staff", [
            { name: "message", label: "Que se passe-t-il ?", type: "textarea", required: true, placeholder: "Décrivez le problème : qui, où, quoi…" },
        ], "Envoyer");
        message = result ? text(result.message).replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 300) : "";
        if (!message) return;
    }
    const now = Date.now();
    const wait = config.reports.cooldownSeconds * 1000 - (now - (lastReportAt.get(player.id) || 0));
    if (wait > 0) {
        notify(player, `Patientez encore ${Math.ceil(wait / 1000)} s avant un nouveau signalement.`, "warning", "Signalement");
        return;
    }
    const open = [...reports.values()].filter((report) => report.playerId === player.id).length;
    if (open >= config.reports.maxOpenPerPlayer) {
        notify(player, "Vous avez déjà des signalements en attente : le staff va les traiter.", "warning", "Signalement");
        return;
    }
    lastReportAt.set(player.id, now);
    let name = player.nickname || `Joueur #${player.id}`;
    let accountId = null;
    try {
        const session = lib("hmp-core").sessions.get(player);
        if (session) {
            accountId = session.account ? session.account.id : null;
            if (session.character && session.character.name) name = session.character.name;
        }
    } catch (_) {
    }
    const report = { id: (reportSeq += 1), playerId: player.id, accountId, name, message, at: now, claimedBy: null, online: true };
    reports.set(report.id, report);
    console.log(`[${RESOURCE}] Signalement #${report.id} de ${name} (#${player.id}) : ${message}`);
    const staff = notifyOnDuty(`${name} : ${short(message, 140)}`, "warning", `Signalement #${report.id}`);
    notify(player, staff
        ? `Signalement #${report.id} envoyé : ${staff} membre${staff > 1 ? "s" : ""} du staff en service ${staff > 1 ? "sont prévenus" : "est prévenu"}.`
        : `Signalement #${report.id} enregistré. Aucun membre du staff n'est en service pour le moment.`, "success", "Signalement");
}

function loadReports(menu, actor, caps) {
    const list = [...reports.values()].sort((a, b) => a.id - b.id);
    put(menu, "reports", list.length ? list.map((report) => {
        const id = `rep${report.id}`;
        const mine = report.claimedBy && report.claimedBy.id === actor.id;
        return {
            type: "submenu", id, label: `#${report.id} · ${report.name}`, icon: "flag", title: `Signalement #${report.id}`, subtitle: report.name,
            right: ago(report.at),
            badge: report.claimedBy ? { text: mine ? "Vous" : short(report.claimedBy.name, 14), tone: "info" } : { text: "Nouveau", tone: "warning" },
            description: report.message,
            items: [
                { type: "text", label: "Joueur", right: `${report.name}${report.online ? "" : " (parti)"}`, icon: "user" },
                { type: "text", label: "Reçu", right: ago(report.at), icon: "clock" },
                { type: "text", label: "Suivi", right: report.claimedBy ? report.claimedBy.name : "Personne", icon: "people" },
                { type: "text", label: short(report.message, 90), icon: "scroll", description: report.message },
                { type: "separator" },
                {
                    id: `${id}:claim`, label: mine ? "Vous suivez ce signalement" : report.claimedBy ? "Reprendre le signalement" : "Prendre en charge", icon: "check", disabled: mine,
                    description: "Le joueur est prévenu qu'un membre du staff s'occupe de son signalement.",
                    onSelect: async (ctx) => {
                        const current = reports.get(report.id);
                        if (!current) return notify(actor, "Ce signalement a déjà été clos.", "warning");
                        const name = await staffName(actor);
                        current.claimedBy = { id: actor.id, name };
                        const reporter = playerOf(current.playerId);
                        if (reporter && current.online) notify(reporter, `${name} prend en charge votre signalement #${current.id}.`, "inform", "Signalement");
                        notifyOnDuty(`${name} prend en charge le signalement #${current.id}.`, "inform", "Signalements");
                        loadReports(ctx.menu, actor, caps);
                    },
                },
                {
                    id: `${id}:goto`, label: "Aller au joueur", icon: "goto", disabled: !report.online || !caps.has("admin.teleport"),
                    description: report.online ? "Vous téléporte près du joueur (même zone de jeu nécessaire)." : "Le joueur s'est déconnecté.",
                    onSelect: () => launch(actor, `${id}:goto`, async () => {
                        if (!onDuty(actor)) throw dutyError();
                        await gotoWithReturn(actor, report.playerId, `d'avant le signalement #${report.id}`, `Signalement #${report.id}`);
                    }, `Vous êtes près de ${report.name}.`),
                },
                {
                    type: "submenu", id: `${id}:sheet`, label: "Ouvrir la fiche du joueur", icon: "user", title: report.name, subtitle: `Signalement #${report.id}`, reload: true,
                    disabled: !report.online,
                    description: report.online ? "La fiche complète, comme depuis Joueurs connectés : déplacement, modération, corrections." : "Le joueur s'est déconnecté.",
                    onOpen: (ctx) => loadPlayer(ctx.menu, actor, caps, report.playerId, `${id}:sheet`),
                },
                {
                    id: `${id}:close`, label: "Clore le signalement", icon: "close", tone: "warning", confirm: "Appuie encore pour clore",
                    description: "Retire le signalement de la liste et prévient le joueur.",
                    onSelect: async (ctx) => {
                        const current = reports.get(report.id);
                        if (current) {
                            reports.delete(report.id);
                            const name = await staffName(actor);
                            const reporter = playerOf(current.playerId);
                            if (reporter && current.online) notify(reporter, `Votre signalement #${current.id} a été traité par ${name}.`, "success", "Signalement");
                            console.log(`[${RESOURCE}] Signalement #${current.id} clos par ${name}`);
                        }
                        ctx.back();
                        loadReports(ctx.menu, actor, caps);
                    },
                },
            ],
        };
    }) : [{ type: "text", label: "Aucun signalement en attente" }]);
}

// ---------------------------------------------------------------- staff en service
function loadOnDuty(menu) {
    const list = [...duty].sort((a, b) => a[1].since - b[1].since);
    put(menu, "onduty", list.length ? list.map(([playerId, entry]) => ({
        type: "text", label: entry.name, icon: "shield",
        right: `depuis ${new Date(entry.since).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${elapsed(Date.now() - entry.since)}`,
        description: `Session #${playerId}`,
    })) : [{ type: "text", label: "Personne n'est en service" }]);
}

// ---------------------------------------------------------------- annonce serveur
function announceMenu(player) {
    return {
        type: "submenu", id: "announce", label: "Annonce serveur", icon: "sound", title: "Annonce serveur",
        description: "Une notification envoyée à tous les joueurs connectés.",
        items: [
            { type: "input", id: "announce:text", label: "Message", icon: "edit", placeholder: "Écrire l'annonce…", maxLength: 240, description: "Entrée pour écrire, Entrée pour valider." },
            { type: "list", id: "announce:tone", label: "Style", icon: "star", values: [{ label: "Information", value: "inform" }, { label: "Important", value: "warning" }] },
            { type: "separator" },
            {
                id: "announce:send", label: "Envoyer à tous les joueurs", icon: "check", tone: "success", confirm: "Appuie encore pour envoyer",
                onSelect: async (ctx) => {
                    const values = ctx.menu.values();
                    const message = text(values["announce:text"]);
                    if (!message) return notify(player, "Écrivez d'abord le message de l'annonce.", "warning");
                    if (!(await Admin().permissions.has(player, "admin.announce"))) return notify(player, "Vous n'avez pas le droit d'envoyer une annonce.", "error", "Action refusée");
                    const tone = values["announce:tone"] === "warning" ? "warning" : "inform";
                    let count = 0;
                    for (const target of PlayerManager.getAll() || []) {
                        try {
                            Ui().notify(target, { title: "Annonce", description: message, tone, duration: config.announceDurationMs });
                            count += 1;
                        } catch (_) {
                        }
                    }
                    console.log(`[${RESOURCE}] Annonce de ${await staffName(player)} (#${player.id}) : ${message}`);
                    ctx.menu.setItem("announce:text", { value: "" });
                    notify(player, `Annonce envoyée à ${count} joueur${count > 1 ? "s" : ""}.`);
                },
            },
        ],
    };
}

// ---------------------------------------------------------------- positions
const POSITIONS_PATH = path.resolve(config.positionsFile);
let positions = null;
function loadPositions() {
    if (positions) return positions;
    positions = [];
    try {
        if (fs.existsSync(POSITIONS_PATH)) {
            const raw = JSON.parse(fs.readFileSync(POSITIONS_PATH, "utf8"));
            if (Array.isArray(raw)) positions = raw.filter((p) => p && text(p.name) && [p.x, p.y, p.z].every((v) => Number.isFinite(Number(v))));
        } else {
            // Premier lancement : l'infirmerie de nsx-death, si elle est définie
            try {
                const point = lib("nsx-death", false)?.infirmary?.get?.();
                if (point) positions.push({ name: "Infirmerie", areaId: "Overland", x: point.x, y: point.y, z: point.z, yaw: point.yaw || 0 });
            } catch (_) {
            }
            savePositions();
        }
    } catch (error) {
        console.warn(`[${RESOURCE}] ${POSITIONS_PATH} illisible : ${errorText(error)}`);
    }
    return positions;
}
function savePositions() {
    try {
        fs.mkdirSync(path.dirname(POSITIONS_PATH), { recursive: true });
        fs.writeFileSync(POSITIONS_PATH, `${JSON.stringify(positions, null, 2)}\n`);
    } catch (error) {
        console.warn(`[${RESOURCE}] Écriture de ${POSITIONS_PATH} impossible : ${errorText(error)}`);
    }
}
function here(player) {
    try {
        const location = player.location?.();
        if (location && [location.x, location.y, location.z].every((v) => Number.isFinite(Number(v)))) return location;
    } catch (_) {
    }
    return null;
}
const coords = (p) => `${Math.round(p.x)} ${Math.round(p.y)} ${Math.round(p.z)}`;

// Téléportation du staff lui-même : même zone de jeu, droit admin.teleport, en service
async function teleportSelf(player, point, label) {
    if (!onDuty(player)) throw dutyError();
    if (!(await Admin().permissions.has(player, "admin.teleport"))) throw new Error("Vous n'avez pas le droit de vous téléporter.");
    const location = here(player);
    if (!location) throw new Error("Votre position n'est pas encore connue, réessayez dans un instant.");
    if (point.areaId && location.areaId && String(point.areaId).toLowerCase() !== String(location.areaId).toLowerCase()) {
        throw new Error(`Ce point est dans la zone ${point.areaId} ; vous êtes dans ${location.areaId}.`);
    }
    const before = snapshotOf(player);
    const request = Number(player.teleport(Number(point.x), Number(point.y), Number(point.z), { snapToGround: true, groundSnapDistance: 2000 }));
    if (!Number.isSafeInteger(request) || request < 1) throw new Error("La téléportation a été refusée par le serveur.");
    keepReturn(player, before, `d'avant « ${label} »`);
    console.log(`[${RESOURCE}] ${await staffName(player)} (#${player.id}) se téléporte : ${label} (${coords(point)})`);
    return request;
}

function parseCoords(value) {
    const numbers = text(value).replace(/[;,]/g, " ").split(/\s+/).filter(Boolean).map(Number);
    return numbers.length === 3 && numbers.every(Number.isFinite) ? { x: numbers[0], y: numbers[1], z: numbers[2] } : null;
}

function loadPositionsMenu(menu, player) {
    const list = loadPositions();
    const location = here(player);
    const items = [
        { type: "text", label: "Ma position", right: location ? `${coords(location)}` : "Inconnue", icon: "pin", description: location ? `Zone ${location.areaId || "inconnue"}${location.regionId ? ` · ${location.regionId}` : ""}` : undefined },
        { type: "separator", label: list.length ? "Points enregistrés" : "Aucun point enregistré" },
        ...list.map((point, index) => {
            const elsewhere = point.areaId && location && location.areaId && String(point.areaId).toLowerCase() !== String(location.areaId).toLowerCase();
            return {
                id: `pos:p${index}`, label: point.name, icon: "map", right: point.areaId || "", disabled: Boolean(elsewhere),
                description: elsewhere ? `Ce point est dans la zone ${point.areaId} : rejoignez-la d'abord.` : `${coords(point)}`,
                onSelect: () => launch(player, "pos:tp", () => teleportSelf(player, point, point.name), `Téléporté : ${point.name}.`),
            };
        }),
        { type: "separator", label: "Coordonnées" },
        {
            type: "input", id: "pos:coords", label: "Aller à", icon: "goto", placeholder: "x y z", maxLength: 64,
            description: "Trois nombres séparés par des espaces, dans votre zone actuelle. Entrée pour écrire, Entrée pour partir.",
            onChange: (value, ctx) => {
                const point = parseCoords(value);
                if (!point) return notify(player, "Écrivez trois nombres : x y z.", "warning");
                launch(player, "pos:tp", () => teleportSelf(player, point, "coordonnées"), `Téléporté en ${coords(point)}.`);
                ctx.menu.setItem("pos:coords", { value: "" });
            },
        },
        { type: "separator", label: "Gérer" },
        { type: "input", id: "pos:name", label: "Nom du point", icon: "edit", placeholder: "Pré-au-Lard, entrée…", maxLength: 40 },
        {
            id: "pos:save", label: "Enregistrer ma position ici", icon: "plus", tone: "success",
            onSelect: (ctx) => {
                const name = text(ctx.menu.getItem("pos:name")?.value);
                const spot = here(player);
                if (!name) return notify(player, "Donnez d'abord un nom au point.", "warning");
                if (!spot) return notify(player, "Votre position n'est pas encore connue.", "warning");
                if (list.some((point) => point.name.toLowerCase() === name.toLowerCase())) return notify(player, `Un point s'appelle déjà « ${name} ».`, "warning");
                if (list.length >= 100) return notify(player, "100 points au plus : supprimez-en un d'abord.", "warning");
                list.push({ name, areaId: spot.areaId || "", x: Number(spot.x), y: Number(spot.y), z: Number(spot.z), yaw: Number(spot.yaw) || 0 });
                savePositions();
                notify(player, `Point « ${name} » enregistré.`);
                loadPositionsMenu(ctx.menu, player);
            },
        },
    ];
    if (list.length) {
        items.push(
            { type: "list", id: "pos:remove-which", label: "Point à supprimer", icon: "trash", values: list.map((point, index) => ({ label: point.name, value: index })) },
            {
                id: "pos:remove", label: "Supprimer ce point", icon: "trash", tone: "danger", confirm: "Appuie encore pour supprimer",
                onSelect: (ctx) => {
                    const index = ctx.menu.values()["pos:remove-which"];
                    const point = list[index];
                    if (!point) return;
                    list.splice(index, 1);
                    savePositions();
                    notify(player, `Point « ${point.name} » supprimé.`, "inform");
                    loadPositionsMenu(ctx.menu, player);
                },
            },
        );
    }
    put(menu, "positions", items);
}

// ---------------------------------------------------------------- notes staff (dossier)
// { "<compte>": [{ id, text, author, authorAccountId, character, at }] } ; gardées après un redémarrage
const NOTES_PATH = path.resolve(config.notesFile);
let notes = null;
function notesStore() {
    if (notes) return notes;
    notes = {};
    try {
        if (fs.existsSync(NOTES_PATH)) {
            const raw = JSON.parse(fs.readFileSync(NOTES_PATH, "utf8"));
            if (raw && typeof raw === "object" && !Array.isArray(raw)) notes = raw;
        }
    } catch (error) {
        console.warn(`[${RESOURCE}] ${NOTES_PATH} illisible : ${errorText(error)}`);
    }
    return notes;
}
function notesOf(accountId) {
    const list = notesStore()[String(accountId)];
    return Array.isArray(list) ? list : [];
}
function saveNotes() {
    try {
        fs.mkdirSync(path.dirname(NOTES_PATH), { recursive: true });
        const tmp = `${NOTES_PATH}.tmp`;
        fs.writeFileSync(tmp, `${JSON.stringify(notes, null, 2)}\n`);
        fs.renameSync(tmp, NOTES_PATH);
    } catch (error) {
        console.warn(`[${RESOURCE}] Écriture de ${NOTES_PATH} impossible : ${errorText(error)}`);
    }
}
const day = (value) => (value ? new Date(value).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "?");
const cleanLine = (value) => text(value).replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

// Nom d'un compte staff : vous, un joueur connecté, ou le numéro de compte
function accountLabel(accountId, myAccount) {
    if (accountId === null || accountId === undefined) return "système";
    if (Number(accountId) === Number(myAccount)) return "vous";
    const core = lib("hmp-core", false);
    for (const player of PlayerManager.getAll() || []) {
        try {
            const session = core && core.sessions.get(player);
            if (session && session.account && Number(session.account.id) === Number(accountId)) return session.character?.name || player.nickname;
        } catch (_) {
        }
    }
    return `compte #${accountId}`;
}

async function loadDossier(menu, actor, caps, t, id) {
    const admin = Admin();
    let myAccount = null;
    try {
        myAccount = (await admin.players.get(actor, actor.id)).account.id;
    } catch (_) {
    }
    const accountId = t.account.id;

    // Sanctions : avertissements (admin.view), bannissements (admin.ban), expulsions via l'audit (admin.audit)
    const sanctions = [];
    const missing = [];
    try {
        for (const w of await admin.moderation.warnings(actor, t.playerId)) {
            sanctions.push({ kind: "Avertissement", icon: "warning", tone: "warning", at: w.createdAt, by: w.actorAccountId, reason: w.reason });
        }
    } catch (_) {
        missing.push("avertissements");
    }
    if (caps.has("admin.ban")) {
        try {
            for (const b of await admin.moderation.bans(actor, 200)) {
                if (Number(b.accountId) !== Number(accountId)) continue;
                const active = !b.revokedAt && (!b.expiresAt || new Date(b.expiresAt).getTime() > Date.now());
                const state = b.revokedAt ? "révoqué" : active ? (b.expiresAt ? `actif → ${day(b.expiresAt)}` : "définitif") : "terminé";
                sanctions.push({ kind: `Bannissement #${b.id}`, icon: "lock", tone: active ? "danger" : "muted", at: b.createdAt, by: b.actorAccountId, reason: b.reason, state, active });
            }
        } catch (_) {
            missing.push("bannissements");
        }
    } else missing.push("bannissements");
    if (caps.has("admin.audit")) {
        try {
            for (const entry of await admin.audit.history(actor, 200, accountId)) {
                if (entry.action !== "player.kick" || entry.status !== "completed") continue;
                sanctions.push({ kind: "Expulsion", icon: "kick", tone: "warning", at: entry.createdAt, by: entry.actorAccountId, reason: entry.reason });
            }
        } catch (_) {
            missing.push("expulsions");
        }
    } else missing.push("expulsions");
    sanctions.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    const count = (re) => sanctions.filter((x) => re.test(x.kind)).length;
    const activeBan = sanctions.some((x) => x.active);
    const list = notesOf(accountId);
    const ordered = [...list].sort((a, b) => b.at - a.at);
    const items = [
        {
            type: "text", label: "Résumé", icon: "info",
            right: `${count(/^Avert/)} avert. · ${count(/^Expul/)} expul. · ${count(/^Bann/)} ban${activeBan ? " (actif)" : ""}`,
            description: missing.length ? `Non visibles avec vos droits : ${missing.join(", ")}.` : `Compte #${accountId}${t.rpName ? ` · ${t.rpName}` : ""}`,
        },
        { type: "separator", label: list.length ? `Notes du staff (${list.length})` : "Notes du staff" },
    ];
    for (const note of ordered) {
        items.push({
            type: "text", label: short(note.text, 60), icon: "edit", right: `${short(note.author, 18)} · ${day(note.at)}`,
            description: `${note.text} — ${note.author}, le ${date(note.at)}${note.character ? ` (personnage : ${note.character})` : ""}`,
        });
    }
    if (!list.length) items.push({ type: "text", label: "Aucune note" });
    items.push({
        type: "input", id: `${id}:new`, label: "Nouvelle note", icon: "plus", placeholder: "Déjà prévenu pour du freekill…", maxLength: 300,
        description: "Visible par tout le staff, gardée après un redémarrage. Entrée pour écrire, Entrée pour enregistrer.",
        onChange: async (value, ctx) => {
            const line = cleanLine(value);
            if (!line) return;
            if (!onDuty(actor)) return failed(actor, dutyError());
            const store = notesStore();
            const key = String(accountId);
            const current = Array.isArray(store[key]) ? store[key] : (store[key] = []);
            if (current.length >= 100) return notify(actor, "100 notes au plus par joueur : supprimez-en d'abord.", "warning");
            const author = await staffName(actor);
            const at = Date.now();
            const noteId = current.reduce((max, note) => Math.max(max, Number(note.id) || 0), 0) + 1;
            current.push({ id: noteId, text: line, author, authorAccountId: myAccount, character: t.rpName || null, at });
            saveNotes();
            console.log(`[${RESOURCE}] Note sur le compte #${accountId} par ${author} : ${line}`);
            notify(actor, "Note enregistrée.");
            await loadDossier(ctx.menu, actor, caps, t, id);
        },
    });
    if (list.length) {
        items.push(
            { type: "list", id: `${id}:pick`, label: "Note à supprimer", icon: "trash", values: ordered.map((note) => ({ label: `${day(note.at)} · ${short(note.text, 28)}`, value: note.id })) },
            {
                id: `${id}:delete`, label: "Supprimer cette note", icon: "trash", tone: "danger", confirm: "Appuie encore pour supprimer",
                onSelect: async (ctx) => {
                    if (!onDuty(actor)) return failed(actor, dutyError());
                    const noteId = ctx.menu.values()[`${id}:pick`];
                    const current = notesOf(accountId);
                    const index = current.findIndex((note) => note.id === noteId);
                    if (index < 0) return;
                    const [removed] = current.splice(index, 1);
                    if (!current.length) delete notesStore()[String(accountId)];
                    saveNotes();
                    console.log(`[${RESOURCE}] Note supprimée sur le compte #${accountId} par ${await staffName(actor)} : ${removed.text}`);
                    notify(actor, "Note supprimée.", "inform");
                    await loadDossier(ctx.menu, actor, caps, t, id);
                },
            },
        );
    }
    items.push({ type: "separator", label: sanctions.length ? `Sanctions (${sanctions.length})` : "Sanctions" });
    if (!sanctions.length) items.push({ type: "text", label: "Aucune sanction" });
    for (const x of sanctions.slice(0, config.historySize)) {
        const by = accountLabel(x.by, myAccount);
        items.push({
            type: "text", label: `${x.kind} · ${day(x.at)}`, icon: x.icon, tone: x.tone, right: x.state || `par ${short(by, 18)}`,
            description: `${x.reason || "Sans raison"} — par ${by}, le ${date(x.at)}`,
        });
    }
    put(menu, id, items);
}

// ---------------------------------------------------------------- message privé
function privateMessageMenu(actor, t, k) {
    const id = k("pm");
    return {
        type: "submenu", id, label: "Message privé", icon: "sound", title: "Message privé", subtitle: t.name,
        description: "Une notification pour ce joueur seulement, sans passer par le chat.",
        items: [
            { type: "input", id: `${id}:text`, label: "Message", icon: "edit", placeholder: "Rejoins-moi au portail, on doit parler.", maxLength: 240 },
            { type: "list", id: `${id}:sign`, label: "Signature", icon: "user", values: [{ label: "Mon nom", value: "name" }, { label: "« Le staff »", value: "staff" }] },
            { type: "separator" },
            {
                id: `${id}:send`, label: "Envoyer", icon: "check", tone: "success",
                onSelect: (ctx) => {
                    const values = ctx.menu.values();
                    const message = cleanLine(values[`${id}:text`]);
                    if (!message) return notify(actor, "Écrivez d'abord le message.", "warning");
                    launch(actor, id, async () => {
                        const playerId = await still(actor, t);
                        const target = playerOf(playerId);
                        if (!target) throw new Error(`${t.name} n'est plus connecté.`);
                        const name = await staffName(actor);
                        Ui().notify(target, {
                            title: values[`${id}:sign`] === "staff" ? "Message du staff" : `Message de ${name} (staff)`,
                            description: message, tone: "inform", duration: config.privateMessageMs,
                        });
                        console.log(`[${RESOURCE}] Message privé de ${name} (#${actor.id}) à ${t.name} (#${playerId}) : ${message}`);
                        ctx.menu.setItem(`${id}:text`, { value: "" });
                    }, `Message envoyé à ${t.name}.`);
                },
            },
        ],
    };
}

// ---------------------------------------------------------------- fiche ouverte directement (nsx-context)
async function openSheet(actorId, targetId) {
    const actor = playerOf(Number(actorId));
    const playerId = Number(targetId);
    if (!actor || !Number.isSafeInteger(playerId)) return false;
    const admin = Admin();
    const menuLib = Menu();
    if (!admin || !menuLib || !Ui()) return false;
    if (!(await admin.permissions.has(actor, "admin.view"))) {
        notify(actor, "Votre identité n'a pas de rôle d'administration.", "error", "Accès refusé");
        return false;
    }
    if (!onDuty(actor)) {
        notify(actor, "Prenez votre service staff (/admin) pour ouvrir une fiche.", "warning", "Hors service");
        return false;
    }
    if (opening.has(actor.id)) return false;
    opening.add(actor.id);
    try {
        const t = identify(await admin.players.get(actor, playerId));
        const caps = new Set(await admin.permissions.capabilities(actor));
        const current = handles.get(actor.id);
        if (current && current.isOpen()) current.close("api");
        const handle = menuLib.open(actor, {
            id: "nsx-admin:sheet",
            keepOnDeath: true,
            title: t.name,
            subtitle: t.discord || t.nickname,
            icon: "user",
            items: [{ type: "text", label: "Chargement…" }],
            onClose: () => {
                if (handles.get(actor.id) === handle) handles.delete(actor.id);
            },
        });
        handles.set(actor.id, handle);
        await loadPlayer(handle, actor, caps, playerId, "sheet", null);
        return true;
    } catch (error) {
        failed(actor, error);
        return false;
    } finally {
        opening.delete(actor.id);
    }
}

// ---------------------------------------------------------------- événements : PNJ (hmp-npcs) et créatures (Beast)
// Les PNJ passent par hmp-npcs, qui les rattache à nsx-admin et les supprime si la ressource s'arrête.
// Les créatures passent par la fonction serveur Beast.create ; nsx-admin les supprime lui-même à l'arrêt.
const NativeBeast = typeof Beast !== "undefined" && Beast !== null && typeof Beast.create === "function" ? Beast : null;
const Npcs = () => lib("hmp-npcs", false);

const NPC_LABELS = {
    Goblin_Grunt: "Gobelin (corps à corps)", Goblin_Assassin: "Gobelin assassin", Goblin_Sniper: "Gobelin arbalétrier",
    Goblin_Mage: "Gobelin mage", Goblin_Chieftain: "Chef gobelin (lourd)", Poacher_Grunt: "Braconnier", Poacher_Captain: "Capitaine braconnier",
    Poacher_Mage: "Braconnier mage", Poacher_Sniper: "Braconnier tireur", Poacher_Soldier: "Braconnier soldat", Poacher_Tank: "Braconnier colosse",
    Extortionist_Grunt: "Racketteur de Rookwood", Extortionist_Mage: "Racketteur mage", Extortionist_Soldier: "Racketteur soldat",
    Thief_Grunt: "Voleur de Rookwood", Thief_Soldier: "Voleur soldat", Wolf: "Loup", Troll_Forest: "Troll des forêts (lourd)",
    Spider_Venomous: "Araignée venimeuse", Dugbog_Marsh: "Dugbog des marais", Inferius: "Inferius (mort-vivant)", Mannequin: "Mannequin animé",
    TombProtector_Grunt: "Gardien de tombeau", Dragon_GreenWelsh: "Dragon vert gallois (boss)", Death: "La Mort (boss final)",
    DeathMinion: "Serviteur de la Mort", DeathlyDreamer: "Rêveur mortel", ChompingCabbage: "Chou mordeur (plante)",
    VenomousTentacula: "Tentacula vénéneuse (plante)", LeapingToadstool: "Champignon sauteur (plante)", Ranrak: "Ranrok (boss gobelin)",
    Boss_Rookwood: "Victor Rookwood (boss)", Boss_Harlow: "Théophilus Harlow (boss)", Boss_Cassandra: "Cassandra Mason (boss)",
    Boss_Solomon: "Salomon Sallow (boss)", IslaMacFusty: "Isla MacFusty (PNJ passif)", DeathlyNightmare: "Cauchemar mortel (non testé)",
    Mandrake: "Mandragore (décor inerte)", Flitterbloom: "Floriflotte (décor inerte)",
};
const BEAST_NAMES = {
    Hippogriff: "Hippogriffe", Graphorn: "Graphorn", Thestral: "Sombral", Niffler: "Niffleur", Kneazle: "Fléreur", Puffskein: "Boursouf",
    Mooncalf: "Veaudelune", Fwooper: "Focifère", Jobberknoll: "Jobberknoll", Moke: "Moke", Diricawl: "Dirico", GiantPurpleToad: "Crapaud violet géant",
    Phoenix: "Phénix", Owl: "Hibou", Unicorn: "Licorne", Highland: "Vache des Highlands", HighlandCow: "Vache des Highlands", Cow: "Vache",
    Deer: "Cerf", Stag: "Cerf", Doe: "Biche", Horse: "Cheval", Sheep: "Mouton", Pig: "Cochon", Chicken: "Poule", Goat: "Chèvre", Rabbit: "Lapin",
    Dog: "Chien", Cat: "Chat", Toad: "Crapaud", Rat: "Rat", Crow: "Corbeau", Raven: "Corbeau", Bat: "Chauve-souris", Fox: "Renard", Boar: "Sanglier",
    Bird: "Oiseau", Squirrel: "Écureuil", Hare: "Lièvre", Goose: "Oie", Duck: "Canard", Frog: "Grenouille", Fish: "Poisson",
};
const npcLabel = (id, fallback) => NPC_LABELS[id] || fallback || id;
function beastName(species) {
    const match = /^(.*?)(Female|Offspring)?$/.exec(String(species));
    const base = match ? match[1] : String(species);
    const name = BEAST_NAMES[base] || base.replace(/([a-z])([A-Z])/g, "$1 $2");
    return match && match[2] === "Female" ? `${name} (femelle)` : match && match[2] === "Offspring" ? `${name} (petit)` : name;
}

const spawnedNpcs = new Map(); // id -> { label, by, at }
const spawnedBeasts = new Map(); // id -> { handle, species, label, by, at }

function beastCatalog() {
    try {
        const list = NativeBeast && typeof NativeBeast.catalog === "function" ? NativeBeast.catalog() : [];
        return Array.isArray(list) ? list.filter((entry) => entry && typeof entry.id === "string") : [];
    } catch (_) {
        return [];
    }
}

// Un point devant le staff : `distance` cm devant lui, puis un cercle pour plusieurs apparitions
function spawnPoints(location, count, distance = 400) {
    const yaw = (Number(location.yaw) || 0) * Math.PI / 180;
    const cx = Number(location.x) + Math.cos(yaw) * distance;
    const cy = Number(location.y) + Math.sin(yaw) * distance;
    const ring = count > 1 ? 120 + count * 25 : 0;
    return Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2;
        return { x: cx + Math.cos(angle) * ring, y: cy + Math.sin(angle) * ring, z: Number(location.z), yaw: ((Number(location.yaw) || 0) + 180) % 360 };
    });
}

function activeCount() {
    let npcs = 0;
    try {
        npcs = (Npcs()?.list(RESOURCE) || []).length;
    } catch (_) {
    }
    return npcs + [...spawnedBeasts.values()].filter((entry) => beastAlive(entry)).length;
}

function beastAlive(entry) {
    try {
        return entry.handle && entry.handle.species !== undefined && entry.handle.gender !== undefined;
    } catch (_) {
        return false;
    }
}

function destroyBeast(id) {
    const entry = spawnedBeasts.get(id);
    spawnedBeasts.delete(id);
    if (!entry) return false;
    try {
        if (typeof entry.handle.destroy === "function") entry.handle.destroy();
        else if (NativeBeast && typeof NativeBeast.destroy === "function") NativeBeast.destroy(id);
        return true;
    } catch (_) {
        return false;
    }
}

async function eventGuard(actor) {
    if (!onDuty(actor)) throw dutyError();
    if (!(await Admin().permissions.has(actor, "admin.events"))) throw new Error("Vous n'avez pas le droit d'animer un événement (admin.events).");
    const location = here(actor);
    if (!location) throw new Error("Votre position n'est pas encore connue, réessayez dans un instant.");
    return location;
}

function eventMenu(player) {
    const pick = { npc: null, beast: null };
    const sizes = [{ label: "Normale", value: 1 }, { label: "Petite", value: 0.6 }, { label: "Grande", value: 1.5 }, { label: "Géante", value: 2.5 }];
    const counts = [1, 2, 3, 4, 5, 6, 8, 10].filter((n) => n <= config.events.maxPerSpawn).map((n) => ({ label: String(n), value: n }));
    const hasNpcs = Boolean(Npcs());
    const hasBeasts = Boolean(NativeBeast);
    const active = activeCount();
    return {
        type: "submenu", id: "ev", label: "Événement", icon: "star", title: "Événement", right: active ? `${active} en jeu` : undefined,
        description: "Faire apparaître des PNJ ou des créatures pour un événement, puis les diriger ou les retirer.",
        items: [
            {
                type: "submenu", id: "ev:npc", label: "Faire apparaître un PNJ", icon: "people", title: "Apparition de PNJ", disabled: !hasNpcs,
                description: hasNpcs ? "Ennemis et personnages du jeu (hmp-npcs), devant vous." : "hmp-npcs n'est pas démarré.",
                items: [
                    {
                        type: "submenu", id: "ev:npc:pick", label: "Choisir le PNJ", icon: "search", right: "Aucun", title: "PNJ", search: true, reload: true,
                        onOpen: (ctx) => {
                            let list = [];
                            try {
                                list = Npcs().catalog.list();
                            } catch (_) {
                            }
                            put(ctx.menu, "ev:npc:pick", list.length ? list.map((entry, index) => ({
                                id: `ev:npc:c${index}`, label: npcLabel(entry.id, entry.label), icon: "dot", right: pick.npc === entry.id ? "choisi" : undefined,
                                description: `${entry.label} · ${entry.id}`,
                                onSelect: (inner) => {
                                    pick.npc = entry.id;
                                    inner.menu.setItem("ev:npc:pick", { right: short(npcLabel(entry.id, entry.label), 24) });
                                    inner.back();
                                },
                            })) : [{ type: "text", label: "Catalogue vide" }]);
                        },
                    },
                    { type: "list", id: "ev:npc:side", label: "Attitude", icon: "warning", values: [{ label: "Hostile", value: "hostile" }, { label: "Amical", value: "friendly" }] },
                    { type: "list", id: "ev:npc:count", label: "Nombre", icon: "plus", values: counts },
                    { type: "list", id: "ev:npc:size", label: "Taille", icon: "star", values: sizes },
                    { type: "input", id: "ev:npc:hp", label: "Vie", icon: "heart", kind: "number", min: 1, max: 1000000, step: 1, placeholder: "Celle du jeu", description: "Laisser vide : la vie normale de ce PNJ." },
                    { type: "list", id: "ev:npc:idle", label: "Au repos", icon: "map", values: [{ label: "Comme dans le jeu", value: "native" }, { label: "Reste sur place", value: "stand" }, { label: "Erre autour", value: "wander" }] },
                    { type: "separator" },
                    {
                        id: "ev:npc:spawn", label: "Faire apparaître devant moi", icon: "check", tone: "success",
                        onSelect: (ctx) => launch(player, "ev:npc", async () => {
                            if (!pick.npc) throw new Error("Choisissez d'abord le PNJ.");
                            const location = await eventGuard(player);
                            const values = ctx.menu.values();
                            const count = Math.max(1, Math.min(config.events.maxPerSpawn, Number(values["ev:npc:count"]) || 1));
                            if (activeCount() + count > config.events.maxActive) throw new Error(`${config.events.maxActive} apparitions au plus en même temps : retirez-en d'abord.`);
                            const hp = Number(values["ev:npc:hp"]);
                            const idle = values["ev:npc:idle"];
                            const label = npcLabel(pick.npc);
                            const by = await staffName(player);
                            let made = 0;
                            for (const point of spawnPoints(location, count)) {
                                const npc = Npcs().spawn({
                                    resource: RESOURCE, enemyId: pick.npc, position: { x: point.x, y: point.y, z: point.z }, yaw: Math.round(point.yaw),
                                    disposition: values["ev:npc:side"] === "friendly" ? "friendly" : "hostile", ownerId: player.id,
                                    scale: Number(values["ev:npc:size"]) || 1, ...(Number.isFinite(hp) && hp >= 1 ? { maxHealth: hp, health: hp } : {}),
                                });
                                spawnedNpcs.set(npc.id, { label, by, at: Date.now() });
                                if (idle === "stand" || idle === "wander") {
                                    try {
                                        Npcs().movement.setIdle(npc.id, RESOURCE, idle, { x: point.x, y: point.y, z: point.z });
                                    } catch (_) {
                                    }
                                }
                                made += 1;
                            }
                            console.log(`[${RESOURCE}] ${by} (#${player.id}) fait apparaître ${made} × ${pick.npc}`);
                            return made;
                        }, (made) => `${made} × ${npcLabel(pick.npc)} ${made > 1 ? "sont apparus" : "est apparu"}.`),
                    },
                ],
            },
            {
                type: "submenu", id: "ev:beast", label: "Faire apparaître une créature", icon: "heart", title: "Apparition de créature", disabled: !hasBeasts,
                description: hasBeasts ? "Créatures magiques et animaux du jeu, devant vous." : "Ce serveur ne sait pas créer de créatures (Beast.create).",
                items: [
                    {
                        type: "submenu", id: "ev:beast:pick", label: "Choisir la créature", icon: "search", right: "Aucune", title: "Créatures", search: true, reload: true,
                        onOpen: (ctx) => {
                            const list = beastCatalog().sort((a, b) => beastName(a.id).localeCompare(beastName(b.id), "fr"));
                            put(ctx.menu, "ev:beast:pick", list.length ? list.slice(0, 300).map((entry, index) => {
                                const traits = [entry.canFly ? "vole" : null, entry.mountable ? "montable" : null, entry.nurturable ? "soignable" : null, entry.adult === false ? "petit" : null].filter(Boolean);
                                return {
                                    id: `ev:beast:c${index}`, label: beastName(entry.id), icon: "dot", right: pick.beast === entry.id ? "choisie" : undefined,
                                    description: `${entry.id}${traits.length ? ` · ${traits.join(", ")}` : ""}`,
                                    onSelect: (inner) => {
                                        pick.beast = entry.id;
                                        inner.menu.setItem("ev:beast:pick", { right: short(beastName(entry.id), 24) });
                                        inner.back();
                                    },
                                };
                            }) : [{ type: "text", label: "Catalogue vide" }]);
                        },
                    },
                    { type: "list", id: "ev:beast:mood", label: "Comportement", icon: "warning", values: [{ label: "Apprivoisée", value: "tame" }, { label: "Sauvage (fuit les joueurs)", value: "wild" }] },
                    { type: "checkbox", id: "ev:beast:catch", label: "Capturable", icon: "bag", checked: false, description: "Coché : les joueurs peuvent l'attraper avec le Sac à créatures (espèces soignables seulement)." },
                    { type: "checkbox", id: "ev:beast:ride", label: "Les joueurs peuvent la monter", icon: "broom", checked: false, description: "Hippogriffe, Sombral ou Graphorn adulte : avec le menu Alt, un joueur peut monter dessus." },
                    { type: "list", id: "ev:beast:count", label: "Nombre", icon: "plus", values: counts },
                    { type: "list", id: "ev:beast:size", label: "Taille", icon: "star", values: sizes },
                    { type: "input", id: "ev:beast:name", label: "Nom", icon: "edit", placeholder: "Celui de l'espèce", maxLength: 32 },
                    { type: "separator" },
                    {
                        id: "ev:beast:spawn", label: "Faire apparaître devant moi", icon: "check", tone: "success",
                        onSelect: (ctx) => launch(player, "ev:beast", async () => {
                            if (!pick.beast) throw new Error("Choisissez d'abord la créature.");
                            const location = await eventGuard(player);
                            const values = ctx.menu.values();
                            const count = Math.max(1, Math.min(config.events.maxPerSpawn, Number(values["ev:beast:count"]) || 1));
                            if (activeCount() + count > config.events.maxActive) throw new Error(`${config.events.maxActive} apparitions au plus en même temps : retirez-en d'abord.`);
                            const name = cleanLine(values["ev:beast:name"]).slice(0, 32);
                            const info = beastCatalog().find((entry) => entry.id === pick.beast);
                            const mountable = Boolean(info && info.mountable && info.adult !== false);
                            const by = await staffName(player);
                            let made = 0;
                            for (const point of spawnPoints(location, count, 500)) {
                                const handle = NativeBeast.create(pick.beast, {
                                    x: point.x, y: point.y, z: point.z, yaw: point.yaw, scale: Number(values["ev:beast:size"]) || 1,
                                    ...(name ? { name } : {}), preferredOwnerId: player.id,
                                });
                                if (!handle) continue;
                                try {
                                    if (values["ev:beast:mood"] === "wild") handle.wild = true;
                                    if (values["ev:beast:catch"] === true) handle.capturable = true;
                                } catch (_) {
                                }
                                spawnedBeasts.set(handle.id, { handle, species: pick.beast, label: name || beastName(pick.beast), by, at: Date.now(), mountable, open: mountable && values["ev:beast:ride"] === true });
                                made += 1;
                            }
                            if (!made) throw new Error("Le serveur n'a pas pu créer la créature.");
                            console.log(`[${RESOURCE}] ${by} (#${player.id}) fait apparaître ${made} × ${pick.beast}`);
                            return made;
                        }, (made) => `${made} × ${beastName(pick.beast)} ${made > 1 ? "sont apparues" : "est apparue"}.`),
                    },
                ],
            },
            {
                type: "submenu", id: "ev:live", label: "Apparitions en cours", icon: "eye", title: "Apparitions en cours", reload: true,
                description: "PNJ et créatures apparus par le menu : les suivre, les arrêter ou les retirer.",
                onOpen: (ctx) => loadSpawned(ctx.menu, player),
            },
            {
                id: "ev:clear", label: "Tout retirer", icon: "trash", tone: "danger", confirm: "Appuie encore pour tout retirer",
                description: "Retire tous les PNJ et créatures apparus par le menu.",
                onSelect: () => launch(player, "ev:clear", async () => {
                    if (!onDuty(player)) throw dutyError();
                    if (!(await Admin().permissions.has(player, "admin.events"))) throw new Error("Vous n'avez pas le droit d'animer un événement (admin.events).");
                    let removed = 0;
                    try {
                        removed += Number(Npcs()?.clear(RESOURCE)) || 0;
                    } catch (_) {
                    }
                    spawnedNpcs.clear();
                    for (const id of [...spawnedBeasts.keys()]) if (destroyBeast(id)) removed += 1;
                    console.log(`[${RESOURCE}] ${await staffName(player)} (#${player.id}) retire ${removed} apparitions`);
                    return removed;
                }, (removed) => (removed ? `${removed} apparition${removed > 1 ? "s" : ""} retirée${removed > 1 ? "s" : ""}.` : "Rien à retirer.")),
            },
        ],
    };
}

// Ce que le menu sait d'une apparition : un PNJ ou une créature fait apparaître par nsx-admin, sinon null.
// `position` (facultative) : point visé, pour retrouver une créature si l'identifiant visé n'est pas le sien.
function spawnedInfo(entityId, position) {
    const id = Number(entityId);
    let entry = Number.isFinite(id) ? spawnedBeasts.get(id) : null;
    let beastId = id;
    if ((!entry || !beastAlive(entry)) && position && Number.isFinite(Number(position.x))) {
        let best = null;
        for (const [key, candidate] of spawnedBeasts) {
            if (!beastAlive(candidate)) continue;
            let p = null;
            try {
                p = candidate.handle.position;
            } catch (_) {
            }
            if (!p) continue;
            const d = Math.hypot(Number(p.x) - Number(position.x), Number(p.y) - Number(position.y), Number(p.z) - Number(position.z));
            if (d <= 400 && (!best || d < best.d)) best = { d, key, candidate };
        }
        if (best) {
            entry = best.candidate;
            beastId = best.key;
        }
    }
    if (entry && beastAlive(entry)) {
        const life = typeof entry.handle.life === "string" ? entry.handle.life : "alive";
        let rider = null;
        try {
            rider = entry.handle.rider ? { id: entry.handle.rider.id, name: playerName(entry.handle.rider) } : null;
        } catch (_) {
        }
        return {
            kind: "beast", id: beastId, label: entry.label, species: beastName(entry.species), life, by: entry.by, at: entry.at,
            mountable: Boolean(entry.mountable), open: Boolean(entry.open), rider,
        };
    }
    let npc = null;
    try {
        npc = Number.isFinite(id) ? Npcs()?.get(id) ?? null : null;
    } catch (_) {
    }
    if (npc && npc.resource === RESOURCE) {
        const meta = spawnedNpcs.get(npc.id) || {};
        return {
            kind: "npc", id: npc.id, label: meta.label || npcLabel(npc.enemyId), alive: npc.alive !== false, health: Math.round(npc.health),
            maxHealth: Math.round(npc.maxHealth), disposition: npc.disposition, by: meta.by || null, at: meta.at || null,
        };
    }
    return null;
}

// Une action sur une apparition : follow, stop, here (créatures), revive (créatures), remove. Rend le message de réussite.
const MOUNT_REFUSED = "Montée impossible : le cavalier doit être à moins de 30 m, debout, sans monture ni métamorphose, dans le même monde, et la créature libre et vivante.";

// Un joueur monte une créature ouverte aux joueurs (menu Alt de nsx-context), sans droit staff
function rideOpen(player, entityId) {
    const info = spawnedInfo(entityId);
    const entry = info && info.kind === "beast" ? spawnedBeasts.get(info.id) : null;
    if (!entry || !entry.open || !entry.mountable) throw new Error("Cette créature ne se monte pas.");
    if (info.rider) throw new Error(`${info.rider.name} la monte déjà.`);
    if (entry.handle.mount(player) === false) throw new Error(MOUNT_REFUSED);
    console.log(`[${RESOURCE}] ${playerName(player)} (#${player.id}) monte ${info.label} #${info.id}`);
    return `Vous montez ${info.label}.`;
}

async function spawnAct(player, entityId, action, arg) {
    if (!onDuty(player)) throw dutyError();
    if (!(await Admin().permissions.has(player, "admin.events"))) throw new Error("Vous n'avez pas le droit d'animer un événement (admin.events).");
    const info = spawnedInfo(entityId);
    if (!info) throw new Error("Cette apparition n'existe plus.");
    const refused = () => {
        throw new Error("Action refusée par le jeu (apparition disparue ?).");
    };
    if (info.kind === "npc") {
        const npcs = Npcs();
        if (action === "follow") {
            if (npcs.movement.follow(info.id, RESOURCE, { id: player.id }, { gait: "jog" }) === false) refused();
            return `${info.label} vous suit.`;
        }
        if (action === "stop") {
            if (npcs.movement.stop(info.id, RESOURCE) === false) refused();
            return `${info.label} s'arrête.`;
        }
        if (action === "remove") {
            spawnedNpcs.delete(info.id);
            if (npcs.destroy(info.id, RESOURCE) === false) refused();
            console.log(`[${RESOURCE}] ${await staffName(player)} (#${player.id}) retire le PNJ #${info.id}`);
            return `${info.label} retiré.`;
        }
        throw new Error("Action indisponible pour un PNJ.");
    }
    const entry = spawnedBeasts.get(info.id);
    const beast = entry.handle;
    if (action === "follow") {
        if (beast.follow(player, { gait: "jog" }) === false) refused();
        return `${info.label} vous suit.`;
    }
    if (action === "stop") {
        if (beast.stop("stand") === false) refused();
        return `${info.label} s'arrête.`;
    }
    if (action === "here") {
        const location = here(player);
        if (!location) throw new Error("Votre position n'est pas encore connue.");
        const [point] = spawnPoints(location, 1, 300);
        beast.position = { x: point.x, y: point.y, z: point.z };
        return `${info.label} est devant vous.`;
    }
    if (action === "mount" || action === "mountPlayer") {
        if (!entry.mountable) throw new Error("On ne peut pas monter cette créature (Hippogriffe, Sombral ou Graphorn adulte seulement).");
        const rider = action === "mount" ? player : playerOf(Number(arg));
        if (!rider) throw new Error("Ce joueur n'est plus connecté.");
        if (beast.mount(rider) === false) throw new Error(MOUNT_REFUSED);
        console.log(`[${RESOURCE}] ${await staffName(player)} (#${player.id}) fait monter ${playerName(rider)} (#${rider.id}) sur ${info.label} #${info.id}`);
        return action === "mount" ? `Vous montez ${info.label}.` : `${playerName(rider)} monte ${info.label}.`;
    }
    if (action === "dismount") {
        if (beast.dismount() === false) throw new Error("Personne ne monte cette créature.");
        return `Le cavalier descend de ${info.label}.`;
    }
    if (action === "open" || action === "close") {
        if (!entry.mountable) throw new Error("On ne peut pas monter cette créature.");
        entry.open = action === "open";
        return entry.open ? `Les joueurs peuvent monter ${info.label} (menu Alt).` : `${info.label} est réservée au staff.`;
    }
    if (action === "revive") {
        if (beast.revive() === false) refused();
        return `${info.label} se relève.`;
    }
    if (action === "remove") {
        if (!destroyBeast(info.id)) refused();
        console.log(`[${RESOURCE}] ${await staffName(player)} (#${player.id}) retire la créature #${info.id}`);
        return `${info.label} retirée.`;
    }
    throw new Error("Action inconnue.");
}

function mountItems(player, id, beastId, entry, act) {
    let rider = null;
    try {
        rider = entry.handle.rider || null;
    } catch (_) {
    }
    return [
        { type: "separator", label: "Monture" },
        rider
            ? { id: `${id}:dismount`, label: "Faire descendre le cavalier", icon: "close", right: short(playerName(rider), 20), onSelect: act(`${id}:d`, beastId, "dismount") }
            : { id: `${id}:mount`, label: "Monter dessus", icon: "broom", description: "Vous devez être à moins de 30 m.", onSelect: act(`${id}:m`, beastId, "mount") },
        {
            type: "submenu", id: `${id}:rider`, label: "Faire monter un joueur", icon: "people", title: "Faire monter", subtitle: entry.label, reload: true, disabled: Boolean(rider),
            description: "Les joueurs à moins de 30 m de la créature.",
            onOpen: (ctx) => {
                let at = null;
                try {
                    at = entry.handle.position;
                } catch (_) {
                }
                const near = (PlayerManager.getAll() || []).map((p) => {
                    const l = here(p);
                    const d = at && l ? Math.hypot(Number(l.x) - Number(at.x), Number(l.y) - Number(at.y), Number(l.z) - Number(at.z)) : Infinity;
                    return { p, d };
                }).filter((x) => x.d <= 3000).sort((a, b) => a.d - b.d);
                put(ctx.menu, `${id}:rider`, near.length ? near.map(({ p, d }) => ({
                    id: `${id}:rider:${p.id}`, label: playerName(p), icon: "user", right: `${Math.round(d / 100)} m`,
                    onSelect: act(`${id}:mp`, beastId, "mountPlayer", p.id),
                })) : [{ type: "text", label: "Personne à moins de 30 m" }]);
            },
        },
        {
            type: "checkbox", id: `${id}:open`, label: "Les joueurs peuvent la monter", icon: "broom", checked: Boolean(entry.open),
            description: "Cochée : un joueur peut monter dessus avec le menu Alt.",
            onChange: (checked, ctx) => act(`${id}:o`, beastId, checked ? "open" : "close")(ctx),
        },
    ];
}

function loadSpawned(menu, player) {
    const items = [];
    let npcs = [];
    try {
        npcs = Npcs()?.list(RESOURCE) || [];
    } catch (_) {
    }
    for (const id of [...spawnedNpcs.keys()]) if (!npcs.some((npc) => npc.id === id)) spawnedNpcs.delete(id);
    const act = (key, entityId, action, arg) => (ctx) => launch(player, key, async () => {
        const message = await spawnAct(player, entityId, action, arg);
        loadSpawned(ctx.menu, player);
        return message;
    }, (message) => message);

    if (npcs.length) items.push({ type: "separator", label: `PNJ (${npcs.length})` });
    for (const npc of npcs) {
        const meta = spawnedNpcs.get(npc.id) || {};
        const id = `ev:n${npc.id}`;
        const label = meta.label || npcLabel(npc.enemyId);
        items.push({
            type: "submenu", id, label: `${label} #${npc.id}`, icon: npc.disposition === "friendly" ? "people" : "warning", title: label, subtitle: `PNJ #${npc.id}`,
            right: npc.alive ? `${Math.round(npc.health)}/${Math.round(npc.maxHealth)} PV` : "mort", tone: npc.alive ? undefined : "muted",
            description: `${npc.disposition === "friendly" ? "Amical" : "Hostile"}${meta.by ? ` · par ${meta.by}, ${ago(meta.at)}` : ""}`,
            items: [
                { id: `${id}:follow`, label: "Me suivre", icon: "people", disabled: !npc.alive, onSelect: act(`${id}:f`, npc.id, "follow") },
                { id: `${id}:stop`, label: "S'arrêter ici", icon: "close", disabled: !npc.alive, onSelect: act(`${id}:s`, npc.id, "stop") },
                { id: `${id}:remove`, label: "Retirer", icon: "trash", tone: "danger", onSelect: act(`${id}:r`, npc.id, "remove") },
            ],
        });
    }

    const beasts = [...spawnedBeasts].filter(([id, entry]) => beastAlive(entry) || !spawnedBeasts.delete(id));
    if (beasts.length) items.push({ type: "separator", label: `Créatures (${beasts.length})` });
    for (const [beastId, entry] of beasts) {
        const id = `ev:b${beastId}`;
        const life = typeof entry.handle.life === "string" ? entry.handle.life : "alive";
        const state = { alive: undefined, wounded: "blessée", dead: "morte" }[life];
        items.push({
            type: "submenu", id, label: `${entry.label} #${beastId}`, icon: "heart", title: entry.label, subtitle: `Créature #${beastId}`, right: state,
            description: `${beastName(entry.species)} · par ${entry.by}, ${ago(entry.at)}`,
            items: [
                { id: `${id}:here`, label: "Ramener devant moi", icon: "bring", onSelect: act(`${id}:h`, beastId, "here") },
                { id: `${id}:follow`, label: "Me suivre", icon: "people", onSelect: act(`${id}:f`, beastId, "follow") },
                { id: `${id}:stop`, label: "S'arrêter ici", icon: "close", onSelect: act(`${id}:s`, beastId, "stop") },
                ...(life !== "alive" ? [{ id: `${id}:revive`, label: "Relever", icon: "revive", tone: "success", onSelect: act(`${id}:v`, beastId, "revive") }] : []),
                ...(entry.mountable ? mountItems(player, id, beastId, entry, act) : []),
                { id: `${id}:remove`, label: "Retirer", icon: "trash", tone: "danger", onSelect: act(`${id}:r`, beastId, "remove") },
            ],
        });
    }
    if (!items.length) items.push({ type: "text", label: "Aucune apparition en cours" });
    put(menu, "ev:live", items);
}

// Les créatures ne sont pas rattachées à la ressource par le serveur : on les retire nous-mêmes à l'arrêt
Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    for (const id of [...spawnedBeasts.keys()]) destroyBeast(id);
});

// ---------------------------------------------------------------- retours : revenir à ma position, renvoyer le joueur
// Avant « Aller à lui », une position enregistrée ou des coordonnées : la position du staff.
// Avant « L'amener ici » : la position du joueur amené. Un appui les y remet (même zone et même monde).
const returnPoints = new Map(); // staffId -> { x, y, z, yaw, areaId, world, at, label }
const broughtFrom = new Map(); // playerId -> { x, y, z, yaw, areaId, world, at, by }

function snapshotOf(player) {
    const location = player ? here(player) : null;
    if (!location) return null;
    return {
        x: Number(location.x), y: Number(location.y), z: Number(location.z), yaw: Number(location.yaw) || 0,
        areaId: String(location.areaId || ""), world: Number(player.virtualWorld) || 0, at: Date.now(),
    };
}

function playerName(player) {
    try {
        const session = lib("hmp-core", false)?.sessions.get(player);
        if (session && session.character && session.character.name) return session.character.name;
    } catch (_) {
    }
    return player ? player.nickname || `Joueur #${player.id}` : "?";
}

// Met à jour l'entrée « Revenir à ma position » du menu Administration ouvert, s'il y en a un
function refreshBack(player) {
    const handle = handles.get(player.id);
    try {
        if (handle && handle.isOpen() && handle.getItem("back")) handle.setItem("back", backItemPatch(player));
    } catch (_) {
    }
}
function backItemPatch(player) {
    const point = returnPoints.get(player.id);
    return point
        ? { disabled: false, right: ago(point.at), description: `Retour ${point.label} (${point.areaId || "zone inconnue"}).` }
        : { disabled: true, right: undefined, description: "Après « Aller à lui », une position ou des coordonnées : un appui vous ramène où vous étiez." };
}

function keepReturn(player, before, label) {
    if (!player || !before) return;
    returnPoints.set(player.id, { ...before, label: short(label, 60) });
    refreshBack(player);
}
function keepBrought(playerId, before, by) {
    if (!before) return;
    broughtFrom.set(Number(playerId), { ...before, by: short(by, 40) });
}

function placeBack(player, point) {
    const now = snapshotOf(player);
    if (!now) throw new Error("Position actuelle inconnue, réessayez dans un instant.");
    if (point.areaId && now.areaId && point.areaId.toLowerCase() !== now.areaId.toLowerCase()) throw new Error(`Le point de retour est dans la zone ${point.areaId}, pas dans ${now.areaId}.`);
    if (point.world !== now.world) throw new Error("Le point de retour est dans un autre monde virtuel.");
    const request = Number(player.teleport(point.x, point.y, point.z, { snapToGround: true, groundSnapDistance: 2000 }));
    if (!Number.isSafeInteger(request) || request < 1) throw new Error("La téléportation a été refusée par le serveur.");
}

async function teleportRight(player) {
    if (!onDuty(player)) throw dutyError();
    if (!(await Admin().permissions.has(player, "admin.teleport"))) throw new Error("Vous n'avez pas le droit de vous téléporter.");
}

async function goBack(player) {
    await teleportRight(player);
    const point = returnPoints.get(player.id);
    if (!point) throw new Error("Aucune position où revenir.");
    placeBack(player, point);
    returnPoints.delete(player.id);
    refreshBack(player);
    console.log(`[${RESOURCE}] ${await staffName(player)} (#${player.id}) revient à sa position (${point.label})`);
    return "Vous êtes revenu à votre position.";
}

async function sendBack(actor, playerId) {
    await teleportRight(actor);
    const point = broughtFrom.get(Number(playerId));
    const target = playerOf(Number(playerId));
    if (!point || !target) throw new Error("Ce joueur n'a pas de place où retourner.");
    placeBack(target, point);
    broughtFrom.delete(Number(playerId));
    const name = playerName(target);
    console.log(`[${RESOURCE}] ${await staffName(actor)} (#${actor.id}) renvoie ${name} (#${target.id}) à sa place`);
    return `${name} est retourné à sa place.`;
}

// « Aller à lui » et « L'amener ici » avec mémoire du retour
async function gotoWithReturn(actor, playerId, label, reason) {
    const before = snapshotOf(actor);
    const result = await Admin().actions.goto(actor, playerId, reason);
    keepReturn(actor, before, label);
    return result;
}
async function bringWithReturn(actor, playerId) {
    const target = playerOf(Number(playerId));
    const before = snapshotOf(target);
    const result = await Admin().actions.bring(actor, playerId);
    keepBrought(playerId, before, await staffName(actor));
    return result;
}

Events.on("playerDisconnect", (player) => {
    returnPoints.delete(player.id);
    broughtFrom.delete(player.id);
});

// ---------------------------------------------------------------- galions
function galleonsMenu(actor, t, k) {
    const id = k("gal");
    return {
        type: "submenu", id, label: "Galions", icon: "coin", title: "Galions", subtitle: t.name, disabled: !t.character,
        description: t.character ? "Donner ou retirer des galions sur son compte en banque, avec une raison (audité)." : "Le joueur n'a pas de personnage actif.",
        items: [
            { type: "list", id: `${id}:op`, label: "Opération", icon: "edit", values: [{ label: "Donner", value: "credit" }, { label: "Retirer", value: "debit" }] },
            { type: "input", id: `${id}:amount`, label: "Montant", icon: "coin", kind: "number", min: 1, max: config.galleons.max, step: 1, placeholder: `1 à ${config.galleons.max.toLocaleString("fr-FR")}` },
            { type: "input", id: `${id}:reason`, label: "Raison", icon: "scroll", placeholder: "Écrire…", maxLength: 200 },
            { type: "separator" },
            {
                id: `${id}:apply`, label: "Appliquer", icon: "check", tone: "warning", confirm: "Appuie encore pour appliquer",
                onSelect: (ctx) => {
                    const values = ctx.menu.values();
                    const operation = values[`${id}:op`] === "debit" ? "debit" : "credit";
                    const amount = Number(values[`${id}:amount`]);
                    const reason = text(values[`${id}:reason`]);
                    if (!Number.isSafeInteger(amount) || amount < 1) return notify(actor, "Indiquez un montant entier.", "warning");
                    if (!reason) return notify(actor, "Indiquez une raison.", "warning");
                    const shown = amount.toLocaleString("fr-FR");
                    launch(actor, id, async () => Admin().actions.banking(actor, await still(actor, t), operation, amount, config.galleons.currency, reason),
                        operation === "credit" ? `${shown} galions donnés à ${t.name}.` : `${shown} galions retirés à ${t.name}.`);
                },
            },
        ],
    };
}

function rootItems(player, caps) {
    const admin = Admin();
    const items = dutyItems(player, caps);
    if (!onDuty(player)) return items;
    if (caps.has("admin.noclip")) {
        let active = false;
        try {
            active = admin.noclip.isActive(player.id);
        } catch (_) {
        }
        items.push(
            { type: "separator", label: "Mes outils" },
            {
                type: "checkbox", id: "noclip", label: "Noclip invisible", icon: "noclip", checked: active,
                description: "Vol libre à travers le décor, invisible pour les autres joueurs. Espace monte, Maj descend, Ctrl accélère, Alt ralentit.",
                onChange: async (_checked, ctx) => {
                    try {
                        const enabled = await admin.actions.noclip(player, "Menu nsx-admin");
                        ctx.menu.setItem("noclip", { checked: enabled });
                        notify(player, enabled ? "Noclip activé : vous êtes invisible." : "Noclip désactivé. Protection de chute active jusqu'à l'atterrissage.", enabled ? "success" : "inform");
                    } catch (error) {
                        ctx.menu.setItem("noclip", { checked: admin.noclip.isActive(player.id) });
                        failed(player, error);
                    }
                },
            },
        );
    }
    if (caps.has("admin.teleport")) {
        if (!caps.has("admin.noclip")) items.push({ type: "separator", label: "Mes outils" });
        items.push({
            id: "back", label: "Revenir à ma position", icon: "goto", ...backItemPatch(player),
            onSelect: () => launch(player, "back", () => goBack(player), (message) => message),
        });
        items.push({
            type: "submenu", id: "positions", label: "Positions", icon: "pin", title: "Positions", reload: true,
            description: "Se téléporter vers un point enregistré (infirmerie, Pré-au-Lard…) ou vers des coordonnées.",
            onOpen: (ctx) => loadPositionsMenu(ctx.menu, player),
        });
    }
    const open = reports.size;
    items.push(
        { type: "separator", label: "Staff" },
        {
            type: "submenu", id: "reports", label: "Signalements", icon: "flag", title: "Signalements", reload: true,
            ...(open ? { badge: { text: String(open), tone: "warning" } } : {}),
            description: `Signalements envoyés par les joueurs avec /${config.reports.command || "report"}.`,
            onOpen: (ctx) => loadReports(ctx.menu, player, caps),
        },
        {
            type: "submenu", id: "onduty", label: "Staff en service", icon: "shield", title: "Staff en service", reload: true,
            right: String(duty.size),
            description: "Qui est en service, et depuis quand.",
            onOpen: (ctx) => loadOnDuty(ctx.menu),
        },
    );
    items.push(
        { type: "separator", label: "Joueurs" },
        {
            type: "submenu", id: "players", label: "Joueurs connectés", icon: "people", title: "Joueurs connectés", reload: true,
            description: "Fiche, déplacement, modération et corrections d'un joueur connecté.",
            onOpen: (ctx) => loadPlayers(ctx.menu, player, caps),
        },
    );
    const server = [];
    if (caps.has("admin.announce")) server.push(announceMenu(player));
    if (caps.has("admin.events")) server.push(eventMenu(player));
    if (caps.has("admin.environment")) {
        server.push({
            type: "submenu", id: "env", label: "Environnement", icon: "star", title: "Environnement", subtitle: "Tout le serveur", reload: true,
            description: "Météo, heure, saison, vitesse de l'horloge et ambiance sonore, pour tout le serveur.",
            onOpen: (ctx) => loadEnvironment(ctx.menu, player),
        });
    }
    if (caps.has("admin.ban")) {
        server.push({
            type: "submenu", id: "bans", label: "Bannissements", icon: "lock", title: "Bannissements", reload: true,
            description: "Derniers bannissements ; un bannissement actif peut être révoqué.",
            onOpen: (ctx) => loadBans(ctx.menu, player),
        });
    }
    if (caps.has("admin.reconcile")) {
        server.push({
            type: "submenu", id: "reconcile", label: "Transactions en attente", icon: "coin", title: "Transactions en attente", reload: true,
            description: "Transactions bancaires restées en attente après une erreur. Toute résolution est définitive et auditée.",
            onOpen: (ctx) => loadPending(ctx.menu, player),
        });
    }
    if (caps.has("admin.audit")) {
        server.push({
            type: "submenu", id: "audit", label: "Journal d'audit", icon: "scroll", title: "Journal d'audit", reload: true,
            description: "Dernières actions d'administration : réussies, échouées ou en attente.",
            onOpen: (ctx) => loadAudit(ctx.menu, player),
        });
    }
    if (server.length) items.push({ type: "separator", label: "Serveur" }, ...server);
    return items;
}

// ---------------------------------------------------------------- joueurs
async function loadPlayers(menu, actor, caps) {
    let players;
    try {
        players = await Admin().players.list(actor);
    } catch (error) {
        failed(actor, error);
        put(menu, "players", [{ type: "text", label: "Liste indisponible" }]);
        return;
    }
    players.sort((a, b) => (a.playerId === actor.id ? -1 : b.playerId === actor.id ? 1 : a.playerId - b.playerId));
    const items = players.map(identify).map((target) => {
        const self = target.playerId === actor.id;
        const badge = target.dead ? { text: "Inconscient", tone: "danger" } : target.frozen ? { text: "Figé", tone: "info" } : self ? { text: "Vous", tone: "gold" } : undefined;
        return {
            type: "submenu", id: `p${target.playerId}`, label: target.tag, icon: self ? "user" : "people", badge,
            title: target.name, subtitle: target.discord || target.nickname, reload: true,
            description: [
                `Pseudo ArcaneMP : ${target.nickname}`,
                target.discord ? `Discord : ${target.discord}` : "",
                `Session #${target.playerId} · ${target.ping} ms · identité ${trustLabel(target.principal.trust)}`,
            ].filter(Boolean).join(" · "),
            onOpen: (ctx) => loadPlayer(ctx.menu, actor, caps, target.playerId),
        };
    });
    put(menu, "players", items.length ? items : [{ type: "text", label: "Aucun joueur prêt" }]);
}

// `id` : identifiant du sous-menu de la fiche (`p<id>` depuis Joueurs connectés, autre chose depuis un signalement)
// `parent` : où poser la fiche (son sous-menu, ou null pour la racine d'un menu ouvert par openSheet)
async function loadPlayer(menu, actor, caps, playerId, id = `p${playerId}`, parent = id) {
    const admin = Admin();
    let t;
    try {
        t = identify(await admin.players.get(actor, playerId));
    } catch (error) {
        failed(actor, error);
        put(menu, parent, [{ type: "text", label: "Joueur introuvable (déconnecté ?)" }]);
        return;
    }
    const self = t.playerId === actor.id;
    const k = (name) => `${id}:${name}`;
    const refresh = () => loadPlayer(menu, actor, caps, playerId, id, parent);
    const items = [
        { type: "text", label: "Personnage", right: t.rpName || "Aucun", icon: "user" },
        { type: "text", label: "Pseudo ArcaneMP", right: short(t.nickname, 32), icon: "people" },
        ...(t.discord ? [{ type: "text", label: "Discord", right: t.discord, icon: "people", description: "Déclaré par le client du joueur, non vérifié." }] : []),
        { type: "text", label: "Session", right: `#${t.playerId}`, icon: "info", description: "Numéro de connexion donné par le serveur : il change à chaque connexion." },
        { type: "text", label: "Compte", right: `#${t.account.id} ${short(t.account.displayName, 28)}`, icon: "id" },
        { type: "text", label: "Identité", right: trustLabel(t.principal.trust), icon: "shield" },
        { type: "text", label: "Ping · monde", right: `${t.ping} ms · ${t.virtualWorld}`, icon: "info" },
        { type: "text", label: "Zone", right: t.location ? short(`${t.location.areaId}${t.location.regionId ? ` / ${t.location.regionId}` : ""}`) : "Chargement", icon: "map" },
        { type: "text", label: "Groupes", right: t.groups.length ? short(t.groups.map((g) => `${g.key}:${g.grade}`).join(", ")) : "Aucun", icon: "crest" },
    ];

    // --- dossier et contact
    const noteCount = notesOf(t.account.id).length;
    items.push(
        { type: "separator", label: "Dossier" },
        {
            type: "submenu", id: k("file"), label: "Dossier du joueur", icon: "scroll", title: "Dossier", subtitle: t.name, reload: true,
            right: noteCount ? `${noteCount} note${noteCount > 1 ? "s" : ""}` : undefined,
            description: "Notes du staff, avertissements, expulsions et bannissements de ce compte.",
            onOpen: (ctx) => loadDossier(ctx.menu, actor, caps, t, k("file")),
        },
    );
    items.push(privateMessageMenu(actor, t, k));

    // --- déplacement
    if (caps.has("admin.teleport")) {
        items.push({ type: "separator", label: "Déplacement" });
        if (!self) {
            items.push(
                { id: k("goto"), label: "Aller à lui", icon: "goto", onSelect: () => launch(actor, k("goto"), async () => gotoWithReturn(actor, await still(actor, t), `d'avant la visite à ${t.name}`), `Vous êtes près de ${t.name}.`) },
                { id: k("bring"), label: "L'amener ici", icon: "bring", onSelect: () => launch(actor, k("bring"), async () => { await bringWithReturn(actor, await still(actor, t)); refresh(); }, `${t.name} est près de vous.`) },
                (() => {
                    const from = broughtFrom.get(t.playerId);
                    return {
                        id: k("sendback"), label: "Le renvoyer à sa place", icon: "pin", disabled: !from, right: from ? ago(from.at) : undefined,
                        description: from ? `Là où il était avant d'être amené par ${from.by}.` : "Après « L'amener ici » : un appui le renvoie où il était.",
                        onSelect: () => launch(actor, k("sendback"), async () => { const message = await sendBack(actor, await still(actor, t)); refresh(); return message; }, (message) => message),
                    };
                })(),
            );
        }
        items.push({
            type: "submenu", id: k("travel"), label: self ? "Aller sur une carte" : "Envoyer sur une carte", icon: "map", title: "Cartes",
            description: "Charge une autre carte chez le joueur. Les joueurs ne se voient que sur la même carte.",
            items: [
                ...DESTINATIONS.map((entry) => ({
                    id: k(`travel:${entry.id}`), label: entry.label,
                    onSelect: (ctx) => {
                        ctx.back();
                        travel(actor, t, entry.destination, "");
                    },
                })),
                { type: "separator" },
                {
                    id: k("travel:custom"), label: "Autre carte…", icon: "edit", description: "Chemin d'une carte (donjon, carte de mod) et repère PlayerStart facultatif.",
                    onSelect: async (ctx) => {
                        const result = await prompt(actor, `Carte · ${t.name}`, [
                            { name: "map", label: "Chemin de la carte", required: true, placeholder: "/Game/Environment/Azkaban/Maps/Azkaban_Dungeon" },
                            { name: "playerStart", label: "Repère PlayerStart (facultatif)", placeholder: "Sil_LondonDungeon_DungeonMap" },
                            REASON_FIELD(false),
                        ], "Envoyer");
                        if (!result) return;
                        ctx.back();
                        travel(actor, t, { map: text(result.map), playerStart: text(result.playerStart) }, text(result.reason));
                    },
                },
            ],
        });
        if (!self) {
            items.push(
                { id: k("walk"), label: "Le faire marcher vers moi", icon: "pin", description: "Il marche jusqu'à l'endroit où vous êtes ; ses commandes sont bloquées jusqu'à l'arrivée.", onSelect: () => launch(actor, k("walk"), async () => { await admin.actions.walkTo(actor, await still(actor, t)); refresh(); }, `${t.name} marche vers vous.`) },
                { id: k("follow"), label: "Me suivre", icon: "people", description: "Il vous suit à pied, commandes bloquées, jusqu'à ce que vous l'arrêtiez.", onSelect: () => launch(actor, k("follow"), async () => { await admin.actions.follow(actor, await still(actor, t)); refresh(); }, `${t.name} vous suit.`) },
            );
            if (t.moving) {
                items.push({ id: k("stop"), label: t.moving === "to" ? "Arrêter la marche" : "Arrêter de me suivre", icon: "close", onSelect: () => launch(actor, k("stop"), async () => { await admin.actions.stopMoving(actor, await still(actor, t)); refresh(); }, `${t.name} s'est arrêté.`) });
            }
        }
    }

    // --- contrôle
    if (caps.has("admin.freeze")) {
        items.push({ type: "separator", label: "Contrôle" });
        items.push({
            type: "checkbox", id: k("frozen"), label: "Figé", icon: "freeze", checked: t.frozen,
            description: "Bloque ses déplacements côté serveur ; la caméra reste libre.",
            onChange: async (checked, ctx) => {
                try {
                    await (checked ? admin.actions.freeze : admin.actions.release)(actor, await still(actor, t));
                    notify(actor, checked ? `${t.name} est figé.` : `${t.name} est libéré.`);
                } catch (error) {
                    ctx.menu.setItem(k("frozen"), { checked: !checked });
                    failed(actor, error);
                }
            },
        });
        if (t.collidable !== null && t.collidable !== undefined) {
            items.push({
                type: "checkbox", id: k("collide"), label: "Collision avec les joueurs", icon: "shield", checked: t.collidable,
                description: "Décoché : il traverse les autres joueurs. Ne compte que si la collision entre joueurs est active sur le serveur.",
                onChange: async (checked, ctx) => {
                    try {
                        await admin.actions.collision(actor, await still(actor, t), checked);
                        notify(actor, checked ? `${t.name} entre de nouveau en collision.` : `${t.name} traverse les joueurs.`);
                    } catch (error) {
                        ctx.menu.setItem(k("collide"), { checked: !checked });
                        failed(actor, error);
                    }
                },
            });
        }

        // --- santé
        const later = (ms) => setTimeout(() => refresh().catch(() => {}), ms);
        items.push(
            { type: "separator", label: "Santé" },
            {
                id: k("heal"), label: "Soigner", icon: "heart", tone: "success", disabled: t.dead,
                description: t.dead ? "Il est inconscient : réanimez-le d'abord." : "Lui rend toute sa vie.",
                onSelect: () => launch(actor, k("heal"), async () => { await setVitals(actor, t, "heal"); later(600); }, `${t.name} est soigné.`),
            },
            {
                id: k("revive"), label: "Réanimer", icon: "revive", tone: "success", disabled: !t.dead,
                description: t.dead ? "Le relève là où il est tombé, toute sa vie, sans rechargement." : "Il n'est pas inconscient.",
                onSelect: () => launch(actor, k("revive"), async () => { await reviveTarget(actor, t); later(1500); }, `${t.name} se relève.`),
            },
            {
                id: k("kill"), label: "Tuer", icon: "warning", tone: "danger", disabled: t.dead, confirm: "Appuie encore pour tuer",
                description: t.dead ? "Il est déjà inconscient." : "Met sa vie à zéro : il tombe comme après un combat (écran de mort, puis infirmerie).",
                onSelect: () => launch(actor, k("kill"), async () => { await setVitals(actor, t, "kill"); later(1500); }, `${t.name} est tombé.`),
            },
        );
    }

    // --- modération
    const moderation = [];
    if (caps.has("admin.warn")) {
        moderation.push(
            reasonMenu(k("warn"), "Avertir", "warning", "warn", "Enregistre un avertissement et l'affiche au joueur.", async (reason, ctx) => {
                ctx.back();
                launch(actor, k("warn"), async () => {
                    const result = await Admin().moderation.warn(actor, await still(actor, t), reason);
                    logSanction("warn", actor, { target: t, reason });
                    return result;
                }, "Avertissement enregistré et envoyé.");
            }),
        );
    }
    if (caps.has("admin.kick") && !self) {
        moderation.push(reasonMenu(k("kick"), "Expulser", "kick", "kick", "Déconnecte le joueur avec la raison choisie.", async (reason, ctx) => {
            try {
                await Admin().actions.kick(actor, await still(actor, t), reason);
                logSanction("kick", actor, { target: t, reason });
                notify(actor, `${t.name} a été expulsé.`);
                ctx.back();
                ctx.back();
                loadPlayers(ctx.menu, actor, caps);
            } catch (error) {
                failed(actor, error);
            }
        }, "danger", "Appuie encore pour expulser"));
    }
    if (caps.has("admin.ban") && !self) moderation.push(banMenu(actor, caps, t, k));
    if (moderation.length) items.push({ type: "separator", label: "Modération" }, ...moderation);

    // --- corrections
    const corrections = [];
    if (caps.has("admin.inventory")) corrections.push(inventoryMenu(actor, t, k));
    if (caps.has("admin.appearance")) corrections.push(transmogMenu(actor, t, k));
    if (caps.has("admin.spells")) corrections.push(spellMenu(actor, t, k));
    if (caps.has("admin.groups")) {
        corrections.push({
            id: k("groups"), label: "Groupes…", icon: "crest", description: "Donner, changer ou retirer un grade de groupe (compte ou personnage).",
            onSelect: async () => {
                const result = await prompt(actor, `Groupes · ${t.name}`, [
                    { name: "operation", label: "Opération", type: "select", default: "set", options: [{ label: "Définir le grade", value: "set" }, { label: "Retirer", value: "remove" }] },
                    { name: "scope", label: "Portée", type: "select", default: "character", options: [{ label: "Personnage", value: "character" }, { label: "Compte", value: "account" }] },
                    { name: "group", label: "Groupe", required: true, placeholder: "admin, gryffindor…" },
                    { name: "grade", label: "Grade", type: "number", min: 0, max: 1000, default: 0 },
                    REASON_FIELD(true),
                ], "Appliquer");
                if (!result) return;
                launch(actor, k("groups"), async () => { await Admin().actions.group(actor, await still(actor, t), text(result.operation), text(result.scope), text(result.group), Number(result.grade) || 0, text(result.reason)); refresh(); }, "Groupes mis à jour.");
            },
        });
    }
    if (caps.has("admin.jobs")) {
        corrections.push({
            id: k("jobs"), label: "Emploi…", icon: "bag", description: "Embaucher, changer le grade ou renvoyer.",
            onSelect: async () => {
                const result = await prompt(actor, `Emploi · ${t.name}`, [
                    { name: "operation", label: "Opération", type: "select", default: "hire", options: [{ label: "Embaucher", value: "hire" }, { label: "Changer le grade", value: "grade" }, { label: "Renvoyer", value: "fire" }] },
                    { name: "job", label: "Identifiant du métier", required: true },
                    { name: "grade", label: "Grade", type: "number", min: 0, max: 1000, default: 0 },
                    REASON_FIELD(true),
                ], "Appliquer");
                if (!result) return;
                launch(actor, k("jobs"), async () => Admin().actions.job(actor, await still(actor, t), text(result.operation), text(result.job), Number(result.grade) || 0, text(result.reason)), "Emploi mis à jour.");
            },
        });
    }
    if (caps.has("admin.banking")) {
        corrections.push({
            id: k("bank"), label: "Banque…", icon: "coin", description: "Créditer ou débiter son compte personnel (audité).",
            onSelect: async () => {
                const result = await prompt(actor, `Banque · ${t.name}`, [
                    { name: "operation", label: "Opération", type: "select", default: "credit", options: [{ label: "Créditer", value: "credit" }, { label: "Débiter", value: "debit" }] },
                    { name: "amount", label: "Montant", type: "number", min: 1, max: 1e8, required: true },
                    { name: "currency", label: "Monnaie", default: "galleons", required: true },
                    REASON_FIELD(true),
                ], "Appliquer");
                if (!result) return;
                launch(actor, k("bank"), async () => Admin().actions.banking(actor, await still(actor, t), text(result.operation), Number(result.amount) || 0, text(result.currency), text(result.reason)), "Compte bancaire mis à jour.");
            },
        });
    }
    if (caps.has("admin.banking")) corrections.push(galleonsMenu(actor, t, k));
    if (corrections.length) items.push({ type: "separator", label: "Corrections" }, ...corrections);

    put(menu, parent, items);
}

// Réanimer : par nsx-death (réapparition là où il est tombé, qui relève toujours), sinon par hmp-admin (player.revive,
// qui laisse parfois le personnage allongé)
async function reviveTarget(actor, t) {
    const playerId = await still(actor, t);
    const death = lib("nsx-death", false);
    if (!death || typeof death.revive !== "function") return Admin().actions.revive(actor, playerId);
    if (!(await Admin().permissions.has(actor, "admin.freeze"))) throw new Error("Vous n'avez pas le droit de réanimer un joueur.");
    const name = await staffName(actor);
    const result = death.revive(playerId, name);
    console.log(`[${RESOURCE}] ${name} (#${actor.id}) réanime ${t.name} (#${playerId})`);
    return result;
}

// Soigner ou tuer : hmp-admin n'a pas ces actions, on passe par player.setHealth (même droit que la réanimation)
async function setVitals(actor, t, mode) {
    const playerId = await still(actor, t);
    if (!(await Admin().permissions.has(actor, "admin.freeze"))) throw new Error("Vous n'avez pas le droit de modifier la santé d'un joueur.");
    const player = playerOf(playerId);
    if (!player || typeof player.setHealth !== "function") throw new Error("La santé des joueurs n'est pas disponible sur ce serveur.");
    let dead = false;
    try {
        dead = typeof player.isDead === "function" && player.isDead() === true;
    } catch (_) {
    }
    if (dead) throw new Error(mode === "kill" ? `${t.name} est déjà inconscient.` : `${t.name} est inconscient : réanimez-le d'abord.`);
    player.setHealth(mode === "kill" ? 0 : "max");
    console.log(`[${RESOURCE}] ${await staffName(actor)} (#${actor.id}) ${mode === "kill" ? "tue" : "soigne"} ${t.name} (#${playerId})`);
    return true;
}

function travel(actor, t, destination, reason) {
    const admin = Admin();
    launch(actor, `p${t.playerId}:travel`, async () => admin.actions.travel(actor, await still(actor, t), destination, reason), (completion) => (completion && completion.status === 6
        ? `${t.name} est arrivé (${completion.areaId}), mais une partie de la carte n'a pas chargé.`
        : `${t.name} est arrivé${completion && completion.areaId ? ` (${completion.areaId})` : ""}.`));
    notify(actor, `Voyage de ${t.name} en cours…`, "inform");
}

// Sous-menu de raisons : raisons prédéfinies, puis une raison écrite dans le menu.
// confirmText : les boutons demandent un second appui (actions qu'on ne peut pas défaire)
function reasonMenu(id, label, icon, kind, description, apply, tone, confirmText) {
    const confirm = confirmText || undefined;
    return {
        type: "submenu", id, label, icon, tone, title: label, subtitle: "Choisissez une raison", description,
        items: [
            ...config.reasons[kind].map((reason, index) => ({ id: `${id}:r${index}`, label: reason, icon: "dot", tone, confirm, onSelect: (ctx) => apply(reason, ctx) })),
            { type: "separator", label: "Autre raison" },
            { type: "input", id: `${id}:custom`, label: "Raison", icon: "edit", placeholder: "Écrire…", maxLength: 200, description: "Entrée pour écrire la raison, Entrée pour la valider." },
            {
                id: `${id}:apply`, label: `${label} avec cette raison`, icon: "check", tone, confirm,
                onSelect: async (ctx) => {
                    const written = ctx.menu.getItem(`${id}:custom`);
                    const reason = written ? text(written.value) : "";
                    if (!reason) return notify(ctx.player, "Écrivez d'abord une raison dans le champ au-dessus.", "warning");
                    await apply(reason, ctx);
                },
            },
        ],
    };
}

function banMenu(actor, caps, t, k) {
    const id = k("ban");
    const verified = t.principal.trust === "verified";
    const apply = async (reason, ctx) => {
        const duration = ctx.menu.getItem(`${id}:duration`);
        const hours = Number(duration && duration.value) || 0;
        const label = duration ? duration.valueLabel : "Définitif";
        try {
            const ban = await Admin().moderation.ban(actor, await still(actor, t), reason, hours);
            logSanction("ban", actor, { target: t, reason, duration: label, ban: ban && ban.id });
            notify(actor, `${t.name} est banni (${label.toLowerCase()}).`);
            ctx.back();
            ctx.back();
            loadPlayers(ctx.menu, actor, caps);
        } catch (error) {
            failed(actor, error);
        }
    };
    const menu = reasonMenu(id, "Bannir", "lock", "ban", verified
        ? "Bannit l'identité vérifiée du joueur : choisissez la durée, puis la raison (second appui pour confirmer)."
        : "Indisponible : le joueur n'a pas d'identité vérifiée (bans sur identité déclarée désactivés).", apply, "danger", "Appuie encore pour bannir");
    menu.disabled = !verified;
    menu.items.unshift(
        { type: "list", id: `${id}:duration`, label: "Durée", icon: "clock", values: config.banDurations.map((entry) => ({ label: entry.label, value: Number(entry.hours) })), index: Math.max(0, config.banDurations.findIndex((entry) => Number(entry.hours) === 24)) },
        { type: "separator", label: "Raison" },
    );
    return menu;
}

// --- inventaire : recherche dans le catalogue, puis quantité et objet
function inventoryMenu(actor, t, k) {
    const id = k("inv");
    // Le catalogue est cherché sur le serveur (classement par pertinence) : le champ relance la recherche,
    // l'opération et la quantité choisies sont conservées
    const search = async (menu, query = "") => {
        let matches;
        try {
            matches = inventoryMatches(query);
        } catch (error) {
            failed(actor, error);
            put(menu, id, [{ type: "text", label: "Catalogue indisponible" }]);
            return;
        }
        const values = menu.isOpen() ? menu.values() : {};
        const shown = matches.slice(0, config.searchResults);
        put(menu, id, [
            { type: "list", id: `${id}:op`, label: "Opération", icon: "edit", values: [{ label: "Donner", value: "give" }, { label: "Retirer", value: "remove" }], index: values[`${id}:op`] === "remove" ? 1 : 0 },
            { type: "slider", id: `${id}:qty`, label: "Quantité", icon: "plus", min: 1, max: 100, step: 1, value: Number(values[`${id}:qty`]) || 1 },
            {
                type: "input", id: `${id}:query`, label: "Rechercher", icon: "search", value: query, placeholder: "Tout le catalogue", maxLength: 64,
                description: "Nom, identifiant natif ou catégorie. Entrée pour écrire, Entrée pour lancer la recherche.",
                onChange: (value, ctx) => search(ctx.menu, value),
            },
            { type: "separator", label: matches.length > shown.length ? `${shown.length} sur ${matches.length} résultats` : `${matches.length} résultat${matches.length > 1 ? "s" : ""}` },
            ...(shown.length ? shown.map((item, index) => ({
                id: `${id}:i${index}`, label: item.label, description: item.detail,
                onSelect: (ctx) => {
                    const values = ctx.menu.values();
                    const operation = values[`${id}:op`];
                    const amount = values[`${id}:qty`];
                    launch(actor, `${id}:${item.value}`, async () => Admin().actions.inventory(actor, await still(actor, t), operation, item.value, amount, ""), `${operation === "give" ? "Donné" : "Retiré"} : ${amount} × ${item.label}.`);
                },
            })) : [{ type: "text", label: "Aucun objet ne correspond" }]),
        ]);
    };
    return {
        type: "submenu", id, label: "Inventaire", icon: "chest", title: "Inventaire", subtitle: t.name, reload: true, search: false,
        description: "Donner ou retirer un objet du catalogue (objets personnalisés et natifs).",
        onOpen: (ctx) => search(ctx.menu),
    };
}

// --- déguisement : liste des 151 définitions autorisées
function transmogMenu(actor, t, k) {
    const id = k("tm");
    const load = async (menu) => {
        let current;
        let available;
        try {
            [current, available] = await Promise.all([Admin().actions.transmogCurrent(actor, t.playerId), Admin().actions.transmogs(actor)]);
        } catch (error) {
            failed(actor, error);
            put(menu, id, [{ type: "text", label: "Déguisements indisponibles" }]);
            return;
        }
        const choices = [...new Set(available.map(text).filter(Boolean))]
            .map((value) => ({ value, label: prettyId(value) }))
            .sort((a, b) => a.label.localeCompare(b.label));
        put(menu, id, [
            { type: "text", label: "Actuel", right: current ? short(prettyId(current), 40) : "Aucun", icon: "hood" },
            {
                id: `${id}:unset`, label: "Retirer le déguisement", icon: "close", disabled: !current, tone: current ? "warning" : undefined,
                onSelect: () => launch(actor, `${id}:set`, async () => { await Admin().actions.transmog(actor, await still(actor, t), "unset", "", ""); await load(menu); }, "Déguisement retiré."),
            },
            { type: "separator", label: `${choices.length} déguisement${choices.length > 1 ? "s" : ""}` },
            ...(choices.length ? choices.map((entry, index) => ({
                id: `${id}:c${index}`, label: entry.label, badge: entry.value === current ? { text: "Actuel", tone: "success" } : undefined, description: entry.value,
                onSelect: () => launch(actor, `${id}:set`, async () => { await Admin().actions.transmog(actor, await still(actor, t), "set", entry.value, ""); await load(menu); }, `Déguisement appliqué : ${entry.label}.`),
            })) : [{ type: "text", label: "Aucun déguisement ne correspond" }]),
        ]);
    };
    return {
        type: "submenu", id, label: "Déguisement", icon: "hood", title: "Déguisement", subtitle: t.name, reload: true, search: true, disabled: !t.character,
        description: t.character ? "Applique une apparence native, conservée aux prochaines connexions." : "Le joueur n'a pas de personnage actif.",
        onOpen: (ctx) => load(ctx.menu),
    };
}

// --- sorts personnels
function spellMenu(actor, t, k) {
    const id = k("sp");
    const load = async (menu) => {
        let granted;
        try {
            granted = await Admin().actions.spellGrants(actor, t.playerId);
        } catch (error) {
            failed(actor, error);
            put(menu, id, [{ type: "text", label: "Sorts indisponibles" }]);
            return;
        }
        const owned = spellMatches("", granted, "revoke");
        put(menu, id, [
            {
                type: "submenu", id: `${id}:grant`, label: "Accorder un sort…", icon: "plus", title: "Accorder un sort", reload: true, search: true,
                description: "Tous les sorts que ce personnage n'a pas : ↑ depuis la première ligne pour rechercher.",
                onOpen: async (ctx) => {
                    let found;
                    try {
                        found = spellMatches("", granted, "grant");
                    } catch (error) {
                        failed(actor, error);
                        return ctx.back();
                    }
                    const shown = found.slice(0, 500);
                    put(ctx.menu, `${id}:grant`, shown.length ? [
                        { type: "separator", label: found.length > shown.length ? `${shown.length} sur ${found.length} résultats` : `${found.length} résultat${found.length > 1 ? "s" : ""}` },
                        ...shown.map((spell, index) => ({
                            id: `${id}:g${index}`, label: spell.label, description: spell.value,
                            onSelect: async (c) => {
                                const reason = await askReason(actor, `Accorder ${spell.label}`, "Correction du staff");
                                if (!reason) return;
                                try {
                                    const changed = await Admin().actions.spell(actor, await still(actor, t), "grant", spell.value, reason);
                                    notify(actor, changed ? `${spell.label} accordé.` : `${spell.label} était déjà accordé.`, changed ? "success" : "inform");
                                    c.back();
                                    await load(c.menu);
                                } catch (error) {
                                    failed(actor, error);
                                }
                            },
                        })),
                    ] : [{ type: "text", label: "Aucun sort ne correspond" }]);
                },
            },
            { type: "separator", label: owned.length ? `Accordés personnellement (${owned.length})` : "Aucun sort accordé personnellement" },
            ...owned.map((spell, index) => ({
                id: `${id}:o${index}`, label: spell.label, right: "Retirer", tone: "warning", description: `${spell.value} · Entrée pour retirer cet accord personnel (un sort permis par les règles reste permis).`,
                onSelect: async (ctx) => {
                    const reason = await askReason(actor, `Retirer ${spell.label}`, "Correction du staff");
                    if (!reason) return;
                    try {
                        await Admin().actions.spell(actor, await still(actor, t), "revoke", spell.value, reason);
                        notify(actor, `Accord de ${spell.label} retiré.`);
                        await load(ctx.menu);
                    } catch (error) {
                        failed(actor, error);
                    }
                },
            })),
        ]);
    };
    return {
        type: "submenu", id, label: "Sorts", icon: "wand", title: "Sorts", subtitle: t.name, reload: true,
        description: "Accorder ou retirer les sorts personnels de ce personnage.",
        onOpen: (ctx) => load(ctx.menu),
    };
}

// ---------------------------------------------------------------- environnement
async function loadEnvironment(menu, actor) {
    const env = Admin().actions.environment;
    let state;
    let baseline;
    let silenced;
    try {
        [state, baseline, silenced] = await Promise.all([env.state(actor), env.baseline(actor), env.silenced(actor)]);
    } catch (error) {
        failed(actor, error);
        put(menu, "env", [{ type: "text", label: "Environnement indisponible" }]);
        return;
    }
    const refresh = () => loadEnvironment(menu, actor);
    // Rafraîchi même en cas d'échec : une case cochée pour rien revient à l'état réel
    const apply = (key, work, success) => launch(actor, `env:${key}`, async () => {
        try {
            await work();
        } finally {
            refresh().catch(() => {});
        }
    }, success);
    const hour = state ? state.hour : baseline.time.hour;
    const minute = state ? state.minute : baseline.time.minute;
    const times = [];
    for (let i = 0; i < 48; i += 1) times.push({ label: `${two(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`, value: i });
    const timeIndex = Math.min(47, Math.round((hour * 60 + minute) / 30) % 48);
    const weather = weatherValues(state && state.weather, baseline.weather);
    const seasonIndex = state ? (typeof state.season === "number" ? state.season : Math.max(0, SEASONS.findIndex((s) => s.value === state.season))) : 0;
    const scale = state ? Number(state.timeScale) : Number(baseline.time.scale);
    const speeds = [...new Set([...CLOCK_SPEEDS, scale])].sort((a, b) => a - b);
    const speedLabel = (value) => (value === 0 ? "Figée" : value === 1 ? "Normale (×1)" : `×${value}`);
    const muting = Admin().status().silenceMuting;

    put(menu, "env", [
        { type: "text", label: "Météo", right: state ? state.weather : "Indisponible", icon: "star" },
        { type: "text", label: "Heure", right: state ? `${two(state.hour)}:${two(state.minute)}` : "Indisponible", icon: "clock" },
        { type: "text", label: "Date", right: state ? `${state.day}/${state.month}/${state.year || "natif"}` : "Indisponible", icon: "book" },
        { type: "separator", label: "Modifier · Entrée pour appliquer" },
        {
            type: "list", id: "env:weather", label: "Météo", icon: "star", values: weather, index: Math.max(0, weather.findIndex((w) => w.value === (state && state.weather))),
            description: "← → pour choisir un profil, Entrée pour l'appliquer à tout le serveur.",
            onSelect: (value) => apply("weather", () => env.weather(actor, value, ""), `Météo : ${value}.`),
        },
        {
            type: "list", id: "env:time", label: "Heure", icon: "clock", values: times, index: timeIndex,
            description: "← → par demi-heure, Entrée pour appliquer.",
            onSelect: (value) => apply("time", () => env.time(actor, Math.floor(value / 2), value % 2 ? 30 : 0, 0, ""), `Heure : ${two(Math.floor(value / 2))}:${value % 2 ? "30" : "00"}.`),
        },
        {
            type: "list", id: "env:season", label: "Saison", icon: "flag", values: SEASONS, index: seasonIndex,
            description: "Change les décorations saisonnières. Rechargez la zone si elles ne changent pas tout de suite.",
            onSelect: (value, index) => apply("season", () => env.season(actor, value, ""), `Saison : ${SEASONS[index].label.toLowerCase()}.`),
        },
        {
            type: "list", id: "env:scale", label: "Vitesse de l'horloge", icon: "clock", values: speeds.map((value) => ({ label: speedLabel(value), value })), index: Math.max(0, speeds.indexOf(scale)),
            description: "Vitesse à laquelle le temps du jeu avance ; « Figée » arrête l'heure.",
            onSelect: (value) => apply("scale", () => env.timeScale(actor, value, ""), `Vitesse de l'horloge : ${speedLabel(value).toLowerCase()}.`),
        },
        {
            id: "env:date", label: "Date…", icon: "edit",
            onSelect: async () => {
                const result = await prompt(actor, "Date du serveur", [
                    { name: "day", label: "Jour", type: "number", min: 1, max: 31, required: true, default: state ? state.day : baseline.date.day },
                    { name: "month", label: "Mois", type: "number", min: 1, max: 12, required: true, default: state ? state.month : baseline.date.month },
                    { name: "year", label: "Année (0 : année du jeu)", type: "number", min: 0, max: 65535, required: true, default: state ? state.year : baseline.date.year },
                ], "Appliquer");
                if (result) apply("date", () => env.date(actor, Number(result.day), Number(result.month), Number(result.year), ""), "Date mise à jour.");
            },
        },
        { type: "separator", label: "Ambiance sonore" },
        { id: "env:silence-room", label: "Couper l'ambiance dans ma salle", icon: "sound", description: "Arrête une fois l'ambiance pour les joueurs de votre salle. Elle revient à leur prochain chargement.", onSelect: () => apply("silence", () => env.silence(actor, "room", ""), "Ambiance coupée dans votre salle.") },
        { id: "env:silence-server", label: "Couper l'ambiance partout", icon: "sound", description: "Arrête une fois l'ambiance pour tous les joueurs connectés.", onSelect: () => apply("silence", () => env.silence(actor, "server", ""), "Ambiance coupée sur tout le serveur.") },
        {
            type: "checkbox", id: "env:silence-mode", label: "Mode silence permanent", icon: "lock", checked: silenced, tone: "warning",
            description: muting
                ? "Coche : l'ambiance et les bavardages restent coupés pour tous, partout, jusqu'à ce que vous décochiez."
                : "Coche : l'ambiance est coupée dans chaque salle où entrent les joueurs, jusqu'à ce que vous décochiez.",
            onChange: (checked) => apply("silence-mode", () => env.silenceMode(actor, checked), checked ? "Mode silence activé." : "Mode silence désactivé."),
        },
        { id: "env:restore-room", label: "Rétablir l'ambiance dans ma salle", icon: "revive", visible: !silenced, description: "Recharge la zone des joueurs Overland de votre salle (court écran de chargement).", onSelect: () => apply("restore", () => env.restoreAmbience(actor, "room", ""), "Ambiance rétablie dans votre salle.") },
        { id: "env:restore-server", label: "Rétablir l'ambiance partout", icon: "revive", visible: !silenced, description: "Recharge la zone de tous les joueurs Overland (court écran de chargement).", onSelect: () => apply("restore", () => env.restoreAmbience(actor, "server", ""), "Ambiance rétablie sur tout le serveur.") },
        { type: "separator" },
        {
            id: "env:reset", label: "Revenir à l'environnement de base", icon: "warning", tone: "warning", confirm: "Appuie encore pour réinitialiser",
            description: `Météo, heure, date, saison et vitesse reviennent aux valeurs de base : ${baseline.weather} à ${two(baseline.time.hour)}:${two(baseline.time.minute)} (×${baseline.time.scale}).`,
            onSelect: () => apply("reset", () => env.reset(actor), "Environnement réinitialisé."),
        },
    ]);
}

// ---------------------------------------------------------------- bans, transactions, audit
async function loadBans(menu, actor) {
    let bans;
    try {
        bans = await Admin().moderation.bans(actor, config.historySize);
    } catch (error) {
        failed(actor, error);
        put(menu, "bans", [{ type: "text", label: "Bannissements indisponibles" }]);
        return;
    }
    put(menu, "bans", bans.length ? bans.map((ban) => {
        const expires = ban.expiresAt ? date(ban.expiresAt) : "Définitif";
        const head = { id: `ban${ban.id}`, label: `#${ban.id} · compte ${ban.accountId}`, right: ban.revokedAt ? undefined : expires, description: `${ban.reason} · ${ban.provider}:${short(ban.subject, 24)} · le ${date(ban.createdAt)}` };
        if (ban.revokedAt) return { ...head, badge: { text: "Révoqué", tone: "muted" }, tone: "muted" };
        return {
            ...head, type: "submenu", icon: "lock", tone: "danger", title: `Bannissement #${ban.id}`,
            items: [
                { type: "text", label: "Compte", right: `#${ban.accountId}` },
                { type: "text", label: "Expire", right: expires },
                { type: "text", label: "Raison", right: short(ban.reason) },
                { type: "separator" },
                {
                    id: `ban${ban.id}:revoke`, label: "Révoquer ce bannissement", icon: "unlock", tone: "success",
                    onSelect: async (ctx) => {
                        const reason = await askReason(actor, `Révoquer le bannissement #${ban.id}`, "Bannissement levé après examen");
                        if (!reason) return;
                        try {
                            await Admin().moderation.unban(actor, ban.id, reason);
                            logSanction("unban", actor, { reason, ban: ban.id, account: ban.accountId });
                            notify(actor, `Bannissement #${ban.id} révoqué.`);
                            ctx.back();
                            await loadBans(ctx.menu, actor);
                        } catch (error) {
                            failed(actor, error);
                        }
                    },
                },
            ],
        };
    }) : [{ type: "text", label: "Aucun bannissement" }]);
}

async function loadPending(menu, actor) {
    const banking = lib("hmp-banking", false);
    let pending;
    try {
        if (!banking) throw new Error("hmp-banking n'est pas disponible.");
        pending = await banking.transactions.pending(config.historySize);
    } catch (error) {
        failed(actor, error);
        put(menu, "reconcile", [{ type: "text", label: "Transactions indisponibles" }]);
        return;
    }
    const RESOLUTIONS = [["complete", "Marquer comme terminée", "check", "success"], ["compensate", "Compenser", "revive", "warning"], ["fail", "Marquer comme échouée", "close", "danger"]];
    put(menu, "reconcile", pending.length ? pending.map((tx) => ({
        type: "submenu", id: `tx${tx.id}`, label: short(tx.reference, 40), right: `${tx.amount} ${tx.currency}`, icon: "coin", title: "Transaction",
        description: `${tx.type} · créée le ${date(tx.createdAt)}${tx.error ? ` · erreur : ${tx.error}` : ""}`,
        items: [
            { type: "text", label: "Type", right: tx.type },
            { type: "text", label: "Montant", right: `${tx.amount} ${tx.currency}` },
            { type: "separator", label: "Résolution définitive" },
            ...RESOLUTIONS.map(([resolution, label, icon, tone]) => ({
                id: `tx${tx.id}:${resolution}`, label, icon, tone,
                onSelect: async (ctx) => {
                    const reason = await askReason(actor, `${label} · ${short(tx.reference, 30)}`);
                    if (!reason) return;
                    try {
                        await Admin().actions.reconcile(actor, tx.reference, resolution, reason);
                        notify(actor, "Transaction résolue.");
                        ctx.back();
                        await loadPending(ctx.menu, actor);
                    } catch (error) {
                        failed(actor, error);
                    }
                },
            })),
        ],
    })) : [{ type: "text", label: "Aucune transaction en attente" }]);
}

async function loadAudit(menu, actor) {
    let entries;
    try {
        entries = await Admin().audit.history(actor, config.historySize);
    } catch (error) {
        failed(actor, error);
        put(menu, "audit", [{ type: "text", label: "Journal indisponible" }]);
        return;
    }
    put(menu, "audit", entries.length ? entries.map((entry) => {
        const [status, tone] = AUDIT_STATUS[entry.status] || [entry.status, "muted"];
        return {
            id: `audit${entry.id}`, label: `#${entry.id} · ${entry.action}`, badge: { text: status, tone }, right: date(entry.createdAt),
            description: [entry.reason || "Sans raison", `par #${entry.actorAccountId ?? "système"}`, entry.targetAccountId ? `cible #${entry.targetAccountId}` : null, entry.error ? `erreur : ${entry.error}` : null].filter(Boolean).join(" · "),
        };
    }) : [{ type: "text", label: "Aucune entrée" }]);
}

// ---------------------------------------------------------------- ouverture : commande et touche
const lastOpen = new Map();
function requestOpen(player) {
    const now = Date.now();
    if (now - (lastOpen.get(player.id) || 0) < 400) return;
    lastOpen.set(player.id, now);
    openAdmin(player).catch((error) => console.error(`[${RESOURCE}] ${errorText(error)}`));
}

if (config.command) {
    Events.on("chatCommand", (player, _message, command) => {
        if (String(command || "").toLowerCase() === config.command) requestOpen(player);
    });
}

// /report <message> : ouvert à tous les joueurs ; sans texte, une fenêtre de saisie s'ouvre
if (config.reports.command && config.reports.command !== config.command) {
    Events.on("chatCommand", (player, _message, command, args) => {
        if (String(command || "").toLowerCase() !== config.reports.command) return;
        const message = Array.isArray(args) ? args.map(String).join(" ") : "";
        submitReport(player, message).catch((error) => console.error(`[${RESOURCE}] /report : ${errorText(error)}`));
    });
}

// La touche n'est créée que chez le staff
async function sendAccess(player) {
    if (!config.key || !player) return;
    let allowed = false;
    try {
        allowed = (await Admin().permissions.has(player, "admin.view")) === true;
    } catch (_) {
    }
    try {
        player.emit("nsx-admin:access", JSON.stringify(allowed ? { allowed: true, key: config.key } : { allowed: false }));
    } catch (_) {
    }
}

Events.onClient("nsx-admin:ready", (player) => {
    sendAccess(player).catch(() => {});
});
Events.on("hmp:character:loaded", (payload) => {
    const player = payload && payload.session && payload.session.player;
    if (player) sendAccess(player).catch(() => {});
});
Events.on("hmp:groups:changed", () => {
    try {
        for (const player of PlayerManager.getAll() || []) sendAccess(player).catch(() => {});
    } catch (_) {
    }
});
Events.onClient("nsx-admin:open", (player) => requestOpen(player));

Events.on("playerDisconnect", (player) => {
    stopDuty(player, "disconnect").catch(() => {});
    for (const report of reports.values()) if (report.playerId === player.id) report.online = false;
    for (const report of reports.values()) if (report.claimedBy && report.claimedBy.id === player.id) report.claimedBy = null;
    lastReportAt.delete(player.id);
    handles.delete(player.id);
    lastOpen.delete(player.id);
    for (const id of [...busy]) if (id.startsWith(`${player.id}:`)) busy.delete(id);
});

// Grade retiré pendant le service : le service s'arrête
setInterval(async () => {
    for (const playerId of [...duty.keys()]) {
        const player = playerOf(playerId);
        if (!player) {
            duty.delete(playerId);
            continue;
        }
        try {
            if (!(await Admin().permissions.has(player, "admin.view"))) await stopDuty(player, "manual");
        } catch (_) {
        }
    }
}, 15000);

// Pour les autres ressources (nsx-staff, futurs signalements…)
Exports.register("isOnDuty", (player) => onDuty(player));
Exports.register("openSheet", (actorId, targetId) => openSheet(actorId, targetId));
// Apparitions d'événement, pour nsx-context : describe(entityId, position?) et act(staffId, entityId, action)
Exports.register("spawns", Object.freeze({
    describe: (entityId, position) => spawnedInfo(entityId, position),
    act: (actorId, entityId, action) => {
        const actor = playerOf(Number(actorId));
        if (!actor) return Promise.reject(new Error("Staff introuvable."));
        return spawnAct(actor, Number(entityId), String(action));
    },
    // Pour tous les joueurs : monter une créature ouverte aux joueurs
    ride: (playerId, entityId) => {
        const player = playerOf(Number(playerId));
        if (!player) throw new Error("Joueur introuvable.");
        return rideOpen(player, Number(entityId));
    },
}));
// Retours, pour nsx-context : snapshot(id), keep(staffId, snapshot, label), keepBrought(id, snapshot, staffId),
// has(staffId), brought(id), goBack(staffId), sendBack(staffId, id)
Exports.register("returns", Object.freeze({
    snapshot: (playerId) => snapshotOf(playerOf(Number(playerId))),
    keep: (staffId, snapshot, label) => keepReturn(playerOf(Number(staffId)), snapshot, String(label || "")),
    keepBrought: (playerId, snapshot, staffId) => keepBrought(Number(playerId), snapshot, playerName(playerOf(Number(staffId)))),
    has: (staffId) => returnPoints.has(Number(staffId)),
    brought: (playerId) => broughtFrom.has(Number(playerId)),
    goBack: (staffId) => {
        const player = playerOf(Number(staffId));
        return player ? goBack(player) : Promise.reject(new Error("Staff introuvable."));
    },
    sendBack: (staffId, playerId) => {
        const player = playerOf(Number(staffId));
        return player ? sendBack(player, Number(playerId)) : Promise.reject(new Error("Staff introuvable."));
    },
}));
Exports.register("onDuty", () => [...duty].map(([playerId, entry]) => ({ playerId, name: entry.name, since: entry.since })));

console.log(`[${RESOURCE}] prêt : menu d'administration${config.command ? ` (/${config.command})` : ""}${config.key ? `, touche ${config.key.toUpperCase()}` : ""}`);
