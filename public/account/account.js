"use strict";

// Account page: sign in with GitHub, manage API keys. No dependencies.
// Everything that comes from the server (logins, key names...) is inserted with textContent / createElement,
// never as HTML. The full key of a new API key only lives in the DOM until the person dismisses it:
// it is not stored anywhere (no web storage, no URL).

const AVATAR_PREFIX = "https://avatars.githubusercontent.com/";
const app = document.getElementById("app");

function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function button(label, onClick, className) {
    const node = el("button", label, className);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
}

function notice(text, ok) {
    const node = el("p", text, ok ? "notice ok" : "notice");
    node.setAttribute("role", "status");
    return node;
}

function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleString();
}

// Same-origin request; the browser adds the Origin header that the server checks on POST/DELETE
async function request(path, options = {}) {
    const headers = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    return fetch(path, { method: options.method || "GET", headers, body: options.body, credentials: "same-origin" });
}

function show(...nodes) {
    app.replaceChildren(...nodes);
}

function renderSignedOut() {
    const nodes = [];
    if (new URLSearchParams(window.location.search).get("error") === "login") {
        nodes.push(notice("Sign in failed. Please try again."));
    }
    nodes.push(el("p", "Sign in with your GitHub account to create and manage your API keys. No GitHub permissions are requested: only your public profile is read."));
    const link = el("a", "Sign in with GitHub", "button");
    link.href = "/auth/github";
    nodes.push(link);
    show(...nodes);
}

function renderProfile(user) {
    const profile = el("div", undefined, "profile");
    if (typeof user.avatarUrl === "string" && user.avatarUrl.startsWith(AVATAR_PREFIX)) {
        const avatar = el("img", undefined, "avatar");
        avatar.src = user.avatarUrl;
        avatar.alt = "";
        avatar.width = 48;
        avatar.height = 48;
        profile.append(avatar);
    }
    profile.append(el("strong", user.login), el("span", user.role, "role"));
    return profile;
}

function renderKeyItem(key, onRevoked) {
    const item = el("li");
    const info = el("div", undefined, "key-info");
    info.append(
        el("strong", key.name),
        el("code", `${key.prefix}...`),
        el("span", `Created ${formatDate(key.createdAt)} - Last used ${key.lastUsedAt ? formatDate(key.lastUsedAt) : "never"}`, "key-meta"),
    );
    const revoke = button("Revoke", async () => {
        if (!window.confirm(`Revoke the key "${key.name}"? Anything using it will stop working.`)) return;
        const res = await request(`/account/keys/${encodeURIComponent(key.id)}`, { method: "DELETE" });
        if (res.status === 401) return init();
        onRevoked(res.ok || res.status === 404 ? undefined : "Could not revoke the key. Try again.");
    }, "danger");
    item.append(info, revoke);
    return item;
}

function renderSignedIn(user) {
    const message = el("div");
    const list = el("ul", undefined, "keys");
    const newKeyBox = el("div");

    async function loadKeys(errorText) {
        message.replaceChildren(...(errorText ? [notice(errorText)] : []));
        const res = await request("/account/keys");
        if (res.status === 401) return init();
        if (!res.ok) {
            list.replaceChildren(notice("Could not load your keys."));
            return undefined;
        }
        const { keys } = await res.json();
        list.replaceChildren(...(keys.length ? keys.map((key) => renderKeyItem(key, loadKeys)) : [el("li", "You have no API keys yet.")]));
        return undefined;
    }

    // The key is shown once; "I saved it" removes it from the page
    function showNewKey(fullKey) {
        const code = el("code", fullKey);
        const copy = button("Copy", () => {
            navigator.clipboard.writeText(fullKey).then(
                () => { copy.textContent = "Copied"; },
                () => { copy.textContent = "Copy failed: select the key and copy it by hand"; },
            );
        });
        const saved = button("I saved it", () => newKeyBox.replaceChildren());
        newKeyBox.replaceChildren(el("div", undefined, "new-key"));
        newKeyBox.firstChild.append(
            el("strong", "Your new API key"),
            el("p", "Copy it now. It will not be shown again."),
            code,
            copy,
            document.createTextNode(" "),
            saved,
        );
    }

    const input = el("input");
    input.type = "text";
    input.maxLength = 50;
    input.required = true;
    input.placeholder = "Key name (max. 50 characters)";
    input.setAttribute("aria-label", "Key name");
    const create = el("button", "Create key");
    create.type = "submit";
    const form = el("form", undefined, "create");
    form.append(input, create);
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        create.disabled = true;
        try {
            const res = await request("/account/keys", { method: "POST", body: JSON.stringify({ name }) });
            if (res.status === 401) return await init();
            if (res.status === 201) {
                const created = await res.json();
                input.value = "";
                showNewKey(created.key);
                return await loadKeys();
            }
            const text = res.status === 409 ? "You reached the limit of 5 active keys. Revoke one first." : "Could not create the key. Check the name and try again.";
            message.replaceChildren(notice(text));
        } finally {
            create.disabled = false;
        }
        return undefined;
    });

    const signOut = button("Sign out", async () => {
        await request("/auth/logout", { method: "POST" });
        await init();
    });
    const deleteAccount = button("Delete account", async () => {
        if (!window.confirm("Delete your account and all your API keys? This cannot be undone.")) return;
        const res = await request("/account", { method: "DELETE" });
        if (!res.ok && res.status !== 401) return message.replaceChildren(notice("Could not delete the account. Try again."));
        return init();
    }, "danger");
    const actions = el("div", undefined, "actions");
    actions.append(signOut, deleteAccount);

    show(renderProfile(user), el("h2", "API keys"), el("p", "Send a key in the x-api-key header. Revoke it at any time."), message, list, newKeyBox, form, actions);
    return loadKeys();
}

async function init() {
    try {
        const res = await request("/auth/me");
        if (res.status === 401) return renderSignedOut();
        if (!res.ok) return show(notice("Something went wrong. Try again later."));
        return await renderSignedIn(await res.json());
    } catch {
        return show(notice("Could not reach the server. Try again later."));
    }
}

init();
