# Device Farm do FDV

O fluxo manual de homologação atende Campo e Gestão em Oregon. O job do GitHub recebe uma sessão OIDC de 15 minutos, sem chaves permanentes e sem acesso ao bucket ou à função de produção.

## Ativação única

Na conta AWS do FDV, um administrador com permissão para criar o projeto e a função aplica o [modelo CloudFormation](infra.json). O provedor OIDC do GitHub já usado pelo FDV deve aceitar a audiência `sts.amazonaws.com`. A pilha deve ter exatamente o nome indicado. O comando abaixo parte da raiz do repositório com a alteração aprovada.

```bash
test "$(aws sts get-caller-identity --query Account --output text)" = 883332786767 &&
aws cloudformation deploy --region us-west-2 --stack-name macuxi-fdv-device-farm \
  --template-file scripts/ci/device-farm/infra.json --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset
```

A pilha cria o projeto exclusivo `macuxi-fdv-homologacao` e a função `macuxi-fdv-device-farm`. O job lê o ARN do projeto na saída da própria pilha. A confiança exige o ID do repositório, o branch main e o caminho do workflow reutilizável. Os dois formatos de subject cobrem a transição para os IDs imutáveis do GitHub. A função não pode modificar a pilha.

## Conferência e uso

Depois do merge e da criação da pilha, comece pela consulta de saldo. No computador ou na sessão que receberá os arquivos, use age 1.4.0. Mantenha a chave privada fora do repositório e do GitHub. Todas as opções do workflow [Device Farm — homologação Android](../../../.github/workflows/device-farm.yml) são manuais.

```bash
umask 077
pasta=$(mktemp -d)
age-keygen -o "$pasta/identidade"
gh workflow run device-farm.yml --ref main -f operacao=saldo \
  -f destinatario="$(age-keygen -y "$pasta/identidade")"
```

1. **saldo** consulta `GetAccountSettings` e mostra os minutos de avaliação restantes e o total concedido. Saldo zero é válido. Se a AWS omitir a franquia ou a conta divergir, o job falha. O saldo é uma consulta instantânea e pode variar entre chamadas.
2. **campo** ou **gestao** exige `build` e `versao`. Escolha uma execução manual verde de `android-build.yml` no main ou na tag da versão, com perfil `homologacao`. O job envia apenas o APK Homolog da variante selecionada e registra SHA-256 e ARN após o processamento pela AWS. O APK fica no projeto, sujeito à retenção do serviço.
3. **evidencias** exige `execucao`, o ARN de uma execução já concluída nesse projeto. Use apenas dados fictícios. As imagens e os vídeos entram no pacote cifrado. O fluxo não inclui logs do aparelho nem URLs pré-assinadas.

Como o repositório é público, o relatório de qualquer operação, inclusive saldo, vai apenas no arquivo cifrado `fdv.tar.gz.age`, disponível por um dia. Informe somente a chave pública em `destinatario`. Para ler o pacote, substitua `ID` pelo número da execução concluída deste workflow. Se a chave local for perdida, o conteúdo não poderá ser recuperado.

```bash
execucao=ID
tentativa=$(gh api "repos/aloirr/macuxifdv/actions/runs/$execucao" --jq .run_attempt)
gh run download "$execucao" -n "device-farm-$execucao-$tentativa" -D "$pasta"
age -d -i "$pasta/identidade" -o "$pasta/fdv.tar.gz" "$pasta/fdv.tar.gz.age" &&
tar -xzf "$pasta/fdv.tar.gz" -C "$pasta" &&
cat "$pasta/evidencias-fdv/relatorio.txt"
```

Nenhuma operação aloca aparelhos. A política nega agendamento, acesso remoto, compra e renovação, inclusive se houver minutos gratuitos. O Device Farm não oferece limite rígido de franquia em ScheduleRun. O tempo padrão de cinco minutos do projeto não é uma trava de gastos. Qualquer futura execução em aparelho requer autorização e configuração separadas. O GitHub contabiliza o uso normal de Actions.

## Diagnóstico

- Se o OIDC falhar, confira conta, provedor, repositório, branch, caminho do workflow e condições de confiança da pilha. Preserve o escopo da função.
- Se o artefato expirou, use um novo build manual de homologação. Um APK Oficial é recusado.
- Para desativar o acesso, desabilite o workflow e revogue a confiança da função. Preserve as evidências necessárias antes de excluir o projeto.
- Validação local sem AWS com `node --test scripts/ci/device-farm.test.mjs scripts/ci/apk-origem.test.mjs`. Valide os workflows com actionlint e o modelo com cfn-lint em us-west-2.
