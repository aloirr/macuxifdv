/**
 * Dados da empresa no portal (ADR 0075; R-20261124-090942 item 04): o cartão em branco no que não está preenchido (o endereço numa linha), a
 * Receita preenchendo SÓ os campos vazios, a conferência com o schema do SDK antes de enviar e o 422 por campo. O modo falso
 * responde como a API (403 fora da empresa, 422 com `detalhes.problemas`, idempotente).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConsultaCnpjResposta, type DadosCadastraisEmpresa } from '@macuxi/platform-sdk';

import { ErroPortal, lerErroDaApi } from './portal-api';
import {
  alternarIsentoInscricaoEstadualPortal,
  aplicarCepNoFormulario,
  cadastroIndisponivel,
  CAMPOS_CADASTRO,
  contarCamposAlterados,
  corpoDoCadastro,
  errosDaApi,
  formularioDoCadastro,
  formularioMudou,
  linhaDoEndereco,
  linhasDaLeitura,
  linhasDoCadastro,
  preencherVazios,
  textoCamposAlterados,
  TEXTOS_CADASTRO,
} from './portal-cadastro';
import { responderFalso, zerarModoFalso } from './portal-falso';
import { ROTAS_PORTAL } from './portal-rotas';
import type { SessaoPortal } from './portal-sessao';

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';

const dados = (x: Partial<DadosCadastraisEmpresa> = {}): DadosCadastraisEmpresa => ({
  tenant_id: TENANT,
  cnpj: '11222333000181',
  razao_social: 'Distribuidora Uma Ltda',
  nome_fantasia: 'Uma',
  logradouro: null,
  numero: null,
  complemento: null,
  bairro: null,
  municipio: null,
  uf: null,
  cep: null,
  telefone: '9236330000',
  email: null,
  inscricao_estadual: null,
  porte: null,
  atualizado_em: '2026-11-01T12:00:00.000Z',
  ...x,
});

const receita: ConsultaCnpjResposta = {
  cnpj: '11222333000181',
  razao_social: 'DISTRIBUIDORA UMA LTDA',
  nome_fantasia: 'UMA',
  endereco: { logradouro: 'Av. Djalma Batista', numero: '1200', complemento: null, bairro: 'Chapada' },
  municipio: 'Manaus',
  uf: 'AM',
  cep: '69050010',
  situacao_cadastral: 'ativa',
  cnae_principal: null,
  telefone: '9232320000',
  email: 'contato@uma.com.br',
  fonte: 'brasilapi',
};

describe('cartão (só leitura)', () => {
  it('as 14 linhas na ordem da tela; o que não está preenchido fica em branco; CNPJ, CEP e telefone com máscara', () => {
    const l = linhasDoCadastro(dados({ cep: '69050010', porte: 'EPP' }));
    expect(l.map((x) => x.rotulo)).toEqual(['CNPJ', 'Inscrição estadual', 'Porte', 'Razão social', 'Nome fantasia', 'Logradouro', 'Número', 'Complemento', 'Bairro', 'Município', 'UF', 'CEP', 'Telefone', 'E-mail']);
    const v = Object.fromEntries(l.map((x) => [x.campo, x.valor]));
    expect(v).toMatchObject({ cnpj: '11.222.333/0001-81', cep: '69050-010', telefone: '(92) 3633-0000', logradouro: '', email: '', inscricao_estadual: '', porte: 'EPP — Empresa de Pequeno Porte' });
  });
  it('empresa antiga sem CNPJ: a linha fica em branco', () => {
    expect(linhasDoCadastro(dados({ cnpj: null }))[0]).toEqual({ campo: 'cnpj', rotulo: 'CNPJ', valor: '' });
  });
  it('no cartão, o endereço numa linha só, no lugar do logradouro; os 7 campos saem', () => {
    expect(linhasDaLeitura(dados()).map((x) => x.rotulo)).toEqual(['CNPJ', 'Inscrição estadual', 'Porte', 'Razão social', 'Nome fantasia', 'Endereço', 'Telefone', 'E-mail']);
  });
  it('linhaDoEndereco: "Rua, nº · complemento · bairro · município/UF · CEP"; o que falta sai; tudo vazio = em branco', () => {
    const cheio = { logradouro: 'Rua X', numero: '100', complemento: 'Sala 2', bairro: 'Chapada', municipio: 'Manaus', uf: 'AM' as const, cep: '69000000' };
    expect(linhaDoEndereco(dados(cheio))).toBe('Rua X, 100 · Sala 2 · Chapada · Manaus/AM · 69000-000');
    expect(linhaDoEndereco(dados({ ...cheio, numero: null, complemento: '  ', municipio: null }))).toBe('Rua X · Chapada · AM · 69000-000');
    expect(linhaDoEndereco(dados())).toBe('');
  });
});

describe('preencherVazios (Receita Federal, ADR 0075 §5)', () => {
  it('preenche só os vazios (ou só com espaços); o que já está digitado fica; a inscrição estadual não vem da Receita e o porte MEI trava regime SIMEI', () => {
    const atual = { ...formularioDoCadastro(dados()), numero: '  ', bairro: 'Centro', email: 'eu@uma.com.br' };
    const consultadoEm = '2026-12-05T14:00:00.000Z';
    const r = preencherVazios(atual, { ...receita, porte: 'MEI' }, consultadoEm);
    expect(r.formulario).toEqual({
      razao_social: 'Distribuidora Uma Ltda',
      logradouro: 'Av. Djalma Batista',
      numero: '1200',
      complemento: '',
      bairro: 'Centro',
      municipio: 'Manaus',
      municipio_ibge: '',
      uf: 'AM',
      cep: '69050-010',
      telefone: '(92) 3633-0000',
      email: 'eu@uma.com.br',
      inscricao_estadual: '',
      porte: 'MEI',
      regime_tributario: 'mei',
      cnae_principal: '',
      cnae_principal_descricao: '',
      cnae_secundarios: '',
      situacao_cadastral: 'Ativa',
      situacao_cadastral_data: '',
      data_abertura: '',
      natureza_juridica: '',
      receita_consultada_em: consultadoEm,
    });
    expect(r.preenchidos).toEqual(['logradouro', 'numero', 'municipio', 'uf', 'cep', 'porte', 'regime_tributario', 'situacao_cadastral']);
    expect(atual.logradouro).toBe('');
  });
  it('nada vazio que a Receita tenha: nenhum campo muda', () => {
    const consultadoEm = '2026-12-05T14:00:00.000Z';
    const cheio = preencherVazios(formularioDoCadastro(dados()), receita, consultadoEm).formulario;
    expect(preencherVazios(cheio, receita, consultadoEm)).toEqual({ formulario: cheio, preenchidos: [], peloCep: false });
    expect(TEXTOS_CADASTRO.preenchidos(1)).toBe('1 campo preenchido com os dados da Receita. Confira e salve.');
    expect(TEXTOS_CADASTRO.preenchidos(5)).toBe('5 campos preenchidos com os dados da Receita. Confira e salve.');
  });
});

describe('T-0237: checkbox Isento da Inscrição estadual no Superadmin', () => {
  it('marca ISENTO preservando o número anterior e restaura ao desmarcar', () => {
    const m = alternarIsentoInscricaoEstadualPortal('04.123.456-7', '', true);
    expect(m).toEqual({ inscricao_estadual: 'ISENTO', ultimoNumerico: '04.123.456-7' });
    const d = alternarIsentoInscricaoEstadualPortal(m.inscricao_estadual, m.ultimoNumerico, false);
    expect(d).toEqual({ inscricao_estadual: '04.123.456-7', ultimoNumerico: '04.123.456-7' });
    expect(alternarIsentoInscricaoEstadualPortal('isento', '', false)).toEqual({ inscricao_estadual: '', ultimoNumerico: '' });
  });
});

describe('endereço completado pelo CEP (T-0213; ADR 0075 §5; pesquisa de CEP da RN-CORE-75)', () => {
  // MEI ou CNPJ recente: a Receita sem logradouro e bairro; a API completou pelo CEP
  const comCep: ConsultaCnpjResposta = { ...receita, endereco: { logradouro: 'Rua Fictícia do CEP', numero: '10', complemento: null, bairro: 'Bairro Fictício' }, pelo_cep: ['logradouro', 'bairro'] };
  it('logradouro e bairro vindos do CEP: o aviso diz "Endereço completado pelo CEP"', () => {
    const p = preencherVazios(formularioDoCadastro(dados()), comCep);
    expect(p.formulario).toMatchObject({ logradouro: 'Rua Fictícia do CEP', bairro: 'Bairro Fictício' });
    expect(p.peloCep).toBe(true);
    expect(TEXTOS_CADASTRO.preenchidos(p.preenchidos.length, p.peloCep)).toBe('8 campos preenchidos com os dados da Receita. Endereço completado pelo CEP. Confira e salve.');
    expect(TEXTOS_CADASTRO.preenchidos(1, true)).toBe('1 campo preenchido com os dados da Receita. Endereço completado pelo CEP. Confira e salve.');
  });
  it('sem `pelo_cep` (ou vazio): o aviso como antes', () => {
    expect(preencherVazios(formularioDoCadastro(dados()), receita).peloCep).toBe(false);
    expect(preencherVazios(formularioDoCadastro(dados()), { ...receita, pelo_cep: [] }).peloCep).toBe(false);
  });
  it('campo já digitado não muda, mesmo estando em `pelo_cep`', () => {
    const p = preencherVazios({ ...formularioDoCadastro(dados()), logradouro: 'Rua Digitada', bairro: 'Bairro Digitado' }, comCep);
    expect(p.formulario).toMatchObject({ logradouro: 'Rua Digitada', bairro: 'Bairro Digitado' });
    expect(p.preenchidos).not.toContain('logradouro');
    expect(p.preenchidos).not.toContain('bairro');
  });
  it('a frase só entra se algum campo foi de fato preenchido pelo CEP', () => {
    const p = preencherVazios({ ...formularioDoCadastro(dados()), logradouro: 'Rua Digitada', bairro: 'Bairro Digitado' }, comCep);
    expect(p.preenchidos.length).toBeGreaterThan(0);
    expect(p.peloCep).toBe(false);
    expect(TEXTOS_CADASTRO.preenchidos(p.preenchidos.length, p.peloCep)).not.toContain('CEP');
    const so1 = preencherVazios({ ...formularioDoCadastro(dados()), logradouro: 'Rua Digitada' }, comCep);
    expect(so1.peloCep).toBe(true);
  });
});

describe('gravar', () => {
  it('corpo do PUT: as chaves normalizadas (vazio = null, só dígitos, UF e porte maiúsculas) e Número obrigatório', () => {
    const f = { ...formularioDoCadastro(dados({ numero: '100' })), cep: '69050-010', uf: 'am', email: ' Contato@Uma.com.br ', inscricao_estadual: '04.123.456-7', porte: 'epp' };
    const c = corpoDoCadastro(f);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(Object.keys(c.corpo).sort()).toEqual([...CAMPOS_CADASTRO].sort());
    expect(c.corpo).toMatchObject({ numero: '100', cep: '69050010', uf: 'AM', telefone: '9236330000', email: 'contato@uma.com.br', inscricao_estadual: '041234567', porte: 'EPP', logradouro: null });
  });
  it('formato inválido ou Número em branco: a frase embaixo de cada campo, antes de enviar', () => {
    const c = corpoDoCadastro({ ...formularioDoCadastro(dados()), razao_social: '', cep: '123', email: 'sem-arroba' });
    expect(c.ok).toBe(false);
    if (c.ok) return;
    expect(c.erros).toEqual({
      razao_social: 'Informe a razão social.',
      numero: 'Informe o número do endereço (ou S/N).',
      cep: 'CEP inválido: use os 8 números.',
      email: 'E-mail inválido.',
    });
  });
  it('mudou: ignora espaços nas pontas', () => {
    const lido = formularioDoCadastro(dados());
    expect(formularioMudou({ ...lido, razao_social: ' Distribuidora Uma Ltda ' }, lido)).toBe(false);
    expect(formularioMudou({ ...lido, bairro: 'Centro' }, lido)).toBe(true);
  });
  it('422 CADASTRO_EMPRESA_INVALIDO → erro por campo; outro erro → null; 503 sem a 0102 e rota ausente = indisponível', () => {
    const e = new ErroPortal(422, 'CADASTRO_EMPRESA_INVALIDO', 'Confira.', { problemas: [{ caminho: 'corpo.uf', mensagem: 'UF inválida: use a sigla, ex.: AM.' }, { caminho: 'corpo.xyz', mensagem: 'x' }] });
    expect(errosDaApi(e)).toEqual({ uf: 'UF inválida: use a sigla, ex.: AM.' });
    expect(errosDaApi(new ErroPortal(403, 'PERFIL_SEM_ACESSO', 'x'))).toBeNull();
    expect(cadastroIndisponivel(new ErroPortal(503, 'CADASTRO_EMPRESA_INDISPONIVEL', 'x'))).toBe(true);
    expect(cadastroIndisponivel(new ErroPortal(404, 'NAO_ENCONTRADO', 'x'))).toBe(true);
    expect(cadastroIndisponivel(new ErroPortal(404, 'TENANT_NAO_ENCONTRADO', 'x'))).toBe(false);
  });
});

class Memoria implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe('modo falso (como a API)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { sessionStorage: new Memoria() });
    zerarModoFalso();
  });
  afterEach(() => vi.unstubAllGlobals());

  const entrar = async (email: string) => (await (await responderFalso('POST', ROTAS_PORTAL.login, { email, senha: 'Senha#Forte2026' }, {})).json()) as SessaoPortal;
  const pedir = (s: SessaoPortal, metodo: string, tenant: string, corpo?: unknown) => responderFalso(metodo, ROTAS_PORTAL.cadastroDaEmpresa(tenant), corpo, { Authorization: `Bearer ${s.token}` });

  it('admin do cliente lê e grava a própria empresa; outra = 403; 422 por campo; regravar igual não muda', async () => {
    const s = await entrar('admin@uma.com.br');
    const lido = (await (await pedir(s, 'GET', TENANT)).json()) as DadosCadastraisEmpresa;
    expect(lido).toMatchObject({ cnpj: '11222333000181', razao_social: 'Distribuidora Uma Ltda', logradouro: null, telefone: '9236330000' });
    expect((await pedir(s, 'GET', '0b6f1a52-5c1e-4c4e-9a43-000000000002')).status).toBe(403);

    const corpo = { ...formularioDoCadastro(lido), cep: '1' };
    const r = await pedir(s, 'PUT', TENANT, corpo);
    expect(r.status).toBe(422);
    expect(errosDaApi(lerErroDaApi(422, await r.json()))).toEqual({ cep: 'CEP inválido: use os 8 números.' });

    const ok = corpoDoCadastro({ ...formularioDoCadastro(lido), numero: '100', bairro: 'Chapada' });
    if (!ok.ok) throw new Error('corpo');
    const gravado = (await (await pedir(s, 'PUT', TENANT, ok.corpo)).json()) as DadosCadastraisEmpresa;
    expect(gravado.bairro).toBe('Chapada');
    const de_novo = (await (await pedir(s, 'PUT', TENANT, ok.corpo)).json()) as DadosCadastraisEmpresa;
    expect(de_novo.atualizado_em).toBe(gravado.atualizado_em);
    // CNPJ e nome fantasia não entram no PUT
    expect((await pedir(s, 'PUT', TENANT, { ...ok.corpo, cnpj: '11222333000181' })).status).toBe(422);
  });

  it('time da Macuxi grava qualquer empresa; a razão social nova vai à lista de empresas', async () => {
    const s = await entrar('time@macuxi.com.br');
    const lido = (await (await pedir(s, 'GET', TENANT)).json()) as DadosCadastraisEmpresa;
    const ok = corpoDoCadastro({ ...formularioDoCadastro(lido), numero: 'S/N', razao_social: 'Distribuidora Uma S.A.' });
    if (!ok.ok) throw new Error('corpo');
    expect((await pedir(s, 'PUT', TENANT, ok.corpo)).status).toBe(200);
    const lista = (await (await responderFalso('GET', ROTAS_PORTAL.empresas, undefined, { Authorization: `Bearer ${s.token}` })).json()) as { itens: { id: string; razao_social: string }[] };
    expect(lista.itens.find((x) => x.id === TENANT)?.razao_social).toBe('Distribuidora Uma S.A.');
  });

  it('T-0236: GET /portal/cep no modo falso valida 8 dígitos, trata 404/503 e aplica CEP no formulário sem gravar', async () => {
    const s = await entrar('time@macuxi.com.br');
    const auth = { Authorization: `Bearer ${s.token}` };
    expect((await responderFalso('GET', `${ROTAS_PORTAL.cep}?cep=123`, undefined, auth)).status).toBe(422);
    expect((await responderFalso('GET', `${ROTAS_PORTAL.cep}?cep=00000000`, undefined, auth)).status).toBe(404);
    expect((await responderFalso('GET', `${ROTAS_PORTAL.cep}?cep=99999999`, undefined, auth)).status).toBe(503);

    const ok = await responderFalso('GET', `${ROTAS_PORTAL.cep}?cep=69053000`, undefined, auth);
    expect(ok.status).toBe(200);
    const cepDados = (await ok.json()) as { logradouro: string; bairro: string; cidade: string; uf: string };
    expect(cepDados).toEqual({ logradouro: 'Avenida Constantino Nery', bairro: 'Chapada', cidade: 'Manaus', uf: 'AM' });

    const inicial = { ...formularioDoCadastro(dados()), cep: '69053000' };
    const preenchido = aplicarCepNoFormulario(inicial, cepDados);
    expect(preenchido).toMatchObject({
      cep: '69053-000',
      logradouro: 'Avenida Constantino Nery',
      bairro: 'Chapada',
      municipio: 'Manaus',
      uf: 'AM',
    });
    expect(contarCamposAlterados(preenchido, formularioDoCadastro(dados()), false)).toBe(5);
    expect(contarCamposAlterados(preenchido, formularioDoCadastro(dados()), true)).toBe(6);
    expect(textoCamposAlterados(0)).toBe('');
    expect(textoCamposAlterados(1)).toBe('1 campo alterado');
    expect(textoCamposAlterados(5)).toBe('5 campos alterados');
  });
});
