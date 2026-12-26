#!/usr/bin/env bash
# Writes .env.local for local development and the E2E suites from the running local Supabase stack.
# Square values point at the mock in e2e/mock-square.mjs; nothing here is a real credential.
set -euo pipefail
eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
cat > .env.local <<ENV
VITE_SUPABASE_URL=${API_URL}
VITE_SUPABASE_ANON_KEY=${ANON_KEY}
SUPABASE_URL=${API_URL}
SUPABASE_SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}
APP_URL=http://localhost:5173
FORM_TOKEN_SECRET=local-test-secret-$(openssl rand -hex 16)
SQUARE_API_BASE=http://localhost:4010
SQUARE_ENVIRONMENT=sandbox
SQUARE_ACCESS_TOKEN=test-access-token
SQUARE_APPLICATION_ID=sandbox-sq0idb-test
SQUARE_LOCATION_ID=LTEST123
SQUARE_WEBHOOK_SIGNATURE_KEY=test-signature-key
SQUARE_WEBHOOK_URL=http://localhost:5173/api/square-webhook
ENV
echo "Wrote .env.local for ${API_URL}"
