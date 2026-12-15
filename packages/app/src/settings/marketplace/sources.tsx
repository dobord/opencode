import { For, Show, createEffect, createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@opencode/ui/button"
import { Switch } from "@opencode/ui/switch"
import { TextField } from "@opencode/ui/text-field"
import { useLanguage } from "@/runtime/i18n/language"
import type { View } from "./machine"
import type { Operation } from "./operations-machine"
import { OperationStatus } from "./operation-status"

export function MarketplaceSources(props: {
  view: View
  busy: (key: string) => boolean
  operation?: (key: string) => Operation | undefined
  add: (url: string, name?: string) => Promise<{ id: string } | "saved" | undefined>
  toggle: (id: string, enabled: boolean) => void
  remove: (id: string) => void
}) {
  const language = useLanguage()
  const [form, setForm] = createStore({ url: "", name: "" })
  const [removing, setRemoving] = createSignal<string>()
  const [submitted, setSubmitted] = createSignal<{ url: string; name: string; id: string }>()

  const addOperation = () => {
    const request = submitted()
    const operation = request && props.operation?.(request.url)

    return operation?.id === request?.id ? operation : undefined
  }

  const addError = () => {
    const operation = addOperation()

    return operation?.status === "failed" ? operation.error.message : undefined
  }

  createEffect(() => {
    const request = submitted()

    if (
      request &&
      addOperation()?.status === "succeeded" &&
      form.url.trim() === request.url &&
      form.name.trim() === request.name
    )
      setForm({ url: "", name: "" })
  })

  return (
    <section class="flex flex-col gap-3" aria-label={language.t("marketplace.tab.sources")} data-focus-scope>
      <p class="text-13-regular text-v2-text-text-muted">{language.t("marketplace.source.description")}</p>
      <form
        class="flex flex-col gap-3 rounded border border-v2-border-border-base p-3"
        onSubmit={(event) => {
          event.preventDefault()
          const url = form.url.trim()
          const name = form.name.trim()

          if (!url || props.busy(url)) return
          setSubmitted(undefined)
          void props.add(url, name || undefined).then((accepted) => {
            if (!accepted) return

            if (accepted === "saved") {
              if (form.url.trim() === url && form.name.trim() === name) setForm({ url: "", name: "" })

              return
            }

            setSubmitted({ url, name, id: accepted.id })
          })
        }}
      >
        <TextField
          label={language.t("marketplace.source.url")}
          description={language.t("marketplace.source.hint")}
          placeholder="https://github.com/owner/repository"
          value={form.url}
          dir="ltr"
          autocomplete="off"
          spellcheck={false}
          onChange={(value) => setForm("url", value)}
        />
        <TextField
          label={language.t("marketplace.source.name")}
          value={form.name}
          dir="auto"
          onChange={(value) => setForm("name", value)}
        />
        <Button class="self-start" type="submit" disabled={!form.url.trim() || props.busy(form.url.trim())}>
          {language.t("marketplace.source.add")}
        </Button>
        <Show when={addOperation()}>{(operation) => <OperationStatus operation={operation} />}</Show>
        <Show when={addError()}>{(message) => <p role="alert">{message()}</p>}</Show>
      </form>

      <Show when={props.view.state.sources?.length} fallback={<p>{language.t("marketplace.source.empty")}</p>}>
        <For each={props.view.state.sources?.map((source) => source.id)}>
          {(id) => {
            const source = () => props.view.state.sources?.find((source) => source.id === id)
            const status = () => props.view.source_status?.find((status) => status.id === id)
            const error = () => status()?.message ?? props.view.errors.find((error) => error.source.id === id)?.message

            return (
              <Show when={source()}>
                {(entry) => (
                  <section class="flex min-w-0 flex-col gap-2 rounded border border-v2-border-border-base p-3">
                    <h3 class="text-13-medium [overflow-wrap:anywhere]">
                      <bdi>{entry().name}</bdi>
                    </h3>
                    <bdi dir="ltr" class="break-all text-13-regular">
                      <code>{entry().reference ?? entry().url}</code>
                    </bdi>
                    <Show when={status()}>
                      {(value) => <p>{language.t(`marketplace.operations.source.${value().status}`)}</p>}
                    </Show>
                    <Show when={error()}>{(message) => <p dir="auto">{message()}</p>}</Show>
                    <Show when={props.operation?.(id)}>{(operation) => <OperationStatus operation={operation} />}</Show>
                    <div class="flex flex-wrap items-center gap-2">
                      <Switch
                        checked={entry().enabled !== false}
                        disabled={props.busy(id)}
                        onChange={(enabled) => props.toggle(id, enabled)}
                      >
                        <span aria-hidden="true">{language.t("marketplace.enabled")}</span>
                        <span class="sr-only">{language.t("marketplace.source.enabled", { name: entry().name })}</span>
                      </Switch>
                      <Button
                        variant="ghost-muted"
                        aria-label={language.t("marketplace.source.removeNamed", { name: entry().name })}
                        aria-expanded={removing() === id}
                        disabled={props.busy(id)}
                        onClick={() => setRemoving(removing() === id ? undefined : id)}
                      >
                        {language.t("marketplace.remove")}
                      </Button>
                    </div>
                    <Show when={removing() === id}>
                      <p>{language.t("marketplace.source.removeDescription")}</p>
                      <div class="flex flex-wrap gap-2">
                        <Button
                          disabled={props.busy(id)}
                          onClick={() => {
                            setRemoving(undefined)
                            props.remove(id)
                          }}
                        >
                          {language.t("marketplace.source.confirmRemoval")}
                        </Button>
                        <Button variant="ghost-muted" onClick={() => setRemoving(undefined)}>
                          {language.t("common.cancel")}
                        </Button>
                      </div>
                    </Show>
                  </section>
                )}
              </Show>
            )
          }}
        </For>
      </Show>
    </section>
  )
}
