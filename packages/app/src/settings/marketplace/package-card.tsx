import { For, Show, createUniqueId, type JSX } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Switch } from "@opencode/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import type { Marketplace } from "@opencode/schema/marketplace"
import { MarketplaceLogo } from "./logo"
import type { Listing, Plan } from "./machine"
import "./package-card.css"

export function MarketplacePackageCard(props: {
  listing: Listing
  installed?: Marketplace.Installed
  busy: boolean
  reviewing?: boolean
  install: () => void
  uninstall: () => void
  toggle: (component: "package" | "skill" | "mcp", enabled: boolean, id?: string) => void
  children?: JSX.Element
}) {
  const language = useLanguage()
  const title = createUniqueId()
  const item = () => props.listing.item
  const skills = () => props.listing.installed_components?.skills ?? item().install.skills?.items ?? []
  const mcp = () => props.listing.installed_components?.mcp ?? Object.keys(item().install.mcp ?? {})

  return (
    <section class="marketplace-package" aria-labelledby={title} aria-busy={props.busy} data-focus-scope>
      <header class="marketplace-package-header">
        <MarketplaceLogo item={item()} />
        <div class="min-w-0">
          <strong id={title}>
            <bdi>{item().name}</bdi>
          </strong>
          <div class="marketplace-package-meta">
            <bdi>{item().version}</bdi> · {language.t(`marketplace.kind.${item().kind}`)} ·{" "}
            <bdi>{props.listing.source.name}</bdi>
            <Show when={props.listing.source.trust}>
              {(trust) => (
                <>
                  {" · "}
                  {language.t(`marketplace.trust.${trust()}`)}
                </>
              )}
            </Show>
            <Show when={props.installed}>
              {" · "}
              <span>
                {language.t(
                  props.installed?.enabled === false ? "marketplace.packageDisabled" : "marketplace.packageInstalled",
                )}
              </span>
            </Show>
          </div>
        </div>
      </header>
      <p class="whitespace-pre-wrap" dir="auto">
        {item().description}
      </p>
      <Show when={item().publisher}>
        {(publisher) => (
          <p class="marketplace-package-meta">
            <bdi>{publisher().name}</bdi>
          </p>
        )}
      </Show>
      <Show when={!props.reviewing}>
        <For each={item().setup}>
          {(instruction) => (
            <p class="whitespace-pre-wrap" dir="auto">
              {instruction}
            </p>
          )}
        </For>
        <Show
          when={
            !props.installed &&
            item().install.plugins?.length &&
            props.listing.source.trust !== "verified" &&
            props.listing.source.trust !== "official"
          }
        >
          <p class="marketplace-package-meta">{language.t("marketplace.trustWarning")}</p>
        </Show>
      </Show>
      <div class="marketplace-package-actions">
        <Show when={!props.reviewing && (!props.installed || props.listing.status === "update")}>
          <Button variant="contrast" disabled={props.busy} onClick={props.install}>
            {language.t(props.installed ? "marketplace.update" : "marketplace.install")}
          </Button>
        </Show>
        <Show when={props.installed}>
          <Switch
            checked={props.installed?.enabled !== false}
            disabled={props.busy}
            onChange={(enabled) => props.toggle("package", enabled)}
          >
            {language.t("marketplace.enabled")}
          </Switch>
          <Button variant="ghost-muted" disabled={props.busy} onClick={props.uninstall}>
            {language.t("marketplace.uninstall")}
          </Button>
        </Show>
      </div>
      {props.children}
      <Show when={props.installed && (skills().length || mcp().length)}>
        <details class="marketplace-package-components">
          <summary>{language.t("marketplace.components")}</summary>
          <For each={skills().map((skill) => skill.id)}>
            {(id) => (
              <div class="marketplace-component">
                <Switch
                  checked={!props.installed?.disabled_skills?.includes(id)}
                  disabled={props.busy}
                  onChange={(enabled) => props.toggle("skill", enabled, id)}
                >
                  <bdi>{skills().find((skill) => skill.id === id)?.name}</bdi>
                </Switch>
                <Show when={skills().find((skill) => skill.id === id)?.description}>
                  {(description) => (
                    <p class="marketplace-package-meta" dir="auto">
                      {description()}
                    </p>
                  )}
                </Show>
              </div>
            )}
          </For>
          <For each={mcp()}>
            {(name) => (
              <div class="marketplace-component">
                <Switch
                  checked={!props.installed?.disabled_mcp?.includes(name)}
                  disabled={props.busy}
                  onChange={(enabled) => props.toggle("mcp", enabled, name)}
                >
                  {language.t("marketplace.mcpComponent", { name })}
                </Switch>
              </div>
            )}
          </For>
        </details>
      </Show>
    </section>
  )
}

export function MarketplaceInstallReview(props: {
  plan: Plan
  disabled?: boolean
  confirm: () => void
  cancel?: () => void
}) {
  const language = useLanguage()

  return (
    <section class="marketplace-install-review" aria-label={language.t("marketplace.review")} data-focus-scope>
      <strong>{language.t("marketplace.review")}</strong>
      <p dir="auto">{props.plan.summary}</p>
      <Show when={props.plan.trust_warning}>
        <p>{language.t("marketplace.trustWarning")}</p>
      </Show>
      <For each={props.plan.setup}>
        {(instruction) => (
          <p class="whitespace-pre-wrap" dir="auto">
            {instruction}
          </p>
        )}
      </For>
      <For each={props.plan.conflicts}>
        {(conflict) => <p>{language.t("marketplace.replaceSetting", { path: conflict.path })}</p>}
      </For>
      <For each={props.plan.permissions}>{(permission) => <p dir="auto">{permission}</p>}</For>
      <div class="marketplace-package-actions">
        <Button variant="contrast" disabled={props.disabled} onClick={props.confirm}>
          {language.t("marketplace.confirm")}
        </Button>
        <Show when={props.cancel}>
          <Button variant="ghost-muted" onClick={props.cancel}>
            {language.t("common.cancel")}
          </Button>
        </Show>
      </div>
    </section>
  )
}
