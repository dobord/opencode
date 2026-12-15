import { For, type JSX } from "solid-js"
import { Button } from "@opencode/ui/button"
import { useLanguage } from "@/runtime/i18n/language"

const tabs = ["discover", "installed", "updates", "sources"] as const

export type MarketplaceTab = (typeof tabs)[number]

export function MarketplaceToolbar(props: {
  tab: MarketplaceTab
  select: (tab: MarketplaceTab) => void
  children: JSX.Element
}) {
  const language = useLanguage()

  return (
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div role="group" aria-label={language.t("marketplace.title")} class="flex flex-wrap gap-1">
        <For each={tabs}>
          {(tab) => (
            <Button
              aria-pressed={props.tab === tab}
              variant={props.tab === tab ? "neutral" : "ghost-muted"}
              onClick={() => props.select(tab)}
            >
              {language.t(`marketplace.tab.${tab}`)}
            </Button>
          )}
        </For>
      </div>
      <div class="flex flex-wrap gap-1">{props.children}</div>
    </div>
  )
}
