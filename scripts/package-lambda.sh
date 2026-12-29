#!/bin/bash
# Packs the built server and client into build/lambda for AWS Lambda. Run after `npm run build`.
set -euo pipefail
cd "$(dirname "$0")/.."
out=build/lambda
rm -rf "$out"; mkdir -p "$out/node_modules/@prisma" "$out/node_modules/.prisma"
npx esbuild server/dist/lambda.js --bundle --platform=node --target=node22 --external:@prisma/client \
  --outfile="$out/lambda.js" --log-level=warning
cp -r client/dist "$out/client"
cp -r node_modules/@prisma/client "$out/node_modules/@prisma/client"
cp -r node_modules/.prisma/client "$out/node_modules/.prisma/client"
# Only Lambda's own database engine is needed there.
find "$out/node_modules" \( -name '*.node' ! -name '*rhel-openssl-3.0.x*' -o -name '*wasm*' -o -name '*.map' -o -name '*edge*' \) -type f -delete
test -n "$(find "$out/node_modules" -name '*rhel-openssl-3.0.x*.node')"
(cd "$out" && zip -qr -X ../lambda.zip .)
du -h build/lambda.zip
