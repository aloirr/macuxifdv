/**
 * Gestão da Conexão com o Macuxi ERP no BKO (`/v1/integracao/conexao-erp*`, ADR 0089 §3.1, RN-INT-28, RN-INT-30, RN-INT-32):
 * - `GET /v1/integracao/conexao-erp` (`monitor.ver`): retorna `ConexaoErpRestResposta` com prefixos mascarados (8 chars)
 *   e URL canônica do webhook do tenant (`/integracao/v1/webhooks/macuxi-erp/:tenant_codigo`) — nunca segredo em claro;
 * - `PUT /v1/integracao/conexao-erp` (`conector.gerenciar`): valida HTTPS, `conector_id`, `cadencia_delta_min >= 15`,
 *   cifra `chave_api` (HKDF `erp_rest.chave_api@v1`) e `webhook_segredo` (HKDF `erp_rest.webhook_segredo@v1`) com AAD
 *   `montarAadConexaoErp`, grava em `integracao.conexao_erp_rest` e audita sem segredos;
 * - `POST /v1/integracao/conexao-erp/testar` (`conector.gerenciar`): testa autenticação e escopos no ERP via porta HTTP
 *   injetável (tratando `403 ESCOPO_INSUFICIENTE`), atualiza `ultimo_teste_em`/`ultimo_teste_ok` e devolve diagnóstico;
 * - `POST /v1/integracao/conexao-erp/rotacionar-webhook` (`conector.gerenciar`): move segredo atual para anterior com
 *   expiração de 24 h (`RN-INT-30`) e grava novo segredo cifrado;
 * - `DELETE /v1/integracao/conexao-erp` (`conector.gerenciar`): desativa logicamente (`ativo = false`), acionando o
 *   gatilho da migração `0123` que zera todas as colunas cifradas na mesma transação.
 */
import { randomUUID } from 'node:crypto';
import {
  ErroHttpModulo,
  ErroNaoEncontrado,
  ErroRegraNegocio,
  HKDF_ERP_REST_CHAVE_API,
  HKDF_ERP_REST_WEBHOOK_SEGREDO,
  TAMANHO_PREFIXO_SEGREDO,
  type ClienteBanco,
  type ContextoRota,
  type RotaModulo,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import {
  ConexaoErpRestEntrada,
  ConexaoErpRestRotacionarWebhookEntrada,
  montarCaminhoWebhookErp,
  montarResumoConexaoErpRest,
  type ConexaoErpRestDesativadaResposta,
  type ConexaoErpRestResposta,
  type ConexaoErpRestResumo,
  type ConexaoErpRestRotacaoWebhookResposta,
  type ConexaoErpRestSalvarResposta,
  type ConexaoErpRestTesteResultado,
} from '../contracts';
import { calcularExpiracaoRotacaoWebhook, classificarErroHttpErp, normalizarUrlBaseErp } from '../domain';
import { iso } from './bko-comum';
import {
  carregarChavesConexaoErp,
  cifrarSegredoConexaoErp,
  decifrarSegredoConexaoErp,
  gerarSegredoWebhookErp,
} from './cifra-conexao-erp';
import { chamarApiErp, criarPortaHttpErpPadrao, type PortaHttpErp } from './cliente-http-erp';

export interface OpcoesConexaoErp {
  /** Fonte de variáveis de ambiente para `MACUXI_CHAVE_SEGREDOS_V<n>` (padrão: `process.env`). */
  readonly envSegredos?: () => Readonly<Record<string, string | undefined>>;
  /** Chaves já carregadas (atalho opcional para testes). */
  readonly chaves?: ChavesSegredos;
  /** Porta HTTP injetável (padrão em produção: `criarPortaHttpErpPadrao()`, anti-SSRF). */
  readonly portaHttp?: PortaHttpErp;
  /** Porta da plataforma para ler o código do tenant sem cruzar fronteira de schema (`plataforma.tenant` fica em `apps/api`). */
  readonly lerCodigoTenant?: (db: ClienteBanco, tenantId: string) => Promise<string | null>;
}

interface LinhaConexaoErp {
  id: string;
  url_base: string;
  conector_id: string;
  chave_api_prefixo: string;
  chave_api_cifrada: Buffer | null;
  chave_api_iv: Buffer | null;
  chave_api_tag: Buffer | null;
  chave_versao: number | null;
  webhook_segredo_prefixo: string | null;
  webhook_segredo_cifrado: Buffer | null;
  webhook_segredo_iv: Buffer | null;
  webhook_segredo_tag: Buffer | null;
  webhook_segredo_anterior_cifrado: Buffer | null;
  webhook_segredo_anterior_iv: Buffer | null;
  webhook_segredo_anterior_tag: Buffer | null;
  webhook_segredo_anterior_expira_em: Date | string | null;
  webhook_chave_versao: number | null;
  cadencia_delta_min: number;
  webhook_ativo: boolean;
  ultimo_sincronismo_em: Date | string | null;
  ultimo_status: string | null;
  ultimo_teste_em: Date | string | null;
  ultimo_teste_ok: boolean | null;
  pausado_em: Date | string | null;
  motivo_pausa: string | null;
  ativo: boolean;
  updated_at: Date | string;
}

const COLUNAS_CONEXAO = `
  id, url_base, conector_id,
  chave_api_prefixo, chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao,
  webhook_segredo_prefixo, webhook_segredo_cifrado, webhook_segredo_iv, webhook_segredo_tag,
  webhook_segredo_anterior_cifrado, webhook_segredo_anterior_iv, webhook_segredo_anterior_tag,
  webhook_segredo_anterior_expira_em, webhook_chave_versao,
  cadencia_delta_min, webhook_ativo, ultimo_sincronismo_em, ultimo_status,
  ultimo_teste_em, ultimo_teste_ok, pausado_em, motivo_pausa, ativo, updated_at
`;

const travarConexaoEmpresa = (db: ClienteBanco, tenantId: string) =>
  db.query(`select pg_advisory_xact_lock(hashtextextended('integracao.conexao_erp:' || $1::text, 0))`, [tenantId]);

async function lerConexaoAtiva(db: ClienteBanco, tenantId: string): Promise<LinhaConexaoErp | null> {
  const { rows } = await db.query<LinhaConexaoErp>(
    `select ${COLUNAS_CONEXAO} from integracao.conexao_erp_rest where tenant_id = $1 and ativo and deleted_at is null limit 1`,
    [tenantId],
  );
  return rows[0] ?? null;
}

async function lerWebhookUrlDoTenant(
  opcoes: OpcoesConexaoErp,
  db: ClienteBanco,
  tenantId: string,
): Promise<string | null> {
  if (!opcoes.lerCodigoTenant) return null;
  const codigo = (await opcoes.lerCodigoTenant(db, tenantId))?.trim();
  return codigo ? montarCaminhoWebhookErp(codigo) : null;
}

function resumirConexao(linha: LinhaConexaoErp, webhookUrl: string | null, agoraIso: string): ConexaoErpRestResumo {
  return montarResumoConexaoErpRest({
    id: linha.id,
    url_base: linha.url_base,
    conector_id: linha.conector_id,
    chave_api_prefixo: linha.chave_api_prefixo,
    tem_chave_api: linha.chave_api_cifrada !== null,
    webhook_segredo_prefixo: linha.webhook_segredo_prefixo,
    tem_webhook_segredo: linha.webhook_segredo_cifrado !== null,
    webhook_rotacao_expira_em: iso(linha.webhook_segredo_anterior_expira_em),
    webhook_url: webhookUrl,
    cadencia_delta_min: Number(linha.cadencia_delta_min),
    webhook_ativo: linha.webhook_ativo === true,
    ultimo_sincronismo_em: iso(linha.ultimo_sincronismo_em),
    ultimo_status: linha.ultimo_status,
    ultimo_teste_em: iso(linha.ultimo_teste_em),
    ultimo_teste_ok: linha.ultimo_teste_ok,
    pausado_em: iso(linha.pausado_em),
    motivo_pausa: linha.motivo_pausa,
    ativo: linha.ativo === true,
    atualizado_em: iso(linha.updated_at)!,
    agora: agoraIso,
  });
}

function exigirChavesCofre(opcoes: OpcoesConexaoErp, ctx: Pick<ContextoRota<unknown>, 'log'>): ChavesSegredos {
  const chaves = opcoes.chaves ?? carregarChavesConexaoErp(opcoes.envSegredos ? opcoes.envSegredos() : process.env);
  if (!chaves) {
    ctx.log.error({ motivo: 'cofre_sem_chave' }, 'MACUXI_CHAVE_SEGREDOS_V<n> ausente ou inválida para conexão Macuxi ERP');
    throw new ErroHttpModulo(
      503,
      'COFRE_INDISPONIVEL',
      'O cofre de credenciais do servidor não está configurado. Avise o suporte do Macuxi.',
    );
  }
  return chaves;
}

function prefixoDe(segredo: string): string {
  return segredo.trim().slice(0, TAMANHO_PREFIXO_SEGREDO);
}

/** Cria as 5 rotas BKO de gestão da conexão com o Macuxi ERP (`/v1/integracao/conexao-erp*`). */
export function criarRotasConexaoErp(opcoes: OpcoesConexaoErp = {}): RotaModulo[] {
  let portaPadrao: PortaHttpErp | null = null;
  const obterPorta = (): PortaHttpErp => opcoes.portaHttp ?? (portaPadrao ??= criarPortaHttpErpPadrao());

  // 1) GET /v1/integracao/conexao-erp
  const rotaLer: RotaModulo = {
    metodo: 'GET',
    caminho: 'conexao-erp',
    acao: 'monitor.ver',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: async (ctx: ContextoRota): Promise<ConexaoErpRestResposta> => {
      const tenantId = ctx.usuario.tenant_id;
      const agoraIso = ctx.agora().toISOString();
      return ctx.comTenant(async (db) => {
        const [linha, webhookUrl] = await Promise.all([lerConexaoAtiva(db, tenantId), lerWebhookUrlDoTenant(opcoes, db, tenantId)]);
        return {
          conexao: linha ? resumirConexao(linha, webhookUrl, agoraIso) : null,
          webhook_url: webhookUrl,
        };
      });
    },
  };

  // 2) PUT /v1/integracao/conexao-erp
  const rotaSalvar: RotaModulo = {
    metodo: 'PUT',
    caminho: 'conexao-erp',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    corpo: ConexaoErpRestEntrada,
    executar: async (ctx: ContextoRota<ConexaoErpRestEntrada>): Promise<ConexaoErpRestSalvarResposta> => {
      const tenantId = ctx.usuario.tenant_id;
      const agoraIso = ctx.agora().toISOString();
      const entrada = ctx.corpo;
      const urlBase = normalizarUrlBaseErp(entrada.url_base);

      if (entrada.webhook_segredo === null && entrada.webhook_ativo) {
        throw new ErroRegraNegocio(
          'RN-INT-30',
          'Não é possível remover o segredo do webhook mantendo webhook_ativo = true. Desative o webhook ou informe um novo segredo.',
        );
      }

      return ctx.comTenant(async (db, tx) => {
        await travarConexaoEmpresa(db, tenantId);
        const atual = await lerConexaoAtiva(db, tenantId);
        const webhookUrl = await lerWebhookUrlDoTenant(opcoes, db, tenantId);

        if (!atual && !entrada.chave_api) {
          throw new ErroRegraNegocio(
            'RN-INT-28',
            'Informe a Chave de API gerada no Macuxi ERP para criar a conexão.',
          );
        }

        const precisaCifrarChave = Boolean(entrada.chave_api);
        let segredoWebhookInformado = entrada.webhook_segredo ?? null;
        let webhookSegredoGerado: string | undefined;
        if (!segredoWebhookInformado && entrada.webhook_ativo && !atual?.webhook_segredo_cifrado) {
          webhookSegredoGerado = gerarSegredoWebhookErp();
          segredoWebhookInformado = webhookSegredoGerado;
        }
        const precisaCifrarWebhook = Boolean(segredoWebhookInformado);

        const chaves = precisaCifrarChave || precisaCifrarWebhook ? exigirChavesCofre(opcoes, ctx) : null;
        const conexaoId = atual?.id ?? randomUUID();

        const chaveCifrada =
          precisaCifrarChave && chaves && entrada.chave_api
            ? cifrarSegredoConexaoErp(chaves, {
                tenantId,
                conexaoId,
                finalidade: HKDF_ERP_REST_CHAVE_API,
                segredo: entrada.chave_api,
              })
            : null;

        const webhookCifrado =
          precisaCifrarWebhook && chaves && segredoWebhookInformado
            ? cifrarSegredoConexaoErp(chaves, {
                tenantId,
                conexaoId,
                finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
                segredo: segredoWebhookInformado,
              })
            : null;

        let gravada: LinhaConexaoErp;
        if (!atual) {
          const { rows } = await db.query<LinhaConexaoErp>(
            `insert into integracao.conexao_erp_rest
               (id, tenant_id, url_base, conector_id,
                chave_api_prefixo, chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao,
                webhook_segredo_prefixo, webhook_segredo_cifrado, webhook_segredo_iv, webhook_segredo_tag, webhook_chave_versao,
                cadencia_delta_min, webhook_ativo, ativo)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
             returning ${COLUNAS_CONEXAO}`,
            [
              conexaoId,
              tenantId,
              urlBase,
              entrada.conector_id,
              prefixoDe(entrada.chave_api!),
              chaveCifrada!.cifrado,
              chaveCifrada!.iv,
              chaveCifrada!.tag,
              chaveCifrada!.versao,
              segredoWebhookInformado ? prefixoDe(segredoWebhookInformado) : null,
              webhookCifrado?.cifrado ?? null,
              webhookCifrado?.iv ?? null,
              webhookCifrado?.tag ?? null,
              webhookCifrado?.versao ?? null,
              entrada.cadencia_delta_min,
              entrada.webhook_ativo,
              entrada.ativo,
            ],
          );
          gravada = rows[0]!;
        } else {
          const chavePrefixo = entrada.chave_api ? prefixoDe(entrada.chave_api) : atual.chave_api_prefixo;
          const limparWebhook = entrada.webhook_segredo === null;
          const webhookPrefixo = segredoWebhookInformado
            ? prefixoDe(segredoWebhookInformado)
            : limparWebhook
              ? null
              : atual.webhook_segredo_prefixo;

          const { rows } = await db.query<LinhaConexaoErp>(
            `update integracao.conexao_erp_rest
                set url_base = $3,
                    conector_id = $4,
                    chave_api_prefixo = $5,
                    chave_api_cifrada = $6,
                    chave_api_iv = $7,
                    chave_api_tag = $8,
                    chave_versao = $9,
                    webhook_segredo_prefixo = $10,
                    webhook_segredo_cifrado = $11,
                    webhook_segredo_iv = $12,
                    webhook_segredo_tag = $13,
                    webhook_segredo_anterior_cifrado = case when $14::boolean then null else webhook_segredo_anterior_cifrado end,
                    webhook_segredo_anterior_iv = case when $14::boolean then null else webhook_segredo_anterior_iv end,
                    webhook_segredo_anterior_tag = case when $14::boolean then null else webhook_segredo_anterior_tag end,
                    webhook_segredo_anterior_expira_em = case when $14::boolean then null else webhook_segredo_anterior_expira_em end,
                    webhook_chave_versao = $15,
                    cadencia_delta_min = $16,
                    webhook_ativo = $17,
                    ativo = $18,
                    pausado_em = case when $19::boolean then null else pausado_em end,
                    motivo_pausa = case when $19::boolean then null else motivo_pausa end
              where tenant_id = $1 and id = $2
              returning ${COLUNAS_CONEXAO}`,
            [
              tenantId,
              atual.id,
              urlBase,
              entrada.conector_id,
              chavePrefixo,
              chaveCifrada ? chaveCifrada.cifrado : atual.chave_api_cifrada,
              chaveCifrada ? chaveCifrada.iv : atual.chave_api_iv,
              chaveCifrada ? chaveCifrada.tag : atual.chave_api_tag,
              chaveCifrada ? chaveCifrada.versao : atual.chave_versao,
              webhookPrefixo,
              webhookCifrado ? webhookCifrado.cifrado : limparWebhook ? null : atual.webhook_segredo_cifrado,
              webhookCifrado ? webhookCifrado.iv : limparWebhook ? null : atual.webhook_segredo_iv,
              webhookCifrado ? webhookCifrado.tag : limparWebhook ? null : atual.webhook_segredo_tag,
              limparWebhook || Boolean(webhookCifrado),
              webhookCifrado ? webhookCifrado.versao : limparWebhook ? null : atual.webhook_chave_versao,
              entrada.cadencia_delta_min,
              entrada.webhook_ativo,
              entrada.ativo,
              Boolean(chaveCifrada),
            ],
          );
          gravada = rows[0]!;
        }

        // Auditoria estritamente sem segredos em claro nem bytes cifrados (RN-INT-28)
        await tx.auditar({
          acao: atual ? 'integracao.conexao_erp.atualizar' : 'integracao.conexao_erp.criar',
          entidade: 'conexao_erp_rest',
          entidade_id: gravada.id,
          antes: atual
            ? {
                url_base: atual.url_base,
                conector_id: atual.conector_id,
                chave_api_prefixo: atual.chave_api_prefixo,
                webhook_segredo_prefixo: atual.webhook_segredo_prefixo,
                cadencia_delta_min: Number(atual.cadencia_delta_min),
                webhook_ativo: atual.webhook_ativo,
                ativo: atual.ativo,
              }
            : undefined,
          depois: {
            url_base: gravada.url_base,
            conector_id: gravada.conector_id,
            chave_api_prefixo: gravada.chave_api_prefixo,
            webhook_segredo_prefixo: gravada.webhook_segredo_prefixo,
            cadencia_delta_min: Number(gravada.cadencia_delta_min),
            webhook_ativo: gravada.webhook_ativo,
            ativo: gravada.ativo,
          },
        });

        return {
          conexao: resumirConexao(gravada, webhookUrl, agoraIso),
          ...(webhookSegredoGerado ? { webhook_segredo_gerado: webhookSegredoGerado } : {}),
        };
      });
    },
  };

  // 3) POST /v1/integracao/conexao-erp/testar
  const rotaTestar: RotaModulo = {
    metodo: 'POST',
    caminho: 'conexao-erp/testar',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: async (ctx: ContextoRota): Promise<ConexaoErpRestTesteResultado> => {
      const tenantId = ctx.usuario.tenant_id;
      const chaves = exigirChavesCofre(opcoes, ctx);

      // Passo 1: lê a conexão e decifra a chave em memória fora da chamada externa
      const conexao = await ctx.comTenant(async (db) => lerConexaoAtiva(db, tenantId));
      if (!conexao || !conexao.chave_api_cifrada || !conexao.chave_api_iv || !conexao.chave_api_tag || !conexao.chave_versao) {
        throw new ErroNaoEncontrado(
          'CONEXAO_ERP_NAO_CONFIGURADA',
          'Nenhuma conexão ativa com o Macuxi ERP está configurada para esta empresa.',
        );
      }

      const chaveApi = decifrarSegredoConexaoErp(chaves, {
        tenantId,
        conexaoId: conexao.id,
        finalidade: HKDF_ERP_REST_CHAVE_API,
        cifrado: conexao.chave_api_cifrada,
        iv: conexao.chave_api_iv,
        tag: conexao.chave_api_tag,
        versao: Number(conexao.chave_versao),
      });
      if (!chaveApi) {
        throw new ErroHttpModulo(
          503,
          'COFRE_NAO_DECIFRA',
          'Não foi possível decifrar a Chave de API configurada. Reinforme a chave e salve novamente.',
        );
      }

      // Passo 2: executa a chamada HTTP de teste ao ERP (sem vazar chave nem corpo bruto)
      const inicioMs = Date.now();
      const resposta = await chamarApiErp(obterPorta(), {
        urlBase: conexao.url_base,
        caminho: '/v1/filiais',
        query: { limite: 1 },
        metodo: 'GET',
        chaveApi,
        conectorId: conexao.conector_id,
        chaveLimite: `${tenantId}:${conexao.conector_id}`,
      });
      const latenciaMs = Math.max(0, Date.now() - inicioMs);
      const testadoEm = ctx.agora().toISOString();

      let resultado: ConexaoErpRestTesteResultado;
      if (resposta.ok) {
        resultado = {
          ok: true,
          status_http: resposta.status,
          codigo_erro: null,
          mensagem: 'Conexão com o Macuxi ERP validada com sucesso.',
          latencia_ms: latenciaMs,
          testado_em: testadoEm,
          escopo_insuficiente: false,
        };
      } else {
        const falha = classificarErroHttpErp({
          status: resposta.status,
          codigoErp: resposta.codigoErroErp,
          codigoRede: resposta.codigoErroRede,
        });
        resultado = {
          ok: false,
          status_http: resposta.status,
          codigo_erro: falha.codigo.slice(0, 80),
          mensagem: falha.mensagem,
          latencia_ms: latenciaMs,
          testado_em: testadoEm,
          escopo_insuficiente: falha.acao === 'pausar_conexao' && falha.escopoInsuficiente,
        };
      }

      const statusGravado = resultado.ok ? 'teste_ok' : (resultado.codigo_erro ?? 'teste_falhou').slice(0, 80);

      // Passo 3: persiste o diagnóstico e audita sem dados sensíveis
      await ctx.comTenant(async (db, tx) => {
        await db.query(
          `update integracao.conexao_erp_rest
              set ultimo_teste_em = $3::timestamptz,
                  ultimo_teste_ok = $4,
                  ultimo_status = $5
            where tenant_id = $1 and id = $2`,
          [tenantId, conexao.id, testadoEm, resultado.ok, statusGravado],
        );
        await tx.auditar({
          acao: 'integracao.conexao_erp.testar',
          entidade: 'conexao_erp_rest',
          entidade_id: conexao.id,
          depois: {
            ok: resultado.ok,
            status_http: resultado.status_http,
            codigo_erro: resultado.codigo_erro,
            escopo_insuficiente: resultado.escopo_insuficiente,
          },
        });
      });

      return resultado;
    },
  };

  // 4) POST /v1/integracao/conexao-erp/rotacionar-webhook
  const rotaRotacionarWebhook: RotaModulo = {
    metodo: 'POST',
    caminho: 'conexao-erp/rotacionar-webhook',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    corpo: ConexaoErpRestRotacionarWebhookEntrada,
    executar: async (ctx: ContextoRota<ConexaoErpRestRotacionarWebhookEntrada>): Promise<ConexaoErpRestRotacaoWebhookResposta> => {
      const tenantId = ctx.usuario.tenant_id;
      const agoraIso = ctx.agora().toISOString();
      const chaves = exigirChavesCofre(opcoes, ctx);

      return ctx.comTenant(async (db, tx) => {
        await travarConexaoEmpresa(db, tenantId);
        const atual = await lerConexaoAtiva(db, tenantId);
        if (!atual) {
          throw new ErroNaoEncontrado(
            'CONEXAO_ERP_NAO_CONFIGURADA',
            'Configure a conexão com o Macuxi ERP antes de rotacionar o segredo de webhook.',
          );
        }
        const webhookUrl = await lerWebhookUrlDoTenant(opcoes, db, tenantId);

        const informado = ctx.corpo?.webhook_segredo;
        const novoSegredo = informado ?? gerarSegredoWebhookErp();
        const novoCifrado = cifrarSegredoConexaoErp(chaves, {
          tenantId,
          conexaoId: atual.id,
          finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
          segredo: novoSegredo,
        });

        // Se já havia segredo atual, move para anterior com expiração de 24 h (RN-INT-30).
        // Se a versão da chave mestra mudou, recifra o anterior na versão atual para manter coerência com `webhook_chave_versao`.
        let antCifrado: Buffer | null = null;
        let antIv: Buffer | null = null;
        let antTag: Buffer | null = null;
        let rotacaoExpiraEm: string | null = null;

        if (
          atual.webhook_segredo_cifrado
          && atual.webhook_segredo_iv
          && atual.webhook_segredo_tag
          && atual.webhook_chave_versao !== null
        ) {
          rotacaoExpiraEm = calcularExpiracaoRotacaoWebhook(agoraIso);
          if (Number(atual.webhook_chave_versao) === novoCifrado.versao) {
            antCifrado = atual.webhook_segredo_cifrado;
            antIv = atual.webhook_segredo_iv;
            antTag = atual.webhook_segredo_tag;
          } else {
            const anteriorClaro = decifrarSegredoConexaoErp(chaves, {
              tenantId,
              conexaoId: atual.id,
              finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
              cifrado: atual.webhook_segredo_cifrado,
              iv: atual.webhook_segredo_iv,
              tag: atual.webhook_segredo_tag,
              versao: Number(atual.webhook_chave_versao),
            });
            if (anteriorClaro) {
              const recifrado = cifrarSegredoConexaoErp(chaves, {
                tenantId,
                conexaoId: atual.id,
                finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
                segredo: anteriorClaro,
              });
              antCifrado = recifrado.cifrado;
              antIv = recifrado.iv;
              antTag = recifrado.tag;
            } else {
              rotacaoExpiraEm = null;
            }
          }
        }

        const { rows } = await db.query<LinhaConexaoErp>(
          `update integracao.conexao_erp_rest
              set webhook_segredo_prefixo = $3,
                  webhook_segredo_cifrado = $4,
                  webhook_segredo_iv = $5,
                  webhook_segredo_tag = $6,
                  webhook_segredo_anterior_cifrado = $7,
                  webhook_segredo_anterior_iv = $8,
                  webhook_segredo_anterior_tag = $9,
                  webhook_segredo_anterior_expira_em = $10::timestamptz,
                  webhook_chave_versao = $11,
                  webhook_ativo = true
            where tenant_id = $1 and id = $2
            returning ${COLUNAS_CONEXAO}`,
          [
            tenantId,
            atual.id,
            prefixoDe(novoSegredo),
            novoCifrado.cifrado,
            novoCifrado.iv,
            novoCifrado.tag,
            antCifrado,
            antIv,
            antTag,
            rotacaoExpiraEm,
            novoCifrado.versao,
          ],
        );

        const gravada = rows[0]!;
        await tx.auditar({
          acao: 'integracao.conexao_erp.rotacionar_webhook',
          entidade: 'conexao_erp_rest',
          entidade_id: gravada.id,
          antes: { webhook_segredo_prefixo: atual.webhook_segredo_prefixo },
          depois: {
            webhook_segredo_prefixo: gravada.webhook_segredo_prefixo,
            rotacao_expira_em: rotacaoExpiraEm,
          },
        });

        return {
          conexao: resumirConexao(gravada, webhookUrl, agoraIso),
          ...(informado ? {} : { webhook_segredo_gerado: novoSegredo }),
          rotacao_expira_em: rotacaoExpiraEm,
        };
      });
    },
  };

  // 5) DELETE /v1/integracao/conexao-erp
  const rotaDesativar: RotaModulo = {
    metodo: 'DELETE',
    caminho: 'conexao-erp',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: async (ctx: ContextoRota): Promise<ConexaoErpRestDesativadaResposta> => {
      const tenantId = ctx.usuario.tenant_id;
      const agoraIso = ctx.agora().toISOString();

      return ctx.comTenant(async (db, tx) => {
        await travarConexaoEmpresa(db, tenantId);
        // O gatilho `conexao_erp_rest_apagar_cifra` (migração 0123) zera automaticamente todas as cifras ao gravar `ativo = false`
        const { rows } = await db.query<{ id: string; conector_id: string }>(
          `update integracao.conexao_erp_rest
              set ativo = false,
                  webhook_ativo = false,
                  pausado_em = coalesce(pausado_em, $2::timestamptz),
                  motivo_pausa = coalesce(motivo_pausa, 'Conexão desativada pelo administrador')
            where tenant_id = $1 and ativo and deleted_at is null
            returning id, conector_id`,
          [tenantId, agoraIso],
        );
        const desativada = rows[0];
        if (!desativada) {
          throw new ErroNaoEncontrado(
            'CONEXAO_ERP_NAO_CONFIGURADA',
            'Nenhuma conexão ativa com o Macuxi ERP para desativar.',
          );
        }

        await tx.auditar({
          acao: 'integracao.conexao_erp.desativar',
          entidade: 'conexao_erp_rest',
          entidade_id: desativada.id,
          depois: { ativo: false, conector_id: desativada.conector_id },
        });

        return { desativada: true, id: desativada.id };
      });
    },
  };

  return [rotaLer, rotaSalvar, rotaTestar, rotaRotacionarWebhook, rotaDesativar];
}
