#!/usr/bin/env bash
# Restores a nightly backup's data into a database that already has the schema (a fresh Supabase project
# after `supabase db push`, or the local stack after `supabase db reset`). Everything happens in ONE
# transaction: if any statement fails, nothing changes.
#
#   scripts/restore-db.sh <backup folder> <postgres connection URL>
#
# The folder holds data.sql (schemas public and auth) from the Backup workflow (decrypt first:
#   age -d -i key.txt rollcall-….tar.gz.age | tar -xz -C <folder>).
# Rows the migrations seed (settings, blocked domains) are replaced by the backup's. Files are restored
# separately through the Storage API: node scripts/restore-storage.mjs <folder>/storage
set -euo pipefail
dir=${1:?backup folder}; url=${2:?database URL}
[ -f "$dir/data.sql" ] || { echo "missing $dir/data.sql" >&2; exit 1; }

psql "$url" -v ON_ERROR_STOP=1 --single-transaction -q <<SQL
set session_replication_role = replica;
do \$\$
declare t text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into t from pg_tables where schemaname = 'public';
  if t is not null then execute 'truncate ' || t || ' cascade'; end if;
end \$\$;
do \$\$
declare t text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into t from pg_tables
   where schemaname = 'auth' and tablename <> 'schema_migrations';
  execute 'truncate ' || t || ' cascade';
end \$\$;
\i $dir/data.sql
SQL
echo "Restore finished. Restore files with: node scripts/restore-storage.mjs <folder>/storage"
