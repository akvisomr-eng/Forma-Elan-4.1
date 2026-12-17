#!/usr/bin/env bash
set -euo pipefail
# Stage outside the checkout so the tracked entrypoint is never overwritten.
target=${1:?Supply an empty staging directory}
entry=supabase/functions/forma-erp/index.ts
[[ ! -e "$target/$entry" ]]
npx --yes esbuild@0.25.12 "$entry" --bundle --format=esm --platform=neutral '--external:npm:*' --outfile="$target/$entry"
node --input-type=module --check < "$target/$entry"
