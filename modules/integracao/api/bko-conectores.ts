/**
 * Conectores no BKO (`/v1/integracao/conectores`): listar (`monitor.ver`), cadastrar e editar (`conector.gerenciar`, só admin).
 * RN-INT-13 (P-6/P-7): numa empresa cada entidade vem de um único Conector ativo e só um recebe pedidos. A conferência roda DENTRO
 * da transação, depois do `pg_advisory_xact_lock` por empresa: dois cadastros simultâneos não passam juntos. Conflito = 409
 * `topologia_conflitante` com a mensagem do domain e `conflitos`/`entidades_livres` em `detalhes` (ErroApi, ADR 0008).
 * `POST conectores/:id/chave` gera chave nova para Conector ativo existente (RN-INT-10): a atual vira `anterior` com convivência.
 * A chave de API (RN-INT-10) nasce no cadastro, aparece UMA vez na resposta e fica só como HMAC com o pepper do `.env`.
 */
import { randomUUID } from 'node:crypto';
import { ErroHttpModulo, ErroNaoEncontrado, ErroRegraNegocio, type ClienteBanco, type ContextoRota, type RotaModulo, type TransacaoTenant } from '@macuxi/platform-sdk';
import { z } from 'zod';
import { ConectorAtualizar, ConectorCriar, ConectoresQuery, CopiarChaveEntrada, ESCOPO_CHAVE_CONECTOR, RotacionarChaveEntrada, type ChaveCopiada, type ChaveNovaConector, type ConectorCriado, type ConectorResumo, type Entidade } from '../contracts';
import { avaliarCopiaChave, limiteTentativasAutorizacao, MSG_COPIA_INDISPONIVEL, MSG_MUITAS_TENTATIVAS, MSG_SENHA_INCORRETA, rotacionarChaves, verificarTopologiaConectores, type ChaveRef, type ConectorTopologia } from '../domain';
import { COLUNAS_CONECTOR, lerChaves, lerPolitica, montarResumo, type LinhaConector } from './bko-comum';
import { lerParametrosHub } from './parametros';
import { entradaDeIpValida, gerarChave, hashDaChave, pepperValido } from './chave';
import { cifrarChave, decifrarChave, lerSegredosCifra } from './chave-cifra';
import { criarLimiteTentativas, type LimiteTentativas } from './bko-lotes-acoes';

/** Resultado da reautenticação de quem copia a chave (RN-INT-23, ADR 0080). `bloqueado` = bloqueio do próprio mecanismo (super-admin: 5 falhas = 15 min). */
export type ResultadoReautenticacao = 'ok' | 'incorreta' | 'bloqueado' | 'indisponivel';

/**
 * Porta da reautenticação: confere a senha de quem pede a cópia. O `apps/api` liga dois caminhos: admin do cliente
 * (`core.credencial_conferir@1`, ação `integracao.conector.gerenciar`) e super-admin (`sa_reautenticar(sessao)`, ADR 0052).
 * `super_admin` vem preenchido só no portal do super-admin. Sem a porta a rota responde 503 e nunca copia sem conferir.
 */
export type ReautenticarAdmin = (
  entrada: { tenant_id: string; usuario_id: string; senha: string; super_admin: { id: string; sessao_id: string } | null; acao: { modulo: string; acao: string } },
  tx: TransacaoTenant,
) => Promise<ResultadoReautenticacao>;

const ACAO_GERENCIAR = { modulo: 'integracao', acao: 'conector.gerenciar' } as const;

interface OpcoesConectores {
  pepper: () => string | undefined;
  /** `MACUXI_HUB_CHAVE_CIFRA` (RN-INT-23). Ausente: gerar continua e a chave sai sem cifra (não copiável). */
  cifra?: () => string | undefined;
  reautenticar?: ReautenticarAdmin;
  limite?: LimiteTentativas;
}

const Params = z.object({ id: z.string().uuid('UUID inválido') });

/** Trava de topologia por empresa, liberada no fim da transação. */
const travarTopologia = (db: ClienteBanco, tenantId: string) =>
  db.query(`select pg_advisory_xact_lock(hashtextextended('integracao.topologia:' || $1::text, 0))`, [tenantId]);

const topologia = (c: Pick<LinhaConector, 'id' | 'identificador' | 'ativo' | 'recebe_pedidos' | 'entidades'>): ConectorTopologia => ({
  id: c.id,
  conector_id: c.identificador,
  ativo: c.ativo,
  recebe_pedidos: c.recebe_pedidos,
  entidades: c.entidades,
});

function conferirIps(ips: readonly string[] | undefined): void {
  const ruins = (ips ?? []).filter((ip) => !entradaDeIpValida(ip));
  if (ruins.length > 0) {
    throw new ErroRegraNegocio('RN-INT-10', `Há endereço de IP inválido na lista do Conector (${ruins.map((r) => `"${r}"`).join(', ')}). Use um IP (203.0.113.5) ou uma faixa CIDR (203.0.113.0/24).`);
  }
}

function recusarTopologia(r: ReturnType<typeof verificarTopologiaConectores>): void {
  if (!r.ok) throw new ErroHttpModulo(409, 'topologia_conflitante', r.mensagem, { conflitos: r.conflitos, entidades_livres: r.entidades_livres });
}

/** Segredo do servidor para gerar chave de Conector; sem ele a rota responde 503. */
function exigirPepper(o: { pepper: () => string | undefined }, ctx: Pick<ContextoRota<unknown>, 'log'>): string {
  const pepper = o.pepper();
  if (!pepperValido(pepper)) {
    ctx.log.error({ motivo: 'sem_pepper' }, 'MACUXI_HUB_CHAVE_PEPPER ausente ou curto: não é possível gerar chave de Conector');
    throw new ErroHttpModulo(503, 'servico_indisponivel', 'O Hub não está configurado para gerar chaves de Conector (falta o segredo do servidor). Avise o suporte do Macuxi.');
  }
  return pepper;
}

/**
 * Colunas da cifra da credencial nova (RN-INT-23). Sem o segredo do servidor, a chave é gravada sem cifra (não copiável) e o alerta
 * sai sem dado nenhum; a geração não para.
 */
function colunasCifra(o: OpcoesConectores, ctx: Pick<ContextoRota<unknown>, 'log'>, tenantId: string, credencialId: string, chave: string): { cifrada: Buffer; nonce: Buffer; versao: number } | null {
  const segredos = lerSegredosCifra(o.cifra?.());
  if (!segredos) {
    ctx.log.warn({ motivo: 'sem_segredo_cifra' }, 'MACUXI_HUB_CHAVE_CIFRA ausente ou inválida: a chave foi gerada sem cifra e não poderá ser copiada');
    return null;
  }
  return cifrarChave(segredos, tenantId, credencialId, chave);
}

/** Insere a credencial `atual` com hash, `escopos[]`, `nome` opcional e, quando há segredo, a cifra na mesma linha. */
async function inserirCredencial(
  db: ClienteBanco,
  o: OpcoesConectores,
  ctx: Pick<ContextoRota<unknown>, 'log'>,
  c: {
    id: string;
    tenantId: string;
    conectorId: string;
    chave: { chave: string; prefixo: string };
    hash: string;
    escopos: readonly string[];
    nome: string | null;
  },
): Promise<void> {
  const cifra = colunasCifra(o, ctx, c.tenantId, c.id, c.chave.chave);
  if (!cifra) {
    await db.query(
      `insert into integracao.credencial (id, tenant_id, conector_id, prefixo, hash_chave, papel, escopos, nome)
       values ($1, $2, $3, $4, $5, 'atual', $6::text[], $7)`,
      [c.id, c.tenantId, c.conectorId, c.chave.prefixo, c.hash, [...c.escopos], c.nome],
    );
    return;
  }
  await db.query(
    `insert into integracao.credencial (id, tenant_id, conector_id, prefixo, hash_chave, papel, chave_cifrada, chave_nonce, versao_cifra, escopos, nome)
     values ($1, $2, $3, $4, $5, 'atual', $6, $7, $8, $9::text[], $10)`,
    [c.id, c.tenantId, c.conectorId, c.chave.prefixo, c.hash, cifra.cifrada, cifra.nonce, cifra.versao, [...c.escopos], c.nome],
  );
}

export function criarRotasConectores(o: OpcoesConectores): RotaModulo[] {
  const limite = o.limite ?? criarLimiteTentativas();
  const listar: RotaModulo = {
    metodo: 'GET',
    caminho: 'conectores',
    acao: 'monitor.ver',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    query: ConectoresQuery,
    executar: async (ctx: ContextoRota<unknown, ConectoresQuery>): Promise<{ itens: ConectorResumo[] }> =>
      ctx.comTenant(async (db) => {
        const tenantId = ctx.usuario.tenant_id;
        const tipo = ctx.query?.tipo ?? null;
        const { rows } = await db.query<LinhaConector>(
          `select ${COLUNAS_CONECTOR} from integracao.conector where tenant_id = $1 and deleted_at is null and ($2::text is null or tipo = $2) order by identificador`,
          [tenantId, tipo],
        );
        const chaves = await lerChaves(db, tenantId, rows.map((r) => r.id));
        const politica = await lerPolitica(db, tenantId);
        const agora = ctx.agora().toISOString();
        return { itens: rows.map((c) => montarResumo(c, chaves.get(c.id), politica, agora)) };
      }),
  };

  const criar: RotaModulo = {
    metodo: 'POST',
    caminho: 'conectores',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    corpo: ConectorCriar,
    status: 201,
    semCache: true,
    executar: async (ctx: ContextoRota<ConectorCriar>): Promise<ConectorCriado> => {
      const pepper = exigirPepper(o, ctx);
      const c = ctx.corpo;
      conferirIps(c.ips_permitidos);
      const tenantId = ctx.usuario.tenant_id;
      const agora = ctx.agora().toISOString();
      const escopos = c.escopos && c.escopos.length > 0 ? c.escopos : ([ESCOPO_CHAVE_CONECTOR] as const);
      const nomeCredencial = c.nome_credencial ?? null;
      return ctx.comTenant(async (db, tx) => {
        await travarTopologia(db, tenantId);
        const { rows: existentes } = await db.query<LinhaConector>(`select ${COLUNAS_CONECTOR} from integracao.conector where tenant_id = $1 and deleted_at is null`, [tenantId]);
        if (existentes.some((e) => e.identificador === c.conector_id)) {
          throw new ErroHttpModulo(409, 'conector_ja_existe', `Já existe um Conector com o identificador "${c.conector_id}" nesta empresa. Escolha outro identificador ou edite o existente.`);
        }
        const id = randomUUID();
        recusarTopologia(verificarTopologiaConectores({ id, conector_id: c.conector_id, ativo: true, recebe_pedidos: c.recebe_pedidos, entidades: c.entidades }, existentes.map(topologia)));

        const { rows } = await db.query<LinhaConector>(
          `insert into integracao.conector (id, tenant_id, identificador, nome, tipo, recebe_pedidos, entidades, ips_permitidos, aceita_cancelamento)
           values ($1, $2, $3, $4, $5, $6, $7::text[], $8::inet[], $9)
           returning ${COLUNAS_CONECTOR}`,
          [id, tenantId, c.conector_id, c.nome, c.tipo, c.recebe_pedidos, c.entidades, c.ips_permitidos, c.aceita_cancelamento],
        );
        const k = gerarChave();
        await inserirCredencial(db, o, ctx, { id: randomUUID(), tenantId, conectorId: id, chave: k, hash: hashDaChave(pepper, k.chave), escopos, nome: nomeCredencial });
        await tx.auditar({
          acao: 'conector.criar',
          entidade: 'conector',
          entidade_id: id,
          depois: { identificador: c.conector_id, entidades: c.entidades, recebe_pedidos: c.recebe_pedidos, aceita_cancelamento: c.aceita_cancelamento, escopos: [...escopos], nome_credencial: nomeCredencial },
        });
        const linha = rows[0] as LinhaConector;
        const chaves = await lerChaves(db, tenantId, [id]);
        const politica = await lerPolitica(db, tenantId);
        return {
          conector: montarResumo(linha, chaves.get(id), politica, agora),
          chave: { conector_id: c.conector_id, escopo: ESCOPO_CHAVE_CONECTOR, escopos: [...escopos], nome: nomeCredencial, chave: k.chave, prefixo: k.prefixo, criada_em: agora, anterior_valida_ate: null },
        };
      });
    },
  };

  const atualizar: RotaModulo = {
    metodo: 'PATCH',
    caminho: 'conectores/:id',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    params: Params,
    corpo: ConectorAtualizar,
    executar: async (ctx: ContextoRota<ConectorAtualizar, unknown, z.infer<typeof Params>>): Promise<ConectorResumo> => {
      const c = ctx.corpo;
      conferirIps(c.ips_permitidos);
      const tenantId = ctx.usuario.tenant_id;
      const agora = ctx.agora().toISOString();
      return ctx.comTenant(async (db, tx) => {
        await travarTopologia(db, tenantId);
        const { rows: todos } = await db.query<LinhaConector>(`select ${COLUNAS_CONECTOR} from integracao.conector where tenant_id = $1 and deleted_at is null`, [tenantId]);
        const atual = todos.find((x) => x.id === ctx.params.id);
        if (!atual) throw new ErroNaoEncontrado('CONECTOR_NAO_ENCONTRADO', 'Conector não encontrado. Atualize a lista em Integração ERP > Conectores.');

        const novo = {
          nome: c.nome ?? atual.nome,
          ips_permitidos: c.ips_permitidos ?? atual.ips_permitidos,
          recebe_pedidos: c.recebe_pedidos ?? atual.recebe_pedidos,
          entidades: (c.entidades ?? atual.entidades) as Entidade[],
          ativo: c.ativo ?? atual.ativo,
          aceita_cancelamento: c.aceita_cancelamento ?? atual.aceita_cancelamento,
        };
        // ativo (ou sendo reativado) confere de novo contra os OUTROS Conectores ativos; desativar sempre pode (RN-INT-13)
        recusarTopologia(verificarTopologiaConectores({ id: atual.id, conector_id: atual.identificador, ...novo }, todos.filter((x) => x.id !== atual.id).map(topologia)));

        const { rows } = await db.query<LinhaConector>(
          `update integracao.conector set nome = $3, ips_permitidos = $4::inet[], recebe_pedidos = $5, entidades = $6::text[], ativo = $7, aceita_cancelamento = $8
            where tenant_id = $1 and id = $2
            returning ${COLUNAS_CONECTOR}`,
          [tenantId, atual.id, novo.nome, novo.ips_permitidos, novo.recebe_pedidos, novo.entidades, novo.ativo, novo.aceita_cancelamento],
        );
        // desativar o Conector revoga as chaves (RN-INT-10); reativar exige gerar chave nova
        if (atual.ativo && !novo.ativo) {
          await db.query(
            `update integracao.credencial set revogada_em = $3, revogada_por = $4, motivo_revogacao = 'Conector desativado'
              where tenant_id = $1 and conector_id = $2 and revogada_em is null`,
            [tenantId, atual.id, agora, ctx.superAdmin ? null : ctx.usuario.id],
          );
        } else if (c.escopos !== undefined || c.nome_credencial !== undefined) {
          // RN-INT-26 / RN-INT-27: atualiza escopos[] e/ou nome na credencial ativa atual sem rotacionar a chave
          await db.query(
            `update integracao.credencial
                set escopos = coalesce($3::text[], escopos),
                    nome = case when $4::boolean then $5 else nome end
              where tenant_id = $1 and conector_id = $2 and papel = 'atual' and revogada_em is null and deleted_at is null`,
            [tenantId, atual.id, c.escopos ?? null, c.nome_credencial !== undefined, c.nome_credencial ?? null],
          );
        }
        await tx.auditar({
          acao: 'conector.atualizar',
          entidade: 'conector',
          entidade_id: atual.id,
          antes: { ativo: atual.ativo, recebe_pedidos: atual.recebe_pedidos, aceita_cancelamento: atual.aceita_cancelamento, entidades: atual.entidades },
          depois: {
            ativo: novo.ativo,
            recebe_pedidos: novo.recebe_pedidos,
            aceita_cancelamento: novo.aceita_cancelamento,
            entidades: novo.entidades,
            ...(c.escopos !== undefined ? { escopos: c.escopos } : {}),
            ...(c.nome_credencial !== undefined ? { nome_credencial: c.nome_credencial } : {}),
          },
        });
        const chaves = await lerChaves(db, tenantId, [atual.id]);
        const politica = await lerPolitica(db, tenantId);
        return montarResumo(rows[0] as LinhaConector, chaves.get(atual.id), politica, agora);
      });
    },
  };

  const gerarChaveNova: RotaModulo = {
    metodo: 'POST',
    caminho: 'conectores/:id/chave',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    params: Params,
    corpo: RotacionarChaveEntrada.optional(),
    status: 201,
    semCache: true,
    executar: async (ctx: ContextoRota<RotacionarChaveEntrada | undefined, unknown, z.infer<typeof Params>>): Promise<ChaveNovaConector> => {
      const pepper = exigirPepper(o, ctx);
      const tenantId = ctx.usuario.tenant_id;
      const agora = ctx.agora().toISOString();
      const parametros = lerParametrosHub(ctx.parametros(), ctx.log);
      return ctx.comTenant(async (db, tx) => {
        const { rows: achados } = await db.query<{ id: string; identificador: string; ativo: boolean }>(
          'select id, identificador, ativo from integracao.conector where tenant_id = $1 and id = $2 and deleted_at is null for update',
          [tenantId, ctx.params.id],
        );
        const conector = achados[0];
        if (!conector) throw new ErroNaoEncontrado('CONECTOR_NAO_ENCONTRADO', 'Conector não encontrado. Atualize a lista em Integração ERP > Conectores.');
        if (!conector.ativo) {
          throw new ErroHttpModulo(409, 'conector_inativo', `O Conector "${conector.identificador}" está desativado. Reative o Conector antes de gerar uma chave nova.`);
        }
        const { rows } = await db.query<{ id: string; papel: 'atual' | 'anterior'; prefixo: string; nome: string | null; escopos: string[] | null; created_at: Date; expira_em: Date | null; anterior_valida_ate: Date | null }>(
          `select id, papel, prefixo, nome, escopos, created_at, expira_em, anterior_valida_ate from integracao.credencial
            where tenant_id = $1 and conector_id = $2 and revogada_em is null and deleted_at is null for update`,
          [tenantId, conector.id],
        );
        const ref = (r: (typeof rows)[number] | undefined): ChaveRef | null =>
          r ? { id: r.id, prefixo: r.prefixo, criada_em: r.created_at.toISOString(), expira_em: r.expira_em?.toISOString() ?? null, revogada_em: null, anterior_valida_ate: r.anterior_valida_ate?.toISOString() ?? null } : null;
        const atualAntiga = rows.find((x) => x.papel === 'atual');
        const escopos =
          ctx.corpo?.escopos
          ?? (Array.isArray(atualAntiga?.escopos) && atualAntiga.escopos.length > 0 ? atualAntiga.escopos : [ESCOPO_CHAVE_CONECTOR]);
        const nomeCredencial = ctx.corpo?.nome !== undefined ? (ctx.corpo.nome ?? null) : (atualAntiga?.nome ?? null);
        const k = gerarChave();
        const idNova = randomUUID();
        const r = rotacionarChaves(
          { atual: ref(atualAntiga), anterior: ref(rows.find((x) => x.papel === 'anterior')) },
          { id: idNova, prefixo: k.prefixo },
          agora,
          { convivenciaMin: ctx.corpo?.convivencia_min ?? parametros.convivenciaChaveMin, convivenciaMaxMin: parametros.convivenciaChaveMaxMin },
        );
        if (!r.ok) throw new ErroRegraNegocio('RN-INT-10', r.mensagem);
        // ordem importa por causa do índice único (conector, papel) das não revogadas: libera 'anterior', rebaixa a 'atual' e só então insere
        for (const idRev of r.revogadas) {
          await db.query(`update integracao.credencial set revogada_em = $3, revogada_por = $4, motivo_revogacao = 'Chave trocada' where tenant_id = $1 and id = $2`, [tenantId, idRev, agora, ctx.superAdmin ? null : ctx.usuario.id]);
        }
        if (atualAntiga) {
          await db.query(`update integracao.credencial set papel = 'anterior', anterior_valida_ate = $3 where tenant_id = $1 and id = $2`, [tenantId, atualAntiga.id, r.chaves.anterior?.anterior_valida_ate ?? agora]);
        }
        await inserirCredencial(db, o, ctx, { id: idNova, tenantId, conectorId: conector.id, chave: k, hash: hashDaChave(pepper, k.chave), escopos, nome: nomeCredencial });
        // a auditoria leva só conector, prefixo, escopos, nome e prazo; nunca a chave
        await tx.auditar({
          acao: 'conector.chave_gerar',
          entidade: 'conector',
          entidade_id: conector.id,
          depois: { identificador: conector.identificador, prefixo: k.prefixo, escopos: [...escopos], nome_credencial: nomeCredencial, anterior_valida_ate: r.anterior_valida_ate },
        });
        return {
          conector_id: conector.identificador,
          escopo: ESCOPO_CHAVE_CONECTOR,
          escopos: [...escopos] as ChaveNovaConector['escopos'],
          nome: nomeCredencial,
          chave: k.chave,
          prefixo: k.prefixo,
          criada_em: agora,
          anterior_valida_ate: r.anterior_valida_ate,
        };
      });
    },
  };

  /**
   * RN-INT-23 (ADR 0080): copia a chave `atual` com a senha de novo. A senha e a chave só trafegam no corpo; nada vai a log. Ordem:
   * Conector (404) → credencial copiável (409) → segredo e porta (503) → limite (429) → senha (422) → decifra → auditoria sem o valor.
   */
  const copiarChave: RotaModulo = {
    metodo: 'POST',
    caminho: 'conectores/:id/chave/copia',
    acao: 'conector.gerenciar',
    superAdmin: 'aceita',
    carteira: 'nao_se_aplica',
    params: Params,
    corpo: CopiarChaveEntrada,
    semCache: true,
    executar: async (ctx: ContextoRota<CopiarChaveEntrada, unknown, z.infer<typeof Params>>): Promise<ChaveCopiada> => {
      const tenantId = ctx.usuario.tenant_id;
      return ctx.comTenant(async (db, tx) => {
        const { rows: achados } = await db.query<{ id: string; identificador: string }>(
          'select id, identificador from integracao.conector where tenant_id = $1 and id = $2 and deleted_at is null',
          [tenantId, ctx.params.id],
        );
        const conector = achados[0];
        if (!conector) throw new ErroNaoEncontrado('CONECTOR_NAO_ENCONTRADO', 'Conector não encontrado. Atualize a lista em Integração ERP > Conectores.');
        const { rows } = await db.query<{ id: string; prefixo: string; papel: 'atual' | 'anterior'; chave_cifrada: Buffer | null; chave_nonce: Buffer | null; versao_cifra: number | null }>(
          `select id, prefixo, papel, chave_cifrada, chave_nonce, versao_cifra from integracao.credencial
            where tenant_id = $1 and conector_id = $2 and papel = 'atual' and revogada_em is null and deleted_at is null`,
          [tenantId, conector.id],
        );
        const cred = rows[0] ?? null;
        const decisao = avaliarCopiaChave(cred ? { papel: cred.papel, revogada_em: null, tem_cifra: cred.chave_cifrada !== null && cred.chave_nonce !== null && cred.versao_cifra !== null } : null);
        if (!decisao.ok) throw new ErroHttpModulo(409, decisao.codigo, decisao.mensagem);
        const guardada = cred as NonNullable<typeof cred>;

        const segredos = lerSegredosCifra(o.cifra?.());
        if (!segredos) {
          ctx.log.error({ motivo: 'sem_segredo_cifra' }, 'MACUXI_HUB_CHAVE_CIFRA ausente ou inválida: não é possível copiar chave');
          throw new ErroHttpModulo(503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
        }
        if (!o.reautenticar) {
          throw new ErroHttpModulo(503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
        }

        const quem = ctx.superAdmin?.id ?? ctx.usuario.id;
        const chaveLimite = `copiar:${tenantId}:${quem}`;
        const agora = ctx.agora().getTime();
        const bloqueio = limiteTentativasAutorizacao(limite.falhas(chaveLimite, agora));
        if (bloqueio.bloqueado) throw new ErroHttpModulo(429, 'muitas_tentativas', bloqueio.mensagem);
        const r = await o.reautenticar({ tenant_id: tenantId, usuario_id: ctx.usuario.id, senha: ctx.corpo.senha, super_admin: ctx.superAdmin ?? null, acao: ACAO_GERENCIAR }, tx);
        if (r === 'indisponivel') throw new ErroHttpModulo(503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
        if (r === 'bloqueado') throw new ErroHttpModulo(429, 'muitas_tentativas', MSG_MUITAS_TENTATIVAS);
        if (r === 'incorreta') {
          limite.registrarFalha(chaveLimite, agora);
          throw new ErroHttpModulo(422, 'senha_incorreta', MSG_SENHA_INCORRETA);
        }
        limite.limpar(chaveLimite);

        const chave = decifrarChave(segredos, tenantId, guardada.id, { cifrada: guardada.chave_cifrada as Buffer, nonce: guardada.chave_nonce as Buffer, versao: guardada.versao_cifra as number });
        if (chave === null) {
          ctx.log.error({ motivo: 'cifra_nao_abre', credencial_id: guardada.id }, 'A cifra da credencial não abriu com o segredo atual (versão ausente ou dado alterado)');
          throw new ErroHttpModulo(503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
        }
        // a auditoria leva quem (da sessão), quando, o Conector e o prefixo; nunca a chave nem a senha
        await tx.auditar({ acao: 'conector.chave_copiar', entidade: 'conector', entidade_id: conector.id, depois: { identificador: conector.identificador, prefixo: guardada.prefixo, credencial_id: guardada.id } });
        return { chave, prefixo: guardada.prefixo };
      });
    },
  };

  return [listar, criar, atualizar, gerarChaveNova, copiarChave];
}
