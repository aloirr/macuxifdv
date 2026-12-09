#!/usr/bin/env bash
# Aplica na VM uma release imutável promovida no Amazon S3 (zero GitHub / zero GHCR na VM).
#
# Fluxo seguro:
#   1. Baixa de s3://<bucket>/releases/fdv/<versao>/<sha40>/ (ou lê de --dir-release local);
#   2. Valida OFFLINE assinatura Ed25519 (manifesto.json + manifesto.json.sig contra /etc/macuxi/pacote-ed25519.pub),
#      SHA256SUMS externo e SHA256SUMS interno ANTES de qualquer docker load;
#   3. Sob trava exclusiva flock (/var/lock/macuxi-producao-vm.lock), faz snapshot de imagens.env e compose.yml anteriores;
#   4. Aplica o pacote via instalar-pacote.sh;
#   5. Valida as 4 provas obrigatórias pós-deploy (versão + modo operacao + migrações READ ONLY + worker);
#   6. Se qualquer prova falhar, restaura automaticamente imagens.env + compose.yml anteriores, sobe a versão saudável
#      e sai com código 3 (rollback automático).
set -euo pipefail
set +x

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUCKET="${MACUXI_S3_BUCKET:-macuxi-pacotes-offline-883332786767}"
VERSAO=""
SHA=""
DIR_RELEASE=""
CHAVE_PUB="${MACUXI_PACOTE_ED25519_PUB:-/etc/macuxi/pacote-ed25519.pub}"
DIR_APP="${MACUXI_DIR:-/opt/macuxi}"
DIR_CONFIG="${MACUXI_DBCTL_CONFIG_DIR:-/etc/macuxi/fdv}"
API_URL_EXPLICITA=0
WEB_URL_EXPLICITA=0
[ -n "${MACUXI_API_SAUDE_URL:-}" ] && API_URL_EXPLICITA=1
[ -n "${MACUXI_BKO_SAUDE_URL:-}" ] && WEB_URL_EXPLICITA=1
API_URL="${MACUXI_API_SAUDE_URL:-http://127.0.0.1:8100/v1/saude}"
WEB_URL="${MACUXI_BKO_SAUDE_URL:-http://127.0.0.1:3100/login}"
CONTAINER_API="${MACUXI_CONTAINER_API:-macuxi-api-1}"
CONTAINER_WORKER="${MACUXI_CONTAINER_WORKER:-macuxi-worker-1}"
TRAVA_VM="${MACUXI_DEPLOY_LOCK:-/var/lock/macuxi-producao-vm.lock}"
VERIFICADOR_BIN="${MACUXI_VERIFICADOR_POS_DEPLOY:-$SCRIPT_DIR/verificar-pos-deploy.mjs}"
INSTALADOR_BIN="${MACUXI_INSTALADOR_PACOTE:-$SCRIPT_DIR/instalar-pacote.sh}"
TENTATIVAS="${MACUXI_POS_DEPLOY_TENTATIVAS:-15}"
INTERVALO_MS="${MACUXI_POS_DEPLOY_INTERVALO_MS:-4000}"

while [ $# -gt 0 ]; do
  case "$1" in
    --versao) VERSAO="${2:-}"; shift 2 ;;
    --sha) SHA="${2:-}"; shift 2 ;;
    --bucket) BUCKET="${2:-}"; shift 2 ;;
    --dir-release) DIR_RELEASE="${2:-}"; shift 2 ;;
    --chave-publica) CHAVE_PUB="${2:-}"; shift 2 ;;
    --pasta) DIR_APP="${2:-}"; shift 2 ;;
    --config-dir) DIR_CONFIG="${2:-}"; shift 2 ;;
    --api-url) API_URL="${2:-}"; API_URL_EXPLICITA=1; shift 2 ;;
    --web-url) WEB_URL="${2:-}"; WEB_URL_EXPLICITA=1; shift 2 ;;
    --trava) TRAVA_VM="${2:-}"; shift 2 ;;
    --tentativas) TENTATIVAS="${2:-}"; shift 2 ;;
    --intervalo-ms) INTERVALO_MS="${2:-}"; shift 2 ;;
    -h|--help)
      echo "Uso: $0 --versao <vX.Y.Z> --sha <sha40> [--bucket <bucket>] [--dir-release <dir>] [--chave-publica <pub>]"
      exit 0
      ;;
    *) echo "[aplicar-release-s3] argumento desconhecido: $1" >&2; exit 2 ;;
  esac
done

log() { echo "[aplicar-release-s3] $*"; }
erro() { echo "[aplicar-release-s3] ERRO: $*" >&2; exit 1; }

[ -n "$VERSAO" ] || erro "informe --versao"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || erro "informe --sha com 40 hex minúsculos"
[ -f "$CHAVE_PUB" ] || erro "chave pública Ed25519 ausente: $CHAVE_PUB"

TMP_WORK="$(mktemp -d "${TMPDIR:-/tmp}/macuxifdv-release-s3.XXXXXX")"
trap 'rm -rf "$TMP_WORK"' EXIT

if [ -n "$DIR_RELEASE" ]; then
  [ -d "$DIR_RELEASE" ] || erro "diretório de release ausente: $DIR_RELEASE"
  RELEASE_LOCAL="$DIR_RELEASE"
else
  command -v aws >/dev/null 2>&1 || erro "aws cli ausente na VM"
  RELEASE_LOCAL="$TMP_WORK/release"
  mkdir -p "$RELEASE_LOCAL"
  PREFIXO="s3://${BUCKET}/releases/fdv/${VERSAO}/${SHA}/"
  log "baixando release imutável de ${PREFIXO}"
  aws s3 cp --recursive "$PREFIXO" "$RELEASE_LOCAL/" --only-show-errors
fi

[ -f "$RELEASE_LOCAL/manifesto.json" ] || erro "manifesto.json ausente na release"
[ -f "$RELEASE_LOCAL/manifesto.json.sig" ] || erro "manifesto.json.sig ausente na release"
[ -f "$RELEASE_LOCAL/SHA256SUMS" ] || erro "SHA256SUMS externo ausente na release"

PACOTE_NOME="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).pacote_arquivo || '')" "$RELEASE_LOCAL/manifesto.json")"
MIGRACAO_HEAD="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).migracao_head || 'nenhuma')" "$RELEASE_LOCAL/manifesto.json")"
PACOTE_ARQ="$RELEASE_LOCAL/$PACOTE_NOME"
[ -f "$PACOTE_ARQ" ] || erro "arquivo de pacote ausente: $PACOTE_ARQ"

# 1. Validação criptográfica Ed25519 offline ANTES de tocar na aplicação
log "validando assinatura Ed25519 offline do manifesto contra $CHAVE_PUB"
node "$SCRIPT_DIR/manifesto-pacote.mjs" verificar \
  --manifesto "$RELEASE_LOCAL/manifesto.json" \
  --sig "$RELEASE_LOCAL/manifesto.json.sig" \
  --chave-publica "$CHAVE_PUB" \
  --pacote "$PACOTE_ARQ" \
  --produto fdv

# 2. Execução serializada sob flock + snapshot para rollback automático
mkdir -p "$(dirname "$TRAVA_VM")"
if [ "$(id -u)" -eq 0 ]; then
  [ ! -L "$TRAVA_VM" ] || erro "trava de deploy inválida (symlink): $TRAVA_VM"
  SOCK_GRP="$(stat -c '%G' /var/run/docker.sock 2>/dev/null || echo docker)"
  if [ -f "$TRAVA_VM" ]; then
    chown "root:$SOCK_GRP" "$TRAVA_VM" 2>/dev/null || chown root:root "$TRAVA_VM"
    chmod 660 "$TRAVA_VM" 2>/dev/null || true
  else
    install -o root -g "$SOCK_GRP" -m 660 /dev/null "$TRAVA_VM" 2>/dev/null \
      || install -o root -g root -m 660 /dev/null "$TRAVA_VM"
  fi
fi
exec 9>"$TRAVA_VM"
flock -w 300 9 || erro "não consegui obter trava de deploy ($TRAVA_VM)"

SNAP_DIR="$TMP_WORK/snapshot-anterior"
mkdir -p "$SNAP_DIR"
TEM_SNAPSHOT=0
if [ -f "$DIR_APP/imagens.env" ] && [ -f "$DIR_APP/compose.yml" ]; then
  cp -p "$DIR_APP/imagens.env" "$SNAP_DIR/imagens.env"
  cp -p "$DIR_APP/compose.yml" "$SNAP_DIR/compose.yml"
  TEM_SNAPSHOT=1
fi

fazer_rollback() {
  log "INICIANDO ROLLBACK AUTOMÁTICO para versão anterior saudável..."
  if [ "$TEM_SNAPSHOT" -eq 1 ]; then
    cp -p "$SNAP_DIR/imagens.env" "$DIR_APP/imagens.env"
    cp -p "$SNAP_DIR/compose.yml" "$DIR_APP/compose.yml"
    (
      cd "$DIR_APP"
      docker compose --env-file .env --env-file imagens.env up -d --remove-orphans || true
    )
    log "rollback automático aplicado: versão anterior restaurada."
  else
    log "sem snapshot anterior para restaurar (primeira instalação)."
  fi
}

log "aplicando pacote offline $PACOTE_NOME"
if ! MACUXI_DIR="$DIR_APP" MACUXI_DBCTL_CONFIG_DIR="$DIR_CONFIG" \
  bash "$INSTALADOR_BIN" \
  --pacote "$PACOTE_ARQ" \
  --checksums "$RELEASE_LOCAL/SHA256SUMS" \
  --manifesto "$RELEASE_LOCAL/manifesto.json" \
  --chave-publica "$CHAVE_PUB" \
  --exigir-assinatura; then
  fazer_rollback
  exit 3
fi

# 3. Se setup já foi concluído, exige as 4 provas pós-deploy; qualquer falha dispara rollback automático
if [ -f "$DIR_CONFIG/setup-concluido.json" ]; then
  resolver_porta_fdv() {
    local servico="$1" interna="$2" var_env="$3" padrao="$4" hp="" porta=""
    if [ -f "$DIR_APP/compose.yml" ] && command -v docker >/dev/null 2>&1; then
      hp="$(cd "$DIR_APP" && docker compose --env-file .env --env-file imagens.env port "$servico" "$interna" 2>/dev/null | head -n1 | tr -d '\r' || true)"
      if [ -n "$hp" ]; then
        echo "${hp/0.0.0.0:/127.0.0.1:}"
        return 0
      fi
    fi
    if [ -f "$DIR_APP/imagens.env" ]; then
      porta="$(grep -E "^${var_env}=" "$DIR_APP/imagens.env" | tail -n1 | cut -d= -f2- | tr -d '\r' || true)"
    fi
    echo "127.0.0.1:${porta:-$padrao}"
  }
  if [ "$API_URL_EXPLICITA" -eq 0 ]; then
    API_URL="http://$(resolver_porta_fdv api 8100 MACUXI_API_PORTA_HOST 8100)/v1/saude"
  fi
  if [ "$WEB_URL_EXPLICITA" -eq 0 ]; then
    WEB_URL="http://$(resolver_porta_fdv bko 3100 MACUXI_BKO_PORTA_HOST 3100)/login"
  fi
  log "executando as 4 provas obrigatórias pós-deploy (versão=$VERSAO, migracao_head=$MIGRACAO_HEAD, api=$API_URL, web=$WEB_URL)"
  if ! node "$VERIFICADOR_BIN" \
    --versao "$VERSAO" \
    --pasta "$DIR_APP" \
    --api-url "$API_URL" \
    --web-url "$WEB_URL" \
    --container-api "$CONTAINER_API" \
    --container-worker "$CONTAINER_WORKER" \
    --migracao-head "$MIGRACAO_HEAD" \
    --tentativas "$TENTATIVAS" \
    --intervalo-ms "$INTERVALO_MS"; then
    log "ERRO: falha em uma ou mais provas pós-deploy — acionando rollback automático!"
    fazer_rollback
    exit 3
  fi
  log "SUCESSO: todas as 4 provas pós-deploy confirmadas para Macuxi FDV $VERSAO."
else
  log "primeira instalação detectada (sem setup-concluido.json): aguardando primeira configuração."
fi
