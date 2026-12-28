"use strict";
// nsx-staff (serveur)
// Le noclip reste celui d'hmp-admin : cette ressource ne fait qu'appeler admin.actions.noclip quand
// le staff appuie sur sa touche. hmp-admin vérifie donc lui-même la permission "admin.noclip",
// écrit l'audit, rend le joueur invisible pour les autres et le protège à l'atterrissage.

const fs = require("node:fs");
const path = require("node:path");

const RESOURCE = "nsx-staff";
const CONFIG_PATH = path.resolve("data", "nsx-staff.json");

const DEFAULTS = {
    // Touche par défaut ; chaque staff peut la changer dans Options > Contrôles (rubrique du serveur)
    noclipKey: "f2",
    // Délai minimal entre deux bascules, contre l'appui répété
    cooldownMs: 600,
    // Bandeau « Invisible » et voile spectral à l'écran du staff pendant le noclip
    indicator: true,
    // Rappel des touches affiché sous le bandeau (doit suivre la config noclip d'hmp-admin)
    hints: [
        { key: "Espace", label: "Monter" },
        { key: "Maj", label: "Descendre" },
        { key: "Ctrl", label: "Rapide" },
        { key: "Alt", label: "Lent" },
    ],
    // Fréquence de relecture des permissions (un grade retiré coupe la touche)
    permissionRefreshMs: 60000,
};

function loadConfig() {
    let file = {};
    try {
        if (fs.existsSync(CONFIG_PATH)) file = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    } catch (error) {
        console.warn(`[${RESOURCE}] ${CONFIG_PATH} illisible, valeurs par défaut utilisées : ${error.message}`);
    }
    const config = { ...DEFAULTS, ...(file && typeof file === "object" ? file : {}) };
    config.noclipKey = typeof config.noclipKey === "string" && config.noclipKey.trim() ? config.noclipKey.trim().toLowerCase() : DEFAULTS.noclipKey;
    config.cooldownMs = Math.max(200, Math.min(5000, Number(config.cooldownMs) || DEFAULTS.cooldownMs));
    config.permissionRefreshMs = Math.max(10000, Number(config.permissionRefreshMs) || DEFAULTS.permissionRefreshMs);
    config.hints = Array.isArray(config.hints)
        ? config.hints.filter((hint) => hint && typeof hint.key === "string" && typeof hint.label === "string").slice(0, 6)
        : DEFAULTS.hints;
    return config;
}

const config = loadConfig();

// Import gardé en cache : chaque Imports.get écrit une ligne dans le log du serveur
let adminCache = null;
function adminApi() {
    if (adminCache) return adminCache;
    try {
        adminCache = Imports.get("hmp-admin") || null;
    } catch (_) {
        adminCache = null;
    }
    return adminCache;
}

// Notifications hmp-ui (comme nsx-admin) ; repli sur le message du jeu si hmp-ui ne répond pas
let uiCache = null;
function alertPlayer(player, text, tone = "warning", title) {
    try {
        if (!uiCache) uiCache = Imports.get("hmp-ui") || null;
        if (uiCache && typeof uiCache.notify === "function") {
            uiCache.notify(player, { ...(title ? { title } : {}), description: text, tone, duration: 4500 });
            return;
        }
    } catch (_) {
        uiCache = null;
    }
    send(player, "nsx-staff:notice", { text });
}

// Service staff de nsx-admin : le noclip ne s'active qu'en service (il se coupe toujours)
let dutyCache = null;
function onDuty(player) {
    try {
        if (!dutyCache) dutyCache = Imports.get("nsx-admin") || null;
        return Boolean(dutyCache && typeof dutyCache.isOnDuty === "function" && dutyCache.isOnDuty(player.id) === true);
    } catch (_) {
        dutyCache = null;
        return false;
    }
}

// playerId -> { staff, noclip, lastToggle, busy }
const players = new Map();

function stateOf(id) {
    let state = players.get(id);
    if (!state) {
        state = { staff: null, noclip: false, lastToggle: 0, busy: false };
        players.set(id, state);
    }
    return state;
}

function send(player, event, payload) {
    try {
        player.emit(event, JSON.stringify(payload));
    } catch (_) {
    }
}

function playerOf(id) {
    try {
        return PlayerManager.getById(Number(id)) || null;
    } catch (_) {
        return null;
    }
}

async function isStaff(player) {
    const admin = adminApi();
    if (!admin || !admin.permissions || typeof admin.permissions.has !== "function") return false;
    try {
        return (await admin.permissions.has(player, "admin.noclip")) === true;
    } catch (_) {
        return false;
    }
}

function noclipActive(player) {
    const admin = adminApi();
    try {
        return Boolean(admin && admin.noclip && admin.noclip.isActive(player.id));
    } catch (_) {
        return false;
    }
}

async function refreshAccess(player, force = false) {
    if (!player) return;
    const state = stateOf(player.id);
    const staff = await isStaff(player);
    if (!force && staff === state.staff) return;
    state.staff = staff;
    // Les non-staff ne reçoivent rien d'autre que « pas d'accès » : aucune touche n'est créée chez eux
    send(player, "nsx-staff:access", staff
        ? { noclip: true, key: config.noclipKey, indicator: config.indicator !== false, hints: config.hints }
        : { noclip: false });
    syncNoclip(player, true);
}

function syncNoclip(player, force = false) {
    const state = stateOf(player.id);
    const active = noclipActive(player);
    if (!force && active === state.noclip) return;
    state.noclip = active;
    send(player, "nsx-staff:noclip", { enabled: active });
}

Events.onClient("nsx-staff:ready", (player) => {
    refreshAccess(player, true).catch(() => {});
});

Events.on("hmp:character:loaded", (payload) => {
    const player = payload && payload.session && payload.session.player;
    if (player) refreshAccess(player, true).catch(() => {});
});

Events.onClient("nsx-staff:noclip-toggle", async (player) => {
    const state = stateOf(player.id);
    const now = Date.now();
    if (state.busy || now - state.lastToggle < config.cooldownMs) return;
    state.lastToggle = now;
    const admin = adminApi();
    if (!admin || !admin.actions || typeof admin.actions.noclip !== "function") {
        alertPlayer(player, "Noclip indisponible : hmp-admin n'est pas prêt.", "error");
        return;
    }
    if (!noclipActive(player) && !onDuty(player)) {
        alertPlayer(player, "Prenez votre service staff (/admin) pour utiliser le noclip.", "warning", "Hors service");
        return;
    }
    state.busy = true;
    try {
        await admin.actions.noclip(player, `Touche ${config.noclipKey.toUpperCase()} (nsx-staff)`);
    } catch (error) {
        if (error && error.code === "HMP_ADMIN_FORBIDDEN") {
            // Grade retiré entre-temps : on retire la touche sans rien dire de plus
            state.staff = null;
            await refreshAccess(player, true);
        } else {
            console.warn(`[${RESOURCE}] Bascule du noclip refusée pour #${player.id} : ${error && error.message ? error.message : String(error)}`);
            alertPlayer(player, "Le noclip n'a pas pu basculer (voir le log serveur).", "error");
        }
    } finally {
        state.busy = false;
        syncNoclip(player, true);
    }
});

Events.on("playerDisconnect", (player) => {
    players.delete(player.id);
});

// Le noclip peut aussi être basculé depuis le menu /admin : on suit son état pour le bandeau
setInterval(() => {
    for (const [id, state] of players) {
        if (!state.staff) continue;
        const player = playerOf(id);
        if (player) syncNoclip(player);
        else players.delete(id);
    }
}, 1000);

setInterval(() => {
    for (const id of players.keys()) refreshAccess(playerOf(id)).catch(() => {});
}, config.permissionRefreshMs);

console.log(`[${RESOURCE}] prêt : noclip staff sur ${config.noclipKey.toUpperCase()}`);
