/**
 * "Acessa o sistema" e candidatos a superior (T-0214, ADR 0081; RN-CORE-83, RN-CORE-85, RN-CORE-89) e Empresa › Dados cadastrais.
 * - `PUT usuarios/:id/acesso` (`usuario.editar`, usuários visíveis): liga ou desliga o acesso; idempotente. Desligar sobe a
 *   `sessao_versao`, revoga as sessões e limpa o push; o último admin com acesso não perde o dele. Ligar exige usuário ativo, e-mail
 *   real, superior quando o cargo exige e vaga de licença (RN-PLA-04). Auditoria `usuario.acesso_ligar|acesso_desligar`.
 * - `GET usuarios/superiores-possiveis` (`usuario.ver`, usuários visíveis): candidatos pelo cargo, sem o próprio e sem os subordinados.
 * - `GET|PUT empresa/cadastro` (`acesso.portal`, tenant): funções do banco `dados_da_empresa_atual` e `gravar_dados_da_empresa_atual` (0117).
 */
import { ErroNaoEncontrado, ErroRegraNegocio, usoPorItem, type ClienteBanco, type Perfil, type RotaModulo, type SituacaoDeLicencas } from '@macuxi/platform-sdk';
import { z } from 'zod';
import {
  AcessoDoUsuarioRespostaSchema,
  type AcessoDoUsuarioResposta,
  AcessoDoUsuarioSchema,
  EmpresaCadastroGravarRespostaSchema,
  EmpresaCadastroGravarSchema,
  EmpresaCadastroSchema,
  EmpresaDadosSchema,
  SuperioresPossiveisQuerySchema,
  SuperioresPossiveisRespostaSchema,
} from '../contracts';
import { CARGOS_ACEITOS_NO_SUPERIOR, dataLocal, enxerga, podeLigarAcesso, podeTirarAcesso, usuariosVisiveis } from '../domain';
import { auditar } from './auditoria';
import { lerPessoas } from './hierarquia-superior';

const IdParam = z.object({ id: z.string().uuid() });
const naoEncontrado = () => new ErroNaoEncontrado('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado. Atualize a lista e tente de novo.');

/** A situação das licenças do tenant (RN-PLA-04), lida na mesma transação; sem assinatura (legado) = sem trava. */
export async function situacaoDasLicencas(db: ClienteBanco): Promise<SituacaoDeLicencas> {
  const r = await db.query<{ item: never; contratadas: number | null; em_uso: number; teste_ate: string | null; paga: boolean }>(
    "select item, contratadas, em_uso, teste_ate, paga from plataforma.licencas_do_tenant()",
  );
  if (r.rows.length === 0) return { contratadas: null, emUso: usoPorItem([]).emUso, testeAte: null, paga: false };
  const uso = usoPorItem(r.rows.map((l) => ({ item: l.item, contratadas: l.contratadas, em_uso: Number(l.em_uso) })));
  return { contratadas: uso.contratadas, emUso: uso.emUso, testeAte: r.rows[0]!.teste_ate, paga: r.rows[0]!.paga };
}

/** As bases dos perfis vivos do usuário (RN-PLA-02), para a licença que ele ocuparia. */
export async function basesDoUsuario(db: ClienteBanco, id: string): Promise<Perfil[]> {
  const r = await db.query<{ base: Perfil }>(
    'select distinct p.base from plataforma.usuario_perfil up join plataforma.perfil p on p.id = up.perfil_id and p.deleted_at is null where up.usuario_id = $1 and up.deleted_at is null',
    [id],
  );
  return r.rows.map((l) => l.base);
}

/** RN-CORE-85: confere se pode ligar o acesso de quem já está gravado; lança 422 com o código. */
export async function exigirPodeLigarAcesso(
  db: ClienteBanco,
  alvo: { id: string; ativo: boolean; email: string; cargo: Parameters<typeof podeLigarAcesso>[0]['cargo']; superior_id: string | null },
  hoje: string,
): Promise<void> {
  const r = podeLigarAcesso({ ativo: alvo.ativo, email: alvo.email, cargo: alvo.cargo, superior_id: alvo.superior_id, bases: await basesDoUsuario(db, alvo.id), modulos: [] }, await situacaoDasLicencas(db), hoje);
  if (!r.pode) throw new ErroRegraNegocio('RN-CORE-85', r.mensagem, { erro: r.codigo, regra: 'RN-CORE-85' });
}

/** Contexto mínimo para auditar e conferir a data de hoje no fuso do tenant. */
interface ContextoAcesso {
  usuario: { id: string | null };
  superAdmin?: { id: string } | null;
  requestId: string;
  agora: () => Date;
  fuso: () => string;
}

/**
 * RN-CORE-85: liga ou desliga o acesso de um usuário (a linha já deve estar travada `for update` na mesma transação). Idempotente.
 * Devolve se as sessões foram revogadas.
 */
export async function mudarAcesso(ctx: ContextoAcesso, db: ClienteBanco, id: string, quer: boolean): Promise<AcessoDoUsuarioResposta> {
  const r = await db.query<{ id: string; email: string; ativo: boolean; acessa_sistema: boolean; superior_id: string | null; perfil: Perfil }>(
    'select id, email, ativo, acessa_sistema, superior_id, perfil from core.usuario where id = $1 and deleted_at is null for update',
    [id],
  );
  const alvo = r.rows[0];
  if (!alvo) throw naoEncontrado();
  if (alvo.acessa_sistema === quer) return AcessoDoUsuarioRespostaSchema.parse({ id: alvo.id, acessa_sistema: quer, sessoes_revogadas: false });
  if (quer) {
    const cargo = (await lerPessoas(db)).find((p) => p.id === alvo.id)?.cargo ?? 'administrativo';
    await exigirPodeLigarAcesso(db, { id: alvo.id, ativo: alvo.ativo, email: alvo.email, cargo, superior_id: alvo.superior_id }, dataLocal(ctx.agora(), ctx.fuso()));
    await db.query('update core.usuario set acessa_sistema = true where id = $1', [alvo.id]);
    await auditar(db, ctx, { acao: 'usuario.acesso_ligar', entidade: 'usuario', entidadeId: alvo.id, antes: { acessa_sistema: false }, depois: { acessa_sistema: true } });
    return AcessoDoUsuarioRespostaSchema.parse({ id: alvo.id, acessa_sistema: true, sessoes_revogadas: false });
  }
  const outros = await db.query<{ n: string }>("select count(*) as n from core.usuario where perfil = 'admin' and ativo and acessa_sistema and deleted_at is null and id <> $1", [alvo.id]);
  const decisao = podeTirarAcesso({ admin: alvo.perfil === 'admin', outrosAdminsComAcesso: Number(outros.rows[0]!.n) });
  if (!decisao.pode) throw new ErroRegraNegocio('RN-CORE-85', decisao.mensagem, { erro: decisao.codigo, regra: 'RN-CORE-85' });
  await db.query('update core.usuario set acessa_sistema = false, sessao_versao = sessao_versao + 1 where id = $1', [alvo.id]);
  await db.query('update core.sessao set revogado_em = now() where usuario_id = $1 and revogado_em is null', [alvo.id]);
  await db.query('update core.dispositivo set push_token = null, push_plataforma = null where usuario_id = $1', [alvo.id]);
  await auditar(db, ctx, { acao: 'usuario.acesso_desligar', entidade: 'usuario', entidadeId: alvo.id, antes: { acessa_sistema: true }, depois: { acessa_sistema: false, sessoes_revogadas: true } });
  return AcessoDoUsuarioRespostaSchema.parse({ id: alvo.id, acessa_sistema: false, sessoes_revogadas: true });
}

export const rotasDeUsuarioAcesso: readonly RotaModulo[] = [
  {
    metodo: 'PUT',
    caminho: 'usuarios/:id/acesso',
    superficie: 'bko',
    acao: 'usuario.editar',
    carteira: 'nao_se_aplica',
    params: IdParam,
    corpo: AcessoDoUsuarioSchema,
    executar: async (ctx) => {
      const visiveis = await ctx.usuariosVisiveis();
      return ctx.comTenant(async (db) => {
        if (!enxerga(visiveis, ctx.params.id)) throw naoEncontrado();
        return mudarAcesso(ctx, db, ctx.params.id, ctx.corpo.acessa_sistema);
      });
    },
  },
  {
    metodo: 'GET',
    caminho: 'usuarios/superiores-possiveis',
    superficie: 'bko',
    acao: 'usuario.ver',
    carteira: 'nao_se_aplica',
    query: SuperioresPossiveisQuerySchema,
    executar: async (ctx) => {
      const visiveis = await ctx.usuariosVisiveis();
      const { cargo, usuario_id } = ctx.query as { cargo: keyof typeof CARGOS_ACEITOS_NO_SUPERIOR; usuario_id?: string };
      return ctx.comTenant(async (db) => {
        const pessoas = await lerPessoas(db);
        const aceitos = CARGOS_ACEITOS_NO_SUPERIOR[cargo];
        // o próprio e os subordinados dele (diretos e indiretos) não podem ser o superior: evita o ciclo na tela
        const abaixo = usuario_id ? (usuariosVisiveis({ id: usuario_id, cargo: 'gerente', admin: false }, pessoas) as ReadonlySet<string>) : new Set<string>();
        const atual = usuario_id ? (pessoas.find((p) => p.id === usuario_id)?.superior_id ?? null) : null;
        const candidatos = pessoas.filter((p) => aceitos.includes(p.cargo) && !abaixo.has(p.id) && enxerga(visiveis, p.id) && (p.ativo || p.id === atual));
        if (candidatos.length === 0) return SuperioresPossiveisRespostaSchema.parse({ itens: [] });
        const nomes = await db.query<{ id: string; nome: string }>('select id, nome from core.usuario where id = any($1::uuid[]) order by nome, id', [candidatos.map((p) => p.id)]);
        const porId = new Map(candidatos.map((p) => [p.id, p]));
        return SuperioresPossiveisRespostaSchema.parse({
          itens: nomes.rows.map((n) => {
            const p = porId.get(n.id)!;
            return { id: p.id, nome: n.nome, cargo: p.cargo, ativo: p.ativo, acessa_sistema: p.acessa_sistema };
          }),
        });
      });
    },
  },
  {
    metodo: 'GET',
    caminho: 'empresa/dados',
    superficie: 'bko',
    acao: 'acesso.portal',
    carteira: 'nao_se_aplica',
    query: z.object({}).strict(),
    executar: (ctx) => ctx.comTenant(async (db) => {
      const { rows } = await db.query<{ cadastro: unknown; codigo: string; fuso: string }>(
        'select plataforma.dados_da_empresa_atual() as cadastro, codigo, fuso from plataforma.tenant where id = plataforma.tenant_atual()',
      );
      const empresa = rows[0];
      if (!empresa) throw new ErroNaoEncontrado('EMPRESA_NAO_ENCONTRADA', 'Empresa indisponível.');
      return EmpresaDadosSchema.parse({ ...EmpresaCadastroSchema.parse(empresa.cadastro), codigo: empresa.codigo, fuso: empresa.fuso });
    }),
  },
  {
    metodo: 'GET',
    caminho: 'empresa/cadastro',
    superficie: 'bko',
    acao: 'acesso.portal',
    carteira: 'nao_se_aplica',
    executar: (ctx) => ctx.comTenant(async (db) => EmpresaCadastroSchema.parse((await db.query<{ d: unknown }>('select plataforma.dados_da_empresa_atual() as d')).rows[0]!.d)),
  },
  {
    metodo: 'PUT',
    caminho: 'empresa/cadastro',
    superficie: 'bko',
    acao: 'acesso.portal',
    carteira: 'nao_se_aplica',
    corpo: EmpresaCadastroGravarSchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const r = await db.query<{ d: unknown }>('select plataforma.gravar_dados_da_empresa_atual($1::jsonb) as d', [JSON.stringify(ctx.corpo)]);
        const resposta = EmpresaCadastroGravarRespostaSchema.parse(r.rows[0]!.d);
        // só os nomes dos campos alterados, nunca os valores (nada de dado pessoal na auditoria)
        if (resposta.campos_alterados.length > 0)
          await auditar(db, ctx, { acao: 'empresa.cadastro_editar', entidade: 'empresa', entidadeId: resposta.tenant_id, antes: null, depois: { campos_alterados: resposta.campos_alterados } });
        return resposta;
      }),
  },
];
