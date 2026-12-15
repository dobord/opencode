import type { Plugin } from "@opencode/plugin/tui"
import type { Marketplace } from "@opencode/schema/marketplace"
import { selectMarketplaceSource } from "./marketplace-dialog"

export async function promptMarketplaceSource(context: Plugin.Context) {
  const url = await context.ui.dialog.prompt({
    title: "Add catalog source",
    placeholder: "Repository URL, catalog JSON URL, or path on the server",
  })

  return url?.trim() || undefined
}

export async function manageMarketplaceSource(context: Plugin.Context, view: Marketplace.View) {
  if (!view.state.sources?.length) {
    await context.ui.dialog.alert({
      title: "Catalog sources",
      message: "No catalog sources added yet. Choose Add catalog source to get started.",
    })
    return
  }

  const id = await selectMarketplaceSource(context, view)
  const source = view.state.sources.find((source) => source.id === id)

  if (!source) return
  const action = await context.ui.dialog.select({
    title: source.name,
    options: [
      { title: source.enabled === false ? "Enable" : "Disable", value: "toggle" },
      { title: "Remove source", value: "remove" },
    ],
  })

  if (action === "toggle") return { kind: "source-toggle" as const, id: source.id, enabled: source.enabled === false }
  if (action !== "remove") return
  if (
    await context.ui.dialog.confirm({
      title: `Remove ${source.name}?`,
      message: "This removes the catalog from discovery and updates. Installed extensions stay installed.",
    })
  )
    return { kind: "source-remove" as const, id: source.id }
}
