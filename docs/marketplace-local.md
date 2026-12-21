# Marketplace on OpenCode 2

The current implementation uses Core services, the V2 config document pipeline, and the generated V2 client. It does not load the retired `packages/opencode` runtime.

Rune Web and Desktop share the built-in Marketplace settings page. The terminal client and server use the same catalog and installation state.

## Install from GitHub Releases

The [fork's releases](https://github.com/dobord/opencode/releases) contain a standalone CLI with the TUI and Web UI embedded. On Linux and macOS:

```sh
curl -fsSL https://github.com/dobord/opencode/releases/latest/download/install-marketplace.sh | bash
opencode-marketplace pair
```

In the browser, follow the link printed by `pair` and go to **Settings → Marketplace → Sources**. Use **Add source** with a repository URL, a catalog JSON URL, or a path on the server. In the terminal, `opencode-marketplace` opens the TUI.

The installer verifies the SHA-256 of the downloaded archive and installs `~/.local/bin/opencode-marketplace`. It does not modify shell configuration. If needed, add `~/.local/bin` to your `PATH` or invoke the binary by its full path. To select a version, set `OPENCODE_MARKETPLACE_TAG=marketplace-v2.6.6-marketplace.1` on the `bash` side of the pipeline. To change the install directory, set `OPENCODE_MARKETPLACE_BIN_DIR=/your/bin`.

For manual installation, download the `opencode-marketplace-<platform>-<architecture>` archive and `SHA256SUMS` from the same release. Linux archives are `.tar.gz` (use a `-musl` build on Alpine); macOS and Windows archives are `.zip`. `x64-baseline` works on supported x64 CPUs without AVX2. After verifying the archive against `SHA256SUMS`, extract it and place `opencode-marketplace` or `opencode-marketplace.exe` in a directory on `PATH`. For example, on Linux after verification:

```sh
tar -xzf opencode-marketplace-linux-x64-baseline.tar.gz
sudo install -m 755 opencode-marketplace /usr/local/bin/opencode-marketplace
```

The Marketplace release has its own global config, data (sessions and credentials), state (service registration), cache and default service port. It can run next to the official `opencode`; project-local config is still read from any project you open. Re-run the installer to update. To remove the binary, run `opencode-marketplace service stop`, then delete the binary at its installed path. Global Marketplace data lives under the `opencode-marketplace` subdirectory of each XDG root.

### Publish a version

Use the upstream version number, with a `marketplace-` prefix on the Git tag to distinguish it from the official release. Push the new tag pointing at the tested Marketplace commit:

```sh
git tag marketplace-v2.6.6-marketplace.1
git push origin marketplace-v2.6.6-marketplace.1
```

The **Release Marketplace CLI** workflow builds the Linux, macOS and Windows archives, runs a Linux smoke test, and publishes the assets, installer and checksums to the fork's GitHub Release. Once the workflow is on the default branch, a manual run on a branch builds artifacts without publishing. The workflow does not require the upstream signing or package-publishing credentials.

## Build

Use Bun **1.4.4**. Run from the repository root:

Repository tests that exercise Node's plugin loader also need a modern Node runtime with `module.registerHooks` (Node 24 is suitable; Node 20 is not).

```sh
bun install --frozen-lockfile
(cd packages/desktop && pwsh scripts/web.ps1 -NoServe)
OPENCODE_CHANNEL=marketplace bun run --cwd packages/cli script/build.ts --marketplace --single --baseline --skip-install
```

The CLI embeds the compiled Rune Web bundle. On Linux x64 the CLI is `packages/cli/dist/cli-linux-x64-baseline/bin/opencode`. See [`packages/desktop/AGENTS.md`](../packages/desktop/AGENTS.md) for Rune's build toolchain and native Desktop build. `--reuse-web-ui` reuses a packaged archive from an earlier CLI build; omit it after Web changes.

## Isolated manual check

Use separate data/config directories rather than replacing your installed OpenCode or its background service:

```sh
export MARKETPLACE_TEST_ROOT=/tmp/opencode/marketplace-run
export XDG_CONFIG_HOME="$MARKETPLACE_TEST_ROOT/config"
export XDG_DATA_HOME="$MARKETPLACE_TEST_ROOT/data"
export XDG_STATE_HOME="$MARKETPLACE_TEST_ROOT/state"
export XDG_CACHE_HOME="$MARKETPLACE_TEST_ROOT/cache"
export OPENCODE_PASSWORD=marketplace-local
mkdir -p "$MARKETPLACE_TEST_ROOT/project"

./packages/cli/dist/cli-linux-x64-baseline/bin/opencode serve --port 4410
```

In another terminal, with the password set:

```sh
export OPENCODE_PASSWORD=marketplace-local
./packages/cli/dist/cli-linux-x64-baseline/bin/opencode marketplace source-add https://github.com/openai/plugins --server http://127.0.0.1:4410
./packages/cli/dist/cli-linux-x64-baseline/bin/opencode marketplace list --server http://127.0.0.1:4410
./packages/cli/dist/cli-linux-x64-baseline/bin/opencode --server http://127.0.0.1:4410
```

- **Rune Web:** open `http://127.0.0.1:4410`, connect with `marketplace-local`, then open **Settings → Marketplace**.
- **TUI:** use `/marketplace` or choose **Marketplace** from the command palette.
- **Rune Desktop:** run the fork's Rune client and connect to the isolated server above. Open **Settings → Marketplace**.

**Install** applies a package immediately when its plan needs no further action. Setup instructions, disabled MCP servers that need configuration or enabling, declared permissions, and configuration conflicts are shown for review before changes are applied. Under an installed package, use **Manage** in Rune or the package's **Skills** and **MCP** actions in TUI to toggle individual components. Enable `experimental.marketplace_operations` on the server to use the **Operations** history and background installation plans. Source edits and package operations live in SQLite and do not rewrite `opencode.json(c)`. Plugin and config consumers reload without restarting the server.

There is no built-in catalog or bundled demonstration plugin. Add sources explicitly. Automated tests create their own isolated fixtures. Arbitrary third-party V1 plugin implementations still require a source-level port; Marketplace does not translate executable plugin code.

## GitHub catalogs

Repository URLs and `github:owner/repository` discover these catalogs, in order:

- `.opencode/marketplace.json` (native OpenCode)
- `.agents/plugins/marketplace.json` (Codex)
- `.github/plugin/marketplace.json` (Copilot)
- `.claude-plugin/marketplace.json` (Claude Code)

Previously saved GitHub sources pointing at the native path also use discovery; removing and re-adding them is unnecessary. This supports `github/awesome-copilot`, `anthropics/claude-plugins-official`, `anthropics/claude-plugins-community`, `openai/plugins`, and `openai/community-plugins`.

You can also add a Git checkout URL, for example `git@github.com:proyecto26/system-design-skills.git`, or a local directory. If there is no Marketplace manifest, a `SKILL.md` at the root or skill directories under `skills/` become installable entries. Files alongside each skill under `skills/` are included with it.

Foreign bundles resolve on preview/install, not while listing the catalog. GitHub refs (including externally pinned plugin SHAs) resolve to a commit before reading components. Skills retain files inside their skill directory, and agents, commands, and compatible MCP configurations are imported as OpenCode configuration, not executable V2 plugins. GitHub's API rate limits apply. Skill assets use a shallow, blob-filtered sparse Git checkout of the pinned commit rather than a raw HTTP request for every reference or script (large bundles such as Cloudflare otherwise hit HTTP 429). Git must be available. Only selected files are copied into immutable artifacts; the temporary checkout is removed afterwards.

The installation UI allows six minutes for slow repository transfers; ordinary reads retain their shorter deadline. Full repository ZIPs are deliberately avoided: the OpenAI ZIP is about 31 MB and can time out on a slow connection despite the selected skills being much smaller.

Host-specific hooks, LSP servers, Codex apps, UI extensions, and MCP configurations requiring foreign path/environment substitution are not imported. Preview lists unsupported components; bundles with no compatible components fail rather than recording an empty installation. Foreign model names, tool restrictions, and permission declarations are not translated. Review imported prompts and the OpenCode permissions you grant separately. Assets outside a skill directory and host-specific runtime behavior may require a manual port.

## CLI and API

`opencode marketplace <action> [target]` supports `list`, `refresh`, `plan`, `install`, `uninstall`, `update-all`, `toggle`, `source-add`, `source-toggle`, `source-remove`, `profile`, and `prune`. All server-connecting actions accept `--server` or `--standalone`.

Use `--accept-untrusted` only after reviewing a catalog, `--force` for reviewed conflicts, and `--component skill|mcp --id <component> --disabled` to disable an individual component.

The HTTP routes are experimental: `/api/experimental/marketplace/...`; the generated client exposes `client.experimental.marketplace`. Mutations require `expected_revision`, and stale revisions fail rather than overwrite concurrent changes.
