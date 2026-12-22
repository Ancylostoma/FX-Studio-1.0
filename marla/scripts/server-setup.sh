#!/usr/bin/env bash
# Juanita: instala o actualiza Juanita en un servidor propio con Ubuntu (pensado para 1 CPU y 2 GB).
#
#   curl -fsSL https://raw.githubusercontent.com/Ancylostoma/FX-Studio-1.0/claude/youthful-sagan-8qrkgi/marla/scripts/server-setup.sh -o marla.sh
#   sudo bash marla.sh
#
# Hace: Docker, cortafuegos, actualizaciones de seguridad automáticas, memoria de intercambio,
# claves nuevas en /opt/marla/.env, HTTPS y copias cifradas diarias. Repetirlo actualiza el programa
# y conserva las claves y los datos.
#
# Sin preguntas: MARLA_DOMAIN=juanita.ejemplo.com MARLA_YES=1 sudo -E bash marla.sh
set -euo pipefail

DIR=/opt/marla
BRANCH=${MARLA_BRANCH:-claude/youthful-sagan-8qrkgi}
SOURCE=${MARLA_SOURCE:-} # una carpeta con el código, en vez de descargarlo

say() { printf '\n\033[1;36m== %s ==\033[0m\n' "$*"; }
ok() { printf '[ok] %s\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
trap 'die "se paró en la línea $LINENO. Copia lo que sale arriba y envíaselo a quien te ayuda. Puedes repetir el mismo comando."' ERR

# ask <pregunta>: lee del teclado aunque el script llegue por una tubería.
ask() {
  local answer=''
  if [ -z "${MARLA_YES:-}" ] && [ -r /dev/tty ]; then read -r -p "$1 " answer </dev/tty || true; fi
  printf '%s' "$answer"
}

[ "$(id -u)" = 0 ] || die "ejecútalo con sudo: sudo bash $0"
. /etc/os-release
[ "$ID" = ubuntu ] || die "este script es para Ubuntu y aquí hay $PRETTY_NAME."
export DEBIAN_FRONTEND=noninteractive

say 'Programas del sistema'
apt-get update -q
apt-get install -yq ca-certificates curl openssl ufw unattended-upgrades >/dev/null
if ! docker compose version >/dev/null 2>&1; then
  # Repositorio oficial de Docker: https://docs.docker.com/engine/install/ubuntu/
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
systemctl enable --now docker >/dev/null 2>&1
ok "Docker $(docker compose version --short)"

cat >/etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
ok 'Actualizaciones de seguridad automáticas'

# Construir Juanita necesita más de 2 GB durante unos minutos.
if [ "$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)" -lt 3900 ] && [ "$(swapon --noheadings | wc -l)" = 0 ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  ok 'Memoria de intercambio de 2 GB'
fi

say 'Cortafuegos'
# El puerto por el que has entrado, por si no es el 22.
SSH_PORT=$(awk '{print $4}' <<<"${SSH_CONNECTION:-}")
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw limit "${SSH_PORT:-22}/tcp" >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443 >/dev/null
ufw --force enable >/dev/null
ok "Solo entran la administración (puerto ${SSH_PORT:-22}) y la web (80 y 443)"

KEYS="$(eval echo "~${SUDO_USER:-root}")/.ssh/authorized_keys"
if [ -s "$KEYS" ]; then
  if [[ "$(ask '¿Entras en este servidor con una llave SSH y no con contraseña? Si dices que sí, apagaré la entrada con contraseña. (s/N)')" =~ ^[sS] ]]; then
    printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\n' >/etc/ssh/sshd_config.d/00-marla.conf
    if sshd -t; then
      systemctl reload ssh
      ok 'Entrada con contraseña apagada. No cierres esta ventana hasta comprobar que entras desde otra.'
    else
      rm /etc/ssh/sshd_config.d/00-marla.conf
      warn 'No he podido apagar la entrada con contraseña. Todo sigue como estaba.'
    fi
  fi
else
  warn 'Entras con contraseña. Es más seguro usar una llave SSH: https://docs.digitalocean.com/products/droplets/how-to/add-ssh-keys/'
fi

say 'Programa'
mkdir -p "$DIR"
cd "$DIR"
if [ -f .env ] && [ -n "$(docker compose ps -q backup 2>/dev/null)" ]; then
  docker compose exec -T backup marla-backup now || warn 'No se pudo hacer una copia antes de actualizar.'
fi
if [ -z "$SOURCE" ]; then
  TMP=$(mktemp -d)
  trap 'rm -rf "$TMP"' EXIT
  curl -fsSL "https://codeload.github.com/Ancylostoma/FX-Studio-1.0/tar.gz/refs/heads/$BRANCH" | tar -xz -C "$TMP"
  SOURCE=$(find "$TMP" -maxdepth 2 -type d -name marla | head -n 1)
fi
[ -f "$SOURCE/docker-compose.cloud.yml" ] || die 'la descarga no contiene Juanita.'
[ ! -e "$SOURCE/.env" ] || die 'la descarga trae un .env inesperado.'
rm -rf apps/server/src apps/web/src packages/shared/src # para no mezclar versiones
tar -C "$SOURCE" --exclude=node_modules --exclude=dist -cf - . | tar -xf -
ok "Código en $DIR"

if [ ! -f .env ]; then
  DOMAIN=${MARLA_DOMAIN:-$(ask '¿Tienes un dominio que ya apunte a este servidor? Escríbelo (por ejemplo juanita.midominio.com), o pulsa Enter si no tienes:')}
  DOMAIN=$(sed -E 's#^https?://##; s#/.*$##' <<<"$DOMAIN" | tr -d '[:space:]')
  if [ -z "$DOMAIN" ]; then
    IP=$(curl -fsS4 --max-time 10 https://api.ipify.org || ip -4 route get 1.1.1.1 | awk '{print $7; exit}')
    DOMAIN="${IP//./-}.sslip.io" # nombre gratuito que apunta a esa misma dirección
  fi
  install -m 600 /dev/null .env # solo la lee root. Con umask no basta: algunas carpetas imponen otros permisos
  cat >.env <<CONF
# Creado por server-setup.sh. No lo publiques ni lo envíes a nadie.
COMPOSE_FILE=docker-compose.yml:docker-compose.cloud.yml
NODE_ENV=production
MARLA_DOMAIN=$DOMAIN
PUBLIC_API_URL=https://$DOMAIN
PUBLIC_WEB_URL=https://$DOMAIN
CORS_ORIGINS=https://$DOMAIN,https://localhost,capacitor://localhost
POSTGRES_PASSWORD=$(openssl rand -hex 24)
MARLA_ENCRYPTION_KEY=$(openssl rand -base64 32)
SETUP_CODE=$(openssl rand -hex 5)
ALLOW_REGISTRATION=false
AGENT_EXECUTION=queue

# Copias de seguridad cifradas. Sin los datos S3 se guardan solo en este servidor.
BACKUP_PASSPHRASE=$(openssl rand -hex 24)
BACKUP_KEEP_DAYS=7
BACKUP_S3_ENDPOINT=
BACKUP_S3_BUCKET=
BACKUP_S3_REGION=
BACKUP_S3_KEY_ID=
BACKUP_S3_SECRET=
CONF
  ok 'Claves nuevas creadas'
fi
value() { sed -n "s/^$1=//p" .env; }
DOMAIN=$(value MARLA_DOMAIN)

say 'Construyendo y arrancando (entre 5 y 20 minutos la primera vez)'
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null # versiones anteriores, que llenarían el disco

say 'Comprobando'
curl -fsS http://127.0.0.1:8787/api/health >/dev/null || die "Juanita no responde. Mira qué pasa con: cd $DIR && docker compose logs --tail 50 api"
ok 'Juanita responde'
SECURE=
for _ in $(seq 1 "${MARLA_HTTPS_TRIES:-24}"); do
  if curl -fsS --max-time 5 "https://$DOMAIN/api/health" >/dev/null 2>&1; then SECURE=1; break; fi
  sleep 5
done
if [ -n "$SECURE" ]; then ok "https://$DOMAIN funciona"; else
  warn "https://$DOMAIN todavía no responde. Si es tu dominio, comprueba que apunta a este servidor. El motivo sale con: cd $DIR && docker compose logs --tail 30 caddy"
fi

printf '\n\033[1;32mJuanita está instalada: https://%s\033[0m\n' "$DOMAIN"
if [ "$(curl -fsS http://127.0.0.1:8787/api/auth/status | grep -c '"hasUsers":false')" = 1 ]; then
  printf '\nCódigo para crear tu cuenta: %s\n' "$(value SETUP_CODE)"
fi
cat <<CONF

GUARDA ESTO FUERA DEL SERVIDOR (en papel o en tu gestor de contraseñas).
Sin estas dos claves, las copias de seguridad no sirven:

  MARLA_ENCRYPTION_KEY=$(value MARLA_ENCRYPTION_KEY)
  BACKUP_PASSPHRASE=$(value BACKUP_PASSPHRASE)

CONF
[ -n "$(value BACKUP_S3_ENDPOINT)" ] || warn "Las copias se guardan solo en este servidor. Para sacarlas fuera, mira docs/SERVIDOR.md en el repositorio."
