"use strict";
// nsx-staff (client)
// La touche n'existe que chez le staff : le serveur l'envoie après avoir vérifié la permission admin.noclip.
// Keybinds (ArcaneMP 1.20) ajoute une ligne dans Options > Contrôles, sous le nom du serveur, pour que
// chaque staff puisse changer F2 ; sans Keybinds, repli sur Key.bind avec la touche par défaut.
(() => {
    const RESOURCE = "nsx-staff";
    const KEYBIND_ID = "noclip";
    const VIEW_URL = "fw://resources/nsx-staff/dist/index.html";
    const LOCAL_COOLDOWN_MS = 350;

    const isNative = (value) => value !== null && value !== undefined && (typeof value === "object" || typeof value === "function");

    let access = { noclip: false };
    let noclip = false;
    let boundKey = null;      // touche de repli Key.bind
    let keybindDefined = false;
    let lastPress = 0;
    let view = -1;
    let pageReady = false;
    let shown = false;

    function notify(text) {
        try {
            Game.notify(text);
        } catch (_) {
        }
    }

    // ---------------------------------------------------------------- touche
    function toggle() {
        const now = Date.now();
        if (now - lastPress < LOCAL_COOLDOWN_MS) return;
        lastPress = now;
        Events.emitServer("nsx-staff:noclip-toggle", "{}");
    }

    function keybindsApi() {
        return typeof Keybinds !== "undefined" && isNative(Keybinds) && typeof Keybinds.define === "function" ? Keybinds : null;
    }

    function bindKey(key) {
        const api = keybindsApi();
        if (api) {
            try {
                api.define(KEYBIND_ID, { label: "Noclip (invisible)", category: "Staff", key });
                keybindDefined = true;
                return;
            } catch (error) {
                console.warn(`[${RESOURCE}] Keybinds.define a refusé "${key}" : ${error && error.message ? error.message : error}`);
            }
        }
        try {
            Key.bind(key, "down", toggle);
            boundKey = key;
        } catch (error) {
            console.warn(`[${RESOURCE}] Impossible d'associer la touche "${key}" : ${error && error.message ? error.message : error}`);
        }
    }

    function unbindKey() {
        if (keybindDefined) {
            const api = keybindsApi();
            for (const name of ["remove", "undefine", "delete"]) {
                if (api && typeof api[name] === "function") {
                    try {
                        api[name](KEYBIND_ID);
                    } catch (_) {
                    }
                    break;
                }
            }
            keybindDefined = false;
        }
        if (boundKey) {
            try {
                Key.unbind(boundKey, "down", toggle);
            } catch (_) {
                try {
                    Key.unbind(boundKey);
                } catch (_) {
                }
            }
            boundKey = null;
        }
    }

    Events.on("keybindPressed", (id) => {
        if (id === KEYBIND_ID && access.noclip) toggle();
    });

    // ---------------------------------------------------------------- bandeau
    function ensureView() {
        if (view >= 0) return view;
        try {
            view = Web.createView(VIEW_URL, { visible: false, focus: false, zIndex: 9 });
        } catch (_) {
            view = -1;
        }
        if (view < 0) return view;
        Web.on(view, "ready", () => {
            pageReady = true;
            pushPage();
        });
        return view;
    }

    function pushPage() {
        if (view < 0 || !pageReady) return;
        try {
            Web.emit(view, "nsx-staff:state", { noclip, hints: access.hints || [] });
        } catch (_) {
        }
    }

    function menuOpen() {
        try {
            const state = Game._menuPagesState();
            if (state && typeof state === "object") return Boolean(state.open || state.fieldGuideTransition || state.inMenuTransition);
        } catch (_) {
        }
        return false;
    }

    function updateVisibility() {
        const want = noclip && access.noclip && access.indicator !== false && !menuOpen();
        if (want === shown) return;
        if (want && ensureView() < 0) return;
        shown = want;
        try {
            if (want) Web.showView(view);
            else Web.hideView(view);
        } catch (_) {
        }
    }

    setInterval(updateVisibility, 200);

    // ---------------------------------------------------------------- serveur
    function parse(raw) {
        try {
            return typeof raw === "string" ? JSON.parse(raw) : raw || {};
        } catch (_) {
            return {};
        }
    }

    Events.on("nsx-staff:access", (raw) => {
        const next = parse(raw);
        unbindKey();
        access = next && next.noclip ? next : { noclip: false };
        if (access.noclip) {
            bindKey(String(access.key || "f2"));
            if (access.indicator !== false) ensureView();
        } else {
            noclip = false;
        }
        pushPage();
        updateVisibility();
    });

    Events.on("nsx-staff:noclip", (raw) => {
        const enabled = parse(raw).enabled === true;
        if (enabled === noclip) return;
        noclip = enabled;
        pushPage();
        updateVisibility();
        // notify(enabled ? "Noclip activé : vous êtes invisible pour les autres joueurs." : "Noclip désactivé : vous êtes de nouveau visible.");
    });

    Events.on("nsx-staff:notice", (raw) => {
        const text = String(parse(raw).text || "");
        if (text) notify(text);
    });

    Events.on("resourceStop", (name) => {
        if (name && name !== RESOURCE) return;
        unbindKey();
        if (view >= 0) {
            try {
                Web.destroyView(view);
            } catch (_) {
            }
        }
        view = -1;
    });

    Events.emitServer("nsx-staff:ready", "{}");
})();
