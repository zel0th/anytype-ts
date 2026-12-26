#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$1" && pwd)
qa=$(cd "$2" && pwd)
EVID=$(mkdir -p "$3" && cd "$3" && pwd)
export ANYTYPE_SOURCE="$repo" ANYTYPE_QA_REPO="$repo"
export QA_NODE_MODULES="$repo/node_modules"
export ELECTRON_EXE=$(cd "$repo" && node -p 'require("electron")')
# Direct execution of pinned independent candidates on macOS, one at a time.
# No network access by test windows, no account, release, signing or secret.
export NODE_OPTIONS=--max-old-space-size=3072
export SENTRY_AUTH_TOKEN='' GITHUB_TOKEN='' GH_TOKEN='' NPM_TOKEN='' NODE_AUTH_TOKEN=''
cd "$repo"
run_case() {
  local id=$1 sha=$2
  mkdir -p "$EVID/$id"
  git switch --detach "$sha"
  test "$(git rev-parse HEAD)" = "$sha"
  git rev-parse HEAD HEAD^{tree} | tee "$EVID/$id/source.txt"
  case "$id" in
    2350) tests=(electron/ts/lib/macWindowChrome.test.ts electron/ts/window.macWindowChrome.test.ts);;
    2405) tests=(src/ts/component/block/dataview/view/gridHeaderPosition.test.ts);;
    2426) tests=(src/ts/lib/markdownBlock.test.ts src/ts/lib/mark.test.ts);;
  esac
  # Actual macOS shell / CPU regression tests. Full Linux suite baseline is red
  # for unrelated pre-existing causes, so it is not misrepresented as green.
  node node_modules/vitest/vitest.mjs run "${tests[@]}" --maxWorkers=2 | tee "$EVID/$id/targeted-unit.log"
  case "$id" in
    2350) "$ELECTRON_EXE" "$qa/2350/native-chrome.cjs" | tee "$EVID/$id/native-ui.log";;
    2405)
      cp "$qa/2405/"{compile-fixture.mjs,browser-fixture.py,electron-main.cjs} "$EVID/$id/"
      (cd "$EVID/$id"; node compile-fixture.mjs; python3 browser-fixture.py) | tee "$EVID/$id/native-ui.log";;
    2426)
      cp "$qa/2426/config.ts" nativeqa-2426.config.ts
      cp "$qa/2426/fixture.html" nativeqa-2426.html
      cp "$qa/2426/fixture.tsx" nativeqa-2426.tsx
      node node_modules/vite/bin/vite.js build --config nativeqa-2426.config.ts | tee "$EVID/$id/fixture-build.log"
      QA_EVIDENCE="$EVID/$id" QA_FIXTURE_DIR="$repo/nativeqa-2426-build" "$ELECTRON_EXE" "$qa/2426/native-editor.cjs" | tee "$EVID/$id/native-ui.log"
    ;;
  esac
}
# Run all three even if an earlier case fails, recording a separate exit code.
# Separate `bash -e` invocation preserves errexit (shell `if function` would not).
export -f run_case
export repo qa EVID
failed=0
for pair in '2350:66fcb5ebaf495b3135be345d2a661b666a94a6d3' '2405:c9305214a7a45028bc36cc800e3573e112a2b8d5' '2426:899eb6d486b042237385d3e227dbcf58842df3b8'; do
  id=${pair%%:*}; sha=${pair#*:}; mkdir -p "$EVID/$id"
  status=0
  bash -euo pipefail -c 'run_case "$1" "$2"' _ "$id" "$sha" || status=$?
  echo "$status" > "$EVID/$id/status.txt"
  echo "#${id} exit=${status}"
  if (( status != 0 )); then failed=1; fi
done
exit "$failed"
