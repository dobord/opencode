#!/usr/bin/env bash
set -euo pipefail

fail() { printf 'OpenCode Marketplace: %s\n' "$*" >&2; exit 1; }

name=opencode-marketplace
repo=https://github.com/dobord/opencode
bin_dir=${OPENCODE_MARKETPLACE_BIN_DIR:-"$HOME/.local/bin"}
tag=${OPENCODE_MARKETPLACE_TAG:-}
release="$repo/releases/latest/download"
if [[ -n "$tag" ]]; then
  [[ "$tag" =~ ^marketplace-v[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9]+([.-][a-zA-Z0-9]+)*)?$ ]] ||
    fail "Invalid release tag: $tag"
  release="$repo/releases/download/$tag"
fi

case "$(uname -m)" in
  x86_64 | amd64) arch=x64-baseline ;;
  aarch64 | arm64) arch=arm64 ;;
  *) fail "Unsupported CPU: $(uname -m)" ;;
esac
case "$(uname -s)" in
  Linux)
    target="linux-$arch"
    if [[ $(ldd --version 2>&1 || true) == *musl* ]] ||
      compgen -G "/lib/ld-musl-*.so.1" > /dev/null; then
      target="$target-musl"
    fi
    asset="$name-$target.tar.gz"
    ;;
  Darwin) asset="$name-darwin-$arch.zip" ;;
  *) fail "This installer supports Linux and macOS. Download the Windows ZIP from $repo/releases." ;;
esac

tmp=$(mktemp -d)
staged=
cleanup() {
  rm -f -- "${staged:-$tmp/unused}"
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

download() {
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 "$release/$1" -o "$tmp/$1"
}
download SHA256SUMS
download "$asset"
expected=$(awk -v asset="$asset" '$2 == asset { print $1 }' "$tmp/SHA256SUMS")
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || fail "No valid checksum for $asset"
if command -v sha256sum >/dev/null; then
  actual=$(sha256sum < "$tmp/$asset")
else
  actual=$(shasum -a 256 < "$tmp/$asset")
fi
[[ "${actual%% *}" == "$expected" ]] || fail "Checksum verification failed for $asset"

mkdir -p -- "$bin_dir"
destination="$bin_dir/$name"
[[ ! -L "$destination" && ! -d "$destination" ]] || fail "Refusing to replace $destination"
staged=$(mktemp "$bin_dir/.$name.XXXXXX")
case "$asset" in
  *.tar.gz) tar -xOzf "$tmp/$asset" "$name" > "$staged" ;;
  *.zip) unzip -p "$tmp/$asset" "$name" > "$staged" ;;
esac
[[ -s "$staged" ]] || fail "Archive has no executable"
chmod 755 "$staged"
"$staged" --version
mv -f -- "$staged" "$destination"

printf 'Installed %s\n' "$destination"
case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) printf 'Add %s to PATH to use %s by name.\n' "$bin_dir" "$name" ;;
esac
printf 'For the Web UI: %q pair\n' "$destination"
