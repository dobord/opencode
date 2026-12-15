import { Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { useLanguage } from "@/runtime/i18n/language"
import type { View } from "./machine"
import type { MarketplaceTab } from "./toolbar"

export function MarketplaceEmpty(props: { view?: View; tab: MarketplaceTab; query: string; manageSources: () => void }) {
  const language = useLanguage()

  const addSource = () =>
    props.tab === "discover" && !props.view?.state.sources?.some((source) => source.enabled !== false)

  return (
    <Show when={props.view}>
      <div class="flex flex-col items-start gap-2 rounded border border-v2-border-border-base p-4">
        <p>
          {language.t(
            addSource()
              ? "marketplace.empty.discover"
              : props.query.trim()
                ? "marketplace.empty.search"
                : props.tab === "installed"
                  ? "marketplace.empty.installed"
                  : props.tab === "updates"
                    ? "marketplace.empty.updates"
                    : "marketplace.empty",
          )}
        </p>
        <Show when={props.tab === "discover" && (!props.query.trim() || addSource())}>
          <Button onClick={props.manageSources}>{language.t("marketplace.manageSources")}</Button>
        </Show>
      </div>
    </Show>
  )
}
