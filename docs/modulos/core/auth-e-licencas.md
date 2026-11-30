# Core — autenticação e licenças (T-0003, Fase 2)

Fonte: `modules/core/{contracts,domain,api,app,web}`. Regras: RF-CORE-01/02, RN-CORE-01..05.

## Rotas
| Rota | Quem | Observações |
|---|---|---|
| `POST /v1/auth/login` | público | `{ email, senha, dispositivo_id? }` (a empresa vem do e-mail, `plataforma.tenant_por_email`; `codigo_empresa` legado é aceito e ignorado, ADR 0078); limite de FALHAS 10/5 min por IP real + e-mail e teto geral 300/5 min por e-mail (429 `MUITAS_TENTATIVAS`; ver "Limite de tentativas"). E-mail inexistente, empresa encerrada ou senha errada: a MESMA resposta e o mesmo tempo (401 `CREDENCIAIS_INVALIDAS`); empresa suspensa só se revela com a senha certa (403 `EMPRESA_SUSPENSA`, sem sessão). Nome e fuso do tenant só saem depois da senha validada |
| `POST /v1/auth/refresh` | público | refresh rotativo (cada um vale uma vez); reuso de refresh já trocado revoga a família inteira (401 `SESSAO_INVALIDA`) |
| `POST /v1/auth/logout` | público | revoga a família; resposta igual para token desconhecido |
| `POST /v1/auth/continuar` | público (lê o acesso no `Authorization`) | RN-CORE-82: o "Continuar" do aviso "Sua sessão vai expirar" no BKO; conta como uso na hora (sem esperar 1 min) e responde `{ expira_inatividade_em, expira_teto_em }`; 401 `SESSAO_INATIVA`/`SESSAO_TETO` (encerra a família) ou `SESSAO_INVALIDA` (acesso do app, sem `fid`) |
| `GET /v1/me/modulos` | plataforma (T-0004) | módulos efetivos por requisição; não é do Core |
| `GET /v1/core/licencas` | admin | estado tenant → perfil → usuário (+ `dependencias` quando a plataforma fornecer `ctx.dependencias`) |
| `PUT /v1/core/licencas/tenant/:modulo` · `.../perfis/:perfil/:modulo` · `.../usuarios/:id/:modulo` | admin (`modulo.gerir_licencas`) | `{ ativo }`; `core` não desliga (422 `RN-CORE-01`); exceção do usuário só remove; grava auditoria e publica `core.usuario.modulos_alterados@1` |
| sync pull `cliente`, `carteira`, `produto` | token | horizonte seguro, cursor `(updated_at, id)`, carteira (RN-CORE-04) |

## Sessão
- JWT HS256, 15 min, só `sub`, `tid`, `perfil`, `iat`, `exp` (nunca licença). Segredo em `MACUXI_JWT_SEGREDO` (mín. 32 caracteres); sem ele o login responde 503 e ninguém autentica.
- `autenticar` consulta `core.usuario` a cada requisição: bloqueio remoto, inativação e troca de perfil valem na hora.
- Refresh opaco `<tenant_id>.<segredo>`; o banco guarda o sha256 do segredo (`core.sessao`).
- Bloqueio: 5 falhas seguidas bloqueiam 15 min; senha certa zera. Bloqueio, inativo e aparelho bloqueado só são revelados (423 `USUARIO_BLOQUEADO`) a quem acertou a senha.
- Mensagens do bloqueio (T-0185, RN-CORE-01): o bloqueio por tentativas responde 423 `USUARIO_BLOQUEADO` com `detalhes.minutos_restantes` e "Muitas tentativas. Tente de novo em N minutos."; o do administrador (ou inativo) vem sem `detalhes` e diz "Fale com o administrador da sua empresa.". O 429 diz o tempo pelo `retry_after_s`. O código é o mesmo nos dois bloqueios para o APK em uso seguir funcionando. O portal faz o mesmo no 423 `BLOQUEADO` (`super-admin.md`).
- Auditoria da falha (T-0185, RN-CORE-34): toda falha com empresa ativa grava `usuario.login_falha` em `plataforma.auditoria`, na mesma transação, só com o usuário (quando há) e o motivo interno (`email_nao_encontrado`, `senha_nao_confere`, `bloqueio_tentativas`, `bloqueio_admin`, `aparelho_bloqueado`, `perfil_fora_do_app`, `senha_vencida`, `empresa_sem_dados`, `empresa_suspensa`). Sem senha, e-mail ou IP. Empresa inexistente ou inativa não tem tenant: fica só o motivo no log.
- Troca atômica (T-0185, RN-CORE-34): o "Crie sua senha" lê os dados da empresa pela transação corrente antes de gravar a senha nova; se não saem, nada muda e a senha temporária continua valendo.
- Senha: argon2id PHC (Node >= 24.7, `crypto.argon2`). Log sem e-mail, senha ou token.

## RN-CORE-82 — sessão do BKO expira por inatividade (T-0211, ADR 0079)
- Só o canal `web` (login e "Crie sua senha" com `app: 'web'`): 60 min sem uso ou 12 h desde o login. Campo e Gestão (canal `app`, APK antigo sem `app`) não mudam: o acesso não leva `fid` e o `autenticar` e o `refresh` não leem nem gravam nada novo.
- Regra pura em `domain/sessao-inatividade.ts` (`estadoDaSessaoWeb`, `deveMarcarUso`, `expiracoesDaSessao`, `tetoDaSessaoWebHoras`); os limites são as constantes `SESSAO_WEB` do SDK. O teto vem antes da inatividade; 60 min exatos ainda valem, 61 não.
- O acesso do BKO leva a claim `fid` (a `familia_id`). `autenticar` lê a linha viva da família na transação do tenant: inativa ou no teto, revoga a família e responde 401 `SESSAO_INATIVA` ("Sua sessão expirou por inatividade.") ou `SESSAO_TETO` ("Sua sessão chegou ao limite de tempo. Entre novamente."); família sem linha viva (saiu): `null` (o acesso de 15 min não sobrevive ao logout). Devolve `sessao_web` (as duas expirações) à API, que as põe nos cabeçalhos `x-macuxi-expira-*`.
- Uso: só com `x-macuxi-uso: 1`, e a escrita acontece no máximo 1x/min (`ultimo_uso_em` de todas as linhas web não revogadas da família). O `refresh` confere o estado sem marcar uso, copia `canal`, `iniciada_em` e `ultimo_uso_em` para a linha nova e, inativa ou no teto, revoga e responde com o código novo (não `SESSAO_INVALIDA`); a sessão aberta antes da v1.0.44 cai aqui, sem anistia (ADR 0079 D7a).
- As respostas de login e de refresh do BKO trazem `expira_inatividade_em` e `expira_teto_em` (opcionais, ausentes no app).
- Testes: `domain/sessao-inatividade.test.ts`, `api/sessao-inatividade.test.ts` (59/61 min, 12 h, refresh não conta, "Continuar", app, multi-tenant) e `api/sessao-inatividade.db.test.ts` (SQL real).

## Pendências de outros donos (T-0003 Fase 2)
- banco-dados: migração 0004 (`core.sessao`, `core.dispositivo`, `core.usuario.tentativas_falhas`/`bloqueio_ate`) — o SQL de `api/repositorio.ts` espera esses nomes; os testes do Core usam repositório em memória.
- engenheiro-software: `ErroHttpModulo` (401/423/503 hoje saem 422 com o mesmo `codigo`); `ctx.dependencias`; `MACUXI_JWT_SEGREDO` no `.env.example`/servidor; ligar `TelaLogin`/`entrarComSenha` no shell e remover o login de demonstração; testes com `createApp` em `apps/api/test/core.test.ts`.

## Limite de tentativas do login (T-0026, demo atrás do túnel)
Problema: o limite antigo (5/5 min por IP + empresa) contava também as entradas certas e, atrás do cloudflared, todos os aparelhos chegam com o mesmo IP: a 6ª entrada dava 429 para todos.

Decisão:
- **IP real**: o Core usa `ctx.ip` (= `request.ip` do Fastify). Atrás de proxy confiável o servidor liga `trustProxy` (apps/api, do engenheiro; env `MACUXI_TRUST_PROXY`) e o IP vem de X-Forwarded-For/CF-Connecting-IP. Sem `trustProxy`, o IP é o do proxy e o limite se comporta como antes por aparelho único: **ligar na demo**.
- **Só falhas contam**: `api/limite-login.ts`, chave `IP|e-mail`, **10 falhas em 5 min** (janela fixa, memória do processo) respondem 429 com `detalhes.retry_after_s`. Entrada certa zera a chave e nunca consome. Falha = credenciais inválidas (inclui empresa/e-mail inexistentes); 423 (bloqueio revelado só a quem acertou a senha) não conta. O bloqueio por usuário (5 falhas, 15 min, RF-CORE-01) continua no domínio e vale para qualquer IP; o limite por IP cobre quem erra e-mail/empresa e a tentativa de adivinhar muitos e-mails.
- **Teto geral**: o limite da plataforma na rota (`index.ts`) passou a **300/5 min** por IP + e-mail, contando tudo, só contra abuso.
- Testes: `api/autenticacao.test.ts` (memória) e `api/login-limite.db.test.ts` (Postgres): 10 acertos seguidos sem 429; falhas do mesmo IP + e-mail bloqueiam; dois IPs atrás do mesmo proxy não se bloqueiam.

## RN-CORE-15 — aparelho bloqueado vale para o tenant inteiro (T-0017)
Decisão do Alexandre (2026-10-31). Aparelho bloqueado (perda, roubo, desligamento) **não autentica nenhum usuário do tenant**, não só o dono registrado.

| Passo | Como funciona |
|---|---|
| Consulta | `RepositorioTenant.dispositivoBloqueado(dispositivoId)` olha `core.dispositivo.bloqueado_em` do aparelho, sem filtrar por usuário. O RLS isola o tenant: aparelho do tenant A não existe para o B. **Sem mudança de schema**: `core.dispositivo` já tem `tenant_id` e `bloqueado_em` |
| Login | Com a senha certa num aparelho bloqueado: **423 `DISPOSITIVO_BLOQUEADO`** (mensagem em português com a ação seguinte). Senha errada continua 401 `CREDENCIAIS_INVALIDAS`: o bloqueio só é revelado a quem acertou a senha (mesma regra do `USUARIO_BLOQUEADO`) |
| Refresh | Com refresh **válido** e aparelho bloqueado: 423 `DISPOSITIVO_BLOQUEADO` e a família de sessões é revogada. Refresh inválido, expirado ou reutilizado continua 401 `SESSAO_INVALIDA` (quem não tem sessão não aprende nada). Esse é o momento da "próxima conexão" do aparelho |
| Access token | O JWT de 15 min não leva aparelho: um aparelho bloqueado ainda opera até o acesso expirar (no máximo 15 min), porque a próxima renovação cai no 423. Aceito e documentado |
| App | `tratarAparelhoBloqueado(erro, acoes)` (app/lib/aparelho-bloqueado.ts): apaga os dados locais do tenant **e a fila não enviada**, encerra a sessão, mostra `AVISO_APARELHO_LIMPO` e volta ao login. Perder a fila é intencional. O shell fornece as ações e chama a função em login/refresh |
| BKO | Tela **Aparelhos** (menu Administração, ação `dispositivo.bloquear`: admin e analista). Rotas: `GET /v1/core/dispositivos?bloqueado=&q=`, `PUT /v1/core/dispositivos/:id/bloqueio` (idempotente: mantém o instante do 1º bloqueio) e `DELETE` (desbloqueia). Cada mudança grava `plataforma.auditoria` (`dispositivo.bloquear` / `dispositivo.desbloquear`, quem, antes e depois) |
| Sessões | O bloqueio **não** revoga as sessões na hora, de propósito: o refresh do aparelho precisa chegar à API para o app receber o 423 e limpar |

Testes: `api/autenticacao.test.ts` (login e refresh), `api/carteira.db.test.ts` (consulta por tenant, RLS, rotas e auditoria com Postgres), `app/lib/aparelho-bloqueado.test.ts`, `web/lib/aparelhos.test.ts`.

## T-0017 — rotas e sync de carteira e Cliente 360
| Rota | Quem | Observações |
|---|---|---|
| `GET /v1/core/clientes` | todos os perfis do core | lista paginada (cursor = deslocamento), filtros `q`, `cidade`, `segmento`, `bloqueado`, `com_vencidos`; sempre dentro da carteira (RN-CORE-04) |
| `GET /v1/core/clientes/:id` | todos | `Cliente360Schema`; fora da carteira ou de outro tenant = **404** `CLIENTE_NAO_ENCONTRADO` |
| `GET /v1/core/carteira` | supervisor, gerente, analista, assistente, admin | vínculos dentro da carteira e dos usuários visíveis |
| `PUT /v1/core/carteira` · `DELETE /v1/core/carteira/:id` | `carteira.editar` (analista, admin) | upsert idempotente por (cliente, usuário, papel); papel combina com o perfil (RN-CORE-04/RN-PRO-01); auditoria |
| `GET /v1/core/equipe/hierarquia` | supervisor, gerente, analista, assistente, admin | `HierarquiaEquipeSchema` (contrato para o Gestor): `superior_id` derivado de `core.equipe`; recortada pelos usuários visíveis, sem revelar quem está acima |
| sync pull | token | `cliente`, `carteira`, `cliente_contato`, `cliente_financeiro`, `titulo`, `historico_compra` com `escopo: 'carteira'`; `produto` com `'tenant'`. Janelas: carteira vigente ou encerrada há ≤ 40 dias; títulos abertos ou vencimento ≥ hoje − 90; histórico dos últimos 12 meses. Linhas removidas passam sempre (o aparelho apaga) |
| `servicos.usuariosVisiveis` | plataforma | próprio; supervisor + equipe; gerente + equipes abaixo (recursivo); analista/assistente/admin = tenant |
