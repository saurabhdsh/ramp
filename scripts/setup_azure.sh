#!/usr/bin/env bash
# RAMP — set up the whole project on the Azure VM after a clone.
#
# Same machine as SEAL, SciNova, and Weave:
#   rapid-build-dev-server (Ubuntu 24.04, Standard_D2s_v3, East US)
#   public IP 20.127.186.132, user azureuser
#
# On the VM:
#
#   git clone https://github.com/saurabhdsh/ramp.git
#   cd ramp
#   bash scripts/setup_azure.sh
#
# What it does:
#   1. Installs Docker Engine and the Compose plugin if they are missing
#   2. Writes .env (JWT secrets, APP_URL, Azure OpenAI endpoint) if you do not have one
#   3. Builds and starts Postgres, the API, and the web UI
#   4. Waits until http://<public-ip>:3100 answers
#
# The first boot applies migrations, creates the seed users, and loads the sample
# RGS and talent-pool sheets. Re-running the script does not wipe the database
# and does not replace an existing .env.
#
# Optional:
#   PUBLIC_HOST=20.127.186.132
#   AZURE_OPENAI_API_KEY=...     # otherwise you are asked once, input hidden
#   SKIP_COMPOSE=1               # install Docker and write .env, do not start

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BRANCH="${BRANCH:-main}"
PUBLIC_HOST="${PUBLIC_HOST:-}"
APP_PORT="${APP_PORT:-3100}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

info() { echo -e "${GREEN}==>${NC} $*"; }
warn() { echo -e "${YELLOW}WARN${NC} $*"; }
fail() { echo -e "${RED}FAIL${NC} $*"; exit 1; }

need_cmd() { command -v "$1" >/dev/null 2>&1; }

azure_public_ip() {
  local ip
  ip="$(curl -sf -H "Metadata:true" --connect-timeout 2 \
    "http://169.254.169.254/metadata/instance/network/interface/0/ipv4/ipAddress/0/publicIpAddress?api-version=2021-02-01&format=text" \
    2>/dev/null | tr -d '[:space:]' || true)"
  if [[ -n "$ip" && "$ip" != "null" ]]; then
    echo "$ip"
  fi
}

ensure_compose_plugin() {
  if docker compose version >/dev/null 2>&1 || sudo docker compose version >/dev/null 2>&1; then
    return 0
  fi
  info "Installing Docker Compose plugin…"
  sudo mkdir -p /usr/local/lib/docker/cli-plugins
  local arch
  arch="$(uname -m)"
  case "$arch" in
    x86_64) arch="x86_64" ;;
    aarch64|arm64) arch="aarch64" ;;
    *) fail "Unsupported architecture: $arch" ;;
  esac
  sudo curl -fsSL \
    "https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-linux-${arch}" \
    -o /usr/local/lib/docker/cli-plugins/docker-compose
  sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
}

cd "$REPO_ROOT"

if [[ -z "$PUBLIC_HOST" ]]; then
  PUBLIC_HOST="$(azure_public_ip || true)"
fi
PUBLIC_HOST="${PUBLIC_HOST:-20.127.186.132}"

info "RAMP setup on ${PUBLIC_HOST}"

if need_cmd apt-get; then
  info "Installing base packages…"
  sudo apt-get update -y
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl git openssl
else
  warn "apt-get was not found. This script expects Ubuntu on rapid-build-dev-server."
fi

if ! need_cmd docker; then
  info "Installing Docker Engine…"
  curl -fsSL https://get.docker.com | sudo sh
  sudo systemctl enable --now docker || true
fi

ensure_compose_plugin

if ! docker compose version >/dev/null 2>&1 && ! sudo docker compose version >/dev/null 2>&1; then
  fail "docker compose is still missing after install."
fi

if ! id -nG "$USER" | grep -qw docker; then
  info "Adding $USER to the docker group…"
  sudo usermod -aG docker "$USER" || true
  warn "This shell keeps using sudo for Docker. New SSH sessions can run docker without sudo."
fi

DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then
  DOCKER=(sudo docker)
fi

info "Docker: $(${DOCKER[@]} --version)"
info "Compose: $(${DOCKER[@]} compose version)"

if [[ -d "$REPO_ROOT/.git" ]]; then
  info "Updating $REPO_ROOT from origin/${BRANCH}…"
  git -C "$REPO_ROOT" pull --ff-only origin "$BRANCH" || \
    warn "Could not fast-forward. Continuing with the commit already checked out."
fi

prompt_azure_key() {
  AZURE_OPENAI_API_KEY="${AZURE_OPENAI_API_KEY:-}"
  if [[ -n "$AZURE_OPENAI_API_KEY" || ! -t 0 ]]; then
    return
  fi
  echo "Paste the Azure OpenAI key on the next line. The paste stays visible."
  echo "Press Enter with an empty line to skip. Ask RAMP still runs without a key."
  read -r -p "AZURE_OPENAI_API_KEY: " AZURE_OPENAI_API_KEY || true
  AZURE_OPENAI_API_KEY="${AZURE_OPENAI_API_KEY//$'\r'/}"
  AZURE_OPENAI_API_KEY="${AZURE_OPENAI_API_KEY#"${AZURE_OPENAI_API_KEY%%[![:space:]]*}"}"
  AZURE_OPENAI_API_KEY="${AZURE_OPENAI_API_KEY%"${AZURE_OPENAI_API_KEY##*[![:space:]]}"}"
  if [[ -z "$AZURE_OPENAI_API_KEY" ]]; then
    warn "No key was pasted."
  else
    info "Key received: ${#AZURE_OPENAI_API_KEY} characters."
  fi
}

write_azure_key() {
  local file="$1"
  local tmp
  tmp="$(mktemp)"
  local found=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == AZURE_OPENAI_API_KEY=* ]]; then
      printf 'AZURE_OPENAI_API_KEY=%s\n' "$AZURE_OPENAI_API_KEY"
      found=1
    else
      printf '%s\n' "$line"
    fi
  done < "$file" > "$tmp"
  if [[ "$found" == "0" ]]; then
    printf 'AZURE_OPENAI_API_KEY=%s\n' "$AZURE_OPENAI_API_KEY" >> "$tmp"
  fi
  mv "$tmp" "$file"
  chmod 600 "$file" || true
}

ENV_FILE="$REPO_ROOT/.env"
RECREATE_API=0
if [[ -f "$ENV_FILE" ]]; then
  EXISTING_KEY="$(grep '^AZURE_OPENAI_API_KEY=' "$ENV_FILE" | head -1 || true)"
  EXISTING_KEY="${EXISTING_KEY#AZURE_OPENAI_API_KEY=}"
  if [[ -n "$EXISTING_KEY" ]]; then
    info "Azure OpenAI key is already in .env (${#EXISTING_KEY} characters). Leaving it unchanged."
  else
    warn ".env exists and the Azure OpenAI key is empty."
    prompt_azure_key
    if [[ -n "${AZURE_OPENAI_API_KEY:-}" ]]; then
      write_azure_key "$ENV_FILE"
      RECREATE_API=1
      info "Saved the key into .env (${#AZURE_OPENAI_API_KEY} characters)."
    fi
  fi
  unset EXISTING_KEY
else
  prompt_azure_key

  info "Writing .env for http://${PUBLIC_HOST}:${APP_PORT}"
  JWT_ACCESS="$(openssl rand -hex 32)"
  JWT_REFRESH="$(openssl rand -hex 32)"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Generated by scripts/setup_azure.sh on rapid-build-dev-server. Do not commit.
NODE_ENV=production
APP_URL=http://${PUBLIC_HOST}:${APP_PORT}
API_PORT=4100
LOG_LEVEL=info

DATABASE_URL=postgresql://ramp:ramp@postgres:5432/ramp?schema=public

JWT_ACCESS_SECRET=${JWT_ACCESS}
JWT_REFRESH_SECRET=${JWT_REFRESH}
JWT_ACCESS_TTL=30m
JWT_REFRESH_TTL=7d
COOKIE_SECURE=false

# Same Azure OpenAI resource SciNova uses. The deployment name is the model.
AI_PROVIDER=azure
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
AZURE_OPENAI_API_KEY=${AZURE_OPENAI_API_KEY:-}
AZURE_OPENAI_ENDPOINT=https://exxondemofdr.cognitiveservices.azure.com
AZURE_OPENAI_DEPLOYMENT=gpt-5-mini
AZURE_OPENAI_API_VERSION=2024-10-21
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-4-5
AI_MAX_TOKENS=2000
AI_TIMEOUT_MS=45000

MATCH_TOP_N=50
UPLOAD_MAX_MB=200

SEED_SUPERADMIN_EMAIL=admin@ramp.local
SEED_SUPERADMIN_PASSWORD=Ramp@12345
SEED_SAMPLE_DATA=true
EOF
  unset JWT_ACCESS JWT_REFRESH AZURE_OPENAI_API_KEY
  chmod 600 "$ENV_FILE" || true
  if ! grep -q '^AZURE_OPENAI_API_KEY=.\+' "$ENV_FILE"; then
    warn "AZURE_OPENAI_API_KEY is empty. The app will run. Ask RAMP stays on the built-in answers until you set the key and run: sudo docker compose up -d"
  fi
fi

if [[ "${SKIP_COMPOSE:-0}" == "1" ]]; then
  warn "SKIP_COMPOSE=1 — containers were not started."
else
  info "Building and starting Postgres, API, and web…"
  UP_ARGS=(-d --build)
  if [[ "$RECREATE_API" == "1" ]]; then
    UP_ARGS+=(--force-recreate)
  fi
  ${DOCKER[@]} compose -f "$REPO_ROOT/docker-compose.yml" up "${UP_ARGS[@]}"

  info "Waiting until the site answers (first boot also migrates, seeds users, and loads the sample sheets)…"
  ready=0
  for _ in $(seq 1 120); do
    if curl -sf "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null; then
      ready=1
      break
    fi
    sleep 5
  done
  ${DOCKER[@]} compose -f "$REPO_ROOT/docker-compose.yml" ps
  if [[ "$ready" != "1" ]]; then
    warn "The site did not answer on port ${APP_PORT} yet. Check: sudo docker compose logs -f api"
  fi
fi

cat <<EOF

${GREEN}RAMP is set up.${NC}

  VM:      rapid-build-dev-server
  App:     http://${PUBLIC_HOST}:${APP_PORT}
  Login:   admin
  Password: Ramp@12345
  AI key:  $(
    KEY_LINE="$(grep '^AZURE_OPENAI_API_KEY=' "$ENV_FILE" 2>/dev/null | head -1 || true)"
    KEY_LINE="${KEY_LINE#AZURE_OPENAI_API_KEY=}"
    if [[ -n "$KEY_LINE" ]]; then echo "saved (${#KEY_LINE} characters)"; else echo "empty"; fi
  )

Open inbound TCP ${APP_PORT} on the NSG for NIC rapid-build-dev-server999_z1
if the page does not load from your laptop. SEAL stays on 3000 and SciNova on
5173 and 8000, so 3100 does not collide with them.

After you change .env:
  cd ${REPO_ROOT}
  sudo docker compose up -d

Logs:
  sudo docker compose logs -f api

EOF
