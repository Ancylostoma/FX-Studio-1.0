#!/usr/bin/env bash
# Installs Juanita on this machine with the real installer, as a person would on a new server, and
# checks HTTPS, the owner account, the worker, and a backup that survives losing the data.
# Only for throwaway Ubuntu machines (CI): it changes the firewall and installs Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -n "${CI:-}" ] || { echo "Only for CI: it changes this machine"; exit 1; }

echo "::group::Installer (Docker is removed first, to test that part too)"
sudo systemctl stop docker docker.socket || true
sudo apt-get remove -yq docker-ce docker-ce-cli docker-compose-plugin docker-buildx-plugin containerd.io moby-engine moby-cli moby-compose moby-buildx >/dev/null 2>&1 || true
sudo MARLA_YES=1 MARLA_HTTPS_TRIES=1 MARLA_DOMAIN=localhost MARLA_SOURCE="$PWD" bash scripts/server-setup.sh | sed -E 's/(MARLA_ENCRYPTION_KEY|BACKUP_PASSPHRASE)=.*/\1=(hidden)/'
echo "::endgroup::"

dc() { sudo docker compose --project-directory /opt/marla "$@"; }
env_value() { sudo sed -n "s/^$1=//p" /opt/marla/.env; }
# Caddy signs "localhost" with its own certificate, hence -k (and MARLA_HTTPS_TRIES: no point in waiting for a public one).
api() { curl -kfsS --max-time 20 -H 'content-type: application/json' ${TOKEN:+-H "authorization: Bearer $TOKEN"} "https://localhost$1" "${@:2}"; }
fail() { echo "FAIL: $*"; dc logs --tail 60; exit 1; }

echo "== HTTPS and owner account"
api /api/health | grep -q '"ok":true' || fail health
[ "$(curl -s -o /dev/null -w '%{redirect_url}' http://localhost/)" = https://localhost/ ] || fail "plain HTTP does not redirect"
sudo ss -ltnH | awk '{print $4}' | grep ':8787$' | grep -vq '^127.0.0.1' && fail "the app is open past the firewall"
sudo ufw status | grep -q 'Status: active' || fail firewall
[ "$(sudo stat -c %a /opt/marla/.env)" = 600 ] || fail ".env can be read by others: $(sudo ls -l /opt/marla/.env)"
account='"email":"ana@example.com","name":"Ana","password":"una-clave-larga","client":"mobile"'
api /api/auth/register -d "{$account}" >/dev/null 2>&1 && fail "somebody without the code became the owner"
TOKEN=$(api /api/auth/register -d "{$account,\"setupCode\":\"$(env_value SETUP_CODE)\"}" | sed -E 's/.*"token":"([^"]+)".*/\1/')
[ ${#TOKEN} -gt 20 ] || fail token

echo "== Background work"
for _ in $(seq 1 30); do api /api/system | grep -q '"expected":true,"ok":true' && break; sleep 2; done
api /api/system | grep -q '"expected":true,"ok":true' || fail worker
api /api/tasks -d '{"title":"Comprar pan"}' >/dev/null

echo "== Backups: encrypted, outside the server, and restored"
# A small S3 server that checks the signatures, as the real services do.
sudo docker run -d --name s3 --network marla_default --entrypoint sh ghcr.io/versity/versitygw:v1.12.0 -c \
  'mkdir -p /data/copias && exec "$(find / -xdev -type f -name versitygw | head -n 1)" --port :9000 --access marla-test --secret marla-test-secret posix --nometa /data' >/dev/null
sudo sed -i -e 's#^BACKUP_S3_ENDPOINT=.*#BACKUP_S3_ENDPOINT=http://s3:9000#' -e 's#^BACKUP_S3_BUCKET=.*#BACKUP_S3_BUCKET=copias#' -e 's#^BACKUP_S3_REGION=.*#BACKUP_S3_REGION=us-east-1#' \
  -e 's#^BACKUP_S3_KEY_ID=.*#BACKUP_S3_KEY_ID=marla-test#' -e 's#^BACKUP_S3_SECRET=.*#BACKUP_S3_SECRET=marla-test-secret#' /opt/marla/.env
dc up -d backup
sleep 5
sudo docker logs s3 | tail -3
dc exec -T backup marla-backup now
dc exec -T backup marla-backup check
api /api/system | grep -q '"backup":{"ok":true,.*"offsite":true' || fail "offsite backup not reported"
dc exec -T postgres psql -qU marla marla -c 'DELETE FROM "User"'
api /api/tasks >/dev/null 2>&1 && fail "the data should be gone"
dc stop api worker
dc exec -T backup sh -c 'rm /backups/marla-*.enc && marla-backup restore "marla-dia-$(date -u +%u).dump.enc"'
dc up -d
for _ in $(seq 1 30); do api /api/health >/dev/null 2>&1 && break; sleep 2; done
api /api/tasks | grep -q 'Comprar pan' || fail "the task did not come back"

echo "== Repeating the installer updates and keeps the data and the keys"
before=$(sudo sha256sum /opt/marla/.env)
sudo MARLA_YES=1 MARLA_HTTPS_TRIES=1 MARLA_SOURCE="$PWD" bash scripts/server-setup.sh >/tmp/update.log 2>&1 || { tail -40 /tmp/update.log; fail update; }
[ "$before" = "$(sudo sha256sum /opt/marla/.env)" ] || fail "the keys changed"
api /api/tasks | grep -q 'Comprar pan' || fail "the data was lost in the update"

echo "== Memory in use"
sudo docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'
echo "Server installation OK"
