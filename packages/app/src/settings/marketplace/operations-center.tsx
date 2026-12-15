import { For, Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsList } from "@/settings/list"
import type { createMarketplaceController } from "./controller"
import { active, cancellable, type Operation } from "./operations-machine"
import { OperationStatus } from "./operation-status"
import { MarketplaceInstallReview } from "./package-card"

export function preparedInstall(operation?: Operation) {
  if (operation?.status !== "succeeded" || !operation.result.plan?.ok || !operation.result.fingerprint) return

  return { plan: operation.result.plan, fingerprint: operation.result.fingerprint }
}

export function PreparedInstallReview(props: {
  operation: Operation
  controller: ReturnType<typeof createMarketplaceController>
  cancel?: () => void
}) {
  return (
    <Show when={preparedInstall(props.operation)}>
      {(prepared) => (
        <MarketplaceInstallReview
          plan={prepared().plan}
          disabled={props.controller.pending(prepared().plan.key)}
          cancel={props.cancel}
          confirm={() => {
            const value = prepared()
            void props.controller.submit(
              {
                kind: "install",
                key: value.plan.key,
                expected_fingerprint: value.fingerprint,
                force: value.plan.conflicts.length > 0,
                accept_untrusted: value.plan.trust_warning,
              },
              props.operation.location,
            )
          }}
        />
      )}
    </Show>
  )
}

export function OperationCard(props: {
  operation: Operation
  controller: ReturnType<typeof createMarketplaceController>
}) {
  const language = useLanguage()

  const plan = () => {
    return !Object.values(props.controller.state().operations).some(
      (other) => other.target === props.operation.target && other.id > props.operation.id,
    )
  }

  const error = () => (props.operation.status === "failed" ? props.operation.error.message : undefined)
  const mcp = () => (props.operation.status === "succeeded" ? props.operation.result.connect_mcp : undefined)

  return (
    <section data-component="settings-row" class="marketplace-operation">
      <OperationStatus operation={() => props.operation} />
      <Show when={props.operation.target}>
        <bdi dir="ltr" class="marketplace-package-meta">
          {props.operation.target}
        </bdi>
      </Show>
      <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>
      <Show when={mcp()?.length}>
        <p>{language.t("marketplace.operations.mcp", { names: mcp()?.join(", ") ?? "" })}</p>
      </Show>
      <For each={props.operation.warnings}>{(warning) => <p role="status">{warning}</p>}</For>
      <For each={props.operation.outcomes}>
        {(outcome) => (
          <div class="flex flex-col gap-1">
            <p>
              <bdi dir="auto">{outcome.key}</bdi> · {language.t(`marketplace.operations.status.${outcome.status}`)}
              {outcome.status === "failed" ? `: ${outcome.error.message}` : ""}
            </p>
            <Show when={outcome.status === "failed"}>
              <Button
                variant="ghost-muted"
                disabled={props.controller.pending(outcome.key)}
                onClick={() =>
                  void props.controller.submit({ kind: "prepare-install", key: outcome.key }, props.operation.location)
                }
              >
                {language.t("marketplace.operations.retryPackage")}
              </Button>
            </Show>
          </div>
        )}
      </For>
      <Show when={plan()}>
        <PreparedInstallReview operation={props.operation} controller={props.controller} />
      </Show>
      <Show when={cancellable(props.operation)}>
        <Button variant="ghost-muted" onClick={() => void props.controller.cancel(props.operation)}>
          {language.t("common.cancel")}
        </Button>
      </Show>
      <Show
        when={
          (props.operation.kind === "prepare-install" || props.operation.kind === "install") &&
          (props.operation.status === "failed" || props.operation.status === "interrupted") &&
          props.operation.target
        }
      >
        {(target) => (
          <Button
            variant="ghost-muted"
            disabled={props.controller.pending(target())}
            onClick={() =>
              void props.controller.submit({ kind: "prepare-install", key: target() }, props.operation.location)
            }
          >
            {language.t("marketplace.operations.recheck")}
          </Button>
        )}
      </Show>
    </section>
  )
}

export function OperationList(props: { controller: ReturnType<typeof createMarketplaceController> }) {
  const language = useLanguage()

  const operations = () =>
    Object.values(props.controller.state().operations)
      .toSorted((a, b) => b.created_at - a.created_at)
      .filter((operation, index) => index < 30 || active(operation))

  return (
    <Show when={operations().length} fallback={<p>{language.t("marketplace.operations.empty")}</p>}>
      <SettingsList variant="catalog">
        <For each={operations().map((operation) => operation.id)}>
          {(id) => <OperationCard operation={props.controller.state().operations[id]} controller={props.controller} />}
        </For>
      </SettingsList>
    </Show>
  )
}

export function MarketplaceOperationsCenter() {
  const global = useGlobal()
  const language = useLanguage()

  return (
    <div class="fixed bottom-4 end-4 z-40 flex max-w-[min(28rem,calc(100vw-2rem))] flex-col gap-2">
      <For each={global.servers.list()}>
        {(server) => (
          <Show when={global.serverCtx(ServerConnection.key(server))?.marketplace}>
            {(controller) => {
              const operations = () =>
                Object.values(controller().state().operations).toSorted((a, b) => b.created_at - a.created_at)

              const count = () => operations().filter(active).length

              return (
                <Show when={operations().length}>
                  <Button onClick={() => controller().open(!controller().state().open)}>
                    {language.t("marketplace.operations.title")} · {count()}
                  </Button>
                  <Show when={controller().state().open}>
                    <section
                      class="marketplace-operations-popover flex max-h-[65vh] flex-col gap-2 overflow-y-auto p-3"
                      data-floating-overlay
                      data-scrollable
                      aria-label={language.t("marketplace.operations.title")}
                    >
                      <div class="flex items-center justify-between gap-2">
                        <strong>{language.t("marketplace.operations.title")}</strong>
                        <Button variant="ghost-muted" onClick={() => controller().open(false)}>
                          {language.t("common.close")}
                        </Button>
                      </div>
                      <bdi dir="ltr" class="marketplace-package-meta break-all">
                        {controller().state().status === "idle" ? "" : ServerConnection.key(server)}
                      </bdi>
                      <OperationList controller={controller()} />
                    </section>
                  </Show>
                </Show>
              )
            }}
          </Show>
        )}
      </For>
    </div>
  )
}
