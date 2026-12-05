/**
 * Rotas do próprio perfil do usuário autenticado (T-0229 — tela "Meu perfil"):
 * - `GET /v1/core/eu/perfil`: lê dados da conta, empresa ativa, avatar vivo (`core.usuario_avatar`) e filiais vinculadas.
 * - `PUT /v1/core/eu/avatar`: troca ou remove a própria foto/avatar usando `aplicarTrocaNoBanco` (RN-CORE-42).
 * Sem dado pessoal em log: apenas ids.
 */
import { ErroHttpModulo, ErroNaoEncontrado, type RotaModulo } from '@macuxi/platform-sdk';
import {
  MeuPerfilRespostaSchema,
  TrocarMeuAvatarRespostaSchema,
  UsuarioAvatarPushSchema,
  type AvatarCodigo,
  type TipoAvatar,
  type UsuarioAvatarPush,
} from '../contracts';
import { auditar } from './auditoria';
import { aplicarTrocaNoBanco } from './avatar';

const UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const TODOS_PERFIS = ['vendedor', 'promotor', 'supervisor', 'gerente', 'analista', 'assistente', 'admin'] as const;

interface LinhaUsuarioPerfil {
  id: string;
  nome: string;
  email: string;
  perfil: string;
  perfil_nome: string | null;
  ultimo_acesso_em: string | null;
  filial_cadastro_id: string | null;
}

interface LinhaTenant {
  id: string;
  codigo: string | null;
  nome: string;
}

interface LinhaAvatar {
  tipo: TipoAvatar;
  avatar_codigo: AvatarCodigo | null;
  arquivo_id: string | null;
}

interface LinhaFilialVinculada {
  id: string;
  codigo: string;
  nome: string;
  cnpj: string | null;
  cidade: string | null;
  uf: string | null;
}

export const rotasDeMeuPerfil: RotaModulo[] = [
  {
    metodo: 'GET',
    caminho: 'eu/perfil',
    perfis: [...TODOS_PERFIS],
    carteira: 'nao_se_aplica',
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const u = (
          await db.query<LinhaUsuarioPerfil>(
            `select u.id, u.nome, u.email, u.perfil,
                    (select pf.nome
                       from plataforma.usuario_perfil up
                       join plataforma.perfil pf on pf.id = up.perfil_id and pf.deleted_at is null
                      where up.usuario_id = u.id and up.deleted_at is null
                      order by up.created_at desc
                      limit 1) as perfil_nome,
                    to_char(u.ultimo_login_em at time zone 'UTC', ${UTC}) as ultimo_acesso_em,
                    u.filial_cadastro_id
               from core.usuario u
              where u.id = $1 and u.deleted_at is null`,
            [ctx.usuario.id],
          )
        ).rows[0];
        if (!u) throw new ErroNaoEncontrado('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado. Entre novamente.');

        const t = (
          await db.query<LinhaTenant>('select id, codigo, nome from plataforma.tenant_da_sessao()')
        ).rows[0];
        if (!t) throw new ErroNaoEncontrado('TENANT_NAO_ENCONTRADO', 'Empresa não encontrada.');

        const av =
          (
            await db.query<LinhaAvatar>(
              'select tipo, avatar_codigo, arquivo_id from core.usuario_avatar where usuario_id = $1 and deleted_at is null order by alterado_em desc limit 1',
              [ctx.usuario.id],
            )
          ).rows[0] ?? { tipo: 'iniciais' as const, avatar_codigo: null, arquivo_id: null };

        const filiaisRows = (
          await db.query<LinhaFilialVinculada>(
            `select distinct f.id, f.codigo, f.nome, f.cnpj, f.cidade, f.uf, f.padrao
               from core.filial f
              where f.deleted_at is null
                and (
                  f.id = $2
                  or exists (
                    select 1 from core.usuario_filial uf
                     where uf.usuario_id = $1 and uf.filial_id = f.id and uf.deleted_at is null
                  )
                )
              order by (f.id = $2) desc, f.padrao desc, f.codigo, f.id`,
            [ctx.usuario.id, u.filial_cadastro_id],
          )
        ).rows;

        return MeuPerfilRespostaSchema.parse({
          id: u.id,
          nome: u.nome,
          email: u.email,
          perfil: u.perfil,
          perfil_nome: u.perfil_nome,
          ultimo_acesso_em: u.ultimo_acesso_em,
          empresa: { id: t.id, nome: t.nome, codigo: t.codigo ?? null },
          avatar: av,
          filiais: filiaisRows.map((f) => ({
            id: f.id,
            codigo: f.codigo,
            nome: f.nome,
            cnpj: f.cnpj,
            cidade: f.cidade,
            uf: f.uf,
            papel: f.id === u.filial_cadastro_id ? 'Principal' : 'Venda',
          })),
        });
      }),
  },
  {
    metodo: 'PUT',
    caminho: 'eu/avatar',
    superficie: 'bko',
    acao: 'acesso.bko',
    carteira: 'nao_se_aplica',
    corpo: UsuarioAvatarPushSchema,
    executar: async (ctx) => {
      const troca = ctx.corpo as UsuarioAvatarPush;
      if (troca.usuario_id !== ctx.usuario.id) {
        throw new ErroHttpModulo(403, 'FORA_DO_ESCOPO', 'Você só pode alterar a foto da sua própria conta.');
      }
      return ctx.comTenant(async (db, tx) => {
        const resultado = await aplicarTrocaNoBanco(db, tx, troca, {
          usuario_id: ctx.usuario.id,
          pode_trocar_outro: false,
          agora: ctx.agora(),
        });
        if (resultado !== 'ja_existia') {
          await auditar(db, ctx, {
            acao: 'usuario_avatar.trocar_proprio',
            entidade: 'usuario',
            entidadeId: ctx.usuario.id,
            antes: null,
            depois: { troca_id: troca.id, tipo: troca.tipo, resultado },
          });
        }
        ctx.log.info({ usuario_id: ctx.usuario.id, troca_id: troca.id, resultado }, 'avatar proprio atualizado');
        return TrocarMeuAvatarRespostaSchema.parse({
          id: troca.id,
          usuario_id: ctx.usuario.id,
          tipo: troca.tipo,
          avatar_codigo: troca.avatar_codigo,
          arquivo_id: troca.arquivo_id,
          resultado,
        });
      });
    },
  },
];
