const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const machine = require("./machine");
const api = require("./requests");

const pageSize = 24;
const body = Object.freeze({ size: 13, lineHeight: 20, color: "text-muted", wrap: true });
const title = Object.freeze({ size: 13, lineHeight: 20, weight: "medium", wrap: true, dir: "auto" });

module.exports = plugin.defineWindow((ctx) => {
    const App = ctx.GetService("App");
    const Dialog = ctx.GetService("Dialog");
    const I18n = ctx.GetService("I18n");
    const Layout = ctx.GetService("Layout");
    const Server = ctx.GetService("Server");
    const Servers = ctx.GetService("Servers");
    const System = ctx.GetService("System");
    const Theme = ctx.GetService("Theme");
    const Toast = ctx.GetService("Toast");
    const changed = ctx.CreateSignal();
    const catalogChanged = ctx.CreateSignal();
    const operationsChanged = ctx.CreateSignal();
    const search = ctx.CreateEditor("");
    const t = (key, values) => I18n.T(key, values);
    let requestState = { type: "idle", server: null };
    let section = "catalog";
    let installedOnly = false;
    let limit = pageSize;

    function dispatch(event) {
        const next = machine.step(requestState, event);
        if (next === requestState) return;
        requestState = next;
        changed.Fire();
    }

    function reload() {
        catalogChanged.Fire();
        operationsChanged.Fire();
    }

    const showing = () => App.Route().settingsPage === "marketplace.settings";
    const active = (op) => ["queued", "running", "cancelling"].includes(op.status);
    const cancelable = (op) => op.status === "queued" ||
        (op.status === "running" && !["applying", "refreshing-config"].includes(op.phase));

    App.RouteChanged.Connect(() => {
        const server = showing() ? Servers.Current() : null;
        if (requestState.server !== server) {
            dispatch({ type: "target", server });
            if (server) reload();
        }
    });
    Server.Connected.Connect((connected) => {
        if (connected && showing()) reload();
    });
    Server.OnEvent("marketplace.operation.updated").Connect((event) => {
        if (!showing()) return;
        const op = event.data.operation;
        operationsChanged.Fire();
        if (active(op)) return;
        catalogChanged.Fire();
        if (op.status === "failed") Toast.Error(t("operationError"), op.error.message);
        if (op.status === "succeeded" && (op.warnings?.length || op.outcomes?.some((part) => part.status === "failed"))) {
            Toast.Info(t("operationWarnings"), t(`operation.${op.kind}`));
        }
    });
    search.Changed.Connect(() => {
        limit = pageSize;
        changed.Fire();
    });

    function selectSection(item) {
        section = item;
        limit = pageSize;
        if (item === "operations") operationsChanged.Fire();
        changed.Fire();
    }

    // Keep requests pinned to the server selected when the action was pressed.
    // The host may switch servers while a plan or confirmation is open.
    async function run(server, action) {
        if (!showing() || server !== Servers.Current() || !Server.CanWrite()) return;
        dispatch({ type: "target", server });
        const id = System.RandomId();
        dispatch({ type: "start", server, request: id });
        const current = () => requestState.request === id && showing() && Servers.Current() === server;
        if (!current()) return;
        const request = (method, path, data) => {
            if (!current()) throw new Error(t("loadError"));
            return Server.RequestAsync(method, path, data, { server, timeout: 300 });
        };
        try {
            await action(request, id, current);
        } catch (error) {
            if (current()) Toast.Error(t("operationError"), error.message);
        } finally {
            if (current()) reload();
            dispatch({ type: "finish", request: id });
        }
    }

    function approve(plan, name) {
        const notes = [
            plan.summary,
            plan.trust_warning ? t("reviewTrust") : "",
            plan.setup?.length ? `${t("reviewSetup")}\n${plan.setup.join("\n")}` : "",
            plan.permissions.length ? `${t("reviewPermissions")}\n${plan.permissions.join("\n")}` : "",
            plan.conflicts.length ? `${t("reviewConflicts")}\n${plan.conflicts.map((item) => item.path).join("\n")}` : "",
        ].filter(Boolean);
        return Dialog.ConfirmAsync({
            title: `${t("review")}: ${name}`,
            body: notes.join("\n\n"),
            confirmLabel: t(plan.action),
        });
    }

    async function submit(request, id, current, catalog, command, name) {
        const result = await api.submit(
            request, (part) => Server.EncodeUri(part), command, catalog.state.revision ?? 0, id,
            (plan) => current() && approve(plan, name),
        );
        if (!result || !current()) return;
        if (result.operation) {
            Toast.Info(t("title"), t("queued", { operation: t(`operation.${result.operation.kind}`) }));
        } else {
            Toast.Success(t("operationDone"));
        }
    }

    function click(view, key, label, action, options) {
        return ui.button({ key, text: t(label), size: "small", onPress: view.Handler(action), ...options });
    }

    function controls(view, server, catalog, writable) {
        const command = (value) => () => run(server, (request, id, current) => submit(request, id, current, catalog, value));
        return ui.col({ w: "full", gap: 8 }, [
            ui.row({ gap: 6, wrap: true }, ["catalog", "sources", "operations"].map((item) =>
                click(view, `tab-${item}`, item, () => selectSection(item),
                    { pressed: section === item, variant: section === item ? "neutral" : "ghost" }),
            )),
            ui.row({ gap: 6, wrap: true }, [
                click(view, "refresh", "refresh", command({ kind: "refresh" }), { disabled: !writable }),
                click(view, "update-all", "updateAll", command({ kind: "update-all" }), { disabled: !writable }),
                click(view, "export", "export", () => run(server, async (request, _id, current) => {
                    const profile = api.assertOk(await request("POST", `${api.root}/profile`, {}));
                    if (!current()) return;
                    System.CopyText(JSON.stringify(profile, null, 2));
                    Toast.Success(t("copied"));
                }), { disabled: !writable }),
                click(view, "prune", "prune", command({ kind: "prune", max_age_days: 30 }), { disabled: !writable }),
            ]),
        ]);
    }

    function message(text, color) {
        return ui.text(text, { ...body, color: color ?? body.color });
    }

    function status(state) {
        const color = ["ready", "installed", "succeeded"].includes(state) ? "status-success" : "text-muted";
        return message(t(`status.${state}`), state === "failed" ? "status-danger" : color);
    }

    function card(key, name, subtitle, glyph, summary, actions) {
        return ui.col({ key, w: "full", gap: 8, pad: 12, radius: 8, fill: "surface-1" }, [
            ui.row({ w: "full", align: "center", gap: 10 }, [
                glyph,
                ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                    ui.text(name, title),
                    subtitle ? message(subtitle) : null,
                ]),
                summary,
            ]),
            actions,
        ]);
    }

    function installReview(view, server, catalog, operation, name, writable) {
        const plan = operation?.result?.plan;
        const fingerprint = operation?.result?.fingerprint;
        if (operation?.status !== "succeeded" || !plan?.ok || !fingerprint) return null;
        return click(view, "review", "review", () => run(server, async (request, id, current) => {
            if (!(await approve(plan, name)) || !current()) return;
            await submit(request, id, current, catalog, {
                kind: "install", key: plan.key, expected_fingerprint: fingerprint,
                force: plan.conflicts.length > 0, accept_untrusted: plan.trust_warning,
            }, name);
        }), { disabled: !writable, variant: "primary" });
    }

    async function managePackage(request, id, current, catalog, listing, installed) {
        const components = listing.installed_components;
        const choice = await Dialog.SelectAsync({
            title: listing.item.name,
            options: [
                { label: t(installed.enabled === false ? "enable" : "disable"), value: "package" },
                ...(components?.skills ?? []).map((skill) => ({
                    label: `${t(installed.disabled_skills?.includes(skill.id) ? "enable" : "disable")} · ${skill.name}`,
                    value: `skill:${skill.id}`,
                })),
                ...(components?.mcp ?? []).map((name) => ({
                    label: `${t(installed.disabled_mcp?.includes(name) ? "enable" : "disable")} · ${name}`,
                    value: `mcp:${name}`,
                })),
                { label: t("uninstall"), value: "uninstall" },
            ],
        });
        if (!choice || !current()) return;
        if (choice === "uninstall") {
            if (!(await Dialog.ConfirmAsync({
                title: t("uninstall"), body: t("uninstallBody", { name: listing.item.name }), destructive: true,
                confirmLabel: t("uninstall"),
            })) || !current()) return;
            await submit(request, id, current, catalog, { kind: "uninstall", key: listing.key });
            return;
        }
        const component = choice === "package" ? choice : choice.slice(0, choice.indexOf(":"));
        const componentId = component === "package" ? undefined : choice.slice(component.length + 1);
        const enabled = component === "package" ? installed.enabled === false :
            (component === "skill" ? installed.disabled_skills : installed.disabled_mcp)?.includes(componentId) === true;
        await submit(request, id, current, catalog, {
            kind: "toggle", key: listing.key, component, id: componentId, enabled,
        });
    }

    function packages(view, server, catalog, latest, writable, dark) {
        const needle = search.Text().trim().toLowerCase();
        const installed = catalog.state.installed ?? {};
        const rows = catalog.listings.filter((listing) =>
            (!installedOnly || installed[listing.key]) &&
            `${listing.item.name} ${listing.item.description} ${listing.item.kind} ${listing.source.name}`.toLowerCase().includes(needle),
        );
        const cards = rows.slice(0, limit).map((listing) => {
            const item = listing.item;
            const record = installed[listing.key];
            const op = latest.get(listing.key);
            const review = installReview(view, server, catalog, op, item.name, writable);
            const fallback = ui.icon("extensions", { size: 20, color: "icon-weak" });
            const preferred = dark ? "src-dark" : "src-light";
            const logo = item.icon?.[preferred] ?? item.icon?.[dark ? "src-light" : "src-dark"];
            const glyph = logo ? ui.image({ src: logo, w: 24, h: 24, fit: "contain", shrink: false }, [fallback]) : fallback;
            return card(listing.key, item.name, listing.source.name, glyph,
                status(record?.enabled === false ? "disabled" : listing.status ?? (record ? "installed" : "available")),
                ui.col({ gap: 8, w: "full" }, [
                    message(item.description),
                    op && active(op) ? status(op.status) : null,
                    ui.row({ gap: 6, wrap: true }, [
                        review ?? (!listing.orphaned ? click(view, "install", record ? "update" : "install",
                            () => run(server, (request, id, current) => submit(request, id, current, catalog, {
                                kind: "prepare-install", key: listing.key, apply_if_ready: true,
                            }, item.name)),
                            { disabled: !writable || (op && active(op)), variant: "primary" }) : null),
                        record ? click(view, "manage", "manage",
                            () => run(server, (request, id, current) => managePackage(request, id, current, catalog, listing, record)),
                            { disabled: !writable || (op && active(op)) }) : null,
                        click(view, "details", "details", () => Dialog.AlertAsync({
                            title: item.name, body: [item.description, item.version, ...(item.setup ?? [])].join("\n\n"),
                        })),
                    ]),
                ]));
        });
        return ui.col({ w: "full", gap: 8 }, [
            ui.row({ w: "full", gap: 8, wrap: true }, [
                ui.field({ key: "search", editor: search, grow: 1, minW: 175, label: t("search"), placeholder: t("search") }),
                click(view, "installed", "installedOnly", () => {
                    installedOnly = !installedOnly;
                    limit = pageSize;
                    changed.Fire();
                }, { pressed: installedOnly }),
            ]),
            ...cards,
            cards.length ? null : message(t("noPackages")),
            more(view, rows.length),
        ]);
    }

    function more(view, count) {
        if (count <= limit) return null;
        return click(view, "more", "more", () => {
            limit += pageSize;
            changed.Fire();
        });
    }

    function sources(view, server, catalog, latest, writable) {
        const statuses = new Map((catalog.source_status ?? []).map((entry) => [entry.id, entry]));
        const rows = catalog.state.sources ?? [];
        return ui.col({ w: "full", gap: 8 }, [
            click(view, "add-source", "addSource", () => run(server, async (request, id, current) => {
                const url = await Dialog.PromptAsync({ title: t("addSource"), placeholder: t("sourcePlaceholder") });
                if (!url?.trim() || !current()) return;
                await submit(request, id, current, catalog, { kind: "source-add", url: url.trim(), trust: "community" });
            }), { disabled: !writable, variant: "primary" }),
            rows.length ? null : message(t("noSources")),
            ...rows.map((source) => {
                const enabled = source.enabled !== false;
                const check = statuses.get(source.id);
                const op = latest.get(source.id);
                const disabled = !writable || (op && active(op));
                return card(source.id, source.name, source.reference ?? source.url, null,
                    status(enabled ? check?.status ?? "enabled" : "disabled"),
                    ui.col({ gap: 8 }, [
                        check?.message ? message(check.message, "status-danger") : null,
                        ui.row({ gap: 6, wrap: true }, [
                            click(view, "toggle", enabled ? "disable" : "enable", () => run(server, (request, id, current) =>
                                submit(request, id, current, catalog, { kind: "source-toggle", id: source.id, enabled: !enabled }),
                            ), { disabled }),
                            click(view, "remove", "remove", () => run(server, async (request, id, current) => {
                                if (!(await Dialog.ConfirmAsync({
                                    title: t("removeSource"), body: t("removeSourceBody", { name: source.name }),
                                    confirmLabel: t("remove"), destructive: true,
                                })) || !current()) return;
                                await submit(request, id, current, catalog, { kind: "source-remove", id: source.id });
                            }), { disabled }),
                        ]),
                    ]));
            }),
        ]);
    }

    function history(view, server, catalog, operations, latest, writable) {
        if (operations.status === "loading") return message(t("loading"));
        if (operations.status === "error") return message(t("operationsUnavailable"));
        const rows = operations.json ?? [];
        if (rows.length === 0) return message(t("noOperations"));
        const names = new Map([
            ...catalog.listings.map((item) => [item.key, item.item.name]),
            ...(catalog.state.sources ?? []).map((source) => [source.id, source.name]),
        ]);
        return ui.col({ w: "full", gap: 8 }, [
            ...rows.slice(-limit).reverse().map((op) => {
                const name = names.get(op.target) ?? op.target ?? "";
                const notes = [
                    op.error?.message, ...(op.warnings ?? []),
                    ...(op.outcomes ?? []).map((outcome) =>
                        `${names.get(outcome.key) ?? outcome.key}: ${outcome.error?.message ?? t(`status.${outcome.status}`)}`,
                    ),
                ].filter(Boolean);
                if (op.progress) notes.unshift(`${op.progress.completed}/${op.progress.total ?? "?"} ${op.progress.unit}`);
                const review = latest.get(op.target)?.id === op.id
                    ? installReview(view, server, catalog, op, name, writable) : null;
                return card(op.id, t(`operation.${op.kind}`), name, null, status(op.status), ui.col({ gap: 6 }, [
                    ...notes.map((note) => message(note)),
                    review,
                    cancelable(op) ? click(view, "cancel", "cancelOperation", () => run(server, async (request, _id, current) => {
                        if (!(await Dialog.ConfirmAsync({ title: t("cancelOperation"), body: t("cancelOperationBody") })) || !current()) return;
                        api.assertOk(await request("POST", `${api.operations}/${Server.EncodeUri(op.id)}/cancel`, {}));
                    }), { disabled: !writable }) : null,
                ]));
            }),
            more(view, rows.length),
        ]);
    }

    ctx.AddSettingsPage({
        id: "settings",
        title: t("title"),
        description: t("description"),
        icon: "extensions",
        entries: [
            { id: "settings", title: t("title"), keywords: "marketplace catalog packages extensions plugins skills mcp sources" },
        ],
        render: (view) => {
            const server = Servers.Current();
            if (!server) return message(t("loadError"), "status-danger");
            const catalog = Server.Resource(api.root, catalogChanged.Version(), { server });
            const operations = Server.Resource(api.operations, operationsChanged.Version(), { server });
            const canWrite = Server.CanWrite();
            const writable = canWrite && requestState.type !== "busy";
            const dark = Theme.IsDark();
            const version = `${server}:${catalog.generation}:${operations.generation}:${changed.Version()}:${canWrite}:${dark}:${I18n.Locale().id}`;
            return view.Memo("marketplace", version, () => {
                if (!catalog.json && catalog.status === "loading") return message(t("loading"));
                if (!catalog.json) {
                    return ui.col({ w: "full", gap: 8 }, [
                        message(catalog.error || t("loadError"), "status-danger"),
                        click(view, "retry", "retry", reload),
                    ]);
                }
                const data = catalog.json;
                const latest = new Map((operations.json ?? []).map((op) => [op.target, op]));
                return ui.col({ w: "full", gap: 12 }, [
                    controls(view, server, data, writable && catalog.status === "ready"),
                    catalog.status === "error" ? message(catalog.error || t("loadError"), "status-danger") : null,
                    canWrite ? null : message(t("readOnly")),
                    section === "sources" ? sources(view, server, data, latest, writable && catalog.status === "ready") :
                        section === "operations" ? history(view, server, data, operations, latest, writable) :
                            packages(view, server, data, latest, writable && catalog.status === "ready", dark),
                ]);
            });
        },
    });
    ctx.AddCommand({
        id: "open",
        title: t("title"),
        group: "Settings",
        slash: { name: "marketplace" },
        run: () => {
            selectSection("catalog");
            Layout.OpenSettings("marketplace.settings");
        },
    });
    ctx.AddCommand({
        id: "operations",
        title: t("operationsCommand"),
        group: "Settings",
        run: () => {
            selectSection("operations");
            Layout.OpenSettings("marketplace.settings");
        },
    });
});
