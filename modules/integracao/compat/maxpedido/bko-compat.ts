/**
 * Rotas BKO / Portal Superadmin para gestão do Modo 3 — Compatibilidade Plug-and-Play (ADR 0092 §9):
 * - `GET  /v1/integracao/compat/status` (`monitor.ver`): estado do modo, URL única, login, último login, KPIs e Monitor de Compatibilidade;
 * - `POST /v1/integracao/compat/ativar` (`conector.gerenciar`): ativa `compatibilidade_maxpedido`, gera/rotaciona credencial (senha exibida 1 vez);
 * - `POST /v1/integracao/compat/rotacionar-senha` (`conector.gerenciar`): rotaciona senha Argon2id (`versao_senha + 1`), invalida tokens antigos;
 * - `POST /v1/integracao/compat/desativar` (`conector.gerenciar`): volta para `hub_proprio` e revoga credencial ativa;
 * - `GET  /v1/integracao/compat/views-winthor.sql` (`monitor.ver`): entrega o pacote pronto das 12 views Oracle WinThor.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ErroHttpModulo, type ContextoRota, type ModoIntegracaoEmpresa, type RotaModulo } from '@macuxi/platform-sdk';
import type {
  CompatCredencialGeradaResposta,
  CompatModoDesativadoResposta,
  CompatModoStatusResposta,
} from '../../contracts';
import { iso } from '../../api/bko-comum';
import { resolverModoIntegracao } from '../../domain';
import {
  gerarHashSenhaCompat,
  gerarLoginCompat,
  gerarSenhaForteCompat,
  lerPepperCompat,
  PARAMETROS_ARGON2_COMPAT,
  type ParametrosHashCompat,
} from './auth/credencial';
import { CAMINHO_BASE_COMPAT_MAXPEDIDO } from './servico-compat';
import { listarMetricasCompat } from './telemetria/metrica-endpoint';

export interface OpcoesRotasBkoCompat {
  envSegredos?: () => Readonly<Record<string, string | undefined>>;
  urlBasePublica?: () => string;
  parametrosArgon2?: ParametrosHashCompat;
  aoInvalidarTenant?: (tenantId: string) => void;
}

function urlUnicaDoAmbiente(opcoes: OpcoesRotasBkoCompat): string {
  if (opcoes.urlBasePublica) {
    return `${opcoes.urlBasePublica().replace(/\/+$/, '')}${CAMINHO_BASE_COMPAT_MAXPEDIDO}`;
  }
  const env = opcoes.envSegredos ? opcoes.envSegredos() : process.env;
  const base = (env.MACUXI_API_URL_PUBLICA ?? 'https://api.macuxifdv.com.br').trim().replace(/\/+$/, '');
  return `${base}${CAMINHO_BASE_COMPAT_MAXPEDIDO}`;
}

let sqlViewsWinthorCache: string | null = null;

function carregarViewsWinthorSql(): string {
  if (sqlViewsWinthorCache !== null) return sqlViewsWinthorCache;
  const candidatos = [
    resolve(process.cwd(), 'db/conector/views-winthor.sql'),
    resolve(process.cwd(), '../../db/conector/views-winthor.sql'),
    resolve(process.cwd(), '../db/conector/views-winthor.sql'),
  ];
  for (const caminho of candidatos) {
    if (existsSync(caminho)) {
      sqlViewsWinthorCache = readFileSync(caminho, 'utf8');
      return sqlViewsWinthorCache;
    }
  }
  throw new ErroHttpModulo(503, 'VIEWS_INDISPONIVEIS', 'Arquivo views-winthor.sql não encontrado neste servidor.');
}

export function criarRotasBkoCompat(opcoes: OpcoesRotasBkoCompat = {}): RotaModulo[] {
  const obterPepper = () => {
    const env = opcoes.envSegredos ? opcoes.envSegredos() : process.env;
    try {
      return lerPepperCompat(env, 1);
    } catch {
      throw new ErroHttpModulo(503, 'COMPAT_INDISPONIVEL', 'Configuração de segurança do modo de compatibilidade ausente neste servidor.');
    }
  };

  const rotaStatus: RotaModulo = {
    metodo: 'GET',
    caminho: 'compat/status',
    acao: 'monitor.ver',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: async (ctx: ContextoRota): Promise<CompatModoStatusResposta> => {
      const tenantId = ctx.usuario.tenant_id;
      const agora = ctx.agora();
      const inicioDiaUtc = new Date(agora);
      inicioDiaUtc.setUTCHours(0, 0, 0, 0);

      return ctx.comTenant(async (db) => {
        const [{ rows: modos }, { rows: creds }, metricas, { rows: retHoje }] = await Promise.all([
          db.query<{ modo: ModoIntegracaoEmpresa }>(
            'select modo from integracao.empresa_modo where tenant_id = $1 and deleted_at is null limit 1',
            [tenantId],
          ),
          db.query<{ login: string; ultimo_login_em: Date | string | null }>(
            'select login, ultimo_login_em from integracao.compat_credencial where tenant_id = $1 and ativo and revogada_em is null and deleted_at is null limit 1',
            [tenantId],
          ),
          listarMetricasCompat(db, tenantId),
          db.query<{ total: string | number }>(
            `select count(*)::bigint as total
               from integracao.pedido_retorno pr
               join integracao.compat_pedido_mapa m
                 on m.tenant_id = pr.tenant_id and m.pedido_uuid = pr.pedido_uuid and m.deleted_at is null
              where pr.tenant_id = $1 and pr.created_at >= $2::timestamptz`,
            [tenantId, inicioDiaUtc.toISOString()],
          ),
        ]);

        const modoEmpresa = resolverModoIntegracao(modos[0]?.modo);
        const cred = creds[0] ?? null;
        const ativos = metricas.filter((m) => m.modo_tratamento === 'ativo').length;
        const passivos = metricas.filter((m) => m.modo_tratamento === 'passivo').length;
        const ultimaCarga = metricas[0]?.ultima_chamada_em ?? null;

        return {
          ativo: modoEmpresa === 'compatibilidade_maxpedido',
          modo_empresa: modoEmpresa,
          url_unica: urlUnicaDoAmbiente(opcoes),
          login: cred?.login ?? null,
          ultimo_login_em: iso(cred?.ultimo_login_em),
          ultima_carga_em: ultimaCarga,
          endpoints_ativos: ativos,
          endpoints_passivos: passivos,
          pedidos_retornados_hoje: Number(retHoje[0]?.total ?? 0),
          endpoints: metricas,
        };
      });
    },
  };

  const gerarOuRotacionar = async (
    ctx: ContextoRota,
    acao: 'ativar' | 'rotacionar',
  ): Promise<CompatCredencialGeradaResposta> => {
    const tenantId = ctx.usuario.tenant_id;
    const agoraIso = ctx.agora().toISOString();
    const autorId = ctx.superAdmin ? null : ctx.usuario.id;
    const { versao: versaoPepper, pepper } = obterPepper();
    const senhaClara = gerarSenhaForteCompat(24);
    const senhaHash = gerarHashSenhaCompat(senhaClara, pepper, {
      parametros: opcoes.parametrosArgon2 ?? PARAMETROS_ARGON2_COMPAT,
    });

    const resultado = await ctx.comTenant(async (db, tx) => {
      await db.query(`select pg_advisory_xact_lock(hashtextextended('integracao.empresa_modo:' || $1::text, 0))`, [tenantId]);

      const { rows: modos } = await db.query<{ modo: ModoIntegracaoEmpresa }>(
        'select modo from integracao.empresa_modo where tenant_id = $1 and deleted_at is null limit 1',
        [tenantId],
      );
      const modoAtual = resolverModoIntegracao(modos[0]?.modo);

      if (acao === 'ativar') {
        if (modoAtual !== 'hub_proprio' && modoAtual !== 'compatibilidade_maxpedido') {
          throw new ErroHttpModulo(
            409,
            'TRANSICAO_NAO_PERMITIDA',
            'Retorne a empresa ao modo padrão antes de ativar a compatibilidade Plug-and-Play.',
          );
        }
        await db.query(
          `insert into integracao.empresa_modo (tenant_id, modo, alterado_por_usuario_id, alterado_em, motivo)
           values ($1, 'compatibilidade_maxpedido', $2, $3::timestamptz, 'Ativação do modo compatibilidade Plug-and-Play')
           on conflict (tenant_id) where deleted_at is null do update set
             modo = 'compatibilidade_maxpedido',
             alterado_por_usuario_id = excluded.alterado_por_usuario_id,
             alterado_em = excluded.alterado_em,
             motivo = excluded.motivo`,
          [tenantId, autorId, agoraIso],
        );
      } else if (modoAtual !== 'compatibilidade_maxpedido') {
        throw new ErroHttpModulo(
          409,
          'MODO_COMPAT_INATIVO',
          'Ative o modo de compatibilidade antes de rotacionar a senha.',
        );
      }

      const { rows: existentes } = await db.query<{ id: string; login: string; versao_senha: number }>(
        'select id, login, versao_senha from integracao.compat_credencial where tenant_id = $1 and ativo and deleted_at is null limit 1',
        [tenantId],
      );

      let login: string;
      let versaoSenha: number;
      let entidadeId: string;

      if (existentes[0]) {
        login = existentes[0].login;
        versaoSenha = existentes[0].versao_senha + 1;
        entidadeId = existentes[0].id;
        await db.query(
          `update integracao.compat_credencial
              set senha_hash = $2, versao_senha = $3, versao_pepper = $4, revogada_em = null, ativo = true
            where tenant_id = $1 and id = $5`,
          [tenantId, senhaHash, versaoSenha, versaoPepper, entidadeId],
        );
      } else {
        const { rows: tRows } = await db.query<{ codigo: string }>('select codigo from plataforma.tenant where id = $1 limit 1', [tenantId]);
        login = gerarLoginCompat(tRows[0]?.codigo ?? tenantId.slice(0, 8));
        versaoSenha = 1;
        const { rows: ins } = await db.query<{ id: string }>(
          `insert into integracao.compat_credencial (tenant_id, login, senha_hash, versao_senha, versao_pepper, ativo)
           values ($1, $2, $3, 1, $4, true)
           returning id`,
          [tenantId, login, senhaHash, versaoPepper],
        );
        entidadeId = ins[0]!.id;
      }

      await tx.auditar({
        acao: acao === 'ativar' ? 'integracao.compat.ativar' : 'integracao.compat.rotacionar_senha',
        entidade: 'compat_credencial',
        entidade_id: entidadeId,
        depois: { login, versao_senha: versaoSenha },
      });

      return {
        url_unica: urlUnicaDoAmbiente(opcoes),
        login,
        senha: senhaClara,
        versao_senha: versaoSenha,
      };
    });

    opcoes.aoInvalidarTenant?.(tenantId);
    return resultado;
  };

  const rotaAtivar: RotaModulo = {
    metodo: 'POST',
    caminho: 'compat/ativar',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: (ctx) => gerarOuRotacionar(ctx, 'ativar'),
  };

  const rotaRotacionar: RotaModulo = {
    metodo: 'POST',
    caminho: 'compat/rotacionar-senha',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: (ctx) => gerarOuRotacionar(ctx, 'rotacionar'),
  };

  const rotaDesativar: RotaModulo = {
    metodo: 'POST',
    caminho: 'compat/desativar',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    executar: async (ctx: ContextoRota): Promise<CompatModoDesativadoResposta> => {
      const tenantId = ctx.usuario.tenant_id;
      const agoraIso = ctx.agora().toISOString();
      const autorId = ctx.superAdmin ? null : ctx.usuario.id;

      const revogadas = await ctx.comTenant(async (db, tx) => {
        await db.query(`select pg_advisory_xact_lock(hashtextextended('integracao.empresa_modo:' || $1::text, 0))`, [tenantId]);
        const { rowCount } = await db.query(
          `update integracao.compat_credencial
              set ativo = false, revogada_em = coalesce(revogada_em, $2::timestamptz)
            where tenant_id = $1 and ativo and deleted_at is null`,
          [tenantId, agoraIso],
        );
        await db.query(
          `insert into integracao.empresa_modo (tenant_id, modo, alterado_por_usuario_id, alterado_em, motivo)
           values ($1, 'hub_proprio', $2, $3::timestamptz, 'Desativação do modo compatibilidade Plug-and-Play')
           on conflict (tenant_id) where deleted_at is null do update set
             modo = 'hub_proprio',
             alterado_por_usuario_id = excluded.alterado_por_usuario_id,
             alterado_em = excluded.alterado_em,
             motivo = excluded.motivo`,
          [tenantId, autorId, agoraIso],
        );
        await tx.auditar({
          acao: 'integracao.compat.desativar',
          entidade: 'empresa_modo',
          entidade_id: tenantId,
          depois: { modo: 'hub_proprio', revogadas: rowCount ?? 0 },
        });
        return rowCount ?? 0;
      });

      opcoes.aoInvalidarTenant?.(tenantId);
      return { ok: true, modo_empresa: 'hub_proprio', revogadas };
    },
  };

  const rotaViewsWinthor: RotaModulo = {
    metodo: 'GET',
    caminho: 'compat/views-winthor.sql',
    acao: 'monitor.ver',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    tipoConteudo: 'text/plain; charset=utf-8',
    nomeArquivo: 'views-winthor.sql',
    executar: async () => carregarViewsWinthorSql(),
  };

  return [rotaStatus, rotaAtivar, rotaRotacionar, rotaDesativar, rotaViewsWinthor];
}
