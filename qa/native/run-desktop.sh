#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$1" && pwd)
qa=$(cd "$2" && pwd)
EVID=$(mkdir -p "$3" && cd "$3" && pwd)
corrected2350="$4"
[[ "$corrected2350" =~ ^[0-9a-f]{40}$ ]]
ulimit -c 0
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
  if [[ "$id" == 2350 ]]; then
    test "$(git rev-parse HEAD^)" = 66fcb5ebaf495b3135be345d2a661b666a94a6d3
    test "$(git rev-parse HEAD^{tree})" = f280daa6faea32caa4a30dab430cdd1ca7892c5b
  fi
  if [[ "$id" == 2426 ]]; then
    test "$(git rev-parse HEAD^{tree})" = 4af6dc3cceb07e55b2e4278a0ec8f3435580cc6f
  fi
  case "$id" in
    2350) tests=(electron/ts/lib/macWindowChrome.test.ts electron/ts/window.macWindowChrome.test.ts);;
    2426) tests=(src/ts/lib/markdownBlock.test.ts src/ts/lib/mark.test.ts);;
  esac
  # Actual macOS shell / CPU regression tests. Full Linux suite baseline is red
  # for unrelated pre-existing causes, so it is not misrepresented as green.
  node node_modules/vitest/vitest.mjs run "${tests[@]}" --maxWorkers=2 2>&1 | tee "$EVID/$id/targeted-unit.log"
  case "$id" in
    2350) "$ELECTRON_EXE" "$qa/2350/native-chrome.cjs" 2>&1 | tee "$EVID/$id/native-ui.log";;
    2426)
      cp "$qa/2426/config.ts" nativeqa-2426.config.ts
      cp "$qa/2426/fixture.html" nativeqa-2426.html
      cp "$qa/2426/fixture.tsx" nativeqa-2426.tsx
      # Public standard macOS ARM runners have 7 GiB RAM. Keep the upstream
      # 8192 MiB maximum only when affordable; reserve 2048 MiB for macOS,
      # native helpers and non-heap allocations, scope the increase to Vite.
      local ram_bytes ram_mb heap_mb
      ram_bytes="$(sysctl -n hw.memsize)"
      [[ "$ram_bytes" =~ ^[0-9]+$ ]]
      ram_mb=$((ram_bytes / 1024 / 1024))
      heap_mb=$((ram_mb - 2048))
      if (( heap_mb > 8192 )); then heap_mb=8192; fi
      if (( heap_mb <= 3072 )); then echo 'Insufficient RAM for fixture build' >&2; exit 1; fi
      printf 'runner_ram_mib=%s\nnode_heap_limit_mib=%s\n' "$ram_mb" "$heap_mb" | tee "$EVID/$id/memory.txt"
      env NODE_OPTIONS="--max-old-space-size=$heap_mb" node -e 'console.log("effective_heap_limit_mib="+Math.round(require("node:v8").getHeapStatistics().heap_size_limit/1024/1024))' | tee -a "$EVID/$id/memory.txt"
      env NODE_OPTIONS="--max-old-space-size=$heap_mb" node node_modules/vite/bin/vite.js build --config nativeqa-2426.config.ts 2>&1 | tee "$EVID/$id/fixture-build.log"
      QA_EVIDENCE="$EVID/$id" QA_FIXTURE_DIR="$repo/nativeqa-2426-build" "$ELECTRON_EXE" "$qa/2426/native-editor.cjs" 2>&1 | tee "$EVID/$id/native-ui.log"
    ;;
  esac
}
# Rerun only the two previously failing candidates; #2405 already passed.
# Separate `bash -e` invocation preserves errexit (shell `if function` would not).
export -f run_case
export repo qa EVID
failed=0
for pair in "2350:$corrected2350" '2426:899eb6d486b042237385d3e227dbcf58842df3b8'; do
  id=${pair%%:*}; sha=${pair#*:}; mkdir -p "$EVID/$id"
  status=0
  bash -euo pipefail -c 'run_case "$1" "$2"' _ "$id" "$sha" || status=$?
  echo "$status" > "$EVID/$id/status.txt"
  echo "#${id} exit=${status}"
  if (( status != 0 )); then failed=1; fi
done
exit "$failed"
