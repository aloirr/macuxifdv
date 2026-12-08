#!/usr/bin/env bash
# Empacota uma versão do Macuxi FDV em pacote offline autocontido (`macuxifdv-<versao>.tar.gz` + `SHA256SUMS`)
# sem dependência de GitHub, GHCR ou Magalu Cloud na VM de destino.
#
# Uso:
#   bash scripts/deploy/producao/empacotar-versao.sh \
#     --versao v1.0.70 \
#     [--saida ./dist-pacote] \
#     [--imagem-api macuxi-api-prod:v1.0.70] \
#     [--imagem-bko macuxi-bko-prod:v1.0.70] \
#     [--sem-docker]
set -euo pipefail

VERSAO=""
SAIDA=""
IMAGEM_API=""
IMAGEM_BKO=""
SEM_DOCKER=0

while [ $# -gt 0 ]; do
  case "$1" in
    --versao) VERSAO="${2:-}"; shift 2 ;;
    --saida) SAIDA="${2:-}"; shift 2 ;;
    --imagem-api) IMAGEM_API="${2:-}"; shift 2 ;;
    --imagem-bko) IMAGEM_BKO="${2:-}"; shift 2 ;;
    --sem-docker) SEM_DOCKER=1; shift ;;
    -h|--help)
      echo "Uso: $0 --versao <vX.Y.Z> [--saida <dir>] [--imagem-api <ref>] [--imagem-bko <ref>] [--sem-docker]"
      exit 0
      ;;
    *)
      echo "[empacotar] argumento desconhecido: $1" >&2
      exit 2
      ;;
  esac
done

if [ -z "$VERSAO" ]; then
  echo "[empacotar] ERRO: informe --versao (ex.: --versao v1.0.70)" >&2
  exit 2
fi
if ! [[ "$VERSAO" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "[empacotar] ERRO: versão inválida: $VERSAO" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RAIZ_REPO="$(cd "$SCRIPT_DIR/../../.." && pwd)"
SAIDA="${SAIDA:-$RAIZ_REPO/dist-pacotes}"
IMAGEM_API="${IMAGEM_API:-macuxi-api-prod:${VERSAO}}"
IMAGEM_BKO="${IMAGEM_BKO:-macuxi-bko-prod:${VERSAO}}"

mkdir -p "$SAIDA"
STAGE_PAI="$(mktemp -d)"
trap 'rm -rf "$STAGE_PAI"' EXIT

NOME_PASTA="macuxifdv-${VERSAO}"
STAGE="$STAGE_PAI/$NOME_PASTA"
mkdir -p "$STAGE/deploy" "$STAGE/db/migrations" "$STAGE/db/sql" "$STAGE/imagens"

# Scripts e arquivos de deploy
for f in compose.yml dbctl-servidor.mjs dbctl-materializar.sh instalar-pacote.sh macuxi-setup.sh env.modelo; do
  if [ ! -f "$SCRIPT_DIR/$f" ]; then
    echo "[empacotar] ERRO: arquivo obrigatório ausente: $SCRIPT_DIR/$f" >&2
    exit 1
  fi
  cp "$SCRIPT_DIR/$f" "$STAGE/deploy/$f"
done
chmod 755 "$STAGE/deploy/dbctl-servidor.mjs" "$STAGE/deploy/dbctl-materializar.sh" "$STAGE/deploy/instalar-pacote.sh" "$STAGE/deploy/macuxi-setup.sh"

# Migrações SQL e script oficial de GRANTs pós-restore
if [ -d "$RAIZ_REPO/db/migrations" ]; then
  cp -R "$RAIZ_REPO/db/migrations/." "$STAGE/db/migrations/"
fi
if [ -f "$RAIZ_REPO/db/sql/reaplicar-grants-pos-restore.sql" ]; then
  cp "$RAIZ_REPO/db/sql/reaplicar-grants-pos-restore.sql" "$STAGE/db/sql/reaplicar-grants-pos-restore.sql"
fi

# Imagens Docker via docker save (quando não --sem-docker)
IMAGENS_SALVAS=0
if [ "$SEM_DOCKER" = "0" ]; then
  command -v docker >/dev/null 2>&1 || { echo "[empacotar] ERRO: docker não encontrado (use --sem-docker apenas para teste de empacotamento)." >&2; exit 1; }
  echo "[empacotar] exportando imagem API ($IMAGEM_API)..."
  docker save -o "$STAGE/imagens/api.tar" "$IMAGEM_API"
  IMAGENS_SALVAS=1
  if docker image inspect "$IMAGEM_BKO" >/dev/null 2>&1; then
    echo "[empacotar] exportando imagem BKO ($IMAGEM_BKO)..."
    docker save -o "$STAGE/imagens/bko.tar" "$IMAGEM_BKO"
  fi
fi

GERADO_EM="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
cat > "$STAGE/MANIFEST.json" <<EOF
{
  "produto": "fdv",
  "versao": "${VERSAO}",
  "gerado_em_utc": "${GERADO_EM}",
  "imagem_api": "${IMAGEM_API}",
  "imagem_bko": "${IMAGEM_BKO}",
  "imagens_incluidas": ${IMAGENS_SALVAS}
}
EOF

ARQUIVO_TAR="${NOME_PASTA}.tar.gz"
tar -czf "$SAIDA/$ARQUIVO_TAR" -C "$STAGE_PAI" "$NOME_PASTA"

(
  cd "$SAIDA"
  sha256sum "$ARQUIVO_TAR" > SHA256SUMS
)

echo "[empacotar] pacote offline gerado: $SAIDA/$ARQUIVO_TAR"
echo "[empacotar] integridade gravada em: $SAIDA/SHA256SUMS"
