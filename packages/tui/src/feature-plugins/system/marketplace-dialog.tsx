import type { ScrollBoxRenderable } from "@opentui/core"
import type { Plugin } from "@opencode/plugin/tui"
import type { Marketplace } from "@opencode/schema/marketplace"
import { createSignal } from "solid-js"
import { Keymap } from "../../context/keymap"
import { useTheme } from "../../context/theme"
import { tint } from "../../theme/color"
import { DialogButtons, DialogHeader, DialogLayout } from "../../ui/dialog"
import { DialogSelect, type DialogSelectOption } from "../../ui/dialog-select"
import { useTerminalDimensions } from "../../util/terminal-dimensions"

export function selectMarketplace(
  context: Plugin.Context,
  view: Marketplace.View,
  actions: DialogSelectOption<string>[],
) {
  return selectMarketplaceList(
    context,
    "Marketplace",
    (success) => [
      ...actions,
      ...view.listings.map((listing) => {
        const installed = view.state.installed?.[listing.key]
        const status =
          listing.status === "update"
            ? "Update available"
            : installed?.enabled === false
              ? "Disabled"
              : installed
                ? success("Installed")
                : undefined
        return {
          title: listing.item.name,
          value: `item:${listing.key}`,
          searchText: `${listing.item.name} ${listing.item.description} ${listing.source.name} ${listing.item.kind}`,
          category: "Packages",
          footer: status,
          searchFooter: status,
        }
      }),
    ],
    "Search packages or actions",
  )
}

export function selectMarketplaceSource(context: Plugin.Context, view: Marketplace.View) {
  return selectMarketplaceList(context, "Catalog sources", (success) =>
    (view.state.sources ?? []).map((source) => {
      const status =
        view.source_status?.find((status) => status.id === source.id)?.status ??
        (source.enabled === false ? "disabled" : "enabled")
      return {
        title: source.name,
        description: source.reference ?? source.url,
        value: source.id,
        footer: status === "ready" ? success(status) : status,
      }
    }),
  )
}

function selectMarketplaceList(
  context: Plugin.Context,
  title: string,
  options: (success: (label: string) => DialogSelectOption<string>["footer"]) => DialogSelectOption<string>[],
  placeholder?: string,
) {
  return new Promise<string | undefined>((resolve) => {
    context.ui.dialog.show(
      () => {
        const theme = useTheme().surface("dialog")
        // Legacy themes can use vivid ANSI green for success. Mix in the
        // dialog's body ink so the status stays legible on light rows.
        const successColor = tint(theme.text.base, theme.text.feedback.success.base, 0.4)
        return (
          <DialogSelect
            title={title}
            placeholder={placeholder}
            options={options((label) => (
              <span style={{ fg: successColor }}>{label}</span>
            ))}
            onSelect={(option) => {
              resolve(option.value)
              context.ui.dialog.clear()
            }}
          />
        )
      },
      () => resolve(undefined),
    )
  })
}

export async function selectMarketplacePackage(
  context: Plugin.Context,
  listing: Marketplace.Listing,
  installed: Marketplace.Installed | undefined,
  action: string,
) {
  const unverified = listing.source.trust !== "verified" && listing.source.trust !== "official"
  const skills = listing.installed_components?.skills ?? listing.item.install.skills?.items ?? []

  for (;;) {
    const choice = await context.ui.dialog.select({
      title: listing.item.name,
      options: [
        {
          title: action,
          value: "install",
          footer: unverified && listing.item.install.plugins?.length ? "Unverified code" : undefined,
        },
        { title: "Read description and setup", value: "details" },
        ...(installed
          ? [
              { title: installed.enabled === false ? "Enable package" : "Disable package", value: "toggle" },
              ...skills.map((skill) => ({
                title: `${installed.disabled_skills?.includes(skill.id) ? "Enable" : "Disable"} ${skill.name}`,
                description: skill.description,
                value: `skill:${skill.id}`,
                category: "Skills",
              })),
              ...(listing.installed_components?.mcp ?? Object.keys(listing.item.install.mcp ?? {})).map((name) => ({
                title: `${installed.disabled_mcp?.includes(name) ? "Enable" : "Disable"} ${name}`,
                value: `mcp:${name}`,
                category: "MCP servers",
              })),
              { title: "Uninstall", value: "uninstall", category: "Manage package" },
            ]
          : []),
      ],
    })
    if (choice !== "details") return choice
    await marketplaceMessage(
      context,
      listing.item.name,
      [
        `${listing.item.kind} · ${listing.item.version} · ${listing.source.name} · ${listing.source.trust ?? "community"}`,
        listing.item.description,
        ...(listing.item.setup ?? []),
        ...skills.map((skill) => (skill.description ? `${skill.name}\n${skill.description}` : skill.name)),
      ].join("\n\n"),
    )
  }
}

export function reviewMarketplaceInstall(
  context: Plugin.Context,
  plan: Extract<Marketplace.PlanResult, { ok: true }>,
  name = "Review installation",
) {
  return marketplaceMessage(
    context,
    name,
    [
      plan.summary,
      ...(plan.trust_warning ? ["This catalog is not verified. Extensions can execute code on your computer."] : []),
      ...(plan.setup ?? []),
      ...plan.conflicts.map((conflict) => `Replace existing setting: ${conflict.path}`),
      ...plan.permissions,
    ].join("\n\n"),
    "Confirm installation",
  )
}

function marketplaceMessage(context: Plugin.Context, title: string, message: string, confirm?: string) {
  return new Promise<boolean>((resolve) => {
    context.ui.dialog.show(
      () => {
        const theme = useTheme().surface("dialog")
        const dimensions = useTerminalDimensions()
        const [active, setActive] = createSignal(0)
        let scroll: ScrollBoxRenderable
        const height = () => Math.max(1, Math.min(12, dimensions().height - 7))
        const done = () => {
          resolve(true)
          context.ui.dialog.clear()
        }
        const buttons = [
          ...(confirm ? [{ label: "Cancel", run: () => context.ui.dialog.clear() }] : []),
          { label: confirm ?? "Back", run: done },
        ]
        const move = () => setActive((index) => (index + 1) % buttons.length)
        Keymap.createLayer(() => ({
          mode: "modal",
          commands: [
            { bind: "return", title: "Choose an action", group: "Marketplace", run: () => buttons[active()]?.run() },
            { bind: "tab", title: "Next action", group: "Marketplace", run: move },
            { bind: "shift+tab", title: "Previous action", group: "Marketplace", run: move },
            { bind: "left", title: "Previous action", group: "Marketplace", run: move },
            { bind: "right", title: "Next action", group: "Marketplace", run: move },
            { bind: "up", title: "Scroll up", group: "Marketplace", run: () => scroll?.scrollBy(-1) },
            { bind: "down", title: "Scroll down", group: "Marketplace", run: () => scroll?.scrollBy(1) },
            { bind: "pageup", title: "Previous page", group: "Marketplace", run: () => scroll?.scrollBy(-height()) },
            { bind: "pagedown", title: "Next page", group: "Marketplace", run: () => scroll?.scrollBy(height()) },
          ],
        }))
        return (
          <DialogLayout
            header={<DialogHeader title="Marketplace" />}
            buttons={
              <DialogButtons
                buttons={buttons}
                active={active()}
                onActive={setActive}
                hints={[{ title: "scroll", key: "↑/↓" }]}
              />
            }
          >
            <scrollbox ref={(value) => (scroll = value)} maxHeight={height()}>
              <text fg={theme.text.base} wrapMode="word">{`${title}\n\n${message}`}</text>
            </scrollbox>
          </DialogLayout>
        )
      },
      () => resolve(false),
    )
    context.ui.dialog.set({ size: "large", centered: true })
  })
}
