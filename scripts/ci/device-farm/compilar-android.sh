#!/usr/bin/env bash
# Chamado só na homologação descartável, antes de abrir a sessão AWS.
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?}"
log=$(mktemp "$RUNNER_TEMP/gradle-isolado.XXXXXXXX")
trap 'rm -f -- "$log"' EXIT
if ./gradlew "$@" 2>&1 | tee "$log"; then
  exit 0
else
  resultado=("${PIPESTATUS[@]}")
fi
if (( resultado[1] != 0 )); then exit "${resultado[1]}"; fi
# Só erros de obtenção dos artefatos conhecidos antes das tarefas de compilação.
# Qualquer outro erro é definitivo. Nunca repetir o agendamento ou o teste.
if (( resultado[0] != 1 )) || grep -Eq '(^> Task .* FAILED|^Execution failed for task |^e: |^FAILURE: Build completed with)' "$log"; then
  exit "${resultado[0]}"
fi
if ! grep -Eq "could not resolve plugin artifact 'org[.]gradle[.]toolchains[.]foojay-resolver-convention:org[.]gradle[.]toolchains[.]foojay-resolver-convention[.]gradle[.]plugin:1[.]0[.]0'|Could not find org[.]jetbrains[.]kotlin:kotlin-stdlib:2[.]2[.]21[.]" "$log"; then
  exit "${resultado[0]}"
fi
echo 'Dependência Android indisponível. Uma nova consulta ao repositório em 10 segundos.'
sleep 10
./gradlew --refresh-dependencies "$@"
