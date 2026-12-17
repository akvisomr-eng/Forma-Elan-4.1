#!/usr/bin/env bash
set -euo pipefail
ENABLE_CLOUD=1 bash scripts/build-pages.sh
root=$(mktemp -d)
ln -s "$PWD/_site" "$root/Forma-Elan-4.1"
python3 -m http.server 8764 --bind 127.0.0.1 --directory "$root" &
server=$!
trap 'kill "$server"; unlink "$root/Forma-Elan-4.1"; rmdir "$root"' EXIT
export FORMA_API_URL=http://127.0.0.1:8764/Forma-Elan-4.1/
curl -fsS --retry 5 --retry-connrefused "$FORMA_API_URL" -o /dev/null
node backend/browser.mjs
node backend/studio3d.mjs
