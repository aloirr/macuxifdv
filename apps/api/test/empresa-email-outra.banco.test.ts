/**
 * POST /v1/plataforma/empresas × Postgres real (ADR 0078, D2 e D4; RN-CORE-32): o admin inicial com o e-mail do admin de outra
 * empresa bate no índice global core.usuario_email_global_uk dentro da sa_provisionar_tenant. A API responde 409
 * USUARIO_EMAIL_EM_OUTRA_EMPRESA com a frase do Core, e a empresa nova não fica gravada (a transação volta inteira).
 * Cada execução cria a própria empresa e a apaga no fim (excluir_tenant). Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { AcessoPortalAutenticado } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp, criarBancoPortal } from '../src/banco';
import type { ConsultaCnpj } from '../src/consulta-cnpj';

const HASH = '$argon2id$v=19$m=1,t=1,p=1$b3V0cm8$b3V0cm9oYXNo';
const CNPJ = '11222333000181';

// Receita falsa (sem rede): CNPJ sempre ATIVO
const receita: ConsultaCnpj = {
  consultar: async (cnpj) => ({
    resultado: 'ok',
    cache: false,
    tentativas: [],
    dados: {
      cnpj,
      razao_social: 'EMPRESA TESTE LTDA',
      nome_fantasia: null,
      endereco: { logradouro: 'RUA A', numero: '1', complemento: null, bairro: 'CENTRO' },
      municipio: 'MANAUS',
      uf: 'AM',
      cep: '69000000',
      situacao_cadastral: 'ativa',
      cnae_principal: null,
      telefone: null,
      email: null,
      fonte: 'brasilapi',
    },
  }),
};

describe.skipIf(semBanco())('API × Postgres: admin inicial com e-mail de outra empresa (ADR 0078)', () => {
  let app: pg.Pool;
  let admin: pg.Pool;
  let portal: pg.Pool;
  const sufixo = randomUUID().slice(0, 8);
  const codigoA = `email-a-${sufixo}`;
  const codigoB = `email-b-${sufixo}`;
  const email = `admin.${sufixo}@cliente.exemplo`;
  let quem: AcessoPortalAutenticado;

  beforeAll(async () => {
    app = new pg.Pool({ connectionString: banco().urlApp, max: 2 });
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 1 });
    portal = new pg.Pool({ connectionString: banco().urlPortal!, max: 2 });
    const sa = (
      await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
        JSON.stringify({ acao: 'criar', email: `operador.${sufixo}@macuxi.exemplo`, nome: 'Operador e-mail', senha_hash: HASH }),
      ])
    ).rows[0]!.r;
    const abriu = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id }),
    ]);
    quem = { tipo: 'super_admin', id: sa.super_admin_id, sessao_id: abriu.rows[0]!.sessao_id };
  });

  afterAll(async () => {
    for (const codigo of [codigoA, codigoB]) {
      const t = (await admin?.query<{ id: string }>('select id from plataforma.tenant where codigo = $1', [codigo]))?.rows[0]?.id;
      if (!t) continue;
      await admin.query("update plataforma.tenant set status = 'encerrado' where id = $1", [t]);
      await admin.query('select * from plataforma.excluir_tenant($1, $2)', [t, codigo]);
    }
    await Promise.all([app?.end(), admin?.end(), portal?.end()]);
  });

  it('a primeira empresa cria o admin (201); a segunda com o mesmo e-mail = 409 com a frase do Core e não fica gravada', async () => {
    const api = createApp({
      banco: criarBancoApp(app),
      bancoPortal: criarBancoPortal(portal),
      autenticarPortal: async (h) => (h['x-quem'] === 'sa' ? quem : null),
      consultaCnpj: receita,
    });
    try {
      const corpo = (codigo: string, emailAdmin: string) => ({
        codigo,
        razao_social: 'Empresa Teste Ltda',
        cnpj: CNPJ,
        modulos: [{ modulo: 'catalogo' }],
        admin: { email: emailAdmin, nome: 'Admin Teste', senha: 'Macuxi#2026' },
      });
      const a = await api.inject({ method: 'POST', url: '/v1/plataforma/empresas', headers: { 'x-quem': 'sa' }, payload: corpo(codigoA, email) });
      expect([a.statusCode, a.json().admin], a.body).toEqual([201, 'criado']);

      // mesmo e-mail, com outra caixa e espaços: o índice compara lower(btrim(email))
      const b = await api.inject({ method: 'POST', url: '/v1/plataforma/empresas', headers: { 'x-quem': 'sa' }, payload: corpo(codigoB, ` ${email.toUpperCase()} `) });
      expect([b.statusCode, b.json().codigo, b.json().mensagem, b.json().detalhes], b.body).toEqual([
        409,
        'USUARIO_EMAIL_EM_OUTRA_EMPRESA',
        'Este e-mail já está em uso em outra empresa. Use outro e-mail.',
        { campo: 'admin.email' },
      ]);
      expect(b.body.toLowerCase()).not.toContain(email);
      expect((await admin.query('select 1 from plataforma.tenant where codigo = $1', [codigoB])).rowCount).toBe(0);
    } finally {
      await api.close();
    }
  });
});
