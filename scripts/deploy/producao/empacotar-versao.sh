#!/usr/bin/env bash
# Empacota uma versão do Macuxi FDV em pacote offline autocontido (`macuxifdv-<versao>.tar.zst` ou `.tar.gz` + `SHA256SUMS`)
# sem dependência de GitHub, GHCR ou registry externo na VM de destino.
#
# Regras rígidas (Esteira Turbo Macuxi):
# - EXIGE obrigatoriamente IMAGEM_API e IMAGEM_BKO (falha fechado se qualquer uma faltar, salvo `--sem-docker` explícito);
# - Gera obrigatoriamente `SHA256SUMS` INTERNO (cobrindo todos os arquivos extraídos) e `SHA256SUMS` EXTERNO;
# - Suporta compressão paralela `zstd -T0` (`--formato zst`) e compatibilidade `.tar.gz` (`--formato gz`, padrão).
#
# Uso:
#   bash scripts/deploy/producao/empacotar-versao.sh \
#     --versao v1.0.70 \
#     [--saida ./dist-pacote] \
#     [--imagem-api macuxi-api-prod:v1.0.70] \
#     [--imagem-bko macuxi-bko-prod:v1.0.70] \
#     [--sha <sha40>] \
#     [--formato gz|zst] \
#     [--sem-docker]
set -euo pipefail

VERSAO=""
SAIDA=""
IMAGEM_API=""
IMAGEM_BKO=""
SHA_COMMIT=""
FORMATO="gz"
SEM_DOCKER=0

while [ $# -gt 0 ]; do
  case "$1" in
    --versao) VERSAO="${2:-}"; shift 2 ;;
    --saida) SAIDA="${2:-}"; shift 2 ;;
    --imagem-api) IMAGEM_API="${2:-}"; shift 2 ;;
    --imagem-bko) IMAGEM_BKO="${2:-}"; shift 2 ;;
    --sha) SHA_COMMIT="${2:-}"; shift 2 ;;
    --formato) FORMATO="${2:-}"; shift 2 ;;
    --sem-docker) SEM_DOCKER=1; shift ;;
    -h|--help)
      echo "Uso: $0 --versao <vX.Y.Z> [--saida <dir>] [--imagem-api <ref>] [--imagem-bko <ref>] [--sha <sha40>] [--formato gz|zst] [--sem-docker]"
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
if [[ "$FORMATO" != "gz" && "$FORMATO" != "zst" ]]; then
  echo "[empacotar] ERRO: --formato deve ser gz ou zst (recebido: $FORMATO)" >&2
  exit 2
fi
if [ "$FORMATO" = "zst" ] && ! command -v zstd >/dev/null 2>&1; then
  echo "[empacotar] ERRO: zstd ausente para --formato zst" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RAIZ_REPO="$(cd "$SCRIPT_DIR/../../.." && pwd)"
SAIDA="${SAIDA:-$RAIZ_REPO/dist-pacotes}"
IMAGEM_API="${IMAGEM_API:-macuxi-api-prod:${VERSAO}}"
IMAGEM_BKO="${IMAGEM_BKO:-macuxi-bko-prod:${VERSAO}}"

mkdir -p "$SAIDA"
SAIDA_ABS="$(cd "$SAIDA" && pwd)"
STAGE_PAI="$(mktemp -d)"
trap 'rm -rf "$STAGE_PAI"' EXIT

NOME_PASTA="macuxifdv-${VERSAO}"
STAGE="$STAGE_PAI/$NOME_PASTA"
mkdir -p "$STAGE/deploy" "$STAGE/db/migrations" "$STAGE/db/sql" "$STAGE/imagens"

# Scripts e arquivos de deploy
for f in compose.yml dbctl-servidor.mjs dbctl-materializar.sh instalar-pacote.sh macuxi-setup.sh env.modelo manifesto-pacote.mjs aplicar-release-s3.sh verificar-pos-deploy.mjs; do
  if [ ! -f "$SCRIPT_DIR/$f" ]; then
    echo "[empacotar] ERRO: arquivo obrigatório ausente: $SCRIPT_DIR/$f" >&2
    exit 1
  fi
  cp "$SCRIPT_DIR/$f" "$STAGE/deploy/$f"
done
chmod 755 "$STAGE/deploy/dbctl-servidor.mjs" "$STAGE/deploy/dbctl-materializar.sh" "$STAGE/deploy/instalar-pacote.sh" "$STAGE/deploy/macuxi-setup.sh" "$STAGE/deploy/manifesto-pacote.mjs" "$STAGE/deploy/aplicar-release-s3.sh" "$STAGE/deploy/verificar-pos-deploy.mjs"

# Migrações SQL e script oficial de GRANTs pós-restore
if [ -d "$RAIZ_REPO/db/migrations" ]; then
  cp -R "$RAIZ_REPO/db/migrations/." "$STAGE/db/migrations/"
fi
if [ -f "$RAIZ_REPO/db/sql/reaplicar-grants-pos-restore.sql" ]; then
  cp "$RAIZ_REPO/db/sql/reaplicar-grants-pos-restore.sql" "$STAGE/db/sql/reaplicar-grants-pos-restore.sql"
fi

# Imagens Docker via docker save — IMAGEM_API e IMAGEM_BKO são OBRIGATÓRIAS (falha fechado!)
IMAGENS_SALVAS=0
IMG_API_ID="sem-docker:${IMAGEM_API}"
IMG_BKO_ID="sem-docker:${IMAGEM_BKO}"
if [ "$SEM_DOCKER" = "0" ]; then
  command -v docker >/dev/null 2>&1 || { echo "[empacotar] ERRO: docker não encontrado (use --sem-docker apenas para teste de empacotamento)." >&2; exit 1; }
  docker image inspect "$IMAGEM_API" >/dev/null 2>&1 || { echo "[empacotar] ERRO: imagem obrigatória IMAGEM_API ausente no Docker local: $IMAGEM_API" >&2; exit 1; }
  docker image inspect "$IMAGEM_BKO" >/dev/null 2>&1 || { echo "[empacotar] ERRO: imagem obrigatória IMAGEM_BKO ausente no Docker local: $IMAGEM_BKO" >&2; exit 1; }
  echo "[empacotar] exportando imagem obrigatória API ($IMAGEM_API)..."
  docker save -o "$STAGE/imagens/api.tar" "$IMAGEM_API"
  [ -s "$STAGE/imagens/api.tar" ] || { echo "[empacotar] ERRO: docker save não produziu imagens/api.tar" >&2; exit 1; }
  echo "[empacotar] exportando imagem obrigatória BKO ($IMAGEM_BKO)..."
  docker save -o "$STAGE/imagens/bko.tar" "$IMAGEM_BKO"
  [ -s "$STAGE/imagens/bko.tar" ] || { echo "[empacotar] ERRO: docker save não produziu imagens/bko.tar" >&2; exit 1; }
  IMG_API_ID="$(docker image inspect "$IMAGEM_API" --format '{{.Id}}' 2>/dev/null || printf 'local:%s' "$IMAGEM_API")"
  IMG_BKO_ID="$(docker image inspect "$IMAGEM_BKO" --format '{{.Id}}' 2>/dev/null || printf 'local:%s' "$IMAGEM_BKO")"
  IMAGENS_SALVAS=1
fi

MIGRACAO_HEAD="$(find "$STAGE/db/migrations" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | LC_ALL=C sort | tail -n 1)"
MIGRACAO_HEAD="${MIGRACAO_HEAD:-nenhuma}"

GERADO_EM="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
cat > "$STAGE/MANIFEST.json" <<EOF
{
  "produto": "fdv",
  "versao": "${VERSAO}",
  "gerado_em_utc": "${GERADO_EM}",
  "imagem_api": "${IMAGEM_API}",
  "imagem_bko": "${IMAGEM_BKO}",
  "imagens_incluidas": ${IMAGENS_SALVAS},
  "migracao_head": "${MIGRACAO_HEAD}"
}
EOF

# Gera SHA256SUMS INTERNO obrigatório cobrindo todos os arquivos do pacote
(
  cd "$STAGE"
  find . -type f ! -name 'SHA256SUMS' | sed 's|^\./||' | LC_ALL=C sort | xargs sha256sum > SHA256SUMS
)
SUMS_INTERNO_SHA="$(sha256sum "$STAGE/SHA256SUMS" | awk '{print $1}')"

if [ "$FORMATO" = "zst" ]; then
  ARQUIVO_TAR="${NOME_PASTA}.tar.zst"
  tar -C "$STAGE_PAI" -cf - "$NOME_PASTA" | zstd -T0 -3 -f -q -o "$SAIDA_ABS/$ARQUIVO_TAR"
else
  ARQUIVO_TAR="${NOME_PASTA}.tar.gz"
  tar -czf "$SAIDA_ABS/$ARQUIVO_TAR" -C "$STAGE_PAI" "$NOME_PASTA"
fi

PACOTE_SHA="$(sha256sum "$SAIDA_ABS/$ARQUIVO_TAR" | awk '{print $1}')"

if [ -z "$SHA_COMMIT" ]; then
  SHA_COMMIT="$(git -C "$RAIZ_REPO" rev-parse HEAD 2>/dev/null || printf '%040d' 0)"
fi

VERSAO="$VERSAO" SHA_COMMIT="$SHA_COMMIT" ARQUIVO_TAR="$ARQUIVO_TAR" PACOTE_SHA="$PACOTE_SHA" \
  SUMS_INTERNO_SHA="$SUMS_INTERNO_SHA" IMG_API_ID="$IMG_API_ID" IMG_BKO_ID="$IMG_BKO_ID" MIGRACAO_HEAD="$MIGRACAO_HEAD" \
  node -e '
const fs = require("node:fs");
const obj = {
  produto: "fdv",
  versao: process.env.VERSAO,
  sha: process.env.SHA_COMMIT,
  pacote_arquivo: process.env.ARQUIVO_TAR,
  pacote_sha256: process.env.PACOTE_SHA,
  sha256sums_interno_sha256: process.env.SUMS_INTERNO_SHA,
  imagens_digests: { api: process.env.IMG_API_ID, bko: process.env.IMG_BKO_ID },
  mail_incluido: false,
  migracao_head: process.env.MIGRACAO_HEAD,
};
fs.writeFileSync(process.argv[1], JSON.stringify(obj, null, 2) + "\n");
' "$SAIDA_ABS/manifesto-base.json"

(
  cd "$SAIDA_ABS"
  sha256sum "$ARQUIVO_TAR" manifesto-base.json > SHA256SUMS
)

echo "[empacotar] pacote offline gerado: $SAIDA_ABS/$ARQUIVO_TAR"
echo "[empacotar] integridade gravada em: $SAIDA_ABS/SHA256SUMS"
echo "[empacotar] manifesto base gravado em: $SAIDA_ABS/manifesto-base.json"
echo "[empacotar] hosts atendidos no túnel offline: fdv.macuxifdv.com.br, api.macuxifdv.com.br, biblioteca.macuxifdv.com.br"
