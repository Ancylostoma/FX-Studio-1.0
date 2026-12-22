#!/usr/bin/env bash
# Encrypted backups of Juanita's database.
#
#   marla-backup loop             every day (this is what the container runs)
#   marla-backup now              right now
#   marla-backup list             copies in this server
#   marla-backup check            restores the last copy into a temporary database and looks at it
#   marla-backup restore <name>   puts a copy back; the current database is kept under another name
#
# Copies are encrypted with BACKUP_PASSPHRASE before they are stored or sent anywhere. With
# BACKUP_S3_* set they also go to storage outside the server (any S3-compatible service): one per
# weekday and one per month, which replace themselves. The result is written to the SystemStatus
# table, where Juanita reads it to warn when backups fail or stop.
set -euo pipefail
umask 077

: "${DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?}"
DIR=${BACKUP_DIR:-/backups}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-7}
SERVER=${DATABASE_URL%/*}
DB=${DATABASE_URL##*/}
TEST_DB=marla_restore_test

sql() { psql "$1" -qAtX -v ON_ERROR_STOP=1 "${@:2}"; }

# report <key> <ok> <offsite> <file> <error>
report() {
  sql "$DATABASE_URL" -v key="$1" -v ok="$2" -v offsite="$3" -v file="$4" -v error="$5" <<'SQL'
INSERT INTO "SystemStatus" ("key", "value", "updatedAt")
VALUES (:'key', jsonb_strip_nulls(jsonb_build_object('ok', :'ok'::boolean, 'offsite', :'offsite'::boolean, 'file', NULLIF(:'file', ''), 'error', NULLIF(:'error', ''))), now() AT TIME ZONE 'UTC')
ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = EXCLUDED."updatedAt";
SQL
}

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$1"; }

offsite() { [ -n "${BACKUP_S3_ENDPOINT:-}" ] && [ -n "${BACKUP_S3_BUCKET:-}" ]; }
# The key goes through a file descriptor: arguments can be seen in the list of processes.
s3() {
  local name=$1
  shift
  curl --silent --show-error --fail --retry 3 --max-time 1800 --aws-sigv4 "aws:amz:${BACKUP_S3_REGION:-auto}:s3" \
    --config <(printf 'user = "%s:%s"\n' "$BACKUP_S3_KEY_ID" "$BACKUP_S3_SECRET") "$@" "${BACKUP_S3_ENDPOINT%/}/$BACKUP_S3_BUCKET/$name"
}
send() {
  # The service compares what it receives with this fingerprint and refuses a damaged copy.
  s3 "$2" --upload-file "$1" --header "x-amz-content-sha256: $(sha256sum "$1" | cut -d' ' -f1)" --output /dev/null &&
    echo "Enviada fuera del servidor: $2"
}

newest() { find "$DIR" -name 'marla-*.dump.enc' | sort | tail -n 1; }

backup() {
  local file
  file="$DIR/marla-$(date -u +%F).dump.enc"
  # The job queue is left out: Juanita builds it again, and old jobs must not run twice after a restore.
  pg_dump "$DATABASE_URL" --format=custom --exclude-schema=pgboss | encrypt >"$file.tmp"
  mv "$file.tmp" "$file"
  echo "Copia hecha: $(basename "$file") ($(stat -c %s "$file") bytes)"
  local sent=false month
  if offsite; then
    send "$file" "marla-dia-$(date -u +%u).dump.enc" || { echo "La copia se hizo, pero no se pudo enviar fuera del servidor"; exit 1; }
    month=$(date -u +%Y-%m)
    if [ ! -e "$DIR/.mes-$month" ]; then
      send "$file" "marla-mes-$(date -u +%m).dump.enc"
      touch "$DIR/.mes-$month"
    fi
    sent=true
  fi
  find "$DIR" -name 'marla-*.dump.enc' -mtime "+$KEEP_DAYS" -delete
  touch "$DIR/.ultima"
  report backup true "$sent" "$(basename "$file")" ''
}

# load <file> <database>: creates the database and fills it with the copy
load() {
  sql "$SERVER/postgres" -c "DROP DATABASE IF EXISTS \"$2\"" -c "CREATE DATABASE \"$2\"" 2>/dev/null
  decrypt "$1" | pg_restore --no-owner --exit-on-error --dbname "$SERVER/$2"
}

check() {
  local file count
  file=$(newest)
  [ -n "$file" ] || { echo "Todavía no hay copias"; exit 1; }
  if offsite; then # The one that matters after a disaster is the one outside.
    file=$(mktemp)
    s3 "marla-dia-$(date -u -r "$DIR/.ultima" +%u).dump.enc" --output "$file"
  fi
  load "$file" "$TEST_DB"
  count="SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL"
  local restored live users
  restored=$(sql "$SERVER/$TEST_DB" -c "$count")
  live=$(sql "$DATABASE_URL" -c "$count")
  users=$(sql "$SERVER/$TEST_DB" -c 'SELECT count(*) FROM "User"')
  sql "$SERVER/postgres" -c "DROP DATABASE \"$TEST_DB\""
  if offsite; then rm -f "$file"; fi
  [ "$restored" -gt 0 ] && [ "$restored" -le "$live" ] || { echo "La copia restaurada está incompleta"; exit 1; }
  touch "$DIR/.comprobada"
  report restore_test true false '' ''
  echo "Copia comprobada: se restaura bien (cuentas: $users)"
}

restore() {
  local file=$1 old
  if [ ! -e "$DIR/$file" ] && offsite; then
    s3 "$file" --output "$DIR/descargada.tmp"
    file=descargada.tmp
  fi
  [ -e "$DIR/$file" ] || { echo "No existe la copia $1. Mira las que hay con: marla-backup list"; exit 1; }
  echo "Leyendo la copia..."
  load "$DIR/$file" "${DB}_restaurada"
  old="${DB}_antes_$(date -u +%Y%m%d%H%M%S)"
  if ! sql "$SERVER/postgres" -c "ALTER DATABASE \"$DB\" RENAME TO \"$old\""; then
    sql "$SERVER/postgres" -c "DROP DATABASE \"${DB}_restaurada\""
    echo "No he cambiado nada: Juanita está en marcha. Párala antes con: docker compose stop api worker"
    exit 1
  fi
  sql "$SERVER/postgres" -c "ALTER DATABASE \"${DB}_restaurada\" RENAME TO \"$DB\""
  rm -f "$DIR/descargada.tmp"
  echo "Copia restaurada. La base de datos anterior sigue guardada como $old"
}

# Runs a step apart, so that any error inside stops it, and writes the failure down.
attempt() {
  local key=$1 out
  if out=$("$BASH" "$0" "_$2" 2>&1); then
    echo "$out"
  else
    echo "$out" >&2
    report "$key" false false '' "$(tail -n 1 <<<"$out" | cut -c1-300)" || true
    return 1
  fi
}
older_than_hours() { [ ! -e "$1" ] || [ -n "$(find "$1" -mmin "+$(($2 * 60))")" ]; }

case "${1:-loop}" in
  loop)
    while true; do
      if older_than_hours "$DIR/.ultima" 23; then attempt backup backup || true; fi
      if [ -e "$DIR/.ultima" ] && older_than_hours "$DIR/.comprobada" 167; then attempt restore_test check || true; fi
      sleep 3600 &
      wait $! # so that "docker stop" does not have to wait for the sleep
    done
    ;;
  now) attempt backup backup ;;
  check) attempt restore_test check ;;
  list) find "$DIR" -name 'marla-*.dump.enc' -exec ls -l {} + | sort -k 9 ;;
  restore) restore "${2:?Falta el nombre de la copia. Mira las que hay con: marla-backup list}" ;;
  _backup) backup ;;
  _check) check ;;
  *) sed -n '2,8p' "$0" && exit 2 ;;
esac
