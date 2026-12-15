import { For, Show, createEffect, createMemo } from "solid-js"
import { createStore } from "solid-js/store"
import { Match } from "effect"
import { Button } from "@opencode/ui/button"
import { TextField } from "@opencode/ui/text-field"
import { Loader } from "@opencode/ui/loader"
import { useServer } from "@/runtime/server/current"
import { useLanguage } from "@/runtime/i18n/language"
import { view, type Command } from "./operations-machine"
import { OperationList, preparedInstall, PreparedInstallReview } from "./operations-center"
import { OperationStatus } from "./operation-status"
import { MarketplaceSources } from "./sources"
import { MarketplaceEmpty } from "./empty"
import { MarketplaceToolbar, type MarketplaceTab } from "./toolbar"
import { MarketplacePackageCard } from "./package-card"

export function BackgroundMarketplacePanel() {
  const controller = useServer().ctx.marketplace
  const language = useLanguage()

  const [form, setForm] = createStore<{ tab: MarketplaceTab; query: string; dismissed: Record<string, string> }>({
    tab: "discover",
    query: "",
    dismissed: {},
  })

  const current = () => view(controller.state())
  const submit = (command: Command) => void controller.submit(command)

  const listings = () =>
    (current()?.listings ?? []).filter(
      (listing) =>
        Match.value(form.tab).pipe(
          Match.when("discover", () => !listing.orphaned),
          Match.when("updates", () => listing.status === "update"),
          Match.orElse(() => listing.status !== "available"),
        ) &&
        `${listing.item.name} ${listing.item.description} ${listing.item.kind} ${listing.source.name}`
          .toLowerCase()
          .includes(form.query.trim().toLowerCase()),
    )

  const listingsByKey = createMemo(() => new Map(listings().map((listing) => [listing.key, listing])))

  const operationsByTarget = createMemo(
    () =>
      new Map(
        Object.values(controller.state().operations)
          .toSorted((a, b) => a.id.localeCompare(b.id))
          .map((operation) => [operation.target, operation]),
      ),
  )

  const latest = (target: string) => operationsByTarget().get(target)

  const needsRefresh = createMemo(
    () => current()?.source_status?.some((source) => source.status === "checking") ?? false,
  )

  createEffect(() => {
    if (
      controller.state().status === "ready" &&
      needsRefresh() &&
      !Object.values(controller.state().operations).some((operation) => operation.kind === "refresh") &&
      !controller.state().requests.refresh
    )
      submit({ kind: "refresh" })
  })

  return (
    <div class="flex min-w-0 flex-col gap-4" data-focus-scope>
      <MarketplaceToolbar tab={form.tab} select={(tab) => setForm("tab", tab)}>
        <Button disabled={!current() || controller.pending("refresh")} onClick={() => submit({ kind: "refresh" })}>
          {language.t("marketplace.refresh")}
        </Button>
        <Button
          variant="ghost-muted"
          disabled={!current() || controller.pending("prune")}
          onClick={() => submit({ kind: "prune", max_age_days: 30 })}
        >
          {language.t("marketplace.prune")}
        </Button>
        <Button onClick={() => controller.open(true)}>{language.t("marketplace.operations.title")}</Button>
        <Button
          variant="ghost-muted"
          disabled={!current() || controller.pending("profile")}
          onClick={() =>
            void controller.exportProfile().then((profile) => {
              if (!profile) return

              const url = URL.createObjectURL(
                new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" }),
              )

              const link = document.createElement("a")
              link.href = url
              link.download = "marketplace-profile.json"
              link.click()
              URL.revokeObjectURL(url)
            })
          }
        >
          {language.t("marketplace.export")}
        </Button>
      </MarketplaceToolbar>
      <Show when={controller.state().status === "loading" && !current()}>
        <Loader />
      </Show>
      <Show when={controller.state().status === "failed"}>
        <p role="alert">
          {(() => {
            const state = controller.state()

            return state.status === "failed" ? state.error : ""
          })()}
        </p>
        <Button onClick={() => void controller.load()}>{language.t("marketplace.retryLoad")}</Button>
      </Show>
      <For each={Object.entries(controller.state().requests)}>
        {([key, request]) => (
          <Show when={request.status === "failed"}>
            <p role="alert">{request.status === "failed" ? request.error : ""}</p>
            <Button variant="ghost-muted" onClick={() => controller.dismissRequest(key, request.id)}>
              {language.t("common.close")}
            </Button>
          </Show>
        )}
      </For>
      <Show when={controller.state().open}>
        <section class="flex flex-col gap-2" aria-label={language.t("marketplace.operations.title")}>
          <div class="flex items-center justify-between gap-2">
            <strong>{language.t("marketplace.operations.title")}</strong>
            <Button variant="ghost-muted" onClick={() => controller.open(false)}>
              {language.t("common.close")}
            </Button>
          </div>
          <OperationList controller={controller} />
        </section>
      </Show>
      <Show
        when={form.tab === "sources"}
        fallback={
          <>
            <TextField
              value={form.query}
              onChange={(value) => setForm("query", value)}
              label={language.t("marketplace.search")}
              hideLabel
              placeholder={language.t("marketplace.search")}
            />
            <Show when={form.tab === "updates"}>
              <Button
                disabled={
                  !current()?.listings.some((listing) => listing.status === "update") ||
                  controller.pending("update-all")
                }
                onClick={() => submit({ kind: "update-all" })}
              >
                {language.t("marketplace.updateAll")}
              </Button>
            </Show>
            <Show
              when={listings().length}
              fallback={
                <MarketplaceEmpty
                  view={current()}
                  tab={form.tab}
                  query={form.query}
                  manageSources={() => setForm("tab", "sources")}
                />
              }
            >
              <For each={listings().map((listing) => listing.key)}>
                {(key) => (
                  <Show when={listingsByKey().get(key)}>
                    {(listing) => {
                      const installed = () => current()?.state.installed?.[key]

                      const review = () => {
                        const operation = latest(key)

                        if (operation && form.dismissed[key] !== operation.id && preparedInstall(operation))
                          return operation
                      }

                      return (
                        <MarketplacePackageCard
                          listing={listing()}
                          installed={installed()}
                          busy={controller.pending(key)}
                          reviewing={!!review()}
                          install={() => submit({ kind: "prepare-install", key, apply_if_ready: true })}
                          uninstall={() => submit({ kind: "uninstall", key })}
                          toggle={(component, enabled, id) => submit({ kind: "toggle", key, component, enabled, id })}
                        >
                          <Show when={!controller.state().open && review()}>
                            {(operation) => (
                              <PreparedInstallReview
                                operation={operation()}
                                controller={controller}
                                cancel={() => setForm("dismissed", key, operation().id)}
                              />
                            )}
                          </Show>
                          <Show when={latest(key)}>
                            {(operation) => (
                              <>
                                <OperationStatus operation={operation} />
                                <Show when={operation().status === "failed"}>
                                  <p role="alert">
                                    {(() => {
                                      const value = operation()

                                      return value.status === "failed" ? value.error.message : ""
                                    })()}
                                  </p>
                                </Show>
                              </>
                            )}
                          </Show>
                        </MarketplacePackageCard>
                      )
                    }}
                  </Show>
                )}
              </For>
            </Show>
          </>
        }
      >
        <Show when={current()}>
          {(snapshot) => (
            <MarketplaceSources
              view={snapshot()}
              busy={controller.pending}
              operation={latest}
              add={(url, name) => controller.submit({ kind: "source-add", url, name, trust: "community" })}
              toggle={(id, enabled) => submit({ kind: "source-toggle", id, enabled })}
              remove={(id) => submit({ kind: "source-remove", id })}
            />
          )}
        </Show>
      </Show>
    </div>
  )
}
