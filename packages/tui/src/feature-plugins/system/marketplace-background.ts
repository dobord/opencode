import type { Plugin } from "@opencode/plugin/tui"
import type { MarketplaceOperation } from "@opencode/schema/marketplace-operation"
import { uuid } from "@opencode/util/uuid"
import { manageMarketplaceSource, promptMarketplaceSource } from "./marketplace-sources"
import { reviewMarketplaceInstall, selectMarketplace, selectMarketplacePackage } from "./marketplace-dialog"

export async function openMarketplaceBackground(context: Plugin.Context) {
  const client = context.client.experimental.marketplace
  const location = context.location ?? context.data.location.default()
  const submit = async (command: MarketplaceOperation.Command) => {
    const operation = await client.operations.create({ location, request_id: uuid(), command })
    context.ui.toast.show({
      title: "Marketplace",
      message: `Queued ${operation.kind}: ${operation.id}. Open Marketplace operations to follow it.`,
      variant: "info",
    })
  }
  for (;;) {
    const [view, operations] = await Promise.all([client.snapshot({ location }), client.operations.list({ location })])
    const selected = await selectMarketplace(context, view, [
      { title: "Operations and prepared plans", value: "operations", category: "Actions" },
      { title: "Refresh catalogs", value: "refresh", category: "Actions" },
      { title: "Add catalog source", value: "source-add", category: "Actions" },
      { title: "Manage catalog sources", value: "sources", category: "Actions" },
      { title: "Update all packages", value: "update-all", category: "Actions" },
      { title: "Prune unused cache", value: "prune", category: "Actions" },
      { title: "Export profile", value: "profile", category: "Actions" },
    ])
    if (!selected) return
    if (selected === "profile") {
      await context.ui.dialog.alert({
        title: "Marketplace profile",
        message: JSON.stringify(await client.profileExport({ location }), null, 2),
      })
      continue
    }
    if (selected === "operations") {
      const id = await context.ui.dialog.select({
        title: "Marketplace operations",
        options: operations.toReversed().map((operation) => ({
          title: operation.kind,
          value: operation.id,
          description: operation.target ?? operation.id,
          footer:
            operation.status === "running"
              ? `${operation.phase}${operation.progress ? ` ${operation.progress.completed}/${operation.progress.total ?? "?"} ${operation.progress.unit}` : ""}`
              : operation.status,
        })),
      })
      if (!id) continue
      const operation = await client.operations.get({ location, id })
      if (operation.status === "succeeded" && operation.result.plan?.ok && operation.result.fingerprint) {
        const plan = operation.result.plan
        if (
          !operations.some((other) => other.target === operation.target && other.id > operation.id) &&
          (await reviewMarketplaceInstall(
            context,
            plan,
            view.listings.find((listing) => listing.key === plan.key)?.item.name,
          ))
        )
          await submit({
            kind: "install",
            key: plan.key,
            expected_fingerprint: operation.result.fingerprint,
            force: plan.conflicts.length > 0,
            accept_untrusted: plan.trust_warning,
          })
        continue
      }
      if (
        operation.status === "queued" ||
        (operation.status === "running" && !["applying", "refreshing-config"].includes(operation.phase))
      ) {
        if (
          await context.ui.dialog.confirm({
            title: "Cancel operation?",
            message: `${operation.kind}: ${operation.target ?? operation.id}`,
          })
        )
          await client.operations.cancel({ location, id })
        continue
      }
      await context.ui.dialog.alert({
        title: "Marketplace operation",
        message: [
          `${operation.kind}: ${operation.status}`,
          operation.target,
          operation.status === "failed" ? operation.error.message : undefined,
          ...(operation.warnings ?? []),
          ...(operation.outcomes ?? []).map((outcome) =>
            outcome.status === "failed" ? `${outcome.key}: ${outcome.error.message}` : `${outcome.key}: completed`,
          ),
        ]
          .filter(Boolean)
          .join("\n"),
      })
      continue
    }
    if (selected === "refresh") {
      await submit({ kind: "refresh" })
      continue
    }
    if (selected === "prune") {
      await submit({ kind: "prune" })
      continue
    }
    if (selected === "update-all") {
      await submit({ kind: "update-all" })
      continue
    }
    if (selected === "source-add") {
      const url = await promptMarketplaceSource(context)
      if (url) await submit({ kind: "source-add", url, trust: "community" })
      continue
    }
    if (selected === "sources") {
      const command = await manageMarketplaceSource(context, view)
      if (command) await submit(command)
      continue
    }
    const listing = view.listings.find((listing) => `item:${listing.key}` === selected)
    if (!listing) continue
    const installed = view.state.installed?.[listing.key]
    const latest = operations
      .filter((operation) => operation.target === listing.key)
      .toSorted((a, b) => b.id.localeCompare(a.id))[0]
    const prepared =
      latest?.status === "succeeded" && latest.result.plan?.ok && latest.result.fingerprint
        ? { plan: latest.result.plan, fingerprint: latest.result.fingerprint }
        : undefined
    const action = await selectMarketplacePackage(
      context,
      listing,
      installed,
      prepared ? "Review installation" : installed ? "Update" : "Install",
    )
    if (action === "install") {
      if (!prepared) await submit({ kind: "prepare-install", key: listing.key, apply_if_ready: true })
      if (prepared && (await reviewMarketplaceInstall(context, prepared.plan, listing.item.name)))
        await submit({
          kind: "install",
          key: listing.key,
          expected_fingerprint: prepared.fingerprint,
          force: prepared.plan.conflicts.length > 0,
          accept_untrusted: prepared.plan.trust_warning,
        })
    }
    if (action === "uninstall") await submit({ kind: "uninstall", key: listing.key })
    if (action === "toggle")
      await submit({ kind: "toggle", key: listing.key, component: "package", enabled: installed?.enabled === false })
    if (action?.startsWith("skill:"))
      await submit({
        kind: "toggle",
        key: listing.key,
        component: "skill",
        id: action.slice(6),
        enabled: installed?.disabled_skills?.includes(action.slice(6)) === true,
      })
    if (action?.startsWith("mcp:"))
      await submit({
        kind: "toggle",
        key: listing.key,
        component: "mcp",
        id: action.slice(4),
        enabled: installed?.disabled_mcp?.includes(action.slice(4)) === true,
      })
  }
}
