/**
 * Contrato das rotas de módulo na API (desenho T-0004 §3; ADR 0006).
 *
 * Cada módulo exporta de `modules/<m>/api/index.ts` um `definirModuloApi({ manifesto, rotas, sync })`.
 * As rotas são DECLARATIVAS e não conhecem o Fastify: o `apps/api` (createApp) monta cada rota em
 * `/v1/<modulo>/<caminho>` e aplica, nesta ordem, em TODA rota (CLAUDE.md regra 6):
 *   1. autenticação (401 NAO_AUTENTICADO);
 *   2. licença do módulo da rota, calculada por requisição (403 MODULO_INATIVO, RN-CORE-02);
 *   3. perfil — pela ação do manifesto (ADR 0004) ou pela lista `perfis` (403 PERFIL_SEM_ACESSO);
 *      RN-PRO-01: promotor nunca passa em rota de pedido de escrita, mesmo que a rota se declare errada; na
 *      leitura (GET com ação `pedido.ver`), quem decide é o `perfis` da ação no manifesto (O-3, `promotorBarradoNaRota`);
 *   4. validação Zod de params, query e corpo (400 VALIDACAO);
 *   5. escopo de carteira quando a rota diz qual cliente toca (403 FORA_DA_CARTEIRA, RN-CORE-04);
 *   6. `executar`, com o banco só por `ctx.comTenant` (tenant do token, papel macuxi_app, RLS).
 * Erros do módulo (corpo sempre `{ codigo, mensagem, detalhes? }`, ErroApiSchema):
 *   - regra de negócio: `throw new ErroRegraNegocio('RN-VEN-03', 'mensagem')` → 422;
 *   - não encontrado/fora do escopo: `throw new ErroNaoEncontrado('PEDIDO_NAO_ENCONTRADO', '...')` → 404;
 *   - outro status de negócio (401 login, 423 bloqueado, 409 conflito, 503 indisponível…):
 *     `throw new ErroHttpModulo(423, 'USUARIO_BLOQUEADO', 'mensagem')`.
 */
import type { z } from 'zod';
import type { ErroApi } from './acesso';
import type { PortaVersaoApp, VarianteApp } from './app-versao';
import type { MetodoHttp } from './ambiente';
import type { InfoArquivo, NovoArquivo } from './arquivos';
import { caminhoConectorParaRoteador, problemasApiConector, type ApiConector } from './conector';
import type { DefinicaoConsulta } from './consultas-tipos';
import type { DefinicaoEvento, EnvelopeEvento } from './eventos';
import type { TipoImagem } from './imagens';
import type { Manifesto } from './manifesto';
import type { ServicoEmail } from './email/porta';
import type { ServicoPacotes } from './pacotes';
import type { Geocodificador } from './geocodificador';
import { problemasCookieSessao, type CookieSessaoRota } from './cookie-sessao';
import type { SuperficieRota } from './perfis';
import type { Cargo } from './cargos';
import type { PerfilDaRequisicaoV2 } from './perfis-por-cargo';
import type { EntradaZip, LimitesZip, MotivoRecusaEntrada, MotivoRecusaZip } from './zip';
import type { OpcoesGravarParametros } from './parametros';
import { ehChavePlataforma, pode, type AlvoPermissao, type DefinicaoChave, type MatrizFabrica, type PerfilDaRequisicao } from './permissoes-perfil';
import { MODOS_SUPER_ADMIN, type AcessoPortalAutenticado, type ModoSuperAdmin, type SuperAdminAutenticado } from './plataforma';
import {
  ehAcaoDeEscritaDePedido,
  ehAcaoDeLeituraDePedido,
  ehAcaoDePedido,
  type ModuloId,
  type Perfil,
} from './nomes';
import {
  ESCOPOS_SYNC,
  type CursorSync,
  type DefinicaoEntidadeSync,
  type EscopoSync,
  type ItemPush,
  type LinhaSync,
  type ResultadoItemPush,
} from './sync';
import { TIPOS_PARTICAO_PACOTE, type ParticaoPacote, type TipoParticaoPacote } from './pacotes-sync';
import { problemasLiberadoSemFilial } from './sem-filial';
import type { ExpiracoesSessao } from './sessao-inatividade';

/** Usuário do token (o `tenant_id` vem SÓ do token; nunca do corpo ou da query). */
export interface UsuarioAutenticado {
  id: string;
  tenant_id: string;
  perfil: Perfil;
  /**
   * T-0176 (RN-CORE-39; ADR 0056): usuário sem filial de cadastro = BLOQUEADO. O `autenticar` do Core informa a cada requisição
   * (mesma leitura do usuário); a API responde 403 `USUARIO_SEM_FILIAL` fora das exceções (`acessoSemFilial`). Ausente = não informado (livre).
   */
  sem_filial?: boolean;
  /**
   * ADR 0079 (T-0211, RN-CORE-82): expirações da sessão do BKO (canal `web`), que a API devolve nos cabeçalhos
   * `x-macuxi-expira-*` da resposta. Ausente no app (Campo e Gestão não expiram por inatividade).
   */
  sessao_web?: ExpiracoesSessao;
}

/** Usuário da requisição: o do token mais os módulos efetivos calculados AGORA (RN-CORE-01/03). */
export interface UsuarioDaRequisicao extends UsuarioAutenticado {
  modulos: readonly ModuloId[];
  /**
   * ADR 0033 (T-0111/T-0112): perfis de acesso do usuário, resolvidos A CADA REQUISIÇÃO (fábrica da base + o que o tenant mudou
   * + limites travados), como a licença. A API sempre preenche (super-admin = o Admin de fábrica). Consulte com
   * `pode(ctx.usuario.perfis, 'usuario.criar')`, `nivelPermitido`, `escopoDosPerfis` ou `exigirPermissao`; nunca compare o
   * perfil com um nome fixo. Ausente (contexto falso de teste) = nada permitido. ADR 0073 (E6): no tenant em 'concessao', um
   * perfil só, com as concessões de `perfil_acesso` e a base congelada (vazio sem perfil vivo e ativo).
   */
  perfis?: readonly PerfilDaRequisicao[];
  /**
   * ADR 0073 §2.8 (E3): cargo do perfil (vendedor, promotor, supervisor, gerente, administrativo). Responde "onde está na
   * hierarquia" (escopo, equipe, Início, app); "pode fazer X" é sempre chave. Sempre igual a `perfil_acesso.cargo` (os dois
   * saem de `camposPeloCargo`). Ausente até a API preencher (E4, atrás de `plataforma.catalogo_aplicado`).
   */
  cargo?: Cargo;
  /**
   * ADR 0073 §2.7 (E3): perfil de acesso sem base, resolvido A CADA REQUISIÇÃO (`resolverPerfilPeloCargo`, falha fechada).
   * Consulte com `podePeloCargo` / `exigirPermissaoPeloCargo`. Decide a rota no tenant em 'concessao' (troca de leitura, E6);
   * no 'legado' fica ausente e `perfis` (motor antigo) decide. Ausente no 'concessao' = nada permitido no caminho novo.
   */
  perfil_acesso?: PerfilDaRequisicaoV2;
}

/**
 * Cliente de banco dentro da transação do tenant (subconjunto estrutural do `PoolClient` do `pg`).
 * O SDK não depende de `pg`; o adaptador fica em `apps/api`.
 */
export interface ClienteBanco {
  query<R = Record<string, unknown>>(
    sql: string,
    valores?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>;
}

export interface LogRota {
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
}

/** Operações da plataforma dentro da transação do tenant. */
export interface TransacaoTenant {
  /**
   * Grava o evento na outbox (`plataforma.evento`) NA MESMA transação do fato (doc 04): se a transação
   * desfaz, o evento some junto. Só eventos em `publica` do manifesto do módulo da rota; payload validado pelo schema.
   */
  publicar<S extends z.ZodTypeAny>(
    def: DefinicaoEvento<S>,
    payload: z.input<S>,
    agregadoId?: string | null,
  ): Promise<EnvelopeEvento<z.output<S>>>;
  /**
   * ADR 0010: o comando que referencia uma foto (ex.: checkout com `foto_fachada_id`) cria, NA MESMA transação, a linha
   * `aguardando` em `plataforma.arquivo` (módulo = o da rota, `enviado_por` = usuário da sessão). O upload
   * (`PUT /v1/arquivos/:id`) só completa essa linha. Idempotente pelo `id`: repetir com a mesma entidade devolve
   * `{ criado: false }`; o mesmo `id` em outra entidade, outro módulo ou outro usuário → `ErroHttpModulo` 409
   * `ARQUIVO_JA_REFERENCIADO`. Dados inválidos (`validarNovoArquivo`) = erro de programação (exceção).
   */
  registrarArquivo(arquivo: NovoArquivo): Promise<{ criado: boolean }>;
  /**
   * ADR 0041 (T-0147): troca os `perfis_leitura` dos arquivos DO MÓDULO DA ROTA ligados a `entidade`/`entidade_ids`, NA MESMA
   * transação (ex.: o admin marca um tipo de foto como sensível e o Core restringe as fotos já enviadas). `null` = volta à
   * regra de sempre. Lista inválida (`problemasPerfisLeitura`) = erro de programação. Devolve quantas linhas mudaram.
   * A API sempre implementa; é opcional só para os `TransacaoTenant` falsos dos testes dos módulos.
   */
  restringirArquivos?(alvo: { entidade: string; entidade_ids: readonly string[]; perfis_leitura: readonly Perfil[] | null }): Promise<{ alterados: number }>;
  /**
   * RN-CORE-81 (T-0200): descarta, NA MESMA transação, os arquivos DO MÓDULO DA ROTA ligados a `entidade`/`entidade_ids`
   * (`deleted_at = descartado_em = now()`). O `GET /v1/arquivos/:id` dá 404 logo depois do commit; os bytes saem depois, pelo worker
   * (`expurgo-arquivos`). Idempotente: o que já estava descartado não conta. A API sempre implementa; opcional só para os
   * `TransacaoTenant` falsos dos testes dos módulos.
   */
  descartarArquivos?(alvo: { entidade: string; entidade_ids: readonly string[] }): Promise<{ descartados: number }>;
  /**
   * ADR 0058: situação de um arquivo DO MÓDULO DA ROTA (ex.: o ZIP do lote antes de enfileirar). `null` = não existe, foi
   * removido ou é de outro módulo (RLS do tenant). A API sempre implementa; opcional só para os falsos dos testes.
   */
  infoArquivo?(id: string): Promise<InfoArquivo | null>;
  /**
   * ADR 0012: consulta a outro módulo NA MESMA transação (mesmo tenant, RLS, papel macuxi_app). Só consultas em
   * `usaConsultas` ou `usaConsultasOpcionais` (ADR 0019) do manifesto do módulo da rota (fora disso = erro de programação). Entrada e saída validadas pelo
   * contrato. Dono inativo para o usuário ou não instalado → `ConsultaIndisponivel` (503 se não tratada).
   * `{ licenca: 'tenant' }` (ADR 0025): o dono vale se estiver ativo NO TENANT, não nos módulos de quem consulta; só leitura
   * (GET) de indicador agregado cuja fonte a regra decide pela licença do tenant (RN-CORE-27) ou, também em escrita,
   * consulta declarada `configuracaoDoTenant` pelo dono (§4.1, executada só leitura). Ver `OpcoesConsulta`.
   */
  consultar<E extends z.ZodTypeAny, S extends z.ZodTypeAny>(def: DefinicaoConsulta<E, S>, entrada: z.input<E>, opcoes?: OpcoesConsulta): Promise<z.output<S>>;
  /**
   * RN-AUD-01: grava em `plataforma.auditoria` NA MESMA transação do fato, com o módulo da rota, o usuário e o
   * `request_id`. `antes`/`depois` só com ids, códigos, status e valores — nunca nome, documento, e-mail ou telefone.
   */
  auditar(registro: RegistroAuditoria): Promise<void>;
}

/**
 * De quem é a licença que decide se o DONO da consulta está ativo (ADR 0025, complemento da ADR 0012):
 * - `'usuario'` (padrão): módulos efetivos de quem consulta (RN-CORE-01/02/03);
 * - `'tenant'`: módulos efetivos do TENANT (ativos no tenant ∩ instalados, menos quem perdeu dependência), como no consumidor
 *   de evento e na tarefa periódica. Só a checagem de módulo muda: a implementação recebe o MESMO usuário da requisição
 *   (id, perfil e escopo; nunca o usuário de sistema), a mesma transação, o mesmo tenant e a mesma RLS. Não há elevação de
 *   escopo nem de perfil.
 */
export type LicencaConsulta = 'usuario' | 'tenant';

export interface OpcoesConsulta {
  /**
   * `'tenant'` para LEITURA AGREGADA de indicador cuja fonte a regra decide pela licença do tenant (RN-CORE-27: Início,
   * painel de metas, RV, Farol). Em rota de escrita (método diferente de GET/HEAD, inclusive o push do sync) só vale para
   * consulta que o dono declarou `configuracaoDoTenant` (ADR 0025 §4.1, ex.: `integracao.cancelamento_erp@1`); a API a
   * executa num savepoint somente leitura. Qualquer outra consulta com `'tenant'` em escrita = erro de programação (500).
   * Rota de Conector (sem usuário) continua `ConsultaIndisponivel`. No consumidor de evento e na tarefa periódica a
   * licença já é a do tenant: a opção não muda nada.
   */
  licenca?: LicencaConsulta;
}

/** Linha de auditoria (RN-AUD-01). `entidade_id` = UUID da entidade (ou `null`). */
export interface RegistroAuditoria {
  /** O que foi feito, ex.: `pedido.aprovar`. */
  acao: string;
  /** Entidade tocada, ex.: `pedido`. */
  entidade: string;
  entidade_id: string | null;
  antes?: unknown;
  depois?: unknown;
}

/** ADR 0033: o que a plataforma entrega aos módulos sobre as permissões (`ContextoBase.permissoes`). */
export interface MotorPermissoes {
  catalogo: readonly DefinicaoChave[];
  matriz: MatrizFabrica;
}

/** O que toda rota (e todo provedor de sync) recebe. */
/** Módulo → módulos de que ele depende (`depende` do manifesto), de TODOS os módulos instalados (RN-CORE-03). */
export type DependenciasModulos = Readonly<Partial<Record<ModuloId, readonly ModuloId[]>>>;

export interface ContextoBase {
  usuario: UsuarioDaRequisicao;
  /**
   * Dependências entre os módulos instalados (RN-CORE-03), para quem precisa explicar o efeito de desligar um
   * módulo (ex.: tela de licenças do BKO: "desligar o Catálogo também desliga o Vendedor") sem importar o
   * manifesto de outro módulo (fronteiras). Só leitura; igual para todos os usuários do processo.
   */
  dependencias: DependenciasModulos;
  /**
   * ADR 0033 (T-0111): catálogo das chaves de permissão (plataforma + ações dos manifestos instalados) e o padrão de fábrica, para a
   * página Perfis de acesso e para `validarAcessoDoTenant` no Core, que não importa o manifesto de outro módulo (fronteiras). Igual
   * para todos os usuários do processo; a API sempre preenche (contexto falso de teste pode omitir).
   */
  permissoes?: MotorPermissoes;
  requestId: string;
  /** Relógio injetável (testes). Datas sempre em UTC. */
  agora(): Date;
  /**
   * Única via de tocar dado de tenant: abre transação com `app.tenant_id` = tenant do token
   * (papel macuxi_app, RLS). Sem banco configurado = erro 503 (falha fechada).
   * `tx` vem SEMPRE, também no provedor de sync (`puxar`/`receber`, inclusive nas novidades): `tx.consultar` roda no
   * tenant e no usuário da requisição de sync, com o módulo da entidade como consumidor (R-20261103-020048; teste em
   * apps/api/test/consultas.test.ts). Contexto falso de teste do módulo precisa entregar `tx` também.
   */
  comTenant<T>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T>;
  /**
   * Clientes visíveis ao usuário (RN-CORE-04): conjunto de ids ou `'tenant'` (tudo). Calculado uma vez por requisição.
   * T-0118 (D-T0107a): pode ser chamado dentro de `comTenant` — lá a API lê pela transação corrente, sem pedir 2ª conexão
   * ao pool (vale também para `usuariosVisiveis`). Nunca abra outra transação (`comTenant` aninhado) dentro de uma aberta:
   * com requisições simultâneas >= pool a API trava, e a guarda da API recusa (erro em teste e desenvolvimento).
   */
  carteira(): Promise<ReadonlySet<string> | 'tenant'>;
  /**
   * Usuários cujos dados (visitas, rotas, metas, pedidos) o usuário vê (RN-CORE-04; ADR 0009 §6): ele mesmo;
   * supervisor + a equipe; gerente + as equipes abaixo; analista/assistente/admin `'tenant'`. Sempre contém o próprio
   * id quando é conjunto. Calculado uma vez por requisição.
   */
  usuariosVisiveis(): Promise<ReadonlySet<string> | 'tenant'>;
  /**
   * Parâmetros do tenant para o módulo da rota/provedor (`plataforma.parametro`, lidos a cada requisição junto com as
   * licenças; doc 03 "Parâmetros do tenant"). Ex.: alçadas do Vendedor. Rota da plataforma = `{}`.
   */
  parametros(): Readonly<Record<string, unknown>>;
  /**
   * T-0180 (ADR 0059 §8): grava parâmetros do tenant DO MÓDULO DA ROTA em `plataforma.parametro` (o módulo nunca escreve SQL
   * em `plataforma.*`, regra 1). Chave sem o nome do módulo (ex.: `prazo_aprovacao_dias_uteis`); valor JSON.
   * - Só o módulo dono da rota (`modulo` = o da rota), no tenant do token (RLS). Dentro de `ctx.comTenant` grava NA MESMA
   *   transação (desfaz junto); fora dela abre a sua.
   * - Idempotente: só grava e audita a chave cujo valor mudou (comparação em `jsonb`); nada mudou = nenhuma escrita.
   * - Auditada (RN-AUD-01): uma linha `entidade: 'parametro'` com `antes`/`depois` só das chaves que mudaram; ação
   *   `opcoes.acao` ou `parametro.gravar`. Não audite de novo na rota.
   * - Depois de gravar, `ctx.parametros()` desta requisição já devolve os valores novos.
   * - Recusa (erro de programação, 500): rota da plataforma, chave fora do formato ou com prefixo de outro módulo, valor que
   *   não é JSON (`problemasGravarParametros`). A regra de negócio do valor (faixa, coerência) é do `domain` do módulo, antes.
   * A API sempre preenche; é opcional só para os contextos falsos dos testes dos módulos.
   */
  gravarParametros?(valores: Readonly<Record<string, unknown>>, opcoes?: OpcoesGravarParametros): Promise<void>;
  /**
   * Fuso IANA do tenant (`plataforma.tenant.fuso`, lido pela API junto com as licenças, por requisição; RN-CORE-11).
   * Use para a virada do dia e para datas civis (ex.: `localIsoDate(ctx.agora(), ctx.fuso())` de `@macuxi/comum/fuso`).
   * Nunca lança: fuso ausente ou inválido = `America/Manaus` (`FUSO_PADRAO_TENANT`). O módulo não lê `plataforma.*`.
   */
  fuso(): string;
  /** Logger da requisição (já leva tenant_id, modulo e request_id; nunca registre dado pessoal). */
  log: LogRota;
  /**
   * ADR 0029 (T-0087): presente só quando quem chama é o super-admin de plataforma, numa rota com `superAdmin`. Aí
   * `usuario` é um `admin` sintético do tenant do cabeçalho `x-macuxi-tenant`, com `id` = id do super-admin (não existe em
   * `core.usuario`: não grave em coluna com FK para ele) e os módulos licenciados ao tenant.
   */
  superAdmin?: SuperAdminAutenticado;
  /**
   * T-0094 (ADR 0032; desenho §10): porta do e-mail transacional. `ctx.email.enfileirar(db, m)` DENTRO do `comTenant` grava o
   * pedido na outbox `plataforma.email_saida` na mesma transação (senha trocada ⇔ e-mail na fila). A API sempre preenche (sem
   * adaptador: `disponivel() = false`); contexto falso de teste usa `criarServicoEmailMemoria()`.
   */
  email?: ServicoEmail;
  /**
   * T-0098 (ADR 0037): pacotes publicados para download por link temporário (o instalador do Conector e, T-0190/ADR 0065,
   * os APKs `campo` e `gestao`, servidos pela rota do Core). A API sempre
   * preenche nas rotas de módulo (sem S3: `disponivel() = false` e `linkDoUltimo` responde 503); contexto falso de teste usa
   * `criarServicoPacotesMemoria()`. A rota decide quem pode pedir e audita; o link nunca vai para log.
   */
  pacotes?: ServicoPacotes;
  /**
   * T-0195 (ADR 0070 §D7, RN-CORE-80): o app que chamou (`CABECALHO_APP`) e a última versão publicada de cada variante, a mesma
   * fonte do 426 `APP_DESATUALIZADO`. Use com `situacaoDaVersao` (ex.: o aviso do sininho do Core). A API sempre preenche nas
   * rotas de módulo; contexto falso de teste usa `criarPortaVersaoAppMemoria()`.
   */
  versaoApp?: PortaVersaoApp;
  /**
   * T-0219 (ADR 0086): base pública da API (`https://<host>`, sem barra final), de `MACUXI_API_URL_PUBLICA`. Use para montar o
   * link fixo do app (`linkFixoDoApp`). A API sempre preenche nas rotas de módulo; contexto falso de teste sem o campo usa
   * `URL_API_PUBLICA_PADRAO` (`ctx.urlApiPublica ?? URL_API_PUBLICA_PADRAO`).
   */
  urlApiPublica?: string;
  /**
   * T-0191 (RN-CORE-77): geocodificação do endereço do cliente (Nominatim, fila de 1 req/s e cache no processo). A API sempre
   * preenche nas rotas de módulo (`MACUXI_NOMINATIM_URL=desligado` ou sem serviço: `disponivel() = false` e `localizar` lança 503
   * `GEOCODIFICADOR_INDISPONIVEL`); contexto falso de teste usa um objeto próprio ou `GEOCODIFICADOR_DESLIGADO`. A rota decide
   * quem pode pedir, grava `geocodificacao_chave` (`chaveGeocodificacao`) e audita; o endereço nunca vai para log.
   */
  geocodificador?: Geocodificador;
}

/**
 * O que a implementação de uma consulta (ADR 0012) recebe na API: o MESMO `ClienteBanco` de quem consulta (mesma
 * transação, tenant e RLS), o usuário e o relógio da requisição, os parâmetros do tenant para o módulo DONO e um log
 * com `modulo` (dono), `consulta` e `request_id`. Faça SQL só no schema do próprio módulo; sem escrita e sem evento.
 */
export interface ContextoConsulta {
  db: ClienteBanco;
  usuario: UsuarioDaRequisicao;
  requestId: string;
  agora(): Date;
  parametros(): Readonly<Record<string, unknown>>;
  /**
   * Fuso IANA do tenant de quem consulta (RN-CORE-11; T-0080/R-20261105-015806): o MESMO valor de `ctx.fuso()` da rota,
   * do consumidor de evento ou da rota do Conector que chamou `tx.consultar`. Use para virar dia/semana/mês na consulta
   * (ex.: frequência de pesquisa). Nunca lança: fuso ausente ou inválido = `America/Manaus` (`FUSO_PADRAO_TENANT`).
   */
  fuso(): string;
  log: LogRota;
  /**
   * T-0173 (aditivo à ADR 0033): o MESMO `ContextoBase.permissoes` da rota (catálogo das chaves e padrão de fábrica com as ações de
   * todos os manifestos instalados), para a consulta que confere a permissão efetiva de um usuário (ex.: `core.credencial_conferir@1`)
   * sem importar o manifesto de outro módulo. A API sempre preenche; é opcional só para os contextos falsos dos testes dos módulos.
   */
  permissoes?: MotorPermissoes;
  /**
   * T-0149 (complemento da ADR 0012): a consulta chama OUTRA consulta pública (ex.: `catalogo.precos_cliente@1` lê
   * `core.filiais@1`). O consumidor é o módulo DONO desta consulta: a outra precisa estar em `usaConsultas` (ou
   * `usaConsultasOpcionais`) do manifesto dele. Mesma semântica de `tx.consultar`: mesmo `db` (transação, tenant, RLS), mesmo
   * usuário, mesma licença e mesmo modo da origem, sem elevação; dono inativo/ausente = `ConsultaIndisponivel`. Ciclo
   * (a consulta reaparece na cadeia) ou cadeia acima de 4 níveis = erro de programação. A API sempre preenche; é opcional só
   * para os contextos falsos dos testes dos módulos (como `TransacaoTenant.restringirArquivos`).
   */
  consultar?: TransacaoTenant['consultar'];
}

export interface ImplementacaoConsulta<E extends z.ZodTypeAny = z.ZodTypeAny, S extends z.ZodTypeAny = z.ZodTypeAny> {
  consulta: DefinicaoConsulta<E, S>;
  executar(entrada: z.output<E>, ctx: ContextoConsulta): Promise<z.input<S>>;
}

/** Implementação na API (`ModuloApi.consultas` do dono): `implementarConsulta(def, async (entrada, ctx) => saida)`. */
export function implementarConsulta<E extends z.ZodTypeAny, S extends z.ZodTypeAny>(
  consulta: DefinicaoConsulta<E, S>,
  executar: (entrada: z.output<E>, ctx: ContextoConsulta) => Promise<z.input<S>>,
): ImplementacaoConsulta {
  return { consulta, executar } as unknown as ImplementacaoConsulta;
}

export interface ContextoRota<C = unknown, Q = unknown, P = unknown> extends ContextoBase {
  corpo: C;
  query: Q;
  params: P;
}

/** Entrada já validada, usada para extrair o cliente da rota (escopo de carteira). */
export interface EntradaRota {
  corpo: unknown;
  query: unknown;
  params: unknown;
}

/**
 * Escopo de carteira da rota (obrigatório — força quem escreve a rota a pensar no RN-CORE-04):
 * - função que devolve o `cliente_id` tocado (a API confere com a carteira antes de executar);
 * - `'filtrar_no_dominio'`: listas/consultas que filtram por `ctx.carteira()` no próprio módulo;
 * - `'nao_se_aplica'`: rota sem dado de cliente (ex.: catálogo de produtos, trilhas de treinamento).
 */
export type EscopoCarteiraRota =
  ((e: EntradaRota) => string | null | undefined) | 'filtrar_no_dominio' | 'nao_se_aplica';

export interface RotaModulo<
  C extends z.ZodTypeAny = z.ZodTypeAny,
  Q extends z.ZodTypeAny = z.ZodTypeAny,
  P extends z.ZodTypeAny = z.ZodTypeAny,
> {
  metodo: MetodoHttp;
  /** Relativo a `/v1/<modulo>`, sem barra inicial; parâmetros no formato `:id`. `''` = a raiz do módulo. */
  caminho: string;
  /** Ação do manifesto (ADR 0004), ex.: 'pedido.criar'. Obrigatória em rota de escrita. */
  acao?: string;
  /** Perfis aceitos quando a rota não tem `acao` (só leitura). Padrão: `manifesto.perfis`. */
  perfis?: readonly Perfil[];
  carteira: EscopoCarteiraRota;
  corpo?: C;
  query?: Q;
  params?: P;
  /** Status de sucesso (padrão 200; 201/204 em criação/remoção). */
  status?: number;
  /**
   * Teto de bytes do corpo desta rota (só em rota com corpo, ou seja, não GET). Padrão `LIMITE_CORPO_ROTA_PADRAO` (1 MiB);
   * máximo `LIMITE_CORPO_ROTA_MAX` (32 MiB). Use em rota que recebe arquivo no JSON (ex.: CSV da carga por arquivo,
   * RF-INT-03). Acima do teto a API responde 413 `CORPO_GRANDE_DEMAIS` "Arquivo grande demais: o limite é X MB."
   * (`detalhes.limite_bytes`) antes de ler o JSON e antes do `executar`. Corpo acima do padrão só é lido com o cabeçalho
   * `Authorization` presente (sem ele: 401 sem ler o corpo).
   */
  limiteCorpoBytes?: number;
  /**
   * Tipo da resposta de sucesso (T-0087: modelo CSV, erros do lote, OpenAPI). Padrão: JSON. Só os de `TIPOS_CONTEUDO_ROTA`
   * (nada que o navegador execute: sem HTML, JavaScript ou SVG, porque o BKO e o portal servem a API pela própria origem).
   * Fora do JSON, o `executar` devolve `string` ou `Uint8Array` e o corpo vai como está, com `x-content-type-options: nosniff`;
   * devolver outra coisa é erro de programação (500).
   */
  tipoConteudo?: TipoConteudoRota;
  /**
   * Nome do arquivo para baixar (`Content-Disposition: attachment; filename="..."`). Fixo ou calculado da entrada já
   * validada (ex.: `(e) => (e.params as { entidade: string }).entidade + '.csv'`). Só `NOME_ARQUIVO_ROTA_RE` (letras sem
   * acento, dígitos, ponto, `_` e `-`; até 100); nome calculado fora disso = erro de programação (500). Sem dado pessoal.
   */
  nomeArquivo?: string | ((e: EntradaRota) => string);
  /**
   * ADR 0029 (T-0087): controla o acesso com token do portal (`'aceita'` | `'exige'` | `'nega'`), com o tenant no cabeçalho
   * `x-macuxi-tenant`. Licença do módulo NO TENANT, Zod e RLS continuam valendo; para `super_admin`, ação/perfil e carteira não.
   * Ausente: rotas de módulo aceitam `super_admin` por padrão (exceto rotas pessoais/mobile), mas recusam `admin_cliente` (401).
   * `'nega'`: recusa `super_admin` e `admin_cliente` (401).
   * T-0093 (ADR 0031): com `'aceita'`, o token do portal do ADMIN DO CLIENTE também vale, só na empresa escolhida na sessão
   * (`x-macuxi-tenant` igual a ela; senão 403). Ele entra como o usuário `admin` real do tenant: ação/perfil, licença do perfil
   * e carteira valem como no BKO, e `ctx.superAdmin` fica ausente. `'exige'` continua só do super-admin.
   */
  superAdmin?: ModoSuperAdmin;
  /**
   * T-0094 (RN-CORE-33; ADR 0032): `'bko'` marca a rota que só o backoffice usa. A API recusa com 403 `PERFIL_SEM_BKO` o perfil
   * fora de `PERFIS_DO_APP.web` (vendedor, promotor, supervisor), antes da ação/perfil, qualquer que seja o app do token; o
   * admin do cliente e o super-admin do portal não são afetados (já são do BKO). Ausente = a rota serve também aos apps.
   * A recusa na API entra na fatia S da T-0094; até lá a marca só documenta.
   */
  superficie?: SuperficieRota;
  /**
   * T-0176 (RN-CORE-39; ADR 0056): a rota atende também o usuário sem filial de cadastro (bloqueado). Só o Core declara, e só no
   * destravamento (`eu/filial-cadastro`); as demais respondem 403 `USUARIO_SEM_FILIAL` a ele.
   */
  liberadaSemFilial?: true;
  /**
   * v1.0.16: `true` = a resposta da rota sai com `Cache-Control: no-store` (dado do tenant que não pode ficar em cache de
   * navegador, proxy ou aparelho; ex.: carteira do cliente). Vale também nas respostas de erro da rota (401, 403, 400, 422, 500).
   */
  semCache?: boolean;
  /**
   * v1.0.16: cabeçalhos fixos da resposta, em sucesso e em erro da rota. Nome em minúsculas (`CABECALHO_ROTA_RE`); valor ASCII
   * visível, sem quebra de linha, até 500. Os da `CABECALHOS_RESERVADOS_ROTA` (tipo, tamanho, anexo, cookie...) ficam com a
   * API; `cache-control` aqui não combina com `semCache`. Use `semCache` para o caso comum.
   */
  cabecalhos?: Readonly<Record<string, string>>;
  executar(ctx: ContextoRota<z.output<C>, z.output<Q>, z.output<P>>): Promise<unknown>;
}

/** Valor do `Cache-Control` de rota com `semCache`. */
export const CACHE_CONTROL_SEM_CACHE = 'no-store';
/** Nome de cabeçalho aceito em `RotaModulo.cabecalhos` (minúsculas, dígitos e hífen; até 64). */
const CABECALHO_ROTA_RE = /^[a-z][a-z0-9-]{0,63}$/;
const VALOR_CABECALHO_ROTA_RE = /^[\x20-\x7e]{1,500}$/;
/** Cabeçalhos que a API controla e a rota não declara em `cabecalhos`. */
const CABECALHOS_RESERVADOS_ROTA = [
  'content-type',
  'content-length',
  'content-disposition',
  'content-encoding',
  'transfer-encoding',
  'connection',
  'set-cookie',
  'x-content-type-options',
  'retry-after',
  'etag',
  'location',
] as const;

/** Problemas de `semCache`/`cabecalhos` de uma rota de módulo (vazio = ok). Usado por `definirModuloApi` e pela montagem da API. */
export function problemasCabecalhosRota(rotulo: string, r: Pick<RotaModulo, 'semCache' | 'cabecalhos'>): string[] {
  const p: string[] = [];
  if (r.semCache !== undefined && typeof r.semCache !== 'boolean') p.push(`${rotulo}: semCache deve ser true ou false`);
  if (r.cabecalhos === undefined) return p;
  if (typeof r.cabecalhos !== 'object' || r.cabecalhos === null || Array.isArray(r.cabecalhos))
    return [...p, `${rotulo}: cabecalhos deve ser um objeto nome → valor`];
  for (const [nome, valor] of Object.entries(r.cabecalhos)) {
    if (!CABECALHO_ROTA_RE.test(nome)) p.push(`${rotulo}: cabeçalho ${nome} inválido (minúsculas, dígitos e hífen)`);
    else if ((CABECALHOS_RESERVADOS_ROTA as readonly string[]).includes(nome)) p.push(`${rotulo}: cabeçalho ${nome} é da API`);
    if (typeof valor !== 'string' || !VALOR_CABECALHO_ROTA_RE.test(valor))
      p.push(`${rotulo}: valor do cabeçalho ${nome} inválido (ASCII visível, sem quebra de linha, até 500)`);
  }
  if (r.semCache === true && Object.hasOwn(r.cabecalhos, 'cache-control'))
    p.push(`${rotulo}: use semCache ou cabecalhos['cache-control'], não os dois`);
  return p;
}

/** Cabeçalhos fixos da resposta da rota (`semCache` + `cabecalhos`); vazio = nenhum. */
export function cabecalhosDaRota(r: Pick<RotaModulo, 'semCache' | 'cabecalhos'>): Record<string, string> {
  return { ...(r.cabecalhos ?? {}), ...(r.semCache === true ? { 'cache-control': CACHE_CONTROL_SEM_CACHE } : {}) };
}

/**
 * Tipos de resposta aceitos em `RotaModulo.tipoConteudo` (T-0087). Lista fechada de propósito: a API é servida pela mesma
 * origem do BKO e do portal (`/api-proxy`), então nenhum tipo que o navegador renderize como página ou script entra.
 */
export const TIPOS_CONTEUDO_ROTA = [
  'application/json',
  'text/csv; charset=utf-8',
  'text/plain; charset=utf-8',
  'text/markdown; charset=utf-8',
  'application/yaml; charset=utf-8',
] as const;
export type TipoConteudoRota = (typeof TIPOS_CONTEUDO_ROTA)[number];

/** Nome de arquivo aceito no `Content-Disposition` (sem aspas, barra, espaço nem acento: nada a escapar no cabeçalho). */
export const NOME_ARQUIVO_ROTA_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/**
 * Problemas de `tipoConteudo`/`nomeArquivo` de uma rota de módulo (vazio = ok). Usado por `definirModuloApi` e pela montagem
 * da API (fixture sem `definirModuloApi` também passa).
 */
export function problemasConteudoRota(rotulo: string, r: Pick<RotaModulo, 'tipoConteudo' | 'nomeArquivo'>): string[] {
  const p: string[] = [];
  if (r.tipoConteudo !== undefined && !(TIPOS_CONTEUDO_ROTA as readonly string[]).includes(r.tipoConteudo))
    p.push(`${rotulo}: tipoConteudo ${String(r.tipoConteudo)} fora de ${TIPOS_CONTEUDO_ROTA.join(', ')}`);
  if (typeof r.nomeArquivo === 'string' && !NOME_ARQUIVO_ROTA_RE.test(r.nomeArquivo))
    p.push(`${rotulo}: nomeArquivo ${r.nomeArquivo} inválido (letras sem acento, dígitos, ponto, _ e -; até 100)`);
  if (r.nomeArquivo !== undefined && typeof r.nomeArquivo !== 'string' && typeof r.nomeArquivo !== 'function')
    p.push(`${rotulo}: nomeArquivo deve ser texto ou função`);
  return p;
}

/** Teto de bytes do corpo das rotas sem `limiteCorpoBytes` (o padrão do Fastify: 1 MiB). */
export const LIMITE_CORPO_ROTA_PADRAO = 1024 * 1024;
/** Teto global de `limiteCorpoBytes` numa rota de módulo (32 MiB, o mesmo do lote do Conector, ADR 0013). */
export const LIMITE_CORPO_ROTA_MAX = 32 * 1024 * 1024;
/** Código do 413 de corpo acima do limite (bytes ou elementos de array). */
export const CODIGO_CORPO_GRANDE = 'CORPO_GRANDE_DEMAIS';

/** Bytes em MB para mensagem (base 1024, pt-BR): 1048576 → "1", 1572864 → "1,5", 500 KiB → "0,49". */
export function megabytesParaMensagem(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  const casas = Number.isInteger(mb) ? 0 : mb >= 1 ? 1 : 2;
  // sem Intl (o SDK também roda no Hermes): arredonda, tira zeros à direita e usa vírgula decimal
  return String(Number(mb.toFixed(casas))).replace('.', ',');
}

/**
 * Corpo do 413 de corpo acima do limite em bytes (padrão de erro da API: `{ codigo, mensagem, detalhes }`).
 * `arquivo: true` (rota com `limiteCorpoBytes`, que recebe arquivo) → "Arquivo grande demais: o limite é X MB.";
 * senão → "Envio grande demais: o limite é X MB. Divida em partes menores.".
 */
export function erroCorpoGrande(limiteBytes: number, arquivo: boolean): ErroApi {
  const mb = megabytesParaMensagem(limiteBytes);
  return {
    codigo: CODIGO_CORPO_GRANDE,
    mensagem: arquivo ? `Arquivo grande demais: o limite é ${mb} MB.` : `Envio grande demais: o limite é ${mb} MB. Divida em partes menores.`,
    detalhes: { limite_bytes: limiteBytes },
  };
}

/** Problemas do `limiteCorpoBytes` de uma rota de módulo (vazio = ok). Usado por `definirModuloApi` e pela montagem da API. */
export function problemasLimiteCorpo(rotulo: string, r: Pick<RotaModulo, 'metodo' | 'limiteCorpoBytes'>): string[] {
  if (r.limiteCorpoBytes === undefined) return [];
  const p: string[] = [];
  if (!(Number.isInteger(r.limiteCorpoBytes) && r.limiteCorpoBytes > 0 && r.limiteCorpoBytes <= LIMITE_CORPO_ROTA_MAX))
    p.push(`${rotulo}: limiteCorpoBytes entre 1 e ${LIMITE_CORPO_ROTA_MAX}`);
  if (r.metodo === 'GET') p.push(`${rotulo}: limiteCorpoBytes só vale em rota com corpo (não GET)`);
  return p;
}

/**
 * T-0091 (condição da ADR 0029): problemas da `conexao` de uma rota pública (vazio = ok). Usado por `definirModuloApi` e
 * pela montagem da API. `'portal'` só no manifesto `core` e só em `plataforma/...`; todo `plataforma/...` exige `'portal'`
 * (a sessão do super-admin nunca roda no `macuxi_app`).
 */
export function problemasConexaoRotaPublica(modulo: string, r: Pick<RotaPublica, 'metodo' | 'caminho' | 'conexao'>): string[] {
  const rotulo = `${r.metodo} /v1/${r.caminho}`;
  const doPortal = /^plataforma(\/|$)/.test(r.caminho);
  const loginUnico = modulo === 'core' && r.metodo === 'POST' && r.caminho === 'auth/entrar';
  const authUnificada =
    loginUnico ||
    (modulo === 'core' &&
      r.metodo === 'POST' &&
      (r.caminho === 'auth/senha/esqueci/consultar' ||
        r.caminho === 'auth/senha/esqueci' ||
        r.caminho === 'auth/senha/trocar'));
  if (r.conexao === 'app+portal') return authUnificada ? [] : [`${rotulo}: conexao 'app+portal' exclusiva do login único do core`];
  if (r.conexao !== undefined && r.conexao !== 'portal') return [`${rotulo}: conexao só aceita 'portal' ou 'app+portal'`];
  const p: string[] = [];
  if (loginUnico && r.conexao === undefined) p.push(`${rotulo}: login único exige conexao 'app+portal'`);
  if (r.conexao === 'portal' && modulo !== 'core') p.push(`${rotulo}: conexao 'portal' só no manifesto core`);
  if (r.conexao === 'portal' && !doPortal) p.push(`${rotulo}: conexao 'portal' só em caminho plataforma/...`);
  if (doPortal && r.conexao !== 'portal') p.push(`${rotulo}: caminho plataforma/... exige conexao 'portal' (T-0091)`);
  return p;
}

/** Página do pull pedida ao módulo: linhas com `(updated_at, id)` > `desde` e `updated_at` < `ate`. */
export interface PedidoPull {
  desde: CursorSync | null;
  /** Horizonte seguro (ISO UTC): nenhuma transação ainda aberta pode gravar `updated_at` abaixo dele. */
  ate: string;
  limite: number;
}

/** Quem serve uma entidade de sync na API (pull e/ou push). Definição igual à do app (mesmo schema). */
export interface ProvedorSync {
  entidade: DefinicaoEntidadeSync;
  /**
   * Conjunto que filtra o pull (ADR 0009 §4): a API devolve `versao_escopo` (hash desse conjunto) em toda página e o
   * aparelho ressincroniza a entidade quando ela muda (cliente que entra na carteira traz o histórico; o que sai some).
   * Declare em todo provedor com `puxar`; a validação passa a exigir quando os provedores atuais declararem (T-0017).
   * Lista = o filtro depende de mais de um conjunto (ex.: `pedido`: `['usuarios', 'carteira']` — o vendedor vê os
   * próprios, o promotor lê os da carteira, O-3); a versão combina os conjuntos.
   */
  escopo?: EscopoSync | readonly EscopoSync[];
  /**
   * T-0121 (N3; ADR 0009 §4): o que o usuário vê depende de uma REGRA além dos conjuntos do `escopo` (parâmetro do
   * tenant, perfil). Devolva um texto curto e estável que descreva essa regra para o usuário da sessão (ex.: catálogo,
   * RN-CAT-05: `ctx.usuario.perfil === 'promotor' ? \`ve_preco=${p}\` : 'todos'`); ele entra na `versao_escopo` da página
   * (e no cursor das novidades). Quando o texto muda, o aparelho ressincroniza a entidade e apaga o que deixou de vir
   * (`promotor_ve_preco_estoque` de sim para não = o preço sai do aparelho do promotor). Nunca dado pessoal; pode ler
   * `ctx.parametros()` e `ctx.usuario`. Ao declarar pela 1ª vez, cada aparelho ressincroniza a entidade uma vez.
   */
  variacaoEscopo?(ctx: ContextoBase): string | Promise<string>;
  /** Pull: linhas em ordem `(updated_at, id)`, incluindo removidas, filtradas pelo `escopo` (RN-CORE-04). */
  puxar?(ctx: ContextoBase, pedido: PedidoPull): Promise<LinhaSync[]>;
  /** Push: itens já validados pelo schema; idempotente pelo `id` (UUID do aparelho). */
  receber?(ctx: ContextoBase, itens: readonly ItemPush[]): Promise<ResultadoItemPush[]>;
  /**
   * T-0176 (RN-CORE-39; ADR 0056): o usuário sem filial de cadastro ainda puxa esta entidade (e a vê nas novidades), com carteira
   * vazia e equipe = só ele, para o app mostrar o bloqueio e saber quando acaba. Só o Core declara (a linha do próprio `usuario`).
   */
  liberadoSemFilial?: true;
  /**
   * ADR 0054 (opcional): a entidade entra no pacote pronto da primeira carga. Só provedor com `puxar` e escopo `tenant` (o
   * arquivo é o mesmo para todos os usuários da partição; o incremental continua pelo `puxar`). Partição `filial` exige
   * `ModuloApi.particoesPacote`.
   */
  pacote?: PacoteProvedorSync;
}

/** Como o provedor entra no pacote da primeira carga (ADR 0054 §1.2). */
export interface PacoteProvedorSync {
  /** `tenant` = um arquivo por tenant; `filial` = um por filial (`filial:<uuid>`). */
  particao: TipoParticaoPacote;
  /**
   * O usuário da sessão pode receber o arquivo (ex.: RN-CAT-05, promotor sem preço não recebe a partição de filial).
   * Ausente = todos os que têm o módulo efetivo.
   */
  permitido?(ctx: ContextoBase): boolean | Promise<boolean>;
  /**
   * Página do pacote: só linhas VIVAS (`deleted_at is null`), em ordem `(updated_at, id)`, `updated_at < ate`, da `filial`
   * (`null` na partição `tenant`), cada linha igual à do `puxar` (o `dados` do arquivo é o JSON dela).
   */
  puxar(ctx: ContextoPacote, pedido: PedidoPull & { filial: string | null }): Promise<LinhaSync[]>;
}

/**
 * Contexto do gerador de pacotes no worker (ADR 0054 §1.4): não há pessoa, o pacote é do tenant e da partição. Mesma forma
 * de `ContextoTarefa`, com `comTenant` (uma transação curta por página, macuxi_app, RLS; `tx.consultar` com o usuário de
 * sistema, ADR 0012).
 */
export interface ContextoPacote {
  tenantId: string;
  modulo: ModuloId;
  /** Partição em geração (`tenant` ou `filial:<uuid>`). */
  particao: ParticaoPacote;
  comTenant<T>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T>;
  /** Parâmetros do tenant para o módulo. */
  parametros(): Readonly<Record<string, unknown>>;
  /** Fuso IANA do tenant (RN-CORE-11); ausente ou inválido = `America/Manaus`. */
  fuso(): string;
  agora(): Date;
  requestId: string;
  /** Logger com tenant_id, modulo e particao (nunca dado pessoal nem URL assinada). */
  log: LogRota;
}

/** Filiais das partições `filial` do módulo (ADR 0054 §1.2; RN-CORE-39). */
export interface ParticoesPacote {
  /** Filiais da carteira do usuário + a padrão (as mesmas do pull); `null` = todas (o módulo segue no pull paginado). */
  filiaisDoUsuario(ctx: ContextoBase): Promise<readonly string[] | null>;
  /** Filiais do tenant com pacote a gerar (worker). */
  filiaisDoTenant(ctx: ContextoPacote): Promise<readonly string[]>;
}

/**
 * Contexto do consumidor de evento (ADR 0007; T-0022). O despachante da outbox abre `comTenant` com o tenant do
 * ENVELOPE (papel macuxi_app, RLS) e, na MESMA transação, grava `plataforma.evento_consumo` (consumidor, evento_id):
 * efeito e registro confirmam juntos; se o handler lançar, os dois desfazem e o evento volta com espera crescente.
 * Efeito fora do banco (HTTP, push) é "no mínimo uma vez": marque no banco o que já foi feito (ex.: `push_enviado_em`).
 */
export interface ContextoConsumo {
  /** Envelope do evento (tenant, autor, `request_id` do rastreio); o payload validado vem no 1º argumento. */
  envelope: EnvelopeEvento;
  /** Transação do tenant do evento (macuxi_app, RLS). Nunca há acesso a outro tenant. */
  db: ClienteBanco;
  /** Publica evento do módulo consumidor (`publica` do manifesto) na mesma transação, com o `request_id` do original. */
  publicar: TransacaoTenant['publicar'];
  /**
   * ADR 0012 (T-0060, RN-INT-14): consulta a outro módulo NA MESMA transação do consumo (tenant do envelope, RLS,
   * macuxi_app). Mesma semântica de `tx.consultar`: só consultas em `usaConsultas`/`usaConsultasOpcionais` do manifesto do módulo CONSUMIDOR
   * (fora disso = erro de programação); entrada e saída validadas pelo contrato; dono não instalado ou inativo no
   * tenant → `ConsultaIndisponivel` (se não tratada, o consumo falha e o evento volta com espera crescente).
   * Não há pessoa: a implementação recebe o usuário de sistema (`USUARIO_SISTEMA_ID`, perfil `admin`, módulos efetivos
   * do tenant), os parâmetros do tenant para o módulo DONO e o `request_id` do evento original.
   */
  consultar: TransacaoTenant['consultar'];
  /** Parâmetros do tenant para o módulo consumidor (`plataforma.parametro`, lidos com as licenças do tenant). */
  parametros(): Readonly<Record<string, unknown>>;
  /** Fuso IANA do tenant (RN-CORE-11); ausente ou inválido = `America/Manaus`. Nunca lança. */
  fuso(): string;
  agora(): Date;
  /** Logger com tenant_id, modulo, evento e evento_id (nunca registre dado pessoal nem o payload). */
  log: LogRota;
  /**
   * T-0121 (N2): agenda um efeito FORA do banco (HTTP, push do Expo) para DEPOIS do commit da transação do consumo.
   * Rede dentro da transação segura o horizonte do pull de todos os tenants (`BancoApp.horizonteSync`: a transação
   * aberta mais antiga do `macuxi_app`) e prende a conexão; leia no `db` o que o efeito precisa e chame a rede aqui.
   * Os efeitos rodam em ordem, sem transação aberta; para gravar o resultado (ex.: `push_enviado_em`) use
   * `c.comTenant`, uma transação CURTA nova do mesmo tenant (macuxi_app, RLS). Se um efeito lançar, o despachante
   * desfaz o registro do consumo (`evento_consumo`) e o evento volta com espera crescente: o handler roda DE NOVO por
   * inteiro, então ele tem de ser reexecutável (o que gravou e publicou na 1ª vez já está confirmado; confira no banco,
   * como `push_enviado_em`, antes de agendar o efeito outra vez). Handler que lança não agenda nada (nada roda).
   */
  aposConfirmar(efeito: (c: ContextoAposConfirmar) => Promise<void>): void;
}

/** Contexto do efeito agendado por `ContextoConsumo.aposConfirmar` (roda depois do commit, sem transação aberta). */
export interface ContextoAposConfirmar {
  /** Transação curta nova no tenant do evento (macuxi_app, RLS). Não chame rede dentro dela. */
  comTenant<T>(fn: (db: ClienteBanco) => Promise<T>): Promise<T>;
  agora(): Date;
  log: LogRota;
}

/**
 * Id do usuário de sistema que a implementação de uma consulta (`ContextoConsulta.usuario.id`) recebe quando quem
 * consulta é um consumidor de evento (não há pessoa). Nunca existe em `core.usuario`; não grave como autor.
 */
export const USUARIO_SISTEMA_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Assinatura de evento na API (`ModuloApi.consumidores`; ADR 0007). Só eventos em `consome` do manifesto; um consumidor
 * por evento e módulo. Só recebe quem tem o módulo ativo no tenant (licença, RN-CORE-02/03). A ordem entre eventos não
 * é garantida (a retentativa de um não segura os outros): use `envelope.ocorrido_em` quando "o mais novo vence".
 */
export interface ConsumidorEvento<S extends z.ZodTypeAny = z.ZodTypeAny> {
  evento: DefinicaoEvento<S>;
  executar(payload: z.output<S>, ctx: ContextoConsumo): Promise<void>;
}

/** Ajuda de tipo: o payload do `executar` sai do schema do evento. */
export function definirConsumidor<S extends z.ZodTypeAny>(c: ConsumidorEvento<S>): ConsumidorEvento {
  return c as unknown as ConsumidorEvento;
}

/**
 * Tarefas periódicas do módulo (ADR 0022): rodam no worker (`apps/api/src/agendador.ts`), POR TENANT ativo com o módulo
 * efetivo (licença, RN-CORE-02/03), cada uma na sua transação `comTenant` (macuxi_app, RLS). O agendador acorda a cada
 * `INTERVALO_MINIMO_TAREFA_MIN` e nenhum período é menor que isso (RN-CORE-23: nenhum timer abaixo de 15 min).
 * Dois processos não rodam a mesma tarefa no mesmo tenant ao mesmo tempo (trava consultiva), mas a tarefa TEM de ser
 * idempotente: reinício do worker roda de novo, e uma falha só volta no período seguinte.
 */
export const INTERVALO_MINIMO_TAREFA_MIN = 15;

export interface ContextoTarefa {
  /** Tenant da execução (já é o da transação; nunca há acesso a outro). */
  tenantId: string;
  /** Transação do tenant (macuxi_app, RLS). Tudo o que a tarefa faz num tenant é atômico. */
  db: ClienteBanco;
  /** Publica evento do módulo (`publica` do manifesto) na mesma transação; sem autor (sistema). */
  publicar: TransacaoTenant['publicar'];
  /** Mesma semântica de `ContextoConsumo.consultar` (usuário de sistema, ADR 0012). */
  consultar: TransacaoTenant['consultar'];
  /** Parâmetros do tenant para o módulo da tarefa. */
  parametros(): Readonly<Record<string, unknown>>;
  /** Fuso IANA do tenant (RN-CORE-11); ausente ou inválido = `America/Manaus`. */
  fuso(): string;
  agora(): Date;
  /** Logger com tenant_id, modulo, tarefa e request_id (nunca registre dado pessoal). */
  log: LogRota;
}

/**
 * Contagens devolvidas pela tarefa (ex.: `{ alertadas: 2 }`): só os campos numéricos vão ao log do worker, e só quando
 * algum é > 0. `object` (e não `Record`) para aceitar a interface de resultado do módulo sem cópia. Nada de dado pessoal.
 */
export type ResultadoTarefa = void | object;

export interface TarefaPeriodica {
  /** Nome único no módulo (`[a-z][a-z0-9_]*`), ex.: `alerta_pendencia_checkout`. */
  nome: string;
  /** Período em minutos: múltiplo de `INTERVALO_MINIMO_TAREFA_MIN` (15, 30, 60, 1440…). */
  cadaMin: number;
  executar(ctx: ContextoTarefa): Promise<ResultadoTarefa>;
}

const NOME_TAREFA_RE = /^[a-z][a-z0-9_]*$/;

/** Problemas de uma tarefa periódica (vazio = válida). Usado por `definirTarefa` e `definirModuloApi`. */
export function problemasTarefa(t: Pick<TarefaPeriodica, 'nome' | 'cadaMin'>): string[] {
  const p: string[] = [];
  if (!NOME_TAREFA_RE.test(t.nome)) p.push(`tarefa ${t.nome}: nome inválido (minúsculas, dígitos e _)`);
  if (!Number.isInteger(t.cadaMin) || t.cadaMin < INTERVALO_MINIMO_TAREFA_MIN || t.cadaMin % INTERVALO_MINIMO_TAREFA_MIN !== 0)
    p.push(`tarefa ${t.nome}: cadaMin ${t.cadaMin} precisa ser múltiplo de ${INTERVALO_MINIMO_TAREFA_MIN} min (RN-CORE-23)`);
  return p;
}

/** Declara uma tarefa periódica (falha na subida se o nome ou o período forem inválidos). */
export function definirTarefa(t: TarefaPeriodica): TarefaPeriodica {
  const p = problemasTarefa(t);
  if (p.length > 0) throw new Error(p.join('; '));
  return t;
}

/**
 * ADR 0058 §2: trabalho SOB DEMANDA, longo, em fatias com checkpoint (ex.: processar o ZIP do lote de fotos). O módulo
 * publica um evento próprio (`disparadoPor`, em `publica` e em `consome` do manifesto) na transação que pede o trabalho;
 * a plataforma grava UMA linha em `plataforma.trabalho` por (tenant, módulo, nome, `alvo(payload)`) e o laço do worker
 * (`apps/api/src/trabalhos.ts`) chama `executarFatia` até devolver `'concluido'`. Uma fatia dura até `PRAZO_FATIA_MS`
 * (`ctx.deveParar()`); o checkpoint é do módulo, no banco (ex.: item `pendente` → final, cada um na sua transação curta),
 * então a fatia seguinte, outro processo ou o reinício do worker retomam de onde parou. A fatia TEM de ser reexecutável:
 * a trava vence e outra execução pode repetir o último item. Exceção conta tentativa (espera crescente); esgotadas as
 * `TENTATIVAS_TRABALHO_MAX`, a plataforma chama `aoFalhar` (marque o alvo como falho) e o trabalho para. Só roda com o
 * módulo licenciado no tenant (sem licença, espera e tenta depois sem contar tentativa).
 */
export const PRAZO_FATIA_MS = 20_000;
export const TENTATIVAS_TRABALHO_MAX = 5;

/** Foto gravada no armazenamento pelo trabalho (`ArquivosDoTrabalho.guardarImagem`): original + miniatura `.m320.jpg`. */
export interface ImagemGuardada {
  sha256: string;
  tamanho_bytes: number;
  largura_px: number;
  altura_px: number;
  tipo: TipoImagem;
  /** Chave do original no armazenamento (opaca para o módulo: só repasse a `registrarArquivo`). */
  chave: string;
}

export type LeituraEntradaZip =
  | { ok: true; bytes: Uint8Array; sha256: string; tipo: TipoImagem; largura: number; altura: number }
  | { ok: false; motivo: MotivoRecusaEntrada; tipo_detectado: TipoImagem | null };

/** ZIP aberto pelo trabalho (partes juntadas num temporário do worker; leitura aleatória pelo diretório central). */
export interface ZipAberto {
  sha256: string;
  tamanho_bytes: number;
  /** Entradas na ordem do diretório central (o `indice` é estável: chave do checkpoint). */
  entradas: readonly EntradaZip[];
  /**
   * Lê uma entrada e confere: tipo pela assinatura (`tipo_nao_aceito` se fora de `op.tipos` ou sem decodificador),
   * tetos (`foto_grande`, `compressao_suspeita`), CRC-32 e tamanho real (`entrada_corrompida`) e se decodifica
   * dentro do teto de megapixels (`foto_ilegivel`).
   */
  ler(indice: number, op: { tipos: readonly TipoImagem[] }): Promise<LeituraEntradaZip>;
  fechar(): Promise<void>;
}

export interface ArquivosDoTrabalho {
  /** Abre o ZIP (arquivo do módulo, `recebido`) com os limites do lote; recusa o lote inteiro com o motivo. */
  abrirZip(arquivoId: string, limites: LimitesZip): Promise<{ ok: true; zip: ZipAberto } | { ok: false; motivo: MotivoRecusaZip }>;
  /** Grava o original e a miniatura FORA da transação; depois registre com `registrarArquivo({ ..., recebido })`. */
  guardarImagem(e: { id: string; bytes: Uint8Array; tipo: TipoImagem }): Promise<{ ok: true; recebido: ImagemGuardada } | { ok: false; motivo: 'foto_ilegivel' }>;
  /** Apaga as partes do arquivo e marca a linha removida (o ZIP não fica guardado depois do lote). */
  descartar(arquivoId: string): Promise<void>;
}

/** Transação curta do trabalho (tenant do trabalho, `macuxi_app`, RLS). Nada de rede nem disco aqui dentro. */
export interface TransacaoTrabalho {
  db: ClienteBanco;
  publicar: TransacaoTenant['publicar'];
  consultar: TransacaoTenant['consultar'];
  /**
   * Como `TransacaoTenant.registrarArquivo`, mas sem pessoa na sessão: `enviado_por` vem do módulo (ex.: quem enviou o lote).
   * Com `recebido`, a linha nasce já `recebido` (bytes gravados antes por `guardarImagem`).
   */
  registrarArquivo(a: NovoArquivo & { enviado_por: string; recebido?: ImagemGuardada }): Promise<{ criado: boolean }>;
  infoArquivo(id: string): Promise<InfoArquivo | null>;
}

export interface ContextoTrabalho {
  tenantId: string;
  alvoId: string;
  /** Fatias já concluídas antes desta (0 na primeira). */
  fatia: number;
  /** Tentativas com falha antes desta. */
  tentativa: number;
  /** Transação curta nova a cada chamada; o autor dos eventos é o sistema (sem usuário). */
  emTransacao<T>(fn: (t: TransacaoTrabalho) => Promise<T>): Promise<T>;
  arquivos: ArquivosDoTrabalho;
  /** Prazo da fatia vencido ou worker desligando: termine o item atual e devolva `'continua'`. */
  deveParar(): boolean;
  parametros(): Readonly<Record<string, unknown>>;
  fuso(): string;
  agora(): Date;
  /** Logger com tenant_id, modulo, trabalho, alvo_id e fatia (nunca nome de arquivo, código ou dado pessoal). */
  log: LogRota;
}

export type ResultadoFatia = 'continua' | 'concluido';

export interface TrabalhoSobDemanda<S extends z.ZodTypeAny = z.ZodTypeAny> {
  /** `[a-z][a-z0-9_]*`, único no módulo (ex.: `processar_foto_lote`). */
  nome: string;
  disparadoPor: DefinicaoEvento<S>;
  /** UUID do alvo; um trabalho vivo por (tenant, módulo, nome, alvo). */
  alvo(payload: z.output<S>): string;
  executarFatia(alvoId: string, ctx: ContextoTrabalho): Promise<ResultadoFatia>;
  /** Tentativas esgotadas: marque o alvo como falho (só o código do erro chega aqui). */
  aoFalhar(alvoId: string, ctx: ContextoTrabalho, erro: { codigo: string }): Promise<void>;
}

/** Problemas do trabalho isolado (vazio = válido). O resto (evento no manifesto) é conferido por `definirModuloApi`. */
export function problemasTrabalho(t: Pick<TrabalhoSobDemanda, 'nome'>): string[] {
  return NOME_TAREFA_RE.test(t.nome) ? [] : [`trabalho ${t.nome}: nome inválido (minúsculas, dígitos e _)`];
}

/** Declara um trabalho sob demanda (o tipo do payload de `alvo` sai do schema do evento). */
export function definirTrabalho<S extends z.ZodTypeAny>(t: TrabalhoSobDemanda<S>): TrabalhoSobDemanda {
  const p = problemasTrabalho(t);
  if (p.length > 0) throw new Error(p.join('; '));
  return t as unknown as TrabalhoSobDemanda;
}

/** Acesso ao banco fora de uma requisição autenticada (login, autenticação do token). */
export interface AcessoBanco {
  /** Transação com o tenant informado (RLS). Use só depois de resolver o tenant por um meio confiável. */
  comTenant<T>(tenantId: string, fn: (db: ClienteBanco) => Promise<T>): Promise<T>;
  /** Transação SEM tenant: RLS devolve 0 linhas; serve só para funções SECURITY DEFINER (ex.: tenant_por_email, ADR 0078). */
  semTenant<T>(fn: (db: ClienteBanco) => Promise<T>): Promise<T>;
}

/**
 * T-0087 (R-20261106-010602): lista FECHADA de cabeçalhos que a rota pública recebe. Hoje só `authorization` (token de
 * plataforma em `renovar`/`sair`/`recuperacao/regerar`). Cookie, `x-macuxi-*` e o resto nunca chegam à rota. Acrescentar
 * um nome aqui é mudança de plataforma (revisão do engenheiro-software), não do módulo.
 */
export const CABECALHOS_PUBLICOS = ['authorization'] as const;
export type CabecalhoPublico = (typeof CABECALHOS_PUBLICOS)[number];
/** Cabeçalhos da rota pública: só os da lista fechada, nomes em minúsculas, primeiro valor se repetido. */
export type CabecalhosPublicos = Readonly<Partial<Record<CabecalhoPublico, string>>>;

const CENSURA_CABECALHO = '[omitido]';

/**
 * Filtra os cabeçalhos brutos da requisição para a lista fechada (`CABECALHOS_PUBLICOS`). O objeto devolvido é congelado
 * e, serializado (`JSON.stringify`, pino), sai com os valores trocados por `[omitido]`: registrar `ctx.cabecalhos` por
 * engano nunca vaza o token. A leitura direta (`cabecalhos.authorization`) devolve o valor real.
 */
export function cabecalhosPublicos(brutos: Readonly<Record<string, string | readonly string[] | undefined>>): CabecalhosPublicos {
  const saida: Partial<Record<CabecalhoPublico, string>> = {};
  for (const [nome, valor] of Object.entries(brutos)) {
    const n = nome.toLowerCase();
    if (!(CABECALHOS_PUBLICOS as readonly string[]).includes(n)) continue;
    const v = Array.isArray(valor) ? (valor as readonly string[])[0] : (valor as string | undefined);
    if (typeof v === 'string' && saida[n as CabecalhoPublico] === undefined) saida[n as CabecalhoPublico] = v;
  }
  Object.defineProperty(saida, 'toJSON', {
    enumerable: false,
    value: () => Object.fromEntries(Object.keys(saida).map((k) => [k, CENSURA_CABECALHO])),
  });
  return Object.freeze(saida);
}

export interface ContextoPublico<C = unknown, Q = unknown, P = unknown> {
  corpo: C;
  query: Q;
  params: P;
  requestId: string;
  ip: string;
  agora(): Date;
  banco: AcessoBanco;
  /** Só no login único do core, usando o papel de banco do portal. */
  dbPortal?: Pick<AcessoBanco, 'semTenant'>;
  log: LogRota;
  /**
   * Cabeçalhos da lista fechada `CABECALHOS_PUBLICOS` (hoje só `authorization`), via `cabecalhosPublicos`. A API real
   * sempre preenche; é opcional só para os contextos falsos de teste. Nunca registre o valor em log.
   */
  cabecalhos?: CabecalhosPublicos;
  /**
   * T-0094 (ADR 0032; desenho §10): porta do e-mail transacional. `ctx.email.enfileirar(db, m)` DENTRO do `comTenant` grava o
   * pedido na outbox `plataforma.email_saida` na mesma transação (senha trocada ⇔ e-mail na fila). A API sempre preenche (sem
   * adaptador: `disponivel() = false`); contexto falso de teste usa `criarServicoEmailMemoria()`.
   */
  email?: ServicoEmail;
  /**
   * T-0219 (ADR 0086): pacotes publicados (os APKs do link fixo). A API preenche SÓ nas rotas com `redireciona`; nas outras
   * rotas públicas fica ausente. A rota não loga o link assinado.
   */
  pacotes?: ServicoPacotes;
  /**
   * T-0219 (ADR 0086, PS3): destino configurado do link fixo de cada app, cru (`MACUXI_APP_DESTINO_CAMPO`,
   * `MACUXI_APP_DESTINO_GESTAO`; ausente = não configurado). A API preenche SÓ nas rotas com `redireciona`. O SDK não interpreta o
   * valor: a regra (`apk` ou a URL da loja) é do `domain` do Core, que revalida a cada clique.
   */
  destinosApp?: Readonly<Partial<Record<VarianteApp, string>>>;
}

/**
 * T-0219 (ADR 0086): o que `executar` de uma rota pública com `redireciona` devolve. A API responde 302 com `Location: local`,
 * `Cache-Control: no-store` e `Referrer-Policy: no-referrer`, sem corpo. `local` precisa ser uma URL https aceita pela API
 * (senão 500, erro de programação); nunca vai para log (pode ser um link assinado).
 */
export interface RedirecionamentoPublico {
  local: string;
}

/**
 * T-0092: cache HTTP de rota pública que serve um DOCUMENTO público (ex.: OpenAPI do Hub). A API responde com
 * `Cache-Control: public, max-age=<maxAgeSegundos>` e `ETag` forte (hash do corpo), e `If-None-Match` igual responde 304
 * sem corpo. Só `GET`, sem corpo e com status 200; a rota nunca abre sessão de tenant (`ctx.banco.comTenant` lança) e não
 * recebe cabeçalhos (`ctx.cabecalhos` vazio): a resposta é a mesma para qualquer chamador, porque qualquer proxy pode guardá-la.
 */
export interface CacheRotaPublica {
  /** Inteiro de 1 a `CACHE_ROTA_PUBLICA_MAX_SEGUNDOS` (ex.: 3600 = 1 h). */
  maxAgeSegundos: number;
}

/** Teto do `max-age` da rota pública com cache (1 dia): documento novo chega aos clientes no mesmo dia. */
export const CACHE_ROTA_PUBLICA_MAX_SEGUNDOS = 86_400;

/**
 * v1.0.21 (desenho config-credencial-api §5): tipos binários do documento público com `cache` (`RotaPublica.tipoConteudo`).
 * Lista fechada: nada que o navegador renderize como página ou script (a API é servida pela origem do BKO e do portal).
 */
export const TIPOS_DOCUMENTO_PUBLICO_BINARIO = ['application/pdf'] as const;
export type TipoDocumentoPublicoBinario = (typeof TIPOS_DOCUMENTO_PUBLICO_BINARIO)[number];

/**
 * Rota SEM token. Duas formas:
 * - Core (login, refresh; RN da T-0002 §6 item 4): montada em `/v1/<caminho>`. Nunca devolva dado do tenant (nome, fuso)
 *   antes de validar a senha.
 * - Outro módulo (T-0092): só documento público com `cache` (`GET`, sem corpo), montado em `/<modulo>/v1/<caminho>` (o
 *   espaço do Hub/Conector do módulo, ex.: `GET /integracao/v1/openapi.json`). Sem licença nem token: nada de dado de tenant.
 * Em todas: limite de tentativas por IP + chave (ex.: o e-mail no login, ADR 0078) obrigatório; 429 `MUITAS_TENTATIVAS`.
 */
export interface RotaPublica<
  C extends z.ZodTypeAny = z.ZodTypeAny,
  Q extends z.ZodTypeAny = z.ZodTypeAny,
  P extends z.ZodTypeAny = z.ZodTypeAny,
> {
  metodo: MetodoHttp;
  /** Core: montada em `/v1/<caminho>` (ex.: `auth/login`); outro módulo: em `/<modulo>/v1/<caminho>` (`caminhoDaRotaPublica`). */
  caminho: string;
  limite: { max: number; janelaMs: number; chave?: (e: EntradaRota) => string | null | undefined };
  corpo?: C;
  query?: Q;
  params?: P;
  status?: number;
  /**
   * T-0091 (condição da ADR 0029): `'portal'` = a rota roda na conexão do papel `macuxi_portal` (único com EXECUTE nas
   * `plataforma.sa_*`), não no `macuxi_app`. Só o manifesto `core` usa, e só em caminhos `plataforma/...`; e todo caminho
   * `plataforma/...` exige o campo. A API recusa na subida qualquer combinação fora disso (erro de programação). Sem a senha
   * do portal configurada, a rota responde 503. A conexão dupla é exclusiva do POST auth/entrar do core,
   * que recebe o acesso normal do app e o acesso sem tenant do portal em `ctx.dbPortal`.
   */
  conexao?: 'portal' | 'app+portal';
  /**
   * T-0092: documento público com cache HTTP e ETag (ver `CacheRotaPublica`). Obrigatório em rota pública de módulo que não
   * é o core. Com `cache`, `executar` devolve o documento: `string` (enviada como está, ex.: JSON já formatado) ou objeto
   * (serializado com `JSON.stringify`); o tipo é `application/json; charset=utf-8`, salvo com `tipoConteudo`.
   */
  cache?: CacheRotaPublica;
  /**
   * v1.0.21: documento público BINÁRIO (só com `cache`; ex.: `application/pdf` do guia do Hub). O `executar` devolve
   * `Uint8Array`/`Buffer` (outra coisa = 500, erro de programação); a API responde com esse tipo, `nosniff`, o mesmo
   * `Cache-Control`/ETag (hash dos bytes)/304 do `cache` e sempre `Content-Disposition: attachment; filename="<nomeArquivo>"`.
   * Ausente = JSON, como antes.
   */
  tipoConteudo?: TipoDocumentoPublicoBinario;
  /** Nome do arquivo baixado; obrigatório com `tipoConteudo` e só com ele. Só `NOME_ARQUIVO_ROTA_RE`, sem dado pessoal. */
  nomeArquivo?: string;
  /**
   * T-0117 (ADR 0038): token de renovação do BKO em cookie httpOnly. Só no core, só `POST`. Com o cabeçalho
   * `X-Macuxi-CSRF: 1`, a API lê o cookie para `corpo.refresh_token` (`renovar`/`encerrar`), tira o `refresh_token` da
   * resposta e grava o cookie (`emitir`/`renovar`) ou apaga (`encerrar`, e recusa 401/423 no `renovar`). Sem o cabeçalho,
   * nada muda (o app). O `executar` não sabe do cookie. Ver `cookie-sessao.ts`.
   */
  cookieSessao?: CookieSessaoRota;
  /**
   * T-0219 (ADR 0086): rota de redirecionamento (o link fixo do app). Só no core, só `GET`, sem `corpo`, `cache`, `conexao`,
   * `cookieSessao`, `tipoConteudo`, `nomeArquivo` nem `status`. O `executar` devolve `RedirecionamentoPublico`; a API responde 302
   * com `Cache-Control: no-store` (também no 404, 429 e 503) e entrega `ctx.pacotes` e `ctx.destinosApp`. Como no documento com
   * `cache`, a rota nunca abre sessão de tenant (`ctx.banco.comTenant` lança) e não recebe cabeçalhos (`ctx.cabecalhos` vazio).
   */
  redireciona?: true;
  executar(ctx: ContextoPublico<z.output<C>, z.output<Q>, z.output<P>>): Promise<unknown>;
}

/** URL da rota pública: core em `/v1/<caminho>`; outro módulo em `/<modulo>/v1/<caminho>` (T-0092). */
export function caminhoDaRotaPublica(modulo: string, caminho: string): string {
  return modulo === 'core' ? `/v1/${caminho}` : `/${modulo}/v1/${caminho}`;
}

/**
 * Problemas de uma rota pública (vazio = ok), além do caminho e do limite que `definirModuloApi` confere: a `conexao`
 * (T-0091) e o `cache` (T-0092). Usado por `definirModuloApi` e pela montagem da API (fixture sem `definirModuloApi`).
 * Regras do `cache`: só `GET`, sem `corpo`, status 200, sem `conexao`, `maxAgeSegundos` inteiro de 1 a 1 dia. Fora do core,
 * rota pública só existe com `cache` (documento público), sem prefixo reservado a checar: o espaço `/<modulo>/v1` é do módulo.
 */
export function problemasRotaPublica(
  modulo: string,
  r: Pick<RotaPublica, 'metodo' | 'caminho' | 'conexao' | 'cache' | 'corpo' | 'status' | 'cookieSessao' | 'tipoConteudo' | 'nomeArquivo' | 'redireciona'>,
): string[] {
  const rotulo = `${r.metodo} ${caminhoDaRotaPublica(modulo, r.caminho)}`;
  const p = [
    ...problemasConexaoRotaPublica(modulo, r),
    ...problemasCookieSessao(modulo, rotulo, r),
    ...problemasDocumentoBinario(rotulo, r),
    ...problemasRedirecionamento(modulo, rotulo, r),
  ];
  if (r.conexao === 'app+portal' && r.caminho === 'auth/entrar' && r.cookieSessao?.papel !== 'emitir') p.push(`${rotulo}: login único exige cookieSessao emitir`);
  if (modulo !== 'core' && r.cache === undefined) p.push(`${rotulo}: rota pública fora do core só serve documento com cache (T-0092)`);
  if (r.cache === undefined) return p;
  const s = r.cache?.maxAgeSegundos;
  if (!(Number.isInteger(s) && s > 0 && s <= CACHE_ROTA_PUBLICA_MAX_SEGUNDOS))
    p.push(`${rotulo}: cache.maxAgeSegundos inteiro entre 1 e ${CACHE_ROTA_PUBLICA_MAX_SEGUNDOS}`);
  if (r.metodo !== 'GET') p.push(`${rotulo}: cache só em GET`);
  if (r.corpo !== undefined) p.push(`${rotulo}: rota com cache não recebe corpo`);
  if (r.status !== undefined && r.status !== 200) p.push(`${rotulo}: rota com cache responde 200 (ou 304)`);
  if (r.conexao !== undefined) p.push(`${rotulo}: rota com cache não usa a conexão do portal`);
  return p;
}

/** `redireciona` da rota pública (T-0219, ADR 0086): só core, só `GET`, sem nenhuma outra forma de resposta nem corpo. */
function problemasRedirecionamento(
  modulo: string,
  rotulo: string,
  r: Pick<RotaPublica, 'metodo' | 'conexao' | 'cache' | 'corpo' | 'status' | 'cookieSessao' | 'tipoConteudo' | 'nomeArquivo' | 'redireciona'>,
): string[] {
  if (r.redireciona === undefined) return [];
  if (r.redireciona !== true) return [`${rotulo}: redireciona só aceita true`];
  const p: string[] = [];
  if (modulo !== 'core') p.push(`${rotulo}: redireciona só no manifesto core`);
  if (r.metodo !== 'GET') p.push(`${rotulo}: redireciona só em GET`);
  for (const campo of ['corpo', 'cache', 'conexao', 'cookieSessao', 'tipoConteudo', 'nomeArquivo', 'status'] as const)
    if (r[campo] !== undefined) p.push(`${rotulo}: rota com redireciona não usa ${campo}`);
  return p;
}

/** `tipoConteudo`/`nomeArquivo` da rota pública (v1.0.21): binário só com `cache`, com nome válido; nome só com tipo. */
function problemasDocumentoBinario(rotulo: string, r: Pick<RotaPublica, 'cache' | 'tipoConteudo' | 'nomeArquivo'>): string[] {
  const p: string[] = [];
  if (r.tipoConteudo === undefined) {
    if (r.nomeArquivo !== undefined) p.push(`${rotulo}: nomeArquivo só com tipoConteudo`);
    return p;
  }
  if (!(TIPOS_DOCUMENTO_PUBLICO_BINARIO as readonly string[]).includes(r.tipoConteudo))
    p.push(`${rotulo}: tipoConteudo ${String(r.tipoConteudo)} fora de ${TIPOS_DOCUMENTO_PUBLICO_BINARIO.join(', ')}`);
  if (r.cache === undefined) p.push(`${rotulo}: tipoConteudo só em documento com cache`);
  if (typeof r.nomeArquivo !== 'string' || !NOME_ARQUIVO_ROTA_RE.test(r.nomeArquivo))
    p.push(`${rotulo}: nomeArquivo obrigatório com tipoConteudo (letras sem acento, dígitos, ponto, _ e -; até 100)`);
  return p;
}

/** Serviços de plataforma que só o Core fornece (T-0003 Fase 2). Sem eles a API falha fechada (401 / carteira vazia). */
/** Relógio e fuso da requisição entregues ao serviço de carteira do Core (T-0042). */
export interface OpcoesServicoCarteira {
  agora: () => Date;
  /** Fuso IANA do tenant (já validado; padrão America/Manaus). */
  fuso: string;
}

export interface ServicosCore {
  /** Token → usuário (JWT do Core). `null` = não autenticado. Os cabeçalhos chegam em minúsculas. */
  autenticar?(
    cabecalhos: Readonly<Record<string, string | undefined>>,
    banco: AcessoBanco,
  ): Promise<UsuarioAutenticado | null>;
  /**
   * Clientes visíveis (RN-CORE-04) para o usuário: carteira, equipe, equipes abaixo ou `'tenant'`. A vigência do vínculo é
   * o "hoje" no fuso do tenant (T-0042): a API passa o relógio e o fuso da requisição (`opcoes`), o mesmo de `ctx.agora`/`ctx.fuso`.
   */
  carteira?(usuario: UsuarioAutenticado, banco: AcessoBanco, opcoes?: OpcoesServicoCarteira): Promise<ReadonlySet<string> | 'tenant'>;
  /**
   * Usuários visíveis (RN-CORE-04; ADR 0009 §6): o próprio; supervisor + equipe; gerente + equipes abaixo; `'tenant'`
   * para analista/assistente/admin. Sem o serviço a API falha fechada: só o próprio (ou `'tenant'` nos perfis de escopo tenant).
   */
  usuariosVisiveis?(usuario: UsuarioAutenticado, banco: AcessoBanco): Promise<ReadonlySet<string> | 'tenant'>;
  /**
   * T-0093 (ADR 0031; substitui o `autenticarSuperAdmin` da ADR 0029): token do PORTAL (segredo e `aud` próprios) → quem
   * entrou (super-admin ou admin do cliente) com a sessão viva no banco a cada chamada; para o admin do cliente, o banco
   * confere também que ele continua `admin` ativo na empresa da sessão e que a empresa está ativa. `null` = não vale.
   * Token de tenant nunca passa aqui, e o `autenticar` acima nunca aceita token do portal. Sem o serviço, nenhuma rota aceita
   * o portal (falha fechada). O `banco` é a conexão do portal (papel `macuxi_portal`, T-0091), que só executa as `sa_*`.
   */
  autenticarPortal?(
    cabecalhos: Readonly<Record<string, string | undefined>>,
    banco: AcessoBanco,
  ): Promise<AcessoPortalAutenticado | null>;
}

export interface ModuloApi {
  manifesto: Manifesto;
  rotas?: readonly RotaModulo[];
  sync?: readonly ProvedorSync[];
  /** ADR 0054: filiais das partições `filial` do pacote da primeira carga; obrigatório se algum `sync[].pacote` for `filial`. */
  particoesPacote?: ParticoesPacote;
  /**
   * Rotas sem token (`RotaPublica`): no core, em `/v1/<caminho>`; nos outros módulos, só documento público com `cache`, em
   * `/<modulo>/v1/<caminho>` (T-0092).
   */
  rotasPublicas?: readonly RotaPublica[];
  /** Só core: autenticação e escopo de carteira. */
  servicos?: ServicosCore;
  /** Eventos que o módulo consome, entregues pelo despachante da outbox (ADR 0007; `apps/api/src/despachante.ts`). */
  consumidores?: readonly ConsumidorEvento[];
  /** Consultas que o módulo oferece (ADR 0012): uma por nome de `ofereceConsultas`, todas implementadas. */
  consultas?: readonly ImplementacaoConsulta[];
  /** Tarefas periódicas por tenant, rodadas pelo agendador do worker (ADR 0022; `apps/api/src/agendador.ts`). */
  tarefas?: readonly TarefaPeriodica[];
  /** Trabalhos sob demanda disparados por evento do próprio módulo, rodados pelo laço do worker (ADR 0058; `apps/api/src/trabalhos.ts`). */
  trabalhos?: readonly TrabalhoSobDemanda[];
  /**
   * Rotas chamadas pelo Conector (ADR 0013; `conector.ts`), montadas em `/<modulo>/v1/<caminho>` com chave de API, sem JWT.
   * Só módulo com `apps.conector` no manifesto (hoje a Integração).
   */
  conector?: ApiConector;
  /**
   * T-0180 (ADR 0059): "último contato do aparelho". Só core. A API chama depois de cada `GET /v1/sync/novidades` e
   * `POST /v1/sync/push` autenticados, com o contexto do core do usuário da requisição. O core grava o instante no próprio
   * schema (com trava de frequência no SQL) e o publica por consulta (ADR 0012) ao Gestor. Melhor esforço: erro vira log
   * `warn` sem dado pessoal e a sincronização responde normalmente.
   */
  contatoDoAparelho?: (ctx: ContextoBase) => Promise<void>;
  /**
   * T-0186 (ADR 0010, RN-CORE-40): guarda extra de leitura do `GET /v1/arquivos/:id` (e da miniatura), para arquivo cuja
   * permissão é do módulo (ex.: documento da ficha do cliente: matriz por tipo e exceção por documento). A API chama a guarda
   * de cada módulo instalado DEPOIS das regras da plataforma (licença, perfil, `perfis_leitura`, carteira), na transação do
   * tenant: `null` = o módulo não governa este arquivo; `'negado'` = 404 sem motivo; `'liberado'` = segue, com `no-store`.
   * Erro na guarda fecha (404). Sem dado pessoal no retorno nem no log.
   */
  guardaArquivo?: (e: GuardaArquivoEntrada) => Promise<'liberado' | 'negado' | null>;
}

/** Entrada da `ModuloApi.guardaArquivo`. */
export interface GuardaArquivoEntrada {
  db: ClienteBanco;
  usuario: UsuarioDaRequisicao;
  arquivoId: string;
  modulo: string;
  finalidade: string;
  clienteId: string | null;
}

/**
 * Status que um módulo pode devolver por erro próprio. Ficam de fora os da plataforma: 400 (Zod, o createApp
 * valida) e 5xx além de 503 (erro inesperado vira 500 sem detalhes). 429 é dos dois: a plataforma limita as rotas
 * públicas contra abuso e o módulo pode ter limite próprio (ex.: tentativas de login erradas no Core, T-0026); com
 * `detalhes.retry_after_s` (inteiro > 0) a API manda também o cabeçalho `retry-after`.
 */
export const STATUS_ERRO_MODULO = [401, 403, 404, 409, 410, 422, 423, 429, 503] as const;
export type StatusErroModulo = (typeof STATUS_ERRO_MODULO)[number];

/**
 * Erro HTTP de módulo (rota autenticada ou pública): a API responde `status` com `{ codigo, mensagem, detalhes? }`.
 * Ex.: login — `throw new ErroHttpModulo(401, 'CREDENCIAIS_INVALIDAS', '...')`; `(423, 'USUARIO_BLOQUEADO', ...)`;
 * `(503, 'AUTENTICACAO_INDISPONIVEL', ...)`. `detalhes` vai ao cliente: nunca coloque dado pessoal nem segredo.
 */
export class ErroHttpModulo extends Error {
  constructor(
    readonly status: StatusErroModulo,
    readonly codigo: string,
    mensagem: string,
    readonly detalhes?: Record<string, unknown>,
  ) {
    super(mensagem);
    this.name = 'ErroHttpModulo';
    if (!(STATUS_ERRO_MODULO as readonly number[]).includes(status))
      throw new Error(
        `ErroHttpModulo: status ${String(status)} não é de módulo (${STATUS_ERRO_MODULO.join(', ')})`,
      );
  }
}

/** Erro de regra de negócio: a API responde 422 `{ codigo, mensagem, detalhes? }` (codigo = id da RN). */
export class ErroRegraNegocio extends ErroHttpModulo {
  // Sem `declare` em campo de classe: o Babel do Metro o rejeita e o build EAS cai (T-0004 §7; regra no eslint).
  override readonly status = 422 as const;
  constructor(codigo: string, mensagem: string, detalhes?: Record<string, unknown>) {
    super(422, codigo, mensagem, detalhes);
    this.name = 'ErroRegraNegocio';
  }
}

/**
 * Recurso inexistente OU fora do escopo do usuário: a API responde 404 `{ codigo, mensagem }` e não revela se existe
 * (RN-CORE-04). Ex.: `throw new ErroNaoEncontrado('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado na sua carteira.')`.
 */
export class ErroNaoEncontrado extends ErroHttpModulo {
  override readonly status = 404 as const;
  constructor(codigo: string, mensagem: string) {
    super(404, codigo, mensagem);
    this.name = 'ErroNaoEncontrado';
  }
}

/**
 * ADR 0033: recusa com 403 `PERFIL_SEM_ACESSO` se os perfis do usuário não dão `chave` (sobre `alvo`, quando a ação recai num
 * usuário, ex.: `senha.redefinir`). Para a rota inteira, prefira `acao` na `RotaModulo`; use esta no meio do `executar`.
 */
export function exigirPermissao(usuario: Pick<UsuarioDaRequisicao, 'perfis'>, chave: string, alvo?: AlvoPermissao): void {
  if (!pode(usuario.perfis, chave, alvo)) throw new ErroHttpModulo(403, 'PERFIL_SEM_ACESSO', 'Seu perfil não tem acesso a esta ação.');
}

/** Corpo `ErroApiSchema` do erro do módulo (o mesmo que a API envia). */
export function corpoDoErroModulo(e: ErroHttpModulo): {
  codigo: string;
  mensagem: string;
  detalhes?: Record<string, unknown>;
} {
  return { codigo: e.codigo, mensagem: e.message, ...(e.detalhes ? { detalhes: e.detalhes } : {}) };
}

/** Segundos do cabeçalho `retry-after` de um `ErroHttpModulo` 429 (`detalhes.retry_after_s` inteiro > 0), ou `null`. */
export function retryAfterDoErroModulo(e: ErroHttpModulo): number | null {
  if (e.status !== 429) return null;
  const s = e.detalhes?.retry_after_s;
  return typeof s === 'number' && Number.isInteger(s) && s > 0 ? s : null;
}

/**
 * ADR 0012: consultas em `ofereceConsultas` sem implementação em `ModuloApi.consultas`, no conjunto instalado. A API real
 * (`createApp` com os módulos do produto) não sobe com alguma; com módulos de fixture, a consulta faltante só fica
 * `ConsultaIndisponivel` em tempo de execução.
 */
export function consultasSemImplementacao(modulos: readonly Pick<ModuloApi, 'manifesto' | 'consultas'>[]): string[] {
  return modulos.flatMap((m) => {
    const feitas = new Set((m.consultas ?? []).map((c) => c.consulta.nome));
    return m.manifesto.ofereceConsultas.filter((n) => !feitas.has(n)).map((n) => `${m.manifesto.id}: consulta ${n} oferecida no manifesto sem implementação em "consultas"`);
  });
}

/** Módulo → `depende` do manifesto, para `ctx.dependencias` (RN-CORE-03). */
export function dependenciasDosManifestos(
  manifestos: readonly Pick<Manifesto, 'id' | 'depende'>[],
): DependenciasModulos {
  const d: Partial<Record<ModuloId, readonly ModuloId[]>> = {};
  for (const m of manifestos) d[m.id] = Object.freeze([...m.depende]);
  return Object.freeze(d);
}

/**
 * Segmento do caminho: literal (`[a-z0-9_-]`, com pontos internos: `openapi.json`) ou parâmetro `:nome` com sufixo literal
 * opcional depois de ponto (`:entidade.csv`, T-0087; o roteador do Fastify termina o parâmetro no ponto). Sem ponto no
 * início, no fim nem dois seguidos.
 */
const SEGMENTO_RE = '(?:[a-z0-9_-]+(?:\\.[a-z0-9_-]+)*|:[a-z][a-zA-Z0-9_]*(?:\\.[a-z0-9_-]+)*)';
const CAMINHO_RE = new RegExp(`^${SEGMENTO_RE}(?:/${SEGMENTO_RE})*$`);
/** Nome do parâmetro no caminho, para a chave de rota repetida (`:id.csv` e `:x.csv` são a mesma rota; `.json` não). */
const PARAMETRO_RE = /:[a-z][a-zA-Z0-9_]*/g;

/** Caminho válido de rota de módulo e de rota pública (sem barra inicial; minúsculas; `:param`, com `.ext` opcional). */
export function caminhoDeRotaValido(caminho: string): boolean {
  return CAMINHO_RE.test(caminho);
}

/**
 * Rota que toca pedido (`pedido`, `pedidos`, `pedido_item`, `pedidos-sugeridos`… em algum segmento do caminho). O sufixo
 * depois do ponto não muda nada: `pedidos.csv` também é caminho de pedido (RN-PRO-01).
 */
export function ehCaminhoDePedido(caminho: string): boolean {
  return caminho.split('/').some((s) => /^pedidos?([_-][a-z0-9_-]+)?$/.test(s.split('.')[0] ?? ''));
}

/**
 * RN-PRO-01 na API, valendo mesmo que a rota se declare errada: o promotor é barrado em toda ação de escrita de
 * pedido e em todo caminho de pedido, EXCETO `GET` com ação de leitura de pedido (`pedido.ver`). Nesse caso a
 * leitura não é liberada aqui: segue para a permissão por ação do manifesto (ADR 0004) e o escopo de carteira
 * (RN-CORE-04) — doc 03 §2 "Ver pedidos" e esclarecimento O-3.
 */
export function promotorBarradoNaRota(rota: Pick<RotaModulo, 'metodo' | 'caminho' | 'acao'>): boolean {
  if (rota.acao && ehAcaoDeEscritaDePedido(rota.acao)) return true;
  const leitura = rota.metodo === 'GET' && !!rota.acao && ehAcaoDeLeituraDePedido(rota.acao);
  return ehCaminhoDePedido(rota.caminho) && !leitura;
}

/**
 * Valida e devolve a definição da API do módulo. Falha cedo (no import) se:
 * caminho fora do padrão ou repetido; rota de escrita sem `acao`; ação não declarada no manifesto do
 * próprio módulo; `perfis` fora dos perfis do módulo; rota de pedido aceitando promotor por `perfis` (RN-PRO-01;
 * a leitura do promotor só vem por `acao` de leitura); ação de leitura de pedido em método que não é GET;
 * entidade de sync fora do `sync` do manifesto ou de outro módulo; consumidor de evento fora de `consome` ou repetido;
 * consulta implementada fora de `ofereceConsultas`, de outro módulo ou repetida (ADR 0012); rotas de Conector em módulo sem
 * `apps.conector`, com id ou método+caminho repetido (ADR 0013). Consulta oferecida sem
 * implementação é checada na montagem da API real (`consultasSemImplementacao`), não aqui: teste que troca um módulo por
 * uma fixture com rotas de exemplo não precisa reimplementar as consultas dele.
 */
export function definirModuloApi(m: ModuloApi): ModuloApi {
  const id = m.manifesto.id;
  const problemas: string[] = [];
  const vistas = new Set<string>();
  for (const r of m.rotas ?? []) {
    const rotulo = `${r.metodo} /v1/${id}${r.caminho ? `/${r.caminho}` : ''}`;
    if (r.caminho !== '' && !CAMINHO_RE.test(r.caminho))
      problemas.push(`${rotulo}: caminho inválido (sem barra inicial, minúsculas, parâmetros :nome)`);
    const chave = `${r.metodo} ${r.caminho.replace(PARAMETRO_RE, ':')}`;
    if (vistas.has(chave)) problemas.push(`${rotulo}: rota repetida`);
    vistas.add(chave);
    if (r.metodo !== 'GET' && !r.acao)
      problemas.push(`${rotulo}: rota de escrita precisa de "acao" do manifesto (ADR 0004)`);
    // ADR 0033: as chaves da plataforma (usuario.criar, senha.redefinir...) são do core; só as rotas dele as declaram em `acao`
    const chaveDaPlataforma = !!r.acao && id === 'core' && ehChavePlataforma(r.acao);
    if (r.acao && !chaveDaPlataforma && !Object.hasOwn(m.manifesto.acoes, r.acao))
      problemas.push(`${rotulo}: ação ${r.acao} não está em "acoes" do manifesto de ${id}`);
    if (r.acao && r.perfis) problemas.push(`${rotulo}: use "acao" ou "perfis", não os dois`);
    for (const p of r.perfis ?? [])
      if (!m.manifesto.perfis.includes(p)) problemas.push(`${rotulo}: perfil ${p} fora dos perfis do módulo`);
    if (
      (ehCaminhoDePedido(r.caminho) || (r.acao && ehAcaoDePedido(r.acao))) &&
      r.perfis?.includes('promotor')
    ) {
      problemas.push(
        `${rotulo}: RN-PRO-01 — promotor nunca acessa rota de pedido por "perfis" (leitura só por "acao" pedido.ver)`,
      );
    }
    if (r.acao && ehAcaoDeLeituraDePedido(r.acao) && r.metodo !== 'GET')
      problemas.push(`${rotulo}: ação de leitura ${r.acao} só em GET (RN-PRO-01)`);
    if (r.carteira === undefined) problemas.push(`${rotulo}: declare o escopo de carteira (RN-CORE-04)`);
    problemas.push(...problemasLimiteCorpo(rotulo, r));
    problemas.push(...problemasConteudoRota(rotulo, r));
    problemas.push(...problemasCabecalhosRota(rotulo, r));
    problemas.push(...problemasLiberadoSemFilial(id, rotulo, r.liberadaSemFilial));
    if (r.superAdmin !== undefined && !(MODOS_SUPER_ADMIN as readonly string[]).includes(r.superAdmin))
      problemas.push(`${rotulo}: superAdmin ${String(r.superAdmin)} inválido (${MODOS_SUPER_ADMIN.join(', ')})`);
  }
  const entidades = new Set<string>();
  for (const p of m.sync ?? []) {
    const e = p.entidade;
    if (e.modulo !== id) problemas.push(`sync ${e.nome}: entidade de ${e.modulo} servida por ${id}`);
    if (!m.manifesto.sync.includes(e.nome))
      problemas.push(`sync ${e.nome}: não está em "sync" do manifesto de ${id}`);
    if (entidades.has(e.nome)) problemas.push(`sync ${e.nome}: provedor repetido`);
    entidades.add(e.nome);
    if (!p.puxar && !p.receber) problemas.push(`sync ${e.nome}: informe puxar e/ou receber`);
    if (p.receber && e.direcao === 'pull') problemas.push(`sync ${e.nome}: direção pull não recebe push`);
    if (p.puxar && e.direcao === 'push') problemas.push(`sync ${e.nome}: direção push não serve pull`);
    const escopos: readonly unknown[] =
      p.escopo === undefined ? [] : typeof p.escopo === 'string' ? [p.escopo] : p.escopo;
    for (const x of escopos)
      if (!(ESCOPOS_SYNC as readonly unknown[]).includes(x))
        problemas.push(`sync ${e.nome}: escopo ${String(x)} inválido (${ESCOPOS_SYNC.join(', ')})`);
    if (p.escopo !== undefined && escopos.length === 0)
      problemas.push(`sync ${e.nome}: lista de escopo vazia`);
    if (p.escopo !== undefined && !p.puxar)
      problemas.push(`sync ${e.nome}: escopo só vale para provedor com puxar`);
    problemas.push(...problemasLiberadoSemFilial(id, `sync ${e.nome}`, p.liberadoSemFilial));
    if (p.liberadoSemFilial && !p.puxar) problemas.push(`sync ${e.nome}: liberadoSemFilial só vale para provedor com puxar`);
    if (e.schemaLinha && e.direcao === 'push')
      problemas.push(`sync ${e.nome}: schemaLinha só vale para entidade com pull`);
    if (p.pacote) {
      if (!(TIPOS_PARTICAO_PACOTE as readonly unknown[]).includes(p.pacote.particao))
        problemas.push(`sync ${e.nome}: partição de pacote ${String(p.pacote.particao)} inválida (${TIPOS_PARTICAO_PACOTE.join(', ')})`);
      if (!p.puxar) problemas.push(`sync ${e.nome}: pacote exige puxar (o incremental continua pelo pull)`);
      if (p.escopo !== 'tenant') problemas.push(`sync ${e.nome}: pacote só em provedor de escopo tenant (ADR 0054)`);
      if (p.pacote.particao === 'filial' && !m.particoesPacote)
        problemas.push(`sync ${e.nome}: pacote por filial exige particoesPacote no módulo ${id}`);
    }
  }
  const assinados = new Set<string>();
  for (const c of m.consumidores ?? []) {
    const nome = c.evento.nome;
    if (!m.manifesto.consome.includes(nome)) problemas.push(`consumidor ${nome}: não está em "consome" do manifesto de ${id}`);
    if (assinados.has(nome)) problemas.push(`consumidor ${nome}: repetido (um por evento e módulo)`);
    assinados.add(nome);
  }
  const implementadas = new Set<string>();
  for (const c of m.consultas ?? []) {
    const nome = c.consulta.nome;
    if (c.consulta.modulo !== id) problemas.push(`consulta ${nome}: é de ${c.consulta.modulo}, implementada por ${id}`);
    else if (!m.manifesto.ofereceConsultas.includes(nome)) problemas.push(`consulta ${nome}: não está em "ofereceConsultas" do manifesto de ${id}`);
    if (implementadas.has(nome)) problemas.push(`consulta ${nome}: implementação repetida`);
    implementadas.add(nome);
  }
  const tarefas = new Set<string>();
  for (const t of m.tarefas ?? []) {
    problemas.push(...problemasTarefa(t));
    if (tarefas.has(t.nome)) problemas.push(`tarefa ${t.nome}: repetida`);
    tarefas.add(t.nome);
  }
  const trabalhos = new Set<string>();
  for (const t of m.trabalhos ?? []) {
    problemas.push(...problemasTrabalho(t));
    const ev = t.disparadoPor.nome;
    if (trabalhos.has(t.nome)) problemas.push(`trabalho ${t.nome}: repetido`);
    trabalhos.add(t.nome);
    if (t.disparadoPor.modulo !== id) problemas.push(`trabalho ${t.nome}: ${ev} é evento de outro módulo`);
    if (!m.manifesto.consome.includes(ev)) problemas.push(`trabalho ${t.nome}: ${ev} não está em "consome" do manifesto de ${id}`);
    if (!m.manifesto.publica.includes(ev)) problemas.push(`trabalho ${t.nome}: ${ev} não está em "publica" do manifesto de ${id}`);
    // o trabalho é o consumo do evento pelo módulo (evento_consumo por módulo): não pode haver os dois
    if (assinados.has(ev)) problemas.push(`trabalho ${t.nome}: ${ev} já tem consumidor no módulo`);
    assinados.add(ev);
  }
  if (id !== 'core' && m.servicos) problemas.push('só o core declara serviços de plataforma');
  if (id !== 'core' && m.contatoDoAparelho) problemas.push('só o core registra o contato do aparelho (ADR 0059)');
  const publicas = new Set<string>();
  for (const r of m.rotasPublicas ?? []) {
    const rotulo = `${r.metodo} ${caminhoDaRotaPublica(id, r.caminho)}`;
    if (!CAMINHO_RE.test(r.caminho)) problemas.push(`${rotulo}: caminho inválido`);
    // `plataforma/*` é da API (portal, ADR 0029); do Core, só a autenticação do super-admin em `plataforma/auth/*`
    if (id === 'core' && (/^(sync|saude|me|arquivos)(\/|$)/.test(r.caminho) || (/^plataforma(\/|$)/.test(r.caminho) && !r.caminho.startsWith('plataforma/auth/'))))
      problemas.push(`${rotulo}: prefixo reservado à plataforma`);
    if (!(r.limite?.max > 0) || !(r.limite?.janelaMs > 0))
      problemas.push(`${rotulo}: rota pública exige limite de tentativas`);
    problemas.push(...problemasRotaPublica(id, r));
    // fora do core a rota divide `/<modulo>/v1` com as rotas de Conector (ADR 0013): mesmo método e caminho = conflito
    if (id !== 'core' && m.conector?.rotas.some((c) => c.metodo === r.metodo && caminhoConectorParaRoteador(c.caminho) === `/${r.caminho}`))
      problemas.push(`${rotulo}: já é rota de Conector do módulo`);
    if (publicas.has(rotulo)) problemas.push(`${rotulo}: rota pública repetida`);
    publicas.add(rotulo);
  }
  problemas.push(...problemasApiConector(m.manifesto, m.conector));
  if (problemas.length > 0) throw new Error(`API do módulo ${id} inválida: ${problemas.join('; ')}`);
  return m;
}
