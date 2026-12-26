#!/usr/bin/env bash
# Local disaster-recovery drill: backs up the local Supabase stack exactly like the nightly workflow,
# wipes it, restores it, and checks that every table has the same row count afterwards.
# DESTROYS AND RECREATES THE LOCAL DATABASE. Needs `supabase start` and .env.local.
set -euo pipefail
export PGPASSWORD=postgres
DB=postgresql://postgres:postgres@127.0.0.1:54322/postgres
dir=$(mktemp -d)
counts() {
  # exact counts (statistics can lag)
  psql "$DB" -At <<'SQL'
do $$ declare r record; n bigint; begin
  create temp table _c (t text, n bigint);
  for r in select schemaname s, tablename t from pg_tables where schemaname = 'public' or (schemaname = 'auth' and tablename in ('users', 'identities', 'mfa_factors')) loop
    execute format('select count(*) from %I.%I', r.s, r.t) into n; insert into _c values (r.s || '.' || r.t, n);
  end loop; end $$;
select t || '=' || n from _c order by t;
select 'storage.objects=' || count(*) from storage.objects;
SQL
}
eval "$(grep -E '^(SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY)=' .env.local | sed 's/^/export /')"
counts > "$dir/before.txt"
npx supabase db dump --local --data-only --use-copy --schema public,auth -f "$dir/data.sql" >/dev/null
node scripts/backup-storage.mjs "$dir/storage"
echo "Wiping the local database…"; npx supabase db reset >/dev/null
bash scripts/restore-db.sh "$dir" "$DB" >/dev/null
node scripts/restore-storage.mjs "$dir/storage"
counts > "$dir/after.txt"
if diff -u "$dir/before.txt" "$dir/after.txt"; then echo "DRILL PASSED: $(wc -l < "$dir/before.txt") tables match ($dir)"; else echo "DRILL FAILED"; exit 1; fi
