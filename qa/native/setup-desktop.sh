#!/usr/bin/env bash
set -euo pipefail
source_sha=a18a7e6de03581d73693aa635e3d54bfae46764d
repo="$1"
cd "$repo"
test "$(git rev-parse HEAD)" = "$source_sha"
test "$(cat middleware.version)" = 0.51.16
# Reuse one frozen dependency installation. Ignore package scripts, then install
# only the pinned Electron runtime. No release/keychain, mcp, or middleware launch.
bun install --ignore-scripts --frozen-lockfile
node -e 'if(require("electron/package.json").version!=="45.5.0")process.exit(1)'
node node_modules/electron/install.js
ELECTRON_EXE=$(node -p 'require("electron")')
test -x "$ELECTRON_EXE"
# Exact public archive used for the previous Linux validation. Only language and
# protobuf assets are extracted, never a native helper executable.
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
curl --fail --location --retry 3 'https://api.github.com/repos/anyproto/anytype-heart/releases/tags/v0.51.16' -o "$T/heart-release.json"
url=$(jq -er '.assets[] | select(.digest == "sha256:2342260e282edf0e2fcbe2edea5d29b1b3db7a94c1272bfe2d6b74e1d7792430" and .size == 88022363) | .browser_download_url' "$T/heart-release.json")
case "$url" in https://github.com/anyproto/anytype-heart/releases/download/v0.51.16/*) ;; *) echo 'Unexpected official asset URL'; exit 1;; esac
curl --fail --location --retry 3 "$url" -o "$T/heart.tgz"
echo "2342260e282edf0e2fcbe2edea5d29b1b3db7a94c1272bfe2d6b74e1d7792430  $T/heart.tgz" | shasum -a 256 -c -
mkdir "$T/heart"
tar -xzf "$T/heart.tgz" -C "$T/heart" protobuf json
mkdir -p dist/lib/json/generated dist/lib/json/lang
cp -R "$T/heart/protobuf/". dist/lib/
cp -R "$T/heart/json/". dist/lib/json/generated/
# use pinned official CI protobuf compiler and exact public locale revision
curl --fail --location --retry 3 'https://github.com/protocolbuffers/protobuf/releases/download/v23.4/protoc-23.4-osx-universal_binary.zip' -o "$T/protoc.zip"
unzip -q "$T/protoc.zip" -d "$T/protoc"
"$T/protoc/bin/protoc" --version | grep -Fx 'libprotoc 23.4'
PATH="$T/protoc/bin:$PATH" bash scripts/generate-protos.sh --from-dist
git init "$T/locales"
git -C "$T/locales" fetch --depth 1 https://github.com/anyproto/l10n-anytype-ts.git edc101b835ddffc5ce99cf3f1d503a789ccbe366
git -C "$T/locales" checkout --detach FETCH_HEAD
test "$(git -C "$T/locales" rev-parse HEAD)" = edc101b835ddffc5ce99cf3f1d503a789ccbe366
cp "$T/locales/locales/"*.json dist/lib/json/lang/
node -e 'require("fs").writeFileSync("dist/lib/json/lang/en-US.json",JSON.stringify(require("./src/json/text.json"),null,4))'
