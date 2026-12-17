#!/usr/bin/env bash
set -euo pipefail
mkdir -p _site/src
npm ci --prefix studio --no-audit --no-fund
studio/node_modules/.bin/esbuild studio/design.mjs --bundle --minify --format=esm --outfile=_site/src/design.js
cp studio/survey.js _site/src/
cp index.html _site/studio.html
cp management-prototype.html construction-estimator.html field-survey.html _site/
cp src/construction-estimator.mjs _site/src/
if [ -d assets ]; then cp -R assets _site/assets; fi
# Explicit JS extensions for static hosts; no server login on the public demo.
sed 's|./costs.mjs|./costs.js|g' src/rab.mjs >_site/src/rab.js
cp src/costs.mjs _site/src/costs.js
sed -e 's|./src/rab.mjs|./src/rab.js|' -e 's/<details>/<details hidden>/' \
    -e '/<h1>/a\  <p>Demo publik · Data hanya tersimpan di browser ini. Gunakan data contoh, bukan data perusahaan.</p><p><a href="./studio.html">Studio</a> · <a href="./construction-estimator.html">Estimator</a> · <a href="./field-survey.html">Survei lapangan</a></p>' rab.html >_site/index.html
cp _site/index.html _site/rab.html
if [[ "${ENABLE_CLOUD:-0}" != 1 ]]; then rm -f _site/erp.html; exit 0; fi
# Cloud page deliberately has no local-storage fallback.
sed -e 's|./src/rab.mjs|./src/rab.js|' -e 's/<html lang="id">/<html lang="id" data-live="true" data-cloud="true">/' \
    -e '/<h1>/a\  <p>Akses akun terverifikasi · <a href="./">Kembali ke demo</a></p>' rab.html >_site/erp.html
sed -i 's|<p>Demo publik|<p><a href="./erp.html">Masuk ERP perusahaan →</a></p><p>Demo publik|' _site/index.html _site/rab.html
