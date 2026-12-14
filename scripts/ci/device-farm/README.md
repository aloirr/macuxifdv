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
3. **evidencias** exige `execucao`, o ARN de uma execução já concluída nesse projeto. O fluxo procura o ARN completo em ListRuns do projeto e exige o estado COMPLETED. Use apenas dados fictícios. As imagens e os vídeos entram no pacote cifrado. O fluxo não inclui logs do aparelho nem URLs pré-assinadas.
4. **testar-campo** ou **testar-gestao** usa os mesmos parâmetros e verificações de origem de **campo** ou **gestao**. Antes de executar, confirme que o APK usa homologação e dados fictícios. A operação envia o arquivo verificado pelo GitHub e agenda o teste apenas com o identificador desse envio. Não seleciona um upload pelo nome. Se GetUpload falhar, usa ListUploads no mesmo projeto e confere o ARN completo.
5. **testar-ambos** dispara Campo e Gestão em paralelo, com os mesmos parâmetros de build e versão. Cada app tem seu próprio relatório cifrado e uma falha em um deles não cancela o outro.

### Testes em aparelhos

Só o titular `aloirr` pode disparar um teste em `main`. Uma automação autenticada como esse titular também pode dispará-lo. Não compartilhe seu token. O GitHub serializa pedidos por aplicativo. O projeto admite uma rodada de Campo e uma de Gestão simultâneas. O script verifica as execuções ativas antes e depois do envio. Ele recusa outra rodada do mesmo aplicativo ou uma execução ativa desconhecida.

Escolha `aparelhos=1` (padrão) ou `aparelhos=2` por aplicativo. Para testar os dois apps em até quatro Android físicos, use o comando abaixo com a versão e o build aprovados. A AWS pode enfileirar os testes de acordo com a disponibilidade e as cotas da conta. O padrão `roteiro=aleatorio` grava vídeo e usa 40 eventos automáticos pelo BUILTIN_FUZZ. O limite de cinco minutos por aparelho também vale para Appium. A rodada de quatro aparelhos pode usar 20 minutos de teste. O teste aleatório não preenche credenciais.

```bash
gh workflow run device-farm.yml --ref main -f operacao=testar-ambos -f aparelhos=2 \
  -f build="$BUILD" -f versao="$VERSAO" -f destinatario="$(age-keygen -y "$pasta/identidade")"
```

### Navegação dirigida com Appium

No disparo manual, escolha `roteiro=appium` somente com `testar-campo`, `testar-gestao` ou `testar-ambos`. O job cria o pacote Node e a especificação a partir do código no main. A AWS recebe três uploads verificados no mesmo projeto. O host Amazon Linux 2023 usa Node 24, Appium 3 e UiAutomator2. O teste usa o protocolo W3C local e não baixa dependências durante a sessão.

```bash
gh workflow run device-farm.yml --ref main -f operacao=testar-ambos -f aparelhos=2 -f roteiro=appium \
  -f build="$BUILD" -f versao="$VERSAO" -f destinatario="$(age-keygen -y "$pasta/identidade")"
```

Antes de enviar arquivos para uma nova execução Appium, o runner verifica `https://api-homolog.macuxifdv.com.br/v1/saude` sem seguir redirecionamentos. A API deve responder em até seis segundos com HTTP 200, `ok: true`, serviço `macuxi-api` e banco `ok`. Em caso de falha, o job informa o motivo e termina sem agendar aparelhos. A consulta de uma execução já agendada e a coleta de evidências continuam disponíveis.

No segundo Android, o Appium instala o APK, obtém a sessão e só então abre o app. Se o controlador do Android pedir permissão para notificações da variante testada em inglês ou português, o roteiro recusa essa permissão e registra `notificacoesRecusadas`. Também reconhece câmera, localização, fotos e arquivos em português e inglês. Confere o controlador, a variante e a pergunta antes e depois da imagem. Recusa apenas a permissão reconhecida. Diálogos desconhecidos permanecem intocados. Após observar a primeira abertura, reinicia a sessão.

Ambos usam permissões pré-concedidas na etapa de entrada. O teste confere os dois erros de formulário vazio, abre a recuperação, dá foco ao e-mail e volta ao login sem enviar mensagens. O alerta de servidor indisponível reprova a execução mesmo se as telas abrirem. A consulta de saúde no host é diagnóstica e pode ter resultado diferente da conexão do telefone.

O roteiro reprova o login ou o Perfil se encontrar o controle de servidor ou o endereço nas telas verificadas. O Appium nunca abre esse controle. Na homologação isolada, o compilador recebe o endereço local fixo e a verificação do bundle exige esse mesmo endereço. O campo `saudeHost.loginLocal` só fica verdadeiro quando o HTTPS do próprio host termina a resposta de login do APK com HTTP 200. Sem essa confirmação, o Início fica pendente.

A execução padrão na AWS termina na entrada. O relatório distingue essa cobertura de consultas autenticadas. Para ensaiar a parte autenticada em um host de testes isolado, use apenas APK Homolog, aparelho descartável e conta fictícia pré-provisionada com domínio `@example.invalid`. O processo Node aceita `FDV_E2E_EMAIL` e `FDV_E2E_SENHA` juntos no ambiente do host de teste. O workflow não transporta essas variáveis. Nunca as coloque em parâmetros do GitHub, ZIP ou YAML. Não use dados de clientes, pois o serviço grava a tela. O perfil precisa ter acesso às rotas, clientes, pedidos e catálogo. No Gestão, também a equipe, aprovações e alertas. A navegação é de consulta e não grava pedidos ou aprovações.

Solicite `evidencias` com o roteiro padrão, inclusive se o teste Appium falhar. Além das mídias disponíveis, cada ZIP de artefatos personalizados fica fechado no pacote cifrado. O diretório `fdv` contém as telas e `etapas.json` com os tempos entre etapas, a situação da API vista pelo host e a última etapa tentada. Os tempos incluem automação e não representam a latência da API. A revisão `-appium-v5` distingue este roteiro da rodada anterior. Atualize a revisão quando mudar o roteiro.

### Appium com API e PostgreSQL descartáveis

Use `appium-isolado` para testar o código atual do main sem depender do DNS de homologação. Informe a versão que identifica o ensaio e deixe `build` vazio. Este fluxo compila dois APKs de teste quando se escolhe `testar-ambos`. Para testar um APK já assinado do workflow Android, continue usando `appium` e o ID do build.

```bash
gh workflow run device-farm.yml --ref main -f operacao=testar-ambos -f aparelhos=2 \
  -f roteiro=appium-isolado -f versao="$VERSAO" -f destinatario="$(age-keygen -y "$pasta/identidade")"
```

O runner gera um certificado TLS válido por um dia para `127.0.0.1` e uma chave de assinatura descartável. Antes de pedir a sessão AWS, valida a API real, o PostgreSQL 16, o login e a sincronização de clientes fictícios. Compila em modo release com o perfil de homologação, sem configuração de push ou chaves oficiais. Somente o certificado público entra no APK. O fluxo confere o endereço no bundle e vincula a validação ao SHA-256 do APK. O identificador da rodada inclui o commit, a variante, a versão e a quantidade de aparelhos. Repetir o comando pode recompilar o APK, mas reutiliza o agendamento da mesma rodada.

Antes de iniciar as tarefas de compilação, se o Gradle informar que não encontrou o plugin Foojay 1.0.0 ou a biblioteca Kotlin 2.2.21, o executor espera 10 segundos e consulta os repositórios novamente. Se o mesmo erro do Foojay persistir, faz uma última consulta após 30 segundos. Interrupções, falhas de compilação e outros erros encerram o preparo. Essas consultas acontecem antes da sessão AWS e nunca repetem o agendamento.

Cada host do Device Farm recebe no pacote privado de teste a API, o binário portátil, as migrações, o certificado e sua chave TLS temporária. O host inicia um banco exclusivo e serve a API somente em loopback. O PostgreSQL portátil usa PGLZ no lugar de LZ4 na cópia de teste de `integracao.lote_staging`. As migrações originais permanecem intactas. A ponte `adb reverse` liga a porta 18443 do aparelho à API desse host. O Appium entra como vendedor no Campo e gerente no Gestão com senha aleatória gerada no host. A sessão, a ponte e o banco são encerrados ao final. Sem publicação de APK, conexão com o banco oficial ou validação de notificações push.

### Auditoria visual por lotes

O campo opcional `lote` só funciona com `appium-isolado`. Sem lote continua valendo o ensaio básico. Liste os lotes da revisão testada no terminal com `node scripts/ci/device-farm/plano.mjs`. Cada linha indica aplicativo, número, quantidade de aparelhos e casos por perfil. O primeiro lote testa a primeira abertura e as consultas de Campo e Gestão nos quatro perfis. Confira o resultado na AWS antes de avançar. Se o número ou a quantidade não servir para ambas as variantes, use só a variante aplicável.

Para abrir os lotes restantes em conjunto após conferir o piloto, use `testar-ambos`, `appium-isolado`, dois aparelhos por aplicativo, versão sem o prefixo v, destinatário age e `lote=N-22`. Substitua N pelo primeiro lote pendente da revisão aprovada, de 1 a 21. Não informe build. O Campo vai até o lote 21 e o Gestão até o lote 22. Cada aplicativo compila uma vez e envia um único APK e um ZIP, com uma especificação por lote. A AWS distribui os aparelhos conforme a capacidade da conta.

Cada agendamento da faixa exige saldo para os dois aplicativos, com 10 minutos por lote de cada aplicativo ainda não concluído e mais 60 minutos de margem. De 6 a 22 são 33 agendamentos em 66 sessões, com exigência inicial de 390 minutos disponíveis. Se houver erro parcial, consulte primeiro o relatório cifrado das duas variantes. Reconcilie cada nome e ARN com o histórico. Em caso de incerteza, não reenvie. Colete `evidencias` separadamente para cada ARN encerrado. O fluxo de um único lote permanece disponível.

O número do lote faz parte do identificador da rodada. A execução continua manual, limitada a cinco minutos por aparelho e condicionada à franquia. A conta pode ter outros consumidores. Interrompa se houver incerteza sobre o saldo, a origem ou um disparo anterior. Não repita agendamentos para recuperar evidências.

O inventário inclui 36 rotas no Campo e 35 no Gestão. Os dois aplicativos abrem módulos pela barra ou pela lista de **Mais**. O piloto do Gestão verifica a ida ao Perfil e o retorno ao menu. Para conferir o histórico de navegação, o roteiro abre uma trilha de teste, troca para Início, volta à trilha por Mais e usa o botão Voltar do Android até passar por Treinar, Mais e Início. O suporte exige sete toques na versão para abrir e mais sete para fechar nas duas variantes.

A redistribuição dos casos por duração mantém 21 lotes de Campo e 22 de Gestão. Gere a lista do plano no commit em teste antes de escolher um lote. Os números podem mudar entre revisões.

Antes da AWS, o runner testa as duas contas da variante, licenças e sincronização com PostgreSQL e TLS locais. Cada aparelho recebe um banco fictício próprio. A versão 2.0.0 é um aviso simulado, sem APK para baixar. O visor de PDF recebe um documento sintético de duas páginas pela rota direta autenticada. A ficha de NF não fornece o documento nesta revisão. Registre a limitação separadamente. As interações podem gravar visitas, respostas, tentativas e pedidos somente na base descartável. Não confirme decisões comerciais. Interromper o HTTPS local simula uma falha de conexão, não o modo avião do Android.

O caso `venda-assistente` registra o botão **Gerar orçamento com IA**, o assistente, o teclado e o retorno a Pedidos. A disponibilidade do provedor é fictícia e fica marcada como `iaSimulada` em `etapas.json`. A licença e a permissão `pedido.criar` continuam obrigatórias. Os adaptadores recusam chamadas externas. A captura demonstra a interface e não valida geração, voz ou uso de cota.

O ensaio local valida as aplicações de três produtos para o filtro de veículo, a ausência de saldo de ALFA-002 e as filiais da conta em ALFA-001. Vendedor e supervisor devem ver duas linhas em Estoque por filial. Promotor e gerente devem ver o saldo de uma filial sem o botão de detalhamento. Em Aprovações, a projeção do pedido de teste deixa uma pendência para o gerente e a fila do supervisor vazia. O Appium documenta os controles e a validação do motivo vazio, sem enviar uma decisão.

Nos casos `inicio-sem-sinal-campo` e `inicio-sem-sinal-gestao`, o Appium toca em **Verificar atualização** no Perfil com o HTTPS local interrompido e depois restaurado. Confira as três capturas (antes, aviso de falta de rede e versão disponível) e os contadores `consultasVersao` em `etapas.json`. Cada toque exige uma nova consulta interrompida ou respondida com HTTP 200, conforme a etapa. O teste não altera a conectividade do aparelho nem inicia instalação. Ao fim de cada caso, inclusive em caso de falha, o executor restaura o serviço local.

O app reabre entre casos mantendo a sessão e os dados locais. Uma falha registra o caso e o passo. A coleta conserva as imagens anteriores. O relatório associa versão, commit, variante, perfil, aparelho dentro da execução, nome de estado e SHA-256 do PNG. A ausência de `/sync`, uma condição não exercitada ou uma tela bloqueada permanece pendente. Uma rota visitada por link direto não comprova o funcionamento do menu.

A suíte confronta as rotas dos módulos e do aplicativo com os dois roteiros. Para fechar a auditoria, confira cada PNG e vincule o parecer ao SHA-256. Examine menus, pop-ups, validações, foco, teclado, rolagem, retorno, legibilidade, marca e redundâncias. Diferencie falha visual de ausência de evidência. Só encerre com todos os casos aplicáveis documentados e as exclusões justificadas. O resultado verde do agendamento não certifica a navegação nem a aparência.

### Consulta dos resultados

O relatório cifrado informa o ARN do teste. O sucesso no Actions confirma o agendamento. Aguarde a conclusão no Device Farm para solicitar `evidencias` com cada ARN separadamente. Para consultar novamente o ARN e o resultado, faça novo disparo manual com os mesmos dados. O fluxo procura o teste pela variante, versão, build, roteiro e quantidade de aparelhos e reutiliza o registro enquanto a AWS o mantiver. Os nomes anteriores continuam válidos para um aparelho. Mudar o roteiro ou a quantidade inicia uma rodada diferente e pode consumir minutos. Reexecuções do mesmo job ficam bloqueadas e a CLI não repete o pedido de agendamento automaticamente.

Como o repositório é público, o relatório de qualquer operação, inclusive saldo, vai apenas no arquivo cifrado `fdv.tar.gz.age`, disponível por um dia. Informe somente a chave pública em `destinatario`. Para ler o pacote, substitua `ID` pelo número da execução concluída deste workflow. Para as operações de teste, defina SUFIXO como `-campo` ou `-gestao` e use um diretório de saída distinto por app. Para as outras operações, deixe SUFIXO vazio. Se a chave local for perdida, o conteúdo não poderá ser recuperado.

```bash
execucao=ID
tentativa=$(gh api "repos/aloirr/macuxifdv/actions/runs/$execucao" --jq .run_attempt)
saida=$(mktemp -d "$pasta/pacote-XXXXXX")
gh run download "$execucao" -n "device-farm-$execucao-$tentativa${SUFIXO:-}" -D "$saida" &&
age -d -i "$pasta/identidade" -o "$saida/fdv.tar.gz" "$saida/fdv.tar.gz.age" &&
tar -xzf "$saida/fdv.tar.gz" -C "$saida" &&
cat "$saida/evidencias-fdv/relatorio.txt"
```

O fluxo exige pelo menos 60 minutos de avaliação antes do envio para teste e verifica o saldo novamente antes de agendar. Essa margem reduz o risco de cobrança. A AWS não oferece uma trava de gastos em ScheduleRun e outras execuções da conta podem consumir saldo durante a fila. A função continua proibida de abrir sessão remota, comprar ou renovar planos. Para suspender novos testes, restaure a política anterior na pilha e suspenda os disparos. A alteração de política não interrompe um teste em andamento.

## Diagnóstico

- Se o OIDC falhar, confira conta, provedor, repositório, branch, caminho do workflow e condições de confiança da pilha. Preserve o escopo da função.
- Se o CloudTrail indicar que ListArtifacts foi negado no projeto, confira se a pilha está atualizada. A chamada usa o ARN da execução, mas a AWS também verifica a permissão no projeto. Depois da atualização, use `evidencias` com o ARN já registrado. A consulta dispensa outro teste em aparelho.
- Se o artefato expirou, use um novo build manual de homologação. Um APK Oficial é recusado.
- Para desativar o acesso, desabilite o workflow e revogue a confiança da função. Preserve as evidências necessárias antes de excluir o projeto.
- Validação local sem AWS com `node --test scripts/ci/device-farm*.test.mjs scripts/ci/apk-origem.test.mjs`. Valide os workflows com actionlint e o modelo com cfn-lint em us-west-2.
