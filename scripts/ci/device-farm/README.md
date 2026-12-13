# Device Farm do FDV

O fluxo manual de homologação atende Campo e Gestão em Oregon. O job do GitHub recebe uma sessão OIDC de 15 minutos, sem chaves permanentes e sem acesso ao bucket ou à função de produção.

## Ativação e atualização da pilha

Na conta AWS do FDV, um administrador com permissão para criar o projeto e a função aplica o [modelo CloudFormation](infra.json). O provedor OIDC do GitHub já usado pelo FDV deve aceitar a audiência `sts.amazonaws.com`. A pilha deve ter exatamente o nome indicado. O comando abaixo parte da raiz do repositório com a alteração aprovada.

```bash
test "$(aws sts get-caller-identity --query Account --output text)" = 883332786767 &&
aws cloudformation deploy --region us-west-2 --stack-name macuxi-fdv-device-farm \
  --template-file scripts/ci/device-farm/infra.json --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset
```

Em uma instalação anterior, reaplique o modelo após o merge para atualizar a política da função. O merge sozinho não altera o IAM.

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
4. **testar-campo** ou **testar-gestao** usa os mesmos parâmetros e verificações de origem de **campo** ou **gestao**. Antes de executar, confirme que o APK usa homologação e dados fictícios. A operação envia o arquivo verificado pelo GitHub e agenda o teste apenas com o identificador desse envio. Não seleciona um upload pelo nome. Se GetUpload falhar, usa ListUploads no mesmo projeto e confere o ARN completo.

### Teste inicial em aparelho

Só o titular `aloirr` pode disparar um teste em `main`. Uma automação autenticada como esse titular também pode dispará-lo. Não compartilhe seu token. O GitHub serializa os pedidos e o script recusa outra rodada enquanto houver uma execução ativa no projeto. O teste usa um único Android físico, grava vídeo e gera 40 eventos automáticos com o teste integrado da AWS (BUILTIN_FUZZ). O limite do job é cinco minutos. O teste não preenche credenciais nem percorre um roteiro de usuário autenticado.

Com a chave criada acima, ajuste as variáveis BUILD e VERSAO para o APK de homologação aprovado e execute uma variante por vez.

```bash
gh workflow run device-farm.yml --ref main -f operacao=testar-campo \
  -f build="$BUILD" -f versao="$VERSAO" -f destinatario="$(age-keygen -y "$pasta/identidade")"
```

O relatório cifrado informa o ARN do teste. O sucesso no Actions confirma o agendamento. Aguarde a conclusão no Device Farm para solicitar `evidencias`. Para consultar novamente o ARN, faça novo disparo manual com os mesmos dados. O fluxo procura o teste pelo nome derivado da variante, versão e build e reutiliza o registro enquanto a AWS o mantiver. Reexecuções do mesmo job ficam bloqueadas e a CLI não repete o pedido de agendamento automaticamente.

Como o repositório é público, o relatório de qualquer operação, inclusive saldo, vai apenas no arquivo cifrado `fdv.tar.gz.age`, disponível por um dia. Informe somente a chave pública em `destinatario`. Para ler o pacote, substitua `ID` pelo número da execução concluída deste workflow. Se a chave local for perdida, o conteúdo não poderá ser recuperado.

```bash
execucao=ID
tentativa=$(gh api "repos/aloirr/macuxifdv/actions/runs/$execucao" --jq .run_attempt)
gh run download "$execucao" -n "device-farm-$execucao-$tentativa" -D "$pasta"
age -d -i "$pasta/identidade" -o "$pasta/fdv.tar.gz" "$pasta/fdv.tar.gz.age" &&
tar -xzf "$pasta/fdv.tar.gz" -C "$pasta" &&
cat "$pasta/evidencias-fdv/relatorio.txt"
```

O fluxo exige pelo menos 60 minutos de avaliação antes do envio para teste e verifica o saldo novamente antes de agendar. Essa margem reduz o risco de cobrança. A AWS não oferece uma trava de gastos em ScheduleRun e outras execuções da conta podem consumir saldo durante a fila. A função continua proibida de abrir sessão remota, comprar ou renovar planos. Para suspender novos testes, restaure a política anterior na pilha e suspenda os disparos. A alteração de política não interrompe um teste em andamento.

## Diagnóstico

- Se o OIDC falhar, confira conta, provedor, repositório, branch, caminho do workflow e condições de confiança da pilha. Preserve o escopo da função.
- Se o artefato expirou, use um novo build manual de homologação. Um APK Oficial é recusado.
- Para desativar o acesso, desabilite o workflow e revogue a confiança da função. Preserve as evidências necessárias antes de excluir o projeto.
- Validação local sem AWS com `node --test scripts/ci/device-farm.test.mjs scripts/ci/apk-origem.test.mjs`. Valide os workflows com actionlint e o modelo com cfn-lint em us-west-2.
