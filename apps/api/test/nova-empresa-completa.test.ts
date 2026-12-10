/**
 * T-0252 (Paridade 1:1 com ERP T-0240): criação completa de empresa sem código manual,
 * subdomínio único, ficha completa (endereço + Receita + nome fantasia) e modos de início.
 */
import {
  fusoSugeridoPorUf,
  gerarCodigoEmpresaAutomatico,
  type AcessoPortalAutenticado,
  type Plano,
} from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ErroHttp } from '../src/erros';
import type { EntradaAssinatura, FontePlanosPortal } from '../src/planos-portal';
import {
  fontePlataformaNoBanco,
  type EntradaProvisionarPlataforma,
  type FontePlataforma,
  type SenhaDoPortal,
} from '../src/plataforma';
import { bancoFalso, bancoPortalFalso, opcoesDeTeste } from './apoio';

const SA: AcessoPortalAutenticado = {
  tipo: 'super_admin',
  id: '5a000000-0000-4000-8000-000000000001',
  sessao_id: '5e000000-0000-4000-8000-000000000001',
};
const NOVA = '0a000000-0000-4000-8000-0000000000bb';
const PEDIDO = '9b000000-0000-4000-8000-000000000022';

const PRO: Plano = {
  id: '9a000000-0000-4000-8000-000000000010',
  codigo: 'profissional',
  nome: 'Profissional',
  ordem: 2,
  preco_mensal_centavos: 59_000,
  licencas: { vendedor: 10, gestor: 2, bko: 3, promotor: 0 },
  modulos: ['catalogo', 'vendedor', 'gestor'],
  adicionais: [],
  meses_gratis_anual: 2,
  dias_teste: 14,
  ativo: true,
};

const senhaPortal: SenhaDoPortal = {
  normalizarEmail: (e) => e.trim().toLowerCase(),
  validar: () => null,
  hash: async () => '$argon2id$v=19$m=19456,t=2,p=1$c2Fs$HASH',
  gerarTemporaria: () => 'Tmp#Senha2026x',
};

describe('T-0252: cadastro completo de empresa no portal FDV', () => {
  it('gera código determinístico a partir de UF + CNPJ e sugere fuso pela UF', () => {
    expect(fusoSugeridoPorUf('AM')).toBe('America/Manaus');
    expect(fusoSugeridoPorUf('SP')).toBe('America/Sao_Paulo');
    expect(fusoSugeridoPorUf('AC')).toBe('America/Rio_Branco');
    const c1 = gerarCodigoEmpresaAutomatico('AM', '11.222.333/0001-81');
    const c2 = gerarCodigoEmpresaAutomatico('am', '11222333000181');
    expect(c1).toMatch(/^am\d{4}$/);
    expect(c1).toBe(c2);
  });

  it('cria empresa sem código manual, grava subdomínio, ficha, nome fantasia e piloto', async () => {
    const provisionados: EntradaProvisionarPlataforma[] = [];
    const subdominios: string[] = [];
    const fichas: Record<string, string | null>[] = [];
    const fantasias: string[] = [];
    const assinaturas: EntradaAssinatura[] = [];

    const plataforma: FontePlataforma = {
      ...fontePlataformaNoBanco,
      auditar: async () => undefined,
      provisionar: async (_q, entrada) => {
        provisionados.push(entrada);
        return {
          tenant_id: NOVA,
          resultado: 'criado',
          modulos_adicionados: entrada.modulos.map((m) => m.modulo),
          parametros_gravados: [],
          avisos: [],
          admin: 'criado',
        };
      },
      definirSubdominio: async (_q, _t, slug) => {
        subdominios.push(slug);
        return { slug_subdominio: slug };
      },
      gravarFichaEmpresa: async (_q, _t, dados) => {
        fichas.push(dados);
        return dados;
      },
      gravarNomeFantasia: async (_q, _t, nome) => {
        fantasias.push(nome);
        return { nome_fantasia: nome };
      },
    };
    const fontePlanos: FontePlanosPortal = {
      listar: async () => ({ itens: [PRO] }),
      gravarAssinatura: async (_sid, _t, e) => {
        assinaturas.push(e);
        return { resultado: 'criada', teste_ate: e.teste_ate };
      },
      assinatura: async () => null,
      trocar: async () => ({ resultado: 'trocada', modulos_ligados: [] }),
    };

    const app = createApp(
      opcoesDeTeste(undefined, {
        banco: bancoFalso().banco,
        bancoPortal: bancoPortalFalso().banco,
        autenticarPortal: async () => SA,
        plataforma,
        senhaPortal,
        fontePlanos,
        planosPortal: true,
        consultaCnpj: {
          consultar: async () => ({
            resultado: 'ok',
            cache: false,
            tentativas: [],
            dados: {
              cnpj: '11222333000181',
              razao_social: 'DISTRIBUIDORA NORTE LTDA',
              nome_fantasia: 'Distribuidora Norte',
              situacao_cadastral: 'ativa',
              situacao_cadastral_data: '2020-01-01',
              data_abertura: '2020-01-01',
              porte: 'EPP',
              natureza_juridica: 'Sociedade Empresária Limitada',
              cnae_principal: { codigo: '4530701', descricao: 'Comércio por atacado de peças' },
              cnae_secundarios: [],
              regime_tributario: 'simples',
              endereco: {
                logradouro: 'AV CONSTANTINO NERY',
                numero: '1500',
                complemento: 'SALA 2',
                bairro: 'CHAPADA',
              },
              municipio: 'MANAUS',
              municipio_ibge: '1302603',
              uf: 'AM',
              cep: '69050001',
              telefone: '9232001000',
              email: 'fiscal@norte.example',
              fonte: 'brasilapi',
            },
          }),
        },
      }),
    );

    const res = await app.inject({
      method: 'POST',
      url: '/v1/plataforma/empresas-com-plano',
      payload: {
        slug_subdominio: 'norte-pecas',
        razao_social: 'DISTRIBUIDORA NORTE LTDA',
        cnpj: '11.222.333/0001-81',
        fuso: 'America/Manaus',
        ficha: {
          nome_fantasia: 'Distribuidora Norte',
          logradouro: 'AV CONSTANTINO NERY',
          numero: '1500',
          bairro: 'CHAPADA',
          municipio: 'MANAUS',
          municipio_ibge: '1302603',
          uf: 'AM',
          cep: '69050-001',
          telefone: '(92) 3234-5678',
          inscricao_estadual: 'ISENTO',
          porte: 'EPP',
          regime_tributario: 'simples',
          cnae_principal: '45.30-7-01',
        },
        admin: {
          nome: 'Gestor Teste',
          email: 'gestor@norte-pecas.macuxifdv.com.br',
          senha: 'Senha#2026',
          deve_trocar_senha: true,
          ativar_email_corporativo: true,
        },
        assinatura: {
          plano: 'profissional',
          ciclo: 'anual',
          adicionais: [],
          modo_inicio: 'piloto',
          com_teste: false,
          pedido_id: PEDIDO,
        },
      },
    });

    expect(res.statusCode).toBe(201);
    const corpo = res.json();
    expect(corpo.codigo).toMatch(/^am\d{4}$/);
    expect(corpo.slug_subdominio).toBe('norte-pecas');
    expect(provisionados[0]?.codigo).toBe(corpo.codigo);
    expect(subdominios).toEqual(['norte-pecas']);
    expect(fantasias).toEqual(['Distribuidora Norte']);
    expect(fichas[0]?.cep).toBe('69050001');
    expect(fichas[0]?.telefone).toBe('9232345678');
    expect(fichas[0]?.cnae_principal).toBe('4530701');
    expect(fichas[0]?.inscricao_estadual).toBe('ISENTO');
    expect(assinaturas[0]).toMatchObject({ plano: 'profissional', ciclo: 'anual', paga: true, teste_ate: null });
    await app.close();
  });

  it('retorna 409 SUBDOMINIO_EM_USO quando subdomínio colide', async () => {
    const plataforma: FontePlataforma = {
      ...fontePlataformaNoBanco,
      auditar: async () => undefined,
      provisionar: async () => ({
        tenant_id: NOVA,
        resultado: 'criado',
        modulos_adicionados: ['core', 'integracao', 'catalogo', 'vendedor', 'gestor'],
        parametros_gravados: [],
        avisos: [],
        admin: 'criado',
      }),
      definirSubdominio: async () => {
        throw new ErroHttp(409, 'SUBDOMINIO_EM_USO', 'Este subdomínio já está em uso por outra empresa.', {
          campo: 'slug_subdominio',
        });
      },
    };
    const fontePlanos: FontePlanosPortal = {
      listar: async () => ({ itens: [PRO] }),
      gravarAssinatura: async () => ({ resultado: 'criada', teste_ate: null }),
      assinatura: async () => null,
      trocar: async () => ({ resultado: 'trocada', modulos_ligados: [] }),
    };

    const app = createApp(
      opcoesDeTeste(undefined, {
        banco: bancoFalso().banco,
        bancoPortal: bancoPortalFalso().banco,
        autenticarPortal: async () => SA,
        plataforma,
        senhaPortal,
        fontePlanos,
        planosPortal: true,
      }),
    );

    const res = await app.inject({
      method: 'POST',
      url: '/v1/plataforma/empresas-com-plano',
      payload: {
        slug_subdominio: 'norte-pecas',
        razao_social: 'DISTRIBUIDORA NORTE LTDA',
        cnpj: '11.222.333/0001-81',
        fuso: 'America/Manaus',
        admin: { nome: 'Gestor Teste', email: 'gestor@norte-pecas.macuxifdv.com.br', senha: 'Senha#2026' },
        assinatura: { plano: 'profissional', ciclo: 'mensal', adicionais: [], pedido_id: PEDIDO },
      },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().erro?.codigo ?? res.json().codigo).toBe('SUBDOMINIO_EM_USO');
    await app.close();
  });
});
