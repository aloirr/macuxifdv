# Core — testID / data-testid estáveis (T-0003)

Pedido do `testes` (R-20261030-235542-testes). **Contrato estável**: o nome só muda com recado ao `testes`. App usa `testID` (React Native); BKO usa `data-testid` com o mesmo texto. `<modulo>` é o id do módulo (`core`, `catalogo`, `vendedor`, `promotor`, `gestor`, `pesquisa`, `treinamento`, `integracao`; no BKO também `teste` e `teste-dependente` nos fixtures); `<perfil>` é o id do perfil. Implementado na Fase 2 da T-0003 (app: `modules/core/app/telas/meus-modulos.tsx`; BKO: `modules/core/web/components/licencas/licencas-page.tsx`).

## App — tela "Módulos" (Campo e Gestão)
| testID | Elemento |
|---|---|
| `meus-modulos.tela` | Tela inteira |
| `meus-modulos.lista` | Tabela (Módulo, Versão) dos módulos liberados, sem o core |
| `meus-modulos.item.<modulo>` | Uma linha por módulo de `GET /v1/me/modulos`, S0-051 |
| `meus-modulos.versao.<modulo>` | Versão do módulo na linha |
| `meus-modulos.vazio` | Aviso quando não há módulo liberado além do core |
| `meus-modulos.atualizar` | Botão "Atualizar agora" (dispara o sync) |
| `sync.item-nao-enviado.<id>` | Item da fila rejeitado por módulo desativado (rótulo "Não enviado — módulo desativado", RN-CORE-02) |
| `sync.confirmar-modulo-desativado.<modulo>` | Botão "Entendi" que libera apagar os dados locais do módulo |

## App — login real (código da empresa + e-mail + senha)
| testID | Elemento |
|---|---|
| `login.tela` | Tela inteira |
| `login.codigo-empresa` · `login.email` · `login.senha` | Campos |
| `login.senha-olho` | Botão de olho: mostra/oculta a senha (rótulo "Mostrar senha"/"Ocultar senha") |
| `login.entrar` | Botão Entrar |
| `login.erro` | Mensagem de erro em português (credencial, bloqueio, limite, sem conexão/servidor não respondeu, servidor que não é Macuxi) |

## App — ações de pedido (RN-PRO-01; devem estar AUSENTES para o promotor, não só desabilitadas)
`pedido.acao.criar` · `pedido.acao.editar` · `pedido.acao.cancelar` · `pedido.acao.duplicar` · `pedido.acao.excluir` · `pedido.acao.criar-em-nome` · `pedido.aba.novo` (aba/atalho "Novo pedido") · `pedido.card.inicio` (card de pedido no Início) · `pedido.tela.bloqueio` (tela exibida ao abrir a rota de novo pedido como promotor; nada vai para a fila).
(Os componentes de pedido são do módulo Vendedor; o Core fixa os nomes para o teste e envia recado ao `modulo-vendedor` ao implementar.)

## BKO — tela de licenças (`/usuarios-e-modulos`)
| data-testid | Elemento |
|---|---|
| `licencas.tela` | Página |
| `licencas.nivel.tenant` · `licencas.nivel.perfil` · `licencas.nivel.usuario` | Abas/seções dos três níveis |
| `licencas.seletor-perfil` | Escolha do perfil (nível perfil) |
| `licencas.seletor-usuario` | Escolha do usuário (nível usuário) |
| `licencas.modulo.<nivel>.<modulo>` | Linha do módulo no nível (`tenant`, `perfil`, `usuario`) |
| `licencas.toggle.<nivel>.<modulo>` | Controle liga/desliga; o estado vem em `data-estado` (`ativo`/`inativo`). O `core` não aparece na tela (RN-CORE-01) |
| `licencas.efetivos` | Lista "Módulos efetivos do usuário" (reflete o resultado, RN-CORE-01) |
| `licencas.efetivo.<modulo>` | Item da lista de efetivos |
| `licencas.aviso-dependencia` | Aviso "este módulo também desliga: …" (RN-CORE-03) |
| `licencas.confirmar` · `licencas.cancelar` | Diálogo de confirmação |
| `licencas.exportar-csv` | Exportar CSV |
| `menu.item.usuarios-e-modulos` | Item de menu; ausente para quem não é admin (matriz §2, S0-050). O shell gera o testID `nav-core-usuarios-e-modulos` (padrão do SDK); alias `menu.item.usuarios-e-modulos` é do shell (pedido ao engenheiro) |

## Regras de UI associadas
- Item de menu e página só para `admin`; a API revalida (`modulo.gerir_licencas`).
- Desligar módulo com dependentes mostra `licencas.aviso-dependencia` antes de confirmar.
- Alvos de toque do app ≥ 48 dp.

## Tela Aparelhos do BKO (RN-CORE-15) e Cliente 360 do app (T-0017)
| testID | Onde |
|---|---|
| `aparelhos.tela` · `aparelhos.exportar-csv` · `aparelhos.filtro-situacao` · `aparelhos.busca` | página Aparelhos |
| `aparelhos.linha.<id>` · `aparelhos.alternar.<id>` | linha e botão Bloquear/Liberar |
| `aparelhos.confirmar` · `aparelhos.cancelar` | diálogo de confirmação |
| `clientes-locais` | lista de Clientes do app lida do aparelho |
| `customer-search` · `clientes-filtro` · `clientes-folha` | Clientes: campo de busca na tela (código, CNPJ, razão social ou nome fantasia; R-20261120-062210), botão e folha "Filtrar" (só as situações) |
| `filter-vencidos` · `filter-sem_compra` · `filter-bloqueados` | filtros da lista local |
| `cliente-360` · `cliente-financeiro` · `cliente-historico` | seções da ficha (app) |
| `cliente-enderecos` · `cliente-endereco-padrao` · `cliente-endereco` | endereços de entrega da ficha (app); o padrão vem destacado |
| `cliente-acoes-contato` · `cliente-ligar` · `cliente-whatsapp` · `cliente-mapa` | ligar, WhatsApp e mapa em 1 toque (48 dp) |

## T-0018 — rotas, visitas, motivos e coordenadas (BKO) · check-in e checkout (app)

| testID | Onde |
|---|---|
| `visitas.tela` · `visitas.exportar-csv` · `visitas.filtro-de` · `visitas.filtro-ate` · `visitas.filtro-usuario` · `visitas.filtro-fora` | página Visitas |
| `visitas.linha.<id>` · `visitas.justificativa.<id>` · `visitas.ver-foto.<id>` · `visitas.foto` · `visitas.fechar-foto` | linha, justificativa fora do raio, foto da fachada |
| `coordenadas.tela` · `coordenadas.sugestao.<visita_id>` · `coordenadas.aprovar.<visita_id>` | página Coordenadas sugeridas |
| `motivos.tela` · `motivos.novo` · `motivos.linha.<codigo>` · `motivos.editar.<codigo>` · `motivos.remover.<codigo>` · `motivos.descricao` · `motivos.ativo` · `motivos.salvar` | página Motivos |
| `carteira.tela` · `carteira.exportar-csv` · `carteira.filtro-usuario` · `carteira.busca` · `carteira.vincular.<cliente_id>` · `carteira.linha.<cliente_id>` · `carteira.frequencia.<cliente_id>` · `carteira.dia.<cliente_id>` · `carteira.desvincular.<cliente_id>` | página Carteira (T-0213: ver a seção própria abaixo; `vincular` agora fica na janela "Vincular cliente") |
| `produtos.unidades.<sku>` | coluna Unidades de venda (UN, CX c/ fator; padrão marcada) da página Produtos (T-0061) |
| `cliente360.tela` · `cliente360.contato.<id>` · `cliente360.endereco.<id>` | página Cliente 360 (`/cliente?id=`) |
| `checkin-justificar` · `checkin-justificativa` · `checkin-confirmar-justificativa` · `checkin-cancelar` | folha do check-in fora do raio (RN-CORE-10) |
| `checkin-abrir-ficha` | folha do check-in concluído: fecha a folha e deixa a ficha do cliente (onde fica o único "Novo pedido") |
| `checkout-atendido` · `reason-<codigo>` · `checkout-erro` | folha do checkout (promotor "atendido"; chips de motivo vindos de `motivo`) |

## T-0019 — notificações (app) e recados (BKO)

| testID | Onde |
|---|---|
| `notificacoes.tela` · `notificacoes.resumo` (cabeçalho Azul noite) · `notificacoes.vazio` · `notificacoes.item.<id>` | tela Notificações do app (`/m/notificacoes`, offline) |
| `recados.tela` · `recados.titulo` · `recados.corpo` · `recados.prioridade` · `recados.destino.<usuario_id>` · `recados.enviar` · `recados.caixa` · `recados.item.<id>` · `recados.enviados` · `recados.envios` · `recados.envio.<envio_id>` · `recados.chip-recado-do-dia.<envio_id>` ("Recado do dia · hoje") · `recados.recado-do-dia.<envio_id>` (botão marcar/tirar; só com a ação `notificacao.recado_do_dia`) · `recados.enviado.<notificacao_id>` (por destinatário: lida/não lida e lida_em; só quem enviou ou tem escopo) | página Recados do BKO (ação `notificacao.enviar`) |

## Contratos e regras desta onda (O-5, RN-CORE-10, T-0019)

- **RN-CORE-15 (corte imediato)**: o JWT de acesso leva `did` (aparelho da sessão); `autenticar` consulta `core.dispositivo` pela chave primária a cada requisição e responde 423 `DISPOSITIVO_BLOQUEADO`. Sem cache: o bloqueio vale na próxima requisição. Sessão sem aparelho (login sem `dispositivo_id`) não tem `did`.
- **RN-CORE-10 (raio)**: fonte única `plataforma.parametro` (`core`/`checkin.raio_m`, padrão 200). O servidor lê em `raioDoTenant`; o app recebe pelo pull `parametro` (somente essa chave) e usa `estado.raioCheckinM`; antes do primeiro sync vale `RAIO_CHECKIN_PADRAO_M` do domínio.
- **T-0019**: pull `notificacao` (escopo `proprio`), push `notificacao_leitura` (`somente_insercao`), rotas `GET/POST notificacoes`, `POST notificacoes/:id/lida`, `PUT dispositivos/atual/push` (corpo com `dispositivo_id`), ação `notificacao.enviar`, evento `core.notificacao.criada@1` (sem título/corpo). Push real: `api/push.ts`, desligado até `MACUXI_PUSH_ATIVO=1` e o build EAS.

## BKO — opção do perfil Promotor (T-0061; tela Usuários e módulos, nível Perfil › Promotor)
| data-testid | Elemento |
|---|---|
| `promotor-pedidos.painel` | Painel "Opções do perfil Promotor" (só admin; some para os demais) |
| `promotor-pedidos.estado` | Estado atual: `data-estado="ligado"` ou `"desligado"` |
| `promotor-pedidos.toggle` | Botão role=switch liga/desliga "Promotor vê pedidos" (`aria-checked`) |

## BKO — tela Usuários (`/usuarios`, T-0067)
| data-testid | Elemento |
|---|---|
| `usuarios.tela` · `usuarios.novo` | página; botão "Novo usuário" (só admin, ausente para os demais) |
| `usuarios.busca` · `usuarios.filtro-perfil` · `usuarios.filtro-equipe` · `usuarios.filtro-situacao` | filtros (ficam na URL: `q`, `perfil`, `equipe`, `situacao`) |
| `usuarios.linha.<id>` | linha do usuário |
| `usuarios.editar.<id>` · `usuarios.alternar.<id>` · `usuarios.senha.<id>` | Editar, Desativar/Reativar e "Redefinir senha"/"Enviar acesso" (só admin; a senha não aparece para admin nem inativo) |
| `usuarios.tabela.acoes.<id>` · `usuarios.desbloquear.<id>` | menu "⋯" da linha (`MenuAcoes` do kit; T-0213: era `usuarios.menu.<id>`) e "Desbloquear" (primeiro item, só com selo de bloqueio e `usuario.desbloquear`) |
| `usuarios.selo.<id>` | selo único da linha: "Inativo", "Bloqueado" ou "Bloqueado até HHhMM" (docs/design/telas/usuario-bloqueio.md §2) |
| `usuarios.gaveta-bloqueio` · `usuarios.gaveta-desbloquear` | faixa do bloqueio na aba Dados da janela "Editar usuário" e o botão "Desbloquear" (age na hora, fora do Salvar; o nome `gaveta-*` não mudou) |
| `usuarios.anuncio` · `usuarios.erro-lista` | anúncio "Desbloqueado." só para leitor de tela; erro do Desbloquear fora da gaveta |
| `usuarios.etiqueta-senha.<id>` | etiqueta "Troca de senha pendente · vence em …", "Senha temporária vencida" ou "Sem senha" |
| `usuarios.gerar-senha` · `usuarios.mostrar-senha` · `usuarios.aviso-email` | formulário: "Gerar senha", olho e ajuda do e-mail |
| `usuarios.aviso-sem-email` · `usuarios.copiar-senha` | aviso quando o e-mail não saiu (mostra a senha uma vez) e "Copiar senha" |
| `usuarios.campo-nome` · `-email` · `-perfil` · `-equipe` · `-external-id` · `-senha` | campos do formulário (senha só na criação) |
| `usuarios.superior` | texto do superior imediato resultante da equipe escolhida |
| `usuarios.erro` | erro da API na janela (ex.: e-mail duplicado); Salvar e Cancelar: `usuarios.janela.salvar` · `usuarios.janela.cancelar` (T-0213; eram `usuarios.salvar`/`usuarios.cancelar`) |
| `usuarios.ativo.confirmar` · `usuarios.ativo.cancelar` | diálogo de inativar (`ConfirmarExclusao`; T-0213: eram `usuarios.ativo-confirmar`/`-cancelar`); Reativar age direto, sem diálogo |
| `usuarios.senha-campo` · `usuarios.senha-gerar` · `usuarios.senha-mostrar` · `usuarios.senha-confirmar` · `usuarios.senha-cancelar` | diálogo de redefinir senha / enviar acesso |
| `nav-core-usuarios` | item de menu do shell (gerente e admin; supervisor não usa o BKO, RN-CORE-33) |

## Senha no app (T-0094)
| testID | O que é |
|---|---|
| `login.esqueci` | link "Esqueci a senha" do login |
| `crie-senha.tela` · `.nova` · `.repita` · `.olho` · `.regras` · `.salvar` · `.erro` · `.voltar` · `.sem-internet` · `.quem` | "Crie sua senha" (`TelaCrieSuaSenha`) |
| `esqueci.tela` · `.codigo-empresa` · `.email` · `.enviar` · `.erro` · `.confirmacao` · `.voltar` · `.voltar-login` · `.sem-internet` | "Esqueci a senha" (`TelaEsqueciSenha`) |

## Metas e RV (BKO, T-0068)

| testID | Onde |
|---|---|
| `metas.tela` | raiz da página |
| `metas.filtro-mes` · `metas.filtro-equipe` · `metas.filtro-indicador` | filtros (URL: `mes`, `equipe`, `indicador`) |
| `metas.atualizar` · `metas.exportar-csv` · `metas.meta-equipe` · `metas.copiar-anterior` | ações do cabeçalho (as duas últimas só com `meta.editar`) |
| `metas.linha.<usuario_id>.<indicador>` · `metas.editar.<usuario_id>.<indicador>` | linha da tabela e botão Definir/Editar |
| `metas.valor` · `metas.tipo` · `metas.lote-equipe` · `metas.lote-indicador` | campos do diálogo (valor em R$, % ou contagem) |
| `metas.salvar` · `metas.cancelar` · `metas.erro` | rodapé e erro da API |

## Perfis de acesso (BKO, T-0111; spec docs/design/perfis-de-acesso.md §14)

Lista em `/core/perfis`; edição em `/core/perfis?perfil=<codigo>` (o shell não tem rota dinâmica).

| testID | Onde |
|---|---|
| `perfis.lista` · `perfis.novo` · `perfis.vazio` | raiz, botão "Novo perfil", aviso "Os 7 perfis padrão…" |
| `perfis.linha.<codigo>` · `perfis.editar.<codigo>` · `perfis.copiar.<codigo>` · `perfis.desativar.<codigo>` · `perfis.reativar.<codigo>` | linha e ações |
| `perfis.novo.nome` · `.base` · `.descricao` · `.criar` · `.erro` | diálogo "Novo perfil" |
| `perfil.indice` · `perfil.secao.<secao>` · `permissao.<id>` (e os do kit: `.cadeado`, `.padrao`, `.erro`, `nivel.<valor>`, `perfis.<codigo>`) | edição |
| `perfil.contagem` · `perfil.descartar` · `perfil.salvar` · `perfil.restaurar` · `perfil.historico` · `perfil.outras` | moldura, rodapé fixo e ações |
| `perfil.resumo` · `.erro` · `.salvar` · `.voltar` | diálogo "Confira antes de salvar" |
| `usuarios.campo-perfis` · `usuarios.previa` · `usuarios.previa.onde-entra` | campo "Perfis" e prévia no formulário de Usuários |
| `usuarios.campo-gerente` · `usuarios.campo-supervisor` · `usuarios.campo-equipe-nome` · `usuarios.campo-external-id` | janela Novo usuário (gerente, supervisor e equipe na aba Equipe e expediente; Código ERP na aba Dados): Gerente, Supervisor e Nome da equipe conforme o cargo do perfil (RN-CORE-55/56) e Código ERP (RN-CORE-57) |
| `usuarios.codigo-erp.<id>` | Código ERP na linha da tabela de usuários |
| `perfil.novo.nome` · `perfil.novo.cargo` · `perfil.novo.salvar` · `perfil.novo.cancelar` · `perfil.novo.grade` · `perfil.modulo.<id>` · `perfil.grupo.<subtítulo>` | Novo perfil: nome, cargo (RN-CORE-53), grade por módulo e subtítulos de Geral |

## Rastreamento no expediente (T-0156; ADR 0061; desenho `docs/desenho/tracking.md`; spec `docs/design/tracking/spec.md`)

BKO, Parâmetros › Calendário (ações `rastreamento.configurar` e `ausencia.cadastrar`):

| testID | Onde |
|---|---|
| `rastreamento.parametros.painel` · `.ativo` · `.salvar` · `.aviso` | painel "Rastreamento no expediente": ligar (padrão desligado), salvar e aviso |
| `rastreamento.parametros.faixa.<dia 0-6>.<0\|1>.inicio` · `.fim` · `.erro` | expediente: 1ª e 2ª faixa por dia ('0' = domingo) |
| `rastreamento.parametros.frequencia.distancia_m` · `.intervalo_min` · `.lote_min` (e `.erro`) | frequência da captura |
| `rastreamento.ausencias.painel` · `.usuario` · `.de` · `.ate` · `.cadastrar` · `.aviso` · `.lista` · `.linha.<id>` · `.cancelar.<id>` | ausências: formulário e lista |


## BKO — Rotas: criar rota, prévia, base e Gerar coordenada (T-0191)
| testID | O que é |
|---|---|
| `rotas.criar` | botão principal "Criar rota" (só com `rota.editar`; some durante a prévia) |
| `criar-rota.dialogo` · `criar-rota.vendedor` · `criar-rota.criar` · `criar-rota.cadastrar-base` | diálogo, seleção do vendedor, "Criar por proximidade" e o link "Cadastrar" do aviso "Sem endereço base." |
| `criar-rota.conflito` · `criar-rota.opcao-manter` · `criar-rota.opcao-substituir` | opções de rota existente (cartões de 52 px) |
| `previa.painel` · `previa.resumo` · `previa.base` · `previa.trocar-base` | quadro da prévia, "N rotas · N visitas · N km", cartão da base e o lápis |
| `previa.alerta-fora` · `previa.alerta-limite` · `previa.dias` · `previa.dia.<AAAA-MM-DD>` | alertas, lista de dias e a linha de cada dia (também `previa.feriado.<data>` e `previa.mantida.<data>`) |
| `previa.salvar` · `previa.descartar` · `previa.sem-localizacao` | "Salvar rotas", "Descartar" e o vazio "Nenhum cliente da carteira foi localizado." |
| `base.dialogo` · `base.opcao-casa` · `base.opcao-outro` · `base.salvar` | diálogo "Endereço base" |
| `base.endereco.<campo>` · `usuarios.endereco-campos.<campo>` | campos do componente de endereço (`cep`, `logradouro`, `numero`, `bairro`, `cidade`, `uf`, `mapa`) no diálogo da base e na gaveta |
| `usuarios.endereco` | seção "Endereço" da janela Editar usuário (aba Endereço; vendedor e promotor) |
| `fora.lista` · `fora.cliente.<id>` · `fora.cliente.<id>.gerar` · `fora-limite.lista` | listas do "Ver clientes" e o botão "Gerar coordenada" de cada linha |
| `coordenadas.gerar.<clienteId>` · `coordenadas.gerar.<clienteId>.gerar` | "Gerar coordenada" em Coordenadas sugeridas |
| `route-feriado` · `previa.legenda` · `rota.salvar` | linha de feriado na lista de dias, legenda da prévia e o botão do editor do dia ("Salvar" ou "Aplicar") |

## T-0213 — padrão de cadastro do BKO (Usuários, Filiais, Carteira, Clientes)

Lista (`ListaCadastro`) + janela (`JanelaCadastro`) + diálogo de confirmação (`ConfirmarExclusao`) do kit. Nomes derivados do `testId` de cada tela: `<tela>.rodape` · `<tela>.rodape.acoes` · `<tela>.vazio` (estado vazio da lista); janela: `<janela>.abas` · `<janela>.abas.<aba>` (quando a tela não dá `testid` próprio) · `<janela>.salvar` · `<janela>.cancelar` · `<janela>.descartar` · `<janela>.continuar` ("Descartar as alterações?"); confirmação: `<id>.confirmar` · `<id>.cancelar`. A janela abre por `?novo=1` e `?editar=<id>`.

### Usuários (`/usuarios`)
| data-testid | Elemento |
|---|---|
| `usuarios.tabela` · `usuarios.tabela.acoes.<id>` | tabela e menu "⋯" da linha (era `usuarios.menu.<id>`); `usuarios.editar.<id>` segue como ação principal da linha |
| `usuarios.janela` · `usuarios.janela.abas` | janela grande "Novo usuário"/"Editar usuário" (era `usuarios.gaveta`) e a faixa de abas |
| `usuarios.aba-dados` · `usuarios.aba-equipe` · `usuarios.aba-endereco` · `usuarios.aba-modulos` | abas Dados, Equipe e expediente, Endereço (só vendedor e promotor) e Módulos (só com licenças legíveis) |
| `usuarios.janela.salvar` · `usuarios.janela.cancelar` · `usuarios.janela.descartar` · `usuarios.janela.continuar` | rodapé da janela (eram `usuarios.salvar`/`usuarios.cancelar`) |
| `usuarios.ativo.confirmar` · `usuarios.ativo.cancelar` | confirmação de Inativar (eram `usuarios.ativo-confirmar`/`-cancelar`) |
| `usuarios.tela.rodape` · `usuarios.tela.rodape.acoes` · `usuarios.novo` | rodapé fixo e "+ Novo" (`usuarios.novo` mantido) |
| `usuarios.modulos-campo` · `usuarios.modulo.<modulo>` | aba Módulos: grupo e caixa de cada módulo (desabilitada quando o módulo não está no perfil) |
| `usuarios.filiais-venda` · `usuarios.filial-venda.<filial_id>` · `usuarios.jornada` · `usuarios.campo-almoco-padrao` · `-almoco-inicio` · `-almoco-fim` | aba Equipe e expediente |
| `usuarios.campo-filial-cadastro` · `usuarios.codigo-fdv` · `usuarios.campo-codigo-fdv` · `usuarios.copiar-codigo-fdv` · `usuarios.vincular` | aba Dados |
| `usuarios.endereco-campos.<campo>` | campos do endereço (aba Endereço; `testId` do componente de endereço) |

### Filiais (`/filiais`)
| data-testid | Elemento |
|---|---|
| `filiais.tela` · `filiais.busca` · `filiais.tabela` · `filiais.linha.<codigo>` | página, busca (código, nome, cidade ou CNPJ), tabela e linha |
| `filiais.editar.<codigo>` | ação principal da linha |
| `filiais.padrao.<codigo>` · `filiais.reativar.<codigo>` · `filiais.inativar.<codigo>` · `filiais.excluir.<codigo>` | menu da linha: "Tornar padrão", "Reativar", "Inativar" (filial com clientes ativos) e "Excluir" (sem clientes). `filiais.apagar.<codigo>` deixou de existir |
| `filiais.nova` · `filiais.tela.rodape` | "+ Novo" do rodapé fixo |
| `filiais.janela` · `filiais.janela.salvar` · `filiais.janela.cancelar` · `filiais.form` | janela de cadastro e o formulário (`filiais.salvar` virou `filiais.janela.salvar`) |
| `filiais.codigo` · `.nome` · `.cnpj` · `.cidade` · `.uf` · `.logradouro` · `.numero` · `.complemento` · `.bairro` · `.cep` · `.telefone` | campos (nomes mantidos). `filiais.ativo` (caixa de seleção) saiu: Inativar e Reativar são ações do menu |
| `filiais.confirmar.confirmar` · `filiais.confirmar.cancelar` | confirmação de Inativar/Excluir |

### Carteira (`/carteira`)
| data-testid | Elemento |
|---|---|
| `carteira.tela` · `carteira.busca` · `carteira.filtro-usuario` · `carteira.tabela` · `carteira.linha.<cliente_id>` | página, busca, filtro de vendedor/promotor, tabela e linha |
| `carteira.frequencia.<cliente_id>` · `carteira.dia.<cliente_id>` | seletores editáveis na linha (nomes mantidos) |
| `carteira.frequencia-resumo.<cliente_id>` · `carteira.dia-resumo.<cliente_id>` | os mesmos seletores na linha de resumo (telas estreitas); novos |
| `carteira.desvincular.<cliente_id>` | item "Desvincular" do menu da linha (ação de risco; sem confirmação de diálogo) |
| `carteira.codigo.<cliente_id>` · `carteira.situacao.<cliente_id>` | códigos do cliente e etiqueta ("Sem coordenada", cadastro incompleto) |
| `carteira.novo` · `carteira.tela.rodape` · `carteira.exportar-csv` | "+ Novo" do rodapé (desligado sem vendedor escolhido) e "Exportar CSV" no menu do rodapé |
| `carteira.janela` · `carteira.janela.salvar` · `carteira.janela.cancelar` · `carteira.form` | janela "Vincular cliente" (`?novo=1`) |
| `carteira.busca-cliente` · `carteira.vincular.<cliente_id>` · `carteira.candidato.<cliente_id>.codigos` · `carteira.nova-frequencia` · `carteira.novo-dia` | dentro da janela: busca do cliente, escolha do candidato, códigos do candidato, frequência e dia da visita |

### Clientes — pré-cadastro (`/clientes`, aba "Pré-cadastros recusados")
| data-testid | Elemento |
|---|---|
| `clientes.tela` · `clientes.abas` · `core.pre_cadastros.aba` | página, abas e aba "Pré-cadastros recusados" |
| `clientes.rodape` · `clientes.rodape.acoes` · `clientes.novo` · `clientes.atualizar` | rodapé fixo (Farol e Recusados): "+ Novo" pré-cadastro (`cliente.pre_cadastrar`) e "Atualizar" (só na aba Recusados) |
| `core.pre_cadastros.linha.<cliente_id>` · `core.pre_cadastros.editar.<cliente_id>` · `core.pre_cadastros.historico.<cliente_id>` | linha, ação principal "Editar" (por linha; era `core.pre_cadastros.editar` único no histórico) e "Ver histórico" do menu |
| `core.pre_cadastros.janela` · `.janela.salvar` · `.janela.cancelar` · `.aba.dados` · `.aba.endereco` | janela do pré-cadastro (`?novo=1`/`?editar=<id>`) com duas abas; `.reenviar` e `.cancelar` do diálogo antigo saíram |
| `core.pre_cadastros.form.campo.<coluna>` · `.form.campo.vendedor` · `.form.aviso` | campos, erro do vendedor e aviso (nomes mantidos; agora dentro da janela) |
