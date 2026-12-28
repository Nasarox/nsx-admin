"use strict";
// nsx-admin (client) : la touche d'ouverture du menu d'administration.
// Elle n'existe que chez le staff : le serveur l'envoie après avoir vérifié la permission admin.view.
// Avec Keybinds (ArcaneMP 1.20), chaque staff peut la changer dans Options > Contrôles, rubrique Staff.
(() => {
    const RESOURCE = "nsx-admin";
    const KEYBIND_ID = "admin-menu";
    const isNative = (value) => value !== null && value !== undefined && (typeof value === "object" || typeof value === "function");

    let allowed = false;
    let defined = false;
    let fallbackKey = null;

    const open = () => {
        if (!allowed) return;
        try {
            Events.emitServer("nsx-admin:open", "{}");
        } catch (_) {
        }
    };

    function keybinds() {
        return typeof Keybinds !== "undefined" && isNative(Keybinds) && typeof Keybinds.define === "function" ? Keybinds : null;
    }

    function bind(key) {
        if (defined || fallbackKey) return;
        const api = keybinds();
        if (api) {
            try {
                api.define(KEYBIND_ID, { label: "Menu d'administration", category: "Staff", key });
                defined = true;
                return;
            } catch (error) {
                console.warn(`[${RESOURCE}] Keybinds.define a refusé "${key}" : ${error && error.message ? error.message : error}`);
            }
        }
        try {
            Key.bind(key, "down", open);
            fallbackKey = key;
        } catch (error) {
            console.warn(`[${RESOURCE}] Impossible d'associer la touche "${key}" : ${error && error.message ? error.message : error}`);
        }
    }

    function unbind() {
        if (fallbackKey) {
            try {
                Key.unbind(fallbackKey, "down", open);
            } catch (_) {
            }
            fallbackKey = null;
        }
        // Une ligne Keybinds reste dans les Contrôles : on ignore simplement ses appuis tant que l'accès est retiré
    }

    Events.on("keybindPressed", (id) => {
        if (id === KEYBIND_ID) open();
    });

    Events.on("nsx-admin:access", (raw) => {
        let access = {};
        try {
            access = typeof raw === "string" ? JSON.parse(raw) : raw || {};
        } catch (_) {
        }
        allowed = access.allowed === true;
        if (allowed && typeof access.key === "string" && access.key) bind(access.key);
        else unbind();
    });

    Events.on("resourceStop", (name) => {
        if (!name || name === RESOURCE) unbind();
    });

    try {
        Events.emitServer("nsx-admin:ready", "{}");
    } catch (_) {
    }
})();
