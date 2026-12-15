import { Plugin } from "@opencode/plugin/tui"
import { errorMessage } from "../../util/error"
import { Schema } from "effect"
import { onCleanup, onMount } from "solid-js"
import { openMarketplaceBackground } from "./marketplace-background"
import { manageMarketplaceSource, promptMarketplaceSource } from "./marketplace-sources"
import { reviewMarketplaceInstall, selectMarketplace, selectMarketplacePackage } from "./marketplace-dialog"

async function open(context: Plugin.Context) {
  const client = context.client.experimental.marketplace
  const location = context.location ?? context.data.location.default()
  try {
    const background = await client.operations.list({ location }).then(
      () => true,
      (error: unknown) => {
        if (
          Schema.is(Schema.Struct({ _tag: Schema.Literal("ServiceUnavailableError") }))(error) ||
          Schema.is(
            Schema.Struct({
              name: Schema.Literal("ClientError"),
              cause: Schema.Struct({ status: Schema.Literals([404, 503]) }),
            }),
          )(error)
        )
          return false
        throw error
      },
    )
    if (background) return await openMarketplaceBackground(context)
    for (;;) {
      const view = await client.get({ location })
      const expected_revision = view.state.revision ?? 0
      const selected = await selectMarketplace(context, view, [
        { title: "Refresh catalogs", value: "refresh", category: "Actions" },
        { title: "Add catalog source", value: "source-add", category: "Actions" },
        { title: "Manage catalog sources", value: "sources", category: "Actions" },
        { title: "Update all packages", value: "update-all", category: "Actions" },
        { title: "Export profile", value: "profile", category: "Actions" },
        { title: "Prune unused cache", value: "prune", category: "Actions" },
      ])
      if (!selected) return
      if (selected === "refresh") {
        const refreshed = await client.refresh({ location })
        if (refreshed.errors.length)
          await context.ui.dialog.alert({
            title: "Catalog errors",
            message: refreshed.errors.map((error) => `${error.source.name}: ${error.message}`).join("\n"),
          })
        continue
      }
      if (selected === "profile") {
        await context.ui.dialog.alert({
          title: "Marketplace profile",
          message: JSON.stringify(await client.profileExport({ location }), null, 2),
        })
        continue
      }
      if (selected === "prune") {
        await client.cachePrune({ location })
        continue
      }
      const result = await (async () => {
        if (selected === "source-add") {
          const url = await promptMarketplaceSource(context)
          if (!url) return
          return client.sourceAdd({ location, expected_revision, url, trust: "community" })
        }
        if (selected === "sources") {
          const command = await manageMarketplaceSource(context, view)
          if (!command) return
          if (command.kind === "source-remove")
            return client.sourceRemove({ location, expected_revision, id: command.id })
          return client.sourceToggle({ location, expected_revision, id: command.id, enabled: command.enabled })
        }
        if (selected === "update-all") return client.updateAll({ location, expected_revision })
        const listing = view.listings.find((listing) => `item:${listing.key}` === selected)
        if (!listing) return
        const installed = view.state.installed?.[listing.key]
        const action = await selectMarketplacePackage(context, listing, installed, installed ? "Update" : "Install")
        if (!action) return
        if (action === "uninstall") return client.uninstall({ location, expected_revision, key: listing.key })
        if (action === "toggle")
          return client.toggle({
            location,
            expected_revision,
            key: listing.key,
            component: "package",
            enabled: installed?.enabled === false,
          })
        if (action.startsWith("skill:")) {
          const id = action.slice(6)
          return client.toggle({
            location,
            expected_revision,
            key: listing.key,
            component: "skill",
            id,
            enabled: installed?.disabled_skills?.includes(id) === true,
          })
        }
        if (action.startsWith("mcp:")) {
          const id = action.slice(4)
          return client.toggle({
            location,
            expected_revision,
            key: listing.key,
            component: "mcp",
            id,
            enabled: installed?.disabled_mcp?.includes(id) === true,
          })
        }
        const plan = await client.plan({ location, key: listing.key })
        if (!plan.ok) throw new Error(plan.message)
        const review =
          plan.requires_confirmation ??
          (plan.trust_warning || plan.conflicts.length > 0 || !!listing.item.setup?.length)
        if (review && !(await reviewMarketplaceInstall(context, plan, listing.item.name))) return
        return client.install(
          {
            location,
            expected_revision,
            expected_fingerprint: plan.fingerprint,
            key: listing.key,
            force: plan.conflicts.length > 0,
            accept_untrusted: plan.trust_warning,
          },
          { signal: AbortSignal.timeout(360_000) },
        )
      })()
      if (result && !result.ok) await context.ui.dialog.alert({ title: "Marketplace", message: result.message })
    }
  } catch (error) {
    await context.ui.dialog.alert({ title: "Marketplace", message: errorMessage(error) })
  }
}

function Commands(props: { context: Plugin.Context }) {
  const lifetime = new AbortController()
  onCleanup(() => lifetime.abort())
  onMount(() => {
    void (async () => {
      for await (const event of props.context.client.event.subscribe({
        types: ["marketplace.operation.updated"],
        signal: lifetime.signal,
      })) {
        if (event.type !== "marketplace.operation.updated") continue
        const operation = event.data.operation
        if (operation.status === "queued" || operation.status === "running" || operation.status === "cancelling")
          continue
        props.context.ui.toast.show({
          title: "Marketplace",
          message:
            operation.status === "failed"
              ? operation.error.message
              : operation.status === "succeeded" && operation.result.plan?.ok
                ? "Review required. Open the package or Marketplace operations to continue."
                : `${operation.kind}: ${operation.status}. Open Marketplace operations for details.`,
          variant:
            operation.status === "failed"
              ? "error"
              : operation.warnings?.length || operation.outcomes?.some((outcome) => outcome.status === "failed")
                ? "warning"
                : "success",
        })
      }
    })().catch((error) => {
      if (!lifetime.signal.aborted)
        props.context.ui.toast.show({ title: "Marketplace", message: errorMessage(error), variant: "error" })
    })
  })
  props.context.keymap.layer(() => ({
    mode: "global",
    commands: [
      {
        id: "marketplace.open",
        title: "Marketplace",
        group: "System",
        slash: { name: "marketplace" },
        palette: true,
        run: () => open(props.context),
      },
    ],
  }))
  return null
}

export default Plugin.define({
  id: "opencode.marketplace",
  setup(context) {
    context.ui.slot({ append: "app", render: () => <Commands context={context} /> })
  },
})
