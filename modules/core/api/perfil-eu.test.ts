import { describe, expect, it, vi } from 'vitest';
import type { ClienteBanco, ContextoRota } from '@macuxi/platform-sdk';
import { moduloApi } from './index';
import { rotasDeMeuPerfil } from './perfil-eu';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const OUTRO_ID = '00000000-0000-4000-8000-000000000002';
const TENANT_ID = '00000000-0000-4000-8000-000000000010';
const FILIAL_1 = '00000000-0000-4000-8000-000000000101';
const FILIAL_2 = '00000000-0000-4000-8000-000000000102';
const TROCA_ID = '00000000-0000-4000-8000-000000000201';
const ARQUIVO_ID = '00000000-0000-4000-8000-000000000301';

const getPerfil = rotasDeMeuPerfil.find((r) => r.metodo === 'GET' && r.caminho === 'eu/perfil')!;
const putAvatar = rotasDeMeuPerfil.find((r) => r.metodo === 'PUT' && r.caminho === 'eu/avatar')!;

function criarCtx(db: ClienteBanco, corpo: unknown = {}) {
  const registrarArquivo = vi.fn().mockResolvedValue(undefined);
  const ctx = {
    usuario: { id: USER_ID, tenant_id: TENANT_ID, perfil: 'admin' as const },
    params: {},
    query: {},
    corpo,
    agora: () => new Date('2026-12-04T20:00:00.000Z'),
    fuso: () => 'America/Manaus',
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    comTenant: async <T,>(fn: (d: ClienteBanco, tx: { registrarArquivo: typeof registrarArquivo }) => Promise<T>) => fn(db, { registrarArquivo }),
  } as unknown as ContextoRota;
  return { ctx, registrarArquivo };
}

describe('GET /v1/core/eu/perfil e PUT /v1/core/eu/avatar (T-0229)', () => {
  it('devolve dados da conta, avatar atual e tabela de filiais vinculadas (Principal e Venda)', async () => {
    const db = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('from core.usuario u')) {
          return {
            rows: [
              {
                id: USER_ID,
                nome: 'Alexandre Silva',
                email: 'alexandre@empresa.com.br',
                perfil: 'admin',
                perfil_nome: 'Administrador',
                ultimo_acesso_em: '2026-12-04T19:30:00.000000Z',
                filial_cadastro_id: FILIAL_1,
              },
            ],
          };
        }
        if (sql.includes('plataforma.tenant_da_sessao')) {
          return { rows: [{ id: TENANT_ID, codigo: 'AM0001', nome: 'BAP Autoparts' }] };
        }
        if (sql.includes('from core.usuario_avatar')) {
          return { rows: [{ tipo: 'foto', avatar_codigo: null, arquivo_id: ARQUIVO_ID }] };
        }
        if (sql.includes('from core.filial f')) {
          return {
            rows: [
              { id: FILIAL_1, codigo: '01', nome: 'Matriz Manaus', cnpj: '12345678000199', cidade: 'Manaus', uf: 'AM' },
              { id: FILIAL_2, codigo: '02', nome: 'Filial Boa Vista', cnpj: '12345678000270', cidade: 'Boa Vista', uf: 'RR' },
            ],
          };
        }
        return { rows: [] };
      }),
    } as unknown as ClienteBanco;

    const { ctx } = criarCtx(db);
    const resp = await getPerfil.executar(ctx);
    expect(resp).toEqual({
      id: USER_ID,
      nome: 'Alexandre Silva',
      email: 'alexandre@empresa.com.br',
      perfil: 'admin',
      perfil_nome: 'Administrador',
      ultimo_acesso_em: '2026-12-04T19:30:00.000000Z',
      empresa: { id: TENANT_ID, nome: 'BAP Autoparts', codigo: 'AM0001' },
      avatar: { tipo: 'foto', avatar_codigo: null, arquivo_id: ARQUIVO_ID },
      filiais: [
        { id: FILIAL_1, codigo: '01', nome: 'Matriz Manaus', cnpj: '12345678000199', cidade: 'Manaus', uf: 'AM', papel: 'Principal' },
        { id: FILIAL_2, codigo: '02', nome: 'Filial Boa Vista', cnpj: '12345678000270', cidade: 'Boa Vista', uf: 'RR', papel: 'Venda' },
      ],
    });
  });

  it('PUT eu/avatar recusa trocar foto de outro usuário com 403 FORA_DO_ESCOPO', async () => {
    const db = { query: vi.fn() } as unknown as ClienteBanco;
    const { ctx } = criarCtx(db, {
      id: TROCA_ID,
      usuario_id: OUTRO_ID,
      tipo: 'iniciais',
      avatar_codigo: null,
      arquivo_id: null,
      alterado_em: '2026-12-04T20:00:00.000Z',
    });
    await expect(putAvatar.executar(ctx)).rejects.toMatchObject({ status: 403, codigo: 'FORA_DO_ESCOPO' });
  });

  it('PUT eu/avatar registra foto própria e aciona registrarArquivo com finalidade avatar', async () => {
    const db = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('from core.usuario where id')) return { rows: [{ '?column?': 1 }] };
        return { rows: [] };
      }),
    } as unknown as ClienteBanco;
    const { ctx, registrarArquivo } = criarCtx(db, {
      id: TROCA_ID,
      usuario_id: USER_ID,
      tipo: 'foto',
      avatar_codigo: null,
      arquivo_id: ARQUIVO_ID,
      alterado_em: '2026-12-04T20:00:00.000Z',
    });

    const resp = await putAvatar.executar(ctx);
    expect(resp).toEqual({
      id: TROCA_ID,
      usuario_id: USER_ID,
      tipo: 'foto',
      avatar_codigo: null,
      arquivo_id: ARQUIVO_ID,
      resultado: 'aplicada',
    });
    expect(registrarArquivo).toHaveBeenCalledWith(
      expect.objectContaining({ id: ARQUIVO_ID, finalidade: 'avatar', entidade: 'usuario_avatar', tipo: 'image/jpeg' }),
    );
  });

  it('registra PUT /v1/core/eu/avatar com acao acesso.bko no moduloApi (ADR 0004)', () => {
    const put = moduloApi.rotas?.find((r) => r.metodo === 'PUT' && r.caminho === 'eu/avatar');
    expect(put).toMatchObject({ acao: 'acesso.bko', superficie: 'bko', carteira: 'nao_se_aplica' });
  });
});
