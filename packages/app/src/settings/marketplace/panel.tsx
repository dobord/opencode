import { Button } from "@opencode/ui/button"
import { Match } from "effect"
import { Loader } from "@opencode/ui/loader"
import { TextField } from "@opencode/ui/text-field"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { BackgroundMarketplacePanel } from "./background-panel"
import { formatServerError } from "@/runtime/server/errors"
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { busy, transition, type Event, type Listing, type Plan, type State, type View } from "./machine"
import { MarketplaceSources } from "./sources"
import { MarketplaceEmpty } from "./empty"
import { MarketplaceToolbar, type MarketplaceTab } from "./toolbar"
import { MarketplaceInstallReview, MarketplacePackageCard } from "./package-card"

export function MarketplacePanel() {
  const controller = useServer().ctx.marketplace
  const data = useData()
  onMount(() => {
    if (controller.state().status === "idle") void controller.load(data.location.default())
  })

  return (
    <Show when={controller.state().status !== "unavailable"} fallback={<LegacyMarketplacePanel />}>
      <BackgroundMarketplacePanel />
    </Show>
  )
}

function LegacyMarketplacePanel() {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const client = sdk.api.experimental.marketplace
  const location = () => data.location.default()
  const [state, setState] = createSignal<State>({ status: "idle", attempt: 0 })
  const [form, setForm] = createStore<{ tab: MarketplaceTab; query: string }>({ tab: "discover", query: "" })
  const lifetime = new AbortController()
  onCleanup(() => {
    lifetime.abort()
    dispatch({ type: "disposed" })
  })
  const dispatch = (event: Event) => setState((current) => transition(current, event))
  const view = () => state().view
  const revision = () => view()?.state.revision ?? 0
  const disabled = () => busy(state())

  const listings = () =>
    (view()?.listings ?? []).filter(
      (listing) =>
        Match.value(form.tab).pipe(
          Match.when("discover", () => !listing.orphaned),
          Match.when("updates", () => listing.status === "update"),
          Match.orElse(() => listing.status !== "available"),
        ) &&
        `${listing.item.name} ${listing.item.description} ${listing.item.kind}`
          .toLowerCase()
          .includes(form.query.trim().toLowerCase()),
    )

  const listingsByKey = createMemo(() => new Map(listings().map((listing) => [listing.key, listing])))

  async function run(task: (signal: AbortSignal) => Promise<View>, timeout = 60_000) {
    if (disabled()) return false
    dispatch({ type: "start" })
    const attempt = state().attempt
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(timeout)])

    try {
      dispatch({ type: "loaded", attempt, view: await task(signal) })

      return true
    } catch (error) {
      dispatch({ type: "failed", attempt, error: formatServerError(error, language.t) })

      return false
    }
  }

  const refresh = () => run((signal) => client.refresh({ location: location() }, { signal }))
  onMount(() => void run((signal) => client.get({ location: location() }, { signal })))

  async function plan(listing: Listing) {
    if (disabled()) return
    dispatch({ type: "start" })
    const attempt = state().attempt

    try {
      const result = await client.plan(
        { location: location(), key: listing.key },
        {
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(60_000)]),
        },
      )

      if (!result.ok) throw new Error(result.message)

      if (
        !(
          result.requires_confirmation ??
          (result.trust_warning || result.conflicts.length > 0 || !!listing.item.setup?.length)
        )
      ) {
        const view = await apply(listing, result, AbortSignal.any([lifetime.signal, AbortSignal.timeout(360_000)]))

        dispatch({ type: "loaded", attempt, view })

        return
      }

      dispatch({ type: "planned", attempt, listing, plan: result })
    } catch (error) {
      dispatch({ type: "failed", attempt, error: formatServerError(error, language.t) })
    }
  }

  const mutation = async (request: ReturnType<typeof client.install>) => {
    const result = await request

    if (!result.ok) throw new Error(result.message)

    return result.view
  }

  const apply = (listing: Listing, plan: Plan, signal: AbortSignal) =>
    mutation(
      client.install(
        {
          location: location(),
          key: listing.key,
          expected_revision: revision(),
          expected_fingerprint: plan.fingerprint,
          force: plan.conflicts.length > 0,
          accept_untrusted: plan.trust_warning,
        },
        { signal },
      ),
    )

  return (
    <div class="flex min-w-0 flex-col gap-4" data-focus-scope>
      <MarketplaceToolbar tab={form.tab} select={(tab) => setForm("tab", tab)}>
        <Button disabled={disabled()} onClick={() => void refresh()}>
          {language.t("marketplace.refresh")}
        </Button>
        <Button
          variant="ghost-muted"
          disabled={disabled() || !view()}
          onClick={() =>
            void run(async (signal) => {
              await client.cachePrune({ location: location(), max_age_days: 30 }, { signal })

              return client.get({ location: location() }, { signal })
            })
          }
        >
          {language.t("marketplace.prune")}
        </Button>
        <Button
          variant="ghost-muted"
          disabled={disabled() || !view()}
          onClick={() =>
            void run(async (signal) => {
              const result = await client.profileExport({ location: location() }, { signal })
              const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }))
              const link = document.createElement("a")
              link.href = url
              link.download = "marketplace-profile.json"
              link.click()
              URL.revokeObjectURL(url)

              return view() ?? (await client.get({ location: location() }, { signal }))
            })
          }
        >
          {language.t("marketplace.export")}
        </Button>
      </MarketplaceToolbar>
      <Show when={disabled()}>
        <Loader />
      </Show>
      <Show when={state().status === "failed" && state()}>
        {(current) => (
          <div role="alert">
            {(() => {
              const value = current()

              return value.status === "failed" ? value.error : ""
            })()}
          </div>
        )}
      </Show>
      <For each={form.tab === "sources" ? undefined : view()?.errors}>
        {(error) => (
          <div role="alert">
            {error.source.name}: {error.message}
          </div>
        )}
      </For>
      <Show
        when={form.tab !== "sources"}
        fallback={
          <Show when={view()}>
            {(snapshot) => (
              <MarketplaceSources
                view={snapshot()}
                busy={disabled}
                add={async (url, name) => {
                  const saved = await run((signal) =>
                    mutation(
                      client.sourceAdd(
                        {
                          location: location(),
                          url,
                          name,
                          expected_revision: revision(),
                          trust: "community",
                        },
                        { signal },
                      ),
                    ),
                  )

                  return saved ? "saved" : undefined
                }}
                toggle={(id, enabled) =>
                  void run((signal) =>
                    mutation(
                      client.sourceToggle(
                        {
                          location: location(),
                          id,
                          enabled,
                          expected_revision: revision(),
                        },
                        { signal },
                      ),
                    ),
                  )
                }
                remove={(id) =>
                  void run((signal) =>
                    mutation(
                      client.sourceRemove(
                        {
                          location: location(),
                          id,
                          expected_revision: revision(),
                        },
                        { signal },
                      ),
                    ),
                  )
                }
              />
            )}
          </Show>
        }
      >
        <TextField
          value={form.query}
          onChange={(value) => setForm("query", value)}
          label={language.t("marketplace.search")}
          hideLabel
          placeholder={language.t("marketplace.search")}
        />
        <Show when={form.tab === "updates"}>
          <Button
            disabled={disabled()}
            onClick={() =>
              void run((signal) =>
                mutation(
                  client.updateAll(
                    {
                      location: location(),
                      expected_revision: revision(),
                    },
                    { signal },
                  ),
                ),
              )
            }
          >
            {language.t("marketplace.updateAll")}
          </Button>
        </Show>
        <Show
          when={listings().length}
          fallback={
            <MarketplaceEmpty
              view={view()}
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
                  const installed = () => view()?.state.installed?.[key]

                  const review = () => {
                    const current = state()

                    if (current.status === "confirming" && current.listing.key === key) return current.plan
                  }

                  const toggle = (component: "package" | "skill" | "mcp", enabled: boolean, id?: string) =>
                    run((signal) =>
                      mutation(
                        client.toggle(
                          {
                            location: location(),
                            key,
                            expected_revision: revision(),
                            component,
                            enabled,
                            id,
                          },
                          { signal },
                        ),
                      ),
                    )

                  return (
                    <MarketplacePackageCard
                      listing={listing()}
                      installed={installed()}
                      busy={disabled()}
                      reviewing={!!review()}
                      install={() => void plan(listing())}
                      toggle={toggle}
                      uninstall={() =>
                        void run((signal) =>
                          mutation(
                            client.uninstall(
                              {
                                location: location(),
                                key,
                                expected_revision: revision(),
                              },
                              { signal },
                            ),
                          ),
                        )
                      }
                    >
                      <Show when={review()}>
                        {(value) => (
                          <MarketplaceInstallReview
                            plan={value()}
                            confirm={() => {
                              const approved = value()

                              void run((signal) => apply(listing(), approved, signal), 360_000)
                            }}
                            cancel={() => dispatch({ type: "cancel" })}
                          />
                        )}
                      </Show>
                    </MarketplacePackageCard>
                  )
                }}
              </Show>
            )}
          </For>
        </Show>
      </Show>
    </div>
  )
}
