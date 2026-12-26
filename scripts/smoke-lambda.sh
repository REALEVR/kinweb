#!/bin/bash
# Runs build/lambda in AWS's own Lambda image against the Postgres in $DATABASE_URL.
set -euo pipefail
cd "$(dirname "$0")/.."
img=public.ecr.aws/lambda/nodejs:24
docker run -d --name kinweb-smoke --network host -v "$PWD/build/lambda:/var/task:ro" \
  -e NODE_ENV=production -e JWT_SECRET=smoke-test-only-0123456789-0123456789 -e GOOGLE_CLIENT_ID=smoke \
  -e DATABASE_URL="$DATABASE_URL" $img lambda.handler >/dev/null
trap 'docker logs kinweb-smoke 2>&1 | tail -30; docker rm -f kinweb-smoke >/dev/null' EXIT
sleep 3
call() { # method path [json body]
  jq -nc --arg m "$1" --arg p "$2" --arg b "${3:-}" '{version:"2.0",rawPath:$p,rawQueryString:"",
    headers:{"content-type":"application/json","x-forwarded-for":"203.0.113.9",host:"smoke"},
    requestContext:{http:{method:$m,path:$p,sourceIp:"203.0.113.9"}},body:$b,isBase64Encoded:false}' |
    curl -sf localhost:8080/2015-03-31/functions/function/invocations -d @-
}
expect() { # wanted status, then a call
  local want=$1; shift; local r; r=$(call "$@"); local got; got=$(jq .statusCode <<<"$r")
  echo "$1 $2 -> $got"; [ "$got" = "$want" ] || { echo "wanted $want: $r" | cut -c1-600; exit 1; }
}
expect 200 GET /api/health
expect 200 GET /
expect 200 GET /p/some-id
expect 404 GET /assets/missing.js
expect 200 GET /api/people/search
expect 401 GET /api/me/pending
expect 401 GET /api/moderation/summary
expect 404 GET /api/no-such-thing
expect 401 POST /api/payments/flutterwave/webhook '{"data":{"id":1,"tx_ref":"x"}}'
expect 401 POST /api/auth/google '{"credential":"forged"}'
expect 201 POST /api/auth/register '{"email":"smoke@example.com","password":"smoke-test-1"}'
expect 200 POST /api/auth/login '{"email":"smoke@example.com","password":"smoke-test-1"}'
# 3 used above; the 21st attempt in the window is refused.
for _ in $(seq 17); do call POST /api/auth/login '{"email":"nobody@example.com","password":"wrong-pass"}' >/dev/null; done
expect 429 POST /api/auth/login '{"email":"nobody@example.com","password":"wrong-pass"}'
