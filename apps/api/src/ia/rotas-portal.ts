/**
 * Rotas Superadmin do Assistente IA (`/v1/plataforma/ia/*`, ADR 0090, RF-IA-01..05, RN-IA-01..05, RN-IA-07).
 *
 * - Exclusivo do time Macuxi (`exigirSuperAdmin`);
 * - Chave de API cifrada antes de gravar (`cifrarChaveProvedorIa`, AES-256-GCM + HKDF-SHA256); nunca retorna em claro;
 * - Revogação exige senha do super-admin (`sa_reautenticar` + argon2id) e zera a cifra atomicamente no banco;
 * - Resumo executivo envia exclusivamente contadores agregados anônimos (100% LGPD).
 */
import {
  AtualizarEmpresaIaEntradaSchema,
  AtualizarUsuarioCotaIaEntradaSchema,
  calcularCustoEstimadoMicroUsd,
  GerarResumoExecutivoIaEntradaSchema,
  mascararPrefixoChaveIa,
  MonitoramentoIaQuerySchema,
  MonitoramentoIaRespostaSchema,
  PainelConfigIaRespostaSchema,
  ProvedorIaResumoSchema,
  RevogarChaveIaEntradaSchema,
  ROTA_PORTAL_IA,
  SalvarProvedorIaEntradaSchema,
  TestarProvedorIaEntradaSchema,
  TestarProvedorIaRespostaSchema,
  TravasFinanceirasIaSchema,
  type AcessoBanco,
  type AtualizarEmpresaIaEntrada,
  type AtualizarUsuarioCotaIaEntrada,
  type GerarResumoExecutivoIaEntrada,
  type MonitoramentoIaQuery,
  type ProvedorIa,
  type RevogarChaveIaEntrada,
  type SalvarProvedorIaEntrada,
  type TestarProvedorIaEntrada,
  type TravasFinanceirasIa,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import { verificarSenha } from '@macuxi/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ErroHttp } from '../erros';
import { conferirRetorno, exigirSuperAdmin as exigirSuperAdminDoPortal, traduzirErroSa, type AutenticarPortal } from '../portal-comum';
import { cifrarChaveProvedorIa, decifrarChaveProvedorIa } from './cofre';
import { criarAdaptadoresIaPadrao, type MapaAdaptadoresIa } from './provedores';

export interface ProvedorCifraBanco {
  readonly id: string;
  readonly provedor: ProvedorIa;
  readonly ativo: boolean;
  readonly modelo_padrao: string;
  readonly modelo_complexo: string;
  readonly modelo_customizado_id: string | null;
  readonly chave_api_cifrada_b64: string | null;
  readonly chave_api_iv_b64: string | null;
  readonly chave_api_tag_b64: string | null;
  readonly chave_versao: number | null;
}

export interface FontePortalIa {
  painelConfig(sid: string, banco: AcessoBanco): Promise<unknown>;
  salvarProvedor(sid: string, dados: Record<string, unknown>, banco: AcessoBanco): Promise<unknown>;
  obterProvedorCifra(sid: string, provedor: ProvedorIa | null, banco: AcessoBanco): Promise<ProvedorCifraBanco | null>;
  registrarTeste(
    sid: string,
    provedor: ProvedorIa,
    ok: boolean,
    latenciaMs: number,
    erroCodigo: string | null,
    banco: AcessoBanco,
  ): Promise<unknown>;
  revogarChave(sid: string, provedor: ProvedorIa, banco: AcessoBanco): Promise<unknown>;
  salvarTravas(sid: string, dados: TravasFinanceirasIa, banco: AcessoBanco): Promise<unknown>;
  atualizarEmpresa(sid: string, tenantId: string, dados: AtualizarEmpresaIaEntrada, banco: AcessoBanco): Promise<unknown>;
  atualizarUsuarioCota(
    sid: string,
    tenantId: string,
    usuarioId: string,
    cotaMensal: number,
    bloqueado: boolean,
    banco: AcessoBanco,
  ): Promise<unknown>;
  monitoramento(sid: string, periodo: string, tenantId: string | null, banco: AcessoBanco): Promise<unknown>;
  salvarResumoExecutivo(sid: string, dados: Record<string, unknown>, banco: AcessoBanco): Promise<unknown>;
  obterHashSuperAdmin(sid: string, banco: AcessoBanco): Promise<string | null>;
}

const primeira = async (banco: AcessoBanco, sql: string, params: unknown[]): Promise<unknown> =>
  banco.semTenant(async (db) => (await db.query<{ r: unknown }>(sql, params)).rows[0]?.r);

export const fontePortalIaNoBanco: FontePortalIa = {
  painelConfig: (sid, banco) => primeira(banco, 'select plataforma.sa_ia_painel_config($1) as r', [sid]),
  salvarProvedor: (sid, dados, banco) =>
    primeira(banco, 'select plataforma.sa_ia_salvar_provedor($1, $2::jsonb) as r', [sid, JSON.stringify(dados)]),
  obterProvedorCifra: async (sid, provedor, banco) =>
    (await primeira(banco, 'select plataforma.sa_ia_obter_provedor_cifra($1, $2) as r', [sid, provedor])) as ProvedorCifraBanco | null,
  registrarTeste: (sid, provedor, ok, latenciaMs, erroCodigo, banco) =>
    primeira(banco, 'select plataforma.sa_ia_registrar_teste($1, $2, $3, $4, $5) as r', [sid, provedor, ok, latenciaMs, erroCodigo]),
  revogarChave: (sid, provedor, banco) =>
    primeira(banco, 'select plataforma.sa_ia_revogar_chave($1, $2) as r', [sid, provedor]),
  salvarTravas: (sid, dados, banco) =>
    primeira(banco, 'select plataforma.sa_ia_salvar_travas($1, $2::jsonb) as r', [sid, JSON.stringify(dados)]),
  atualizarEmpresa: (sid, tenantId, dados, banco) =>
    primeira(banco, 'select plataforma.sa_ia_atualizar_empresa($1, $2, $3::jsonb) as r', [sid, tenantId, JSON.stringify(dados)]),
  atualizarUsuarioCota: (sid, tenantId, usuarioId, cotaMensal, bloqueado, banco) =>
    primeira(banco, 'select plataforma.sa_ia_atualizar_usuario_cota($1, $2, $3, $4, $5) as r', [
      sid,
      tenantId,
      usuarioId,
      cotaMensal,
      bloqueado,
    ]),
  monitoramento: (sid, periodo, tenantId, banco) =>
    primeira(banco, 'select plataforma.sa_ia_monitoramento($1, $2, $3) as r', [sid, periodo, tenantId]),
  salvarResumoExecutivo: (sid, dados, banco) =>
    primeira(banco, 'select plataforma.sa_ia_salvar_resumo_executivo($1, $2::jsonb) as r', [sid, JSON.stringify(dados)]),
  obterHashSuperAdmin: (sid, banco) =>
    banco.semTenant(async (db) => {
      const r = await db.query<{ senha_hash: string }>('select senha_hash from plataforma.sa_reautenticar($1)', [sid]);
      return r.rows[0]?.senha_hash ?? null;
    }),
};

export interface DepsPortalIa {
  acessoPortal: AcessoBanco;
  autenticar: AutenticarPortal;
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  chavesSegredos?: ChavesSegredos | null;
  fonte?: FontePortalIa;
  adaptadores?: MapaAdaptadoresIa;
  verificarSenhaFn?: (hash: string, senha: string) => Promise<boolean>;
}

const SO_TIME_MACUXI = 'Só o time da Macuxi acessa o Assistente IA.';
const ParamsEmpresa = z.object({ tenant_id: z.string().uuid() }).strict();
const ParamsUsuario = z.object({ tenant_id: z.string().uuid(), usuario_id: z.string().uuid() }).strict();

const semCache = (reply: FastifyReply): FastifyReply => reply.header('cache-control', 'private, no-store');

const traduzir = (e: unknown): never =>
  traduzirErroSa(e, (c) => {
    if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', SO_TIME_MACUXI);
    if (c === 'P0002') throw new ErroHttp(404, 'NAO_ENCONTRADO', 'Registro não encontrado.');
    if (c === '22023' || c === '23514') throw new ErroHttp(422, 'VALIDACAO', 'Dados inválidos para o Assistente IA.');
    if (c === '42883' || c === '42P01') throw new ErroHttp(503, 'IA_INDISPONIVEL', 'Assistente IA ainda não migrado no banco.');
  });

export function registrarRotasPortalIa(app: FastifyInstance, dep: DepsPortalIa): void {
  const fonte = dep.fonte ?? fontePortalIaNoBanco;
  const adaptadores = dep.adaptadores ?? criarAdaptadoresIaPadrao();
  const conferirSenha = dep.verificarSenhaFn ?? verificarSenha;
  const exigirSa = (req: FastifyRequest) => exigirSuperAdminDoPortal(dep.autenticar, req, null, SO_TIME_MACUXI);

  const chamar = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      return traduzir(e);
    }
  };

  const exigirChaves = (): ChavesSegredos => {
    if (!dep.chavesSegredos) {
      throw new ErroHttp(503, 'COFRE_IA_INDISPONIVEL', 'Cofre de chaves do servidor (MACUXI_CHAVE_SEGREDOS_V1) não configurado.');
    }
    return dep.chavesSegredos;
  };

  // GET /v1/plataforma/ia/config
  app.get(`${ROTA_PORTAL_IA}/config`, async (req, reply) => {
    const quem = await exigirSa(req);
    const bruto = await chamar(() => fonte.painelConfig(quem.sessao_id, dep.acessoPortal));
    const painel = conferirRetorno(PainelConfigIaRespostaSchema, bruto, 'sa_ia_painel_config');
    return semCache(reply).send(painel);
  });

  // PUT /v1/plataforma/ia/provedores
  app.put(`${ROTA_PORTAL_IA}/provedores`, async (req, reply) => {
    const quem = await exigirSa(req);
    const corpo = dep.validar(SalvarProvedorIaEntradaSchema, req.body, 'corpo') as SalvarProvedorIaEntrada;
    const payload: Record<string, unknown> = {
      provedor: corpo.provedor,
      modelo_padrao: corpo.modelo_padrao,
      modelo_complexo: corpo.modelo_complexo,
      ...(corpo.definir_como_ativo !== undefined ? { definir_como_ativo: corpo.definir_como_ativo } : {}),
      ...(corpo.modelo_customizado_id !== undefined ? { modelo_customizado_id: corpo.modelo_customizado_id || null } : {}),
    };

    if (corpo.chave_api) {
      const chaves = exigirChaves();
      const atual = await chamar(() => fonte.obterProvedorCifra(quem.sessao_id, corpo.provedor, dep.acessoPortal));
      if (!atual) throw new ErroHttp(404, 'PROVEDOR_NAO_ENCONTRADO', 'Provedor não encontrado.');
      const cifrada = cifrarChaveProvedorIa(chaves, {
        provedor: corpo.provedor,
        configId: atual.id,
        chaveApi: corpo.chave_api,
      });
      payload.chave_api_prefixo = mascararPrefixoChaveIa(corpo.chave_api);
      payload.chave_api_cifrada_b64 = cifrada.cifrado.toString('base64');
      payload.chave_api_iv_b64 = cifrada.iv.toString('base64');
      payload.chave_api_tag_b64 = cifrada.tag.toString('base64');
      payload.chave_versao = cifrada.versao;
    }

    const bruto = await chamar(() => fonte.salvarProvedor(quem.sessao_id, payload, dep.acessoPortal));
    const resumo = conferirRetorno(ProvedorIaResumoSchema, bruto, 'sa_ia_salvar_provedor');
    return semCache(reply).send(resumo);
  });

  // POST /v1/plataforma/ia/provedores/testar
  app.post(`${ROTA_PORTAL_IA}/provedores/testar`, async (req, reply) => {
    const quem = await exigirSa(req);
    const corpo = dep.validar(TestarProvedorIaEntradaSchema, req.body, 'corpo') as TestarProvedorIaEntrada;
    const chaves = exigirChaves();
    const prov = await chamar(() => fonte.obterProvedorCifra(quem.sessao_id, corpo.provedor, dep.acessoPortal));
    if (!prov || !prov.chave_api_cifrada_b64 || !prov.chave_api_iv_b64 || !prov.chave_api_tag_b64 || !prov.chave_versao) {
      throw new ErroHttp(422, 'CHAVE_NAO_CONFIGURADA', 'Salve a chave de API antes de testar a conexão.');
    }
    const chaveDecifrada = decifrarChaveProvedorIa(chaves, {
      provedor: prov.provedor,
      configId: prov.id,
      cifrado: Buffer.from(prov.chave_api_cifrada_b64, 'base64'),
      iv: Buffer.from(prov.chave_api_iv_b64, 'base64'),
      tag: Buffer.from(prov.chave_api_tag_b64, 'base64'),
      versao: prov.chave_versao,
    });
    if (!chaveDecifrada) {
      throw new ErroHttp(500, 'COFRE_NAO_DECIFRA', 'Não foi possível decifrar a chave no cofre.');
    }
    const modelo = corpo.modelo_teste || prov.modelo_customizado_id || prov.modelo_padrao;
    const resultado = await adaptadores[prov.provedor].testarConexao({ modelo, chaveApi: chaveDecifrada });
    await chamar(() =>
      fonte.registrarTeste(
        quem.sessao_id,
        prov.provedor,
        resultado.ok,
        resultado.latencia_ms,
        resultado.erro_codigo ?? null,
        dep.acessoPortal,
      ),
    );
    const resposta = TestarProvedorIaRespostaSchema.parse({
      ok: resultado.ok,
      provedor: prov.provedor,
      modelo_testado: resultado.modelo_testado,
      latencia_ms: resultado.latencia_ms,
      mensagem: resultado.mensagem,
    });
    return semCache(reply).send(resposta);
  });

  // POST /v1/plataforma/ia/provedores/revogar (exige senha do super-admin)
  app.post(`${ROTA_PORTAL_IA}/provedores/revogar`, async (req, reply) => {
    const quem = await exigirSa(req);
    const corpo = dep.validar(RevogarChaveIaEntradaSchema, req.body, 'corpo') as RevogarChaveIaEntrada;
    const hash = await chamar(() => fonte.obterHashSuperAdmin(quem.sessao_id, dep.acessoPortal));
    if (!hash || !(await conferirSenha(hash, corpo.senha))) {
      throw new ErroHttp(403, 'SENHA_INVALIDA', 'Senha incorreta.');
    }
    const bruto = await chamar(() => fonte.revogarChave(quem.sessao_id, corpo.provedor, dep.acessoPortal));
    return semCache(reply).send(bruto);
  });

  // PUT /v1/plataforma/ia/travas
  app.put(`${ROTA_PORTAL_IA}/travas`, async (req, reply) => {
    const quem = await exigirSa(req);
    const corpo = dep.validar(TravasFinanceirasIaSchema, req.body, 'corpo') as TravasFinanceirasIa;
    const bruto = await chamar(() => fonte.salvarTravas(quem.sessao_id, corpo, dep.acessoPortal));
    return semCache(reply).send(conferirRetorno(TravasFinanceirasIaSchema, bruto, 'sa_ia_salvar_travas'));
  });

  // PUT /v1/plataforma/ia/empresas/:tenant_id
  app.put(`${ROTA_PORTAL_IA}/empresas/:tenant_id`, async (req, reply) => {
    const quem = await exigirSa(req);
    const { tenant_id } = dep.validar(ParamsEmpresa, req.params, 'params') as z.output<typeof ParamsEmpresa>;
    const corpo = dep.validar(AtualizarEmpresaIaEntradaSchema, req.body, 'corpo') as AtualizarEmpresaIaEntrada;
    const bruto = await chamar(() => fonte.atualizarEmpresa(quem.sessao_id, tenant_id, corpo, dep.acessoPortal));
    return semCache(reply).send(bruto);
  });

  // PUT /v1/plataforma/ia/empresas/:tenant_id/usuarios/:usuario_id
  app.put(`${ROTA_PORTAL_IA}/empresas/:tenant_id/usuarios/:usuario_id`, async (req, reply) => {
    const quem = await exigirSa(req);
    const { tenant_id, usuario_id } = dep.validar(ParamsUsuario, req.params, 'params') as z.output<typeof ParamsUsuario>;
    const corpo = dep.validar(AtualizarUsuarioCotaIaEntradaSchema, req.body, 'corpo') as AtualizarUsuarioCotaIaEntrada;
    const bruto = await chamar(() =>
      fonte.atualizarUsuarioCota(quem.sessao_id, tenant_id, usuario_id, corpo.cota_mensal, corpo.bloqueado, dep.acessoPortal),
    );
    return semCache(reply).send(bruto);
  });

  // GET /v1/plataforma/ia/monitoramento
  app.get(`${ROTA_PORTAL_IA}/monitoramento`, async (req, reply) => {
    const quem = await exigirSa(req);
    const query = dep.validar(MonitoramentoIaQuerySchema, req.query, 'query') as MonitoramentoIaQuery;
    const bruto = await chamar(() => fonte.monitoramento(quem.sessao_id, query.periodo, query.tenant_id ?? null, dep.acessoPortal));
    const mon = conferirRetorno(MonitoramentoIaRespostaSchema, bruto, 'sa_ia_monitoramento');
    return semCache(reply).send(mon);
  });

  // POST /v1/plataforma/ia/resumo-executivo (envia SOMENTE contadores agregados anônimos — RN-IA-07)
  app.post(`${ROTA_PORTAL_IA}/resumo-executivo`, async (req, reply) => {
    const quem = await exigirSa(req);
    const corpo = dep.validar(GerarResumoExecutivoIaEntradaSchema, req.body ?? {}, 'corpo') as GerarResumoExecutivoIaEntrada;
    const chaves = exigirChaves();

    const monBruto = await chamar(() => fonte.monitoramento(quem.sessao_id, corpo.periodo, corpo.tenant_id ?? null, dep.acessoPortal));
    const mon = conferirRetorno(MonitoramentoIaRespostaSchema, monBruto, 'sa_ia_monitoramento');
    const prov = await chamar(() => fonte.obterProvedorCifra(quem.sessao_id, null, dep.acessoPortal));
    if (!prov || !prov.chave_api_cifrada_b64 || !prov.chave_api_iv_b64 || !prov.chave_api_tag_b64 || !prov.chave_versao) {
      throw new ErroHttp(422, 'IA_NAO_CONFIGURADA', 'Ative e configure um provedor de IA antes de gerar o resumo executivo.');
    }
    const chaveDecifrada = decifrarChaveProvedorIa(chaves, {
      provedor: prov.provedor,
      configId: prov.id,
      cifrado: Buffer.from(prov.chave_api_cifrada_b64, 'base64'),
      iv: Buffer.from(prov.chave_api_iv_b64, 'base64'),
      tag: Buffer.from(prov.chave_api_tag_b64, 'base64'),
      versao: prov.chave_versao,
    });
    if (!chaveDecifrada) {
      throw new ErroHttp(500, 'COFRE_NAO_DECIFRA', 'Não foi possível decifrar a chave no cofre.');
    }

    // RN-IA-07: somente contadores agregados anônimos — ZERO nome de empresa, cliente ou usuário
    const agregadosAnonimos = {
      periodo: mon.periodo,
      orcamentos_gerados: mon.kpis.orcamentos_gerados,
      empresas_ativas: mon.kpis.empresas_ativas,
      usuarios_ativos: mon.kpis.usuarios_ativos,
      custo_estimado_usd_cents: mon.kpis.custo_estimado_usd_cents,
      percentual_teto_global: mon.kpis.percentual_teto_global,
      taxa_conversao_pct: mon.kpis.taxa_conversao_pct,
      intencoes: mon.pesquisas_lgpd.intencoes,
      termos_tecnicos: mon.pesquisas_lgpd.termos_tecnicos.slice(0, 10),
      motivos_atrito: mon.pesquisas_lgpd.motivos_atrito,
    };

    const modelo = prov.modelo_customizado_id || prov.modelo_complexo;
    const { resumoMarkdown, uso } = await adaptadores[prov.provedor].gerarResumoExecutivo({
      modelo,
      chaveApi: chaveDecifrada,
      promptAgregadoAnonimo: `Analise os indicadores agregados anônimos do Assistente IA e entregue em 4 tópicos curtos os destaques, atritos e ações recomendadas:\n${JSON.stringify(agregadosAnonimos)}`,
    });

    const custoMicro = calcularCustoEstimadoMicroUsd(modelo, uso.tokens_entrada, uso.tokens_cache_leitura, uso.tokens_saida);
    const agoraIso = new Date().toISOString();
    const salvo = await chamar(() =>
      fonte.salvarResumoExecutivo(
        quem.sessao_id,
        {
          periodo_codigo: mon.periodo,
          periodo_inicio: mon.periodo_inicio ?? agoraIso,
          periodo_fim: mon.periodo_fim ?? agoraIso,
          provedor: prov.provedor,
          modelo,
          tokens_entrada: uso.tokens_entrada,
          tokens_saida: uso.tokens_saida,
          custo_estimado_micro_usd: custoMicro,
          resumo_markdown: resumoMarkdown.slice(0, 8000),
        },
        dep.acessoPortal,
      ),
    );
    return semCache(reply).send(salvo);
  });
}
