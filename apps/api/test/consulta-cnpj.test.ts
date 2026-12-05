/**
 * ADR 0048: consulta de CNPJ do portal (`POST /v1/plataforma/cnpj`) sem rede: as fontes recebem um `buscar` falso com as
 * amostras reais da BrasilAPI e da CNPJá (formato de 14/11/2026). Cobre ordem das fontes, prazo, cache, 401/429/400 e log
 * sem dado pessoal.
 */
import { Writable } from 'node:stream';
import { ConsultaCnpjRespostaSchema, type AcessoPortalAutenticado } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { executarUfDoCnpj } from '../src/cli/uf-do-cnpj';
import { opcoesLogger } from '../src/config';
import { completarCepPelaRede, criarConsultaCnpj, daBrasilApi, daCnpja, fonteBrasilApi, fonteCnpja, type Buscar, type ConsultaCnpj, type FonteCnpj } from '../src/consulta-cnpj';
import { fontePlataformaNoBanco, type LinhaAuditoriaPlataforma } from '../src/plataforma';
import { bancoFalso, bancoPortalFalso, opcoesDeTeste } from './apoio';

const BB = '00000000000191';
const OUTRO = '11222333000181';

/** 200 da BrasilAPI (campos que usamos + QSA, que não pode sair). */
const BRASILAPI_BB = {
  cnpj: BB,
  razao_social: 'BANCO DO BRASIL SA',
  nome_fantasia: '',
  descricao_tipo_de_logradouro: 'QUADRA',
  logradouro: 'SAUN QUADRA 5 LOTE B TORRES I, II E III',
  numero: 'SN',
  complemento: 'ANDAR 1 A 16 SALA 101 A 1601',
  bairro: 'ASA NORTE',
  municipio: 'BRASILIA',
  uf: 'DF',
  cep: '70040912',
  situacao_cadastral: 2,
  descricao_situacao_cadastral: 'ATIVA',
  cnae_fiscal: 6422100,
  cnae_fiscal_descricao: 'Bancos múltiplos, com carteira comercial',
  ddd_telefone_1: '6134939002',
  ddd_telefone_2: '',
  email: 'secex@bb.com.br',
  qsa: [{ nome_socio: 'FULANO DE TAL', cnpj_cpf_do_socio: '***123456**' }],
};

/** 200 da CNPJá aberta. */
const CNPJA_OUTRO = {
  taxId: OUTRO,
  alias: 'Escola Caí',
  company: { name: 'ESCOLA DE IDIOMAS CAI LTDA', members: [{ person: { name: 'SOCIA X' } }] },
  status: { id: 2, text: 'Ativa' },
  address: { street: 'Rua Garibaldi', number: '1010', details: null, district: 'Centro', city: 'São Sebastião do Caí', state: 'RS', zip: '95760000' },
  phones: [{ area: '51', number: '36354333' }],
  emails: [{ address: 'contato@escola.com.br' }],
  mainActivity: { id: 8550301, text: 'Administração de caixas escolares' },
};

const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
const nunca: Buscar = (_url, init) =>
  new Promise((_, falha) => init.signal.addEventListener('abort', () => falha(new Error('abortado'))));

/** `buscar` falso por fonte, contando chamadas. */
function falso(resposta: (url: string) => Promise<Response> | Response) {
  const urls: string[] = [];
  const buscar: Buscar = async (url, init) => {
    urls.push(url);
    if (init.signal.aborted) throw new Error('abortado');
    return resposta(url);
  };
  return { buscar, urls };
}

describe('mapeamento das fontes (ADR 0048)', () => {
  it('BrasilAPI: tipo + logradouro, "" → null, CNAE com 7 dígitos, situação pelo código, sem QSA, passa no contrato', () => {
    const r = daBrasilApi(BB, BRASILAPI_BB);
    expect(r).toEqual({
      cnpj: BB,
      razao_social: 'BANCO DO BRASIL SA',
      nome_fantasia: null,
      endereco: { logradouro: 'QUADRA SAUN QUADRA 5 LOTE B TORRES I, II E III', numero: 'SN', complemento: 'ANDAR 1 A 16 SALA 101 A 1601', bairro: 'ASA NORTE' },
      municipio: 'BRASILIA',
      uf: 'DF',
      cep: '70040912',
      situacao_cadastral: 'ativa',
      cnae_principal: { codigo: '6422100', descricao: 'Bancos múltiplos, com carteira comercial' },
      telefone: '6134939002',
      email: 'secex@bb.com.br',
      fonte: 'brasilapi',
    });
    expect(ConsultaCnpjRespostaSchema.safeParse(r).success).toBe(true);
    expect(JSON.stringify(r)).not.toContain('FULANO');
  });

  it('BrasilAPI: não repete o tipo, CNAE curto ganha zero à esquerda, telefone/e-mail/UF inválidos viram null', () => {
    const r = daBrasilApi(BB, {
      ...BRASILAPI_BB,
      descricao_tipo_de_logradouro: 'RUA',
      logradouro: 'RUA GARIBALDI',
      cnae_fiscal: 111301,
      ddd_telefone_1: '123',
      email: 'sem-arroba',
      uf: 'EX',
      situacao_cadastral: 8,
    });
    expect(r).toMatchObject({ endereco: { logradouro: 'RUA GARIBALDI' }, cnae_principal: { codigo: '0111301' }, telefone: null, email: null, uf: null, situacao_cadastral: 'baixada' });
  });

  it('BrasilAPI fora do formato (sem razão social, situação desconhecida) = fonte fora', () => {
    expect(() => daBrasilApi(BB, { ...BRASILAPI_BB, razao_social: '' })).toThrow();
    expect(() => daBrasilApi(BB, { ...BRASILAPI_BB, situacao_cadastral: 99 })).toThrow();
    expect(() => daBrasilApi(BB, [])).toThrow();
  });

  it('CNPJá: endereço, telefone DDD + número, e-mail, situação, sem sócios, passa no contrato', () => {
    const r = daCnpja(OUTRO, CNPJA_OUTRO);
    expect(r).toEqual({
      cnpj: OUTRO,
      razao_social: 'ESCOLA DE IDIOMAS CAI LTDA',
      nome_fantasia: 'Escola Caí',
      endereco: { logradouro: 'Rua Garibaldi', numero: '1010', complemento: null, bairro: 'Centro' },
      municipio: 'São Sebastião do Caí',
      uf: 'RS',
      cep: '95760000',
      situacao_cadastral: 'ativa',
      cnae_principal: { codigo: '8550301', descricao: 'Administração de caixas escolares' },
      telefone: '5136354333',
      email: 'contato@escola.com.br',
      fonte: 'cnpja',
    });
    expect(ConsultaCnpjRespostaSchema.safeParse(r).success).toBe(true);
    expect(JSON.stringify(r)).not.toContain('SOCIA');
  });

  it('T-0237: BrasilAPI e CNPJá extraem e normalizam porte (MEI, ME, EPP, DEMAIS)', () => {
    expect(daBrasilApi(BB, { ...BRASILAPI_BB, porte: 'MICRO EMPRESA', opcao_pelo_mei: true }).porte).toBe('MEI');
    expect(daBrasilApi(BB, { ...BRASILAPI_BB, porte: 'MICRO EMPRESA' }).porte).toBe('ME');
    expect(daBrasilApi(BB, { ...BRASILAPI_BB, codigo_porte: 3 }).porte).toBe('EPP');
    expect(daBrasilApi(BB, { ...BRASILAPI_BB, porte: 'DEMAIS' }).porte).toBe('DEMAIS');
    expect(daCnpja(OUTRO, { ...CNPJA_OUTRO, company: { ...CNPJA_OUTRO.company, simei: { optant: true }, size: { id: 1, acronym: 'ME' } } }).porte).toBe('MEI');
    expect(daCnpja(OUTRO, { ...CNPJA_OUTRO, company: { ...CNPJA_OUTRO.company, size: { id: 3, acronym: 'EPP', text: 'Empresa de Pequeno Porte' } } }).porte).toBe('EPP');
    expect(daCnpja(OUTRO, { ...CNPJA_OUTRO, company: { ...CNPJA_OUTRO.company, size: { id: 5, text: 'Demais' } } }).porte).toBe('DEMAIS');
  });

  it('Paridade FDV=ERP: extrai regime_tributario, municipio_ibge, cnae_secundarios, situacao_cadastral_data, data_abertura e natureza_juridica', () => {
    const br = daBrasilApi(BB, {
      ...BRASILAPI_BB,
      opcao_pelo_mei: true,
      opcao_pelo_simples: true,
      codigo_municipio_ibge: 1302603,
      cnaes_secundarios: [{ codigo: 4721102, descricao: 'Padaria e confeitaria' }],
      data_situacao_cadastral: '2025-11-02',
      data_inicio_atividade: '2025-11-02',
      natureza_juridica: 'Empresário (Individual)',
    });
    expect(br).toMatchObject({
      porte: 'MEI',
      regime_tributario: 'mei',
      municipio_ibge: '1302603',
      cnae_secundarios: [{ codigo: '4721102', descricao: 'Padaria e confeitaria' }],
      situacao_cadastral_data: '2025-11-02',
      data_abertura: '2025-11-02',
      natureza_juridica: 'Empresário (Individual)',
    });
    const cn = daCnpja(OUTRO, {
      ...CNPJA_OUTRO,
      company: { ...CNPJA_OUTRO.company, simples: { optant: true }, nature: { id: 2062, text: 'Sociedade Empresária Limitada' } },
      address: { ...CNPJA_OUTRO.address, municipality: 4319505 },
      sideActivities: [{ id: 8599604, text: 'Treinamento em desenvolvimento profissional' }],
      statusDate: '2024-03-10',
      founded: '2020-01-15',
    });
    expect(cn).toMatchObject({
      regime_tributario: 'simples',
      municipio_ibge: '4319505',
      cnae_secundarios: [{ codigo: '8599604', descricao: 'Treinamento em desenvolvimento profissional' }],
      situacao_cadastral_data: '2024-03-10',
      data_abertura: '2020-01-15',
      natureza_juridica: 'Sociedade Empresária Limitada',
    });
  });
});

describe('criarConsultaCnpj: ordem, prazo e cache', () => {
  const montar = (b1: Buscar, b2: Buscar, extra: { prazoMs?: number; agora?: () => number } = {}) =>
    criarConsultaCnpj({ fontes: [fonteBrasilApi(b1), fonteCnpja(b2)], prazoMs: extra.prazoMs ?? 1_000, ...(extra.agora ? { agora: extra.agora } : {}) });

  it('DV inválido: nem chama a fonte', async () => {
    const f = falso(() => json(200, BRASILAPI_BB));
    const r = await montar(f.buscar, f.buscar).consultar('11.222.333/0001-82');
    expect(r.resultado).toBe('invalido');
    expect(f.urls).toEqual([]);
  });

  it('primária achou: só ela é chamada (aceita máscara)', async () => {
    const a = falso(() => json(200, BRASILAPI_BB));
    const b = falso(() => json(200, CNPJA_OUTRO));
    const r = await montar(a.buscar, b.buscar).consultar('00.000.000/0001-91');
    expect(r).toMatchObject({ resultado: 'ok', dados: { fonte: 'brasilapi', uf: 'DF' } });
    expect(a.urls).toEqual([`https://brasilapi.com.br/api/cnpj/v1/${BB}`]);
    expect(b.urls).toEqual([]);
  });

  it.each([
    ['500', () => json(500, { erro: 1 })],
    ['429', () => json(429, {})],
    ['JSON torto', () => new Response('<html>', { status: 200 })],
    ['rede', () => Promise.reject(new Error('ECONNRESET'))],
  ])('primária fora (%s) → reserva', async (_n, resp) => {
    const b = falso(() => json(200, CNPJA_OUTRO));
    const r = await montar(falso(resp).buscar, b.buscar).consultar(OUTRO);
    expect(r).toMatchObject({ resultado: 'ok', dados: { fonte: 'cnpja' } });
    expect(r.tentativas.map((t) => [t.fonte, t.resultado])).toEqual([['brasilapi', 'fora'], ['cnpja', 'ok']]);
    expect(b.urls).toEqual([`https://open.cnpja.com/office/${OUTRO}`]);
  });

  it('primária no prazo estourado → reserva (abort no sinal)', async () => {
    const r = await montar(nunca, falso(() => json(200, CNPJA_OUTRO)).buscar, { prazoMs: 20 }).consultar(OUTRO);
    expect(r).toMatchObject({ resultado: 'ok', dados: { fonte: 'cnpja' } });
  });

  it('primária 404 + reserva achou = ok pela cnpja (empresa recém-aberta)', async () => {
    const r = await montar(falso(() => json(404, { type: 'not_found' })).buscar, falso(() => json(200, CNPJA_OUTRO)).buscar).consultar(OUTRO);
    expect(r).toMatchObject({ resultado: 'ok', dados: { fonte: 'cnpja' } });
  });

  it('404 nas duas = não encontrado; 404 + reserva fora = não encontrado; as duas fora = fora', async () => {
    const n404 = () => json(404, { type: 'not_found' });
    const fora = () => json(503, {});
    expect((await montar(falso(n404).buscar, falso(n404).buscar).consultar(OUTRO)).resultado).toBe('nao_encontrado');
    expect((await montar(falso(n404).buscar, falso(fora).buscar).consultar(OUTRO)).resultado).toBe('nao_encontrado');
    expect((await montar(falso(fora).buscar, falso(fora).buscar).consultar(OUTRO)).resultado).toBe('fora');
  });

  it('cache: a 2ª consulta não chama a fonte; vence depois do TTL; "fora" não fica no cache', async () => {
    let t = 1_000_000;
    const a = falso(() => json(200, BRASILAPI_BB));
    const c = montar(a.buscar, a.buscar, { agora: () => t });
    await c.consultar(BB);
    const r2 = await c.consultar(BB);
    expect(r2).toMatchObject({ resultado: 'ok', cache: true });
    expect(a.urls).toHaveLength(1);
    t += 24 * 60 * 60 * 1000 + 1;
    await c.consultar(BB);
    expect(a.urls).toHaveLength(2);

    const fora = falso(() => json(500, {}));
    const c2 = montar(fora.buscar, fora.buscar);
    await c2.consultar(BB);
    await c2.consultar(BB);
    expect(fora.urls).toHaveLength(4);
  });

  it('não encontrado fica 1 h no cache', async () => {
    let t = 0;
    const a = falso(() => json(404, {}));
    const c = montar(a.buscar, a.buscar, { agora: () => t });
    await c.consultar(OUTRO);
    expect((await c.consultar(OUTRO)).cache).toBe(true);
    t += 60 * 60 * 1000 + 1;
    await c.consultar(OUTRO);
    expect(a.urls).toHaveLength(4);
  });

  it('pedidos simultâneos do mesmo CNPJ: uma chamada só', async () => {
    let soltar: () => void = () => undefined;
    const portao = new Promise<void>((ok) => (soltar = ok));
    const a = falso(async () => {
      await portao;
      return json(200, BRASILAPI_BB);
    });
    const c = montar(a.buscar, a.buscar);
    const ps = [c.consultar(BB), c.consultar('00.000.000/0001-91')];
    soltar();
    const rs = await Promise.all(ps);
    expect(rs.map((r) => r.resultado)).toEqual(['ok', 'ok']);
    expect(a.urls).toHaveLength(1);
  });
});

/**
 * MEI e CNPJ recente: a Receita devolve o CEP, o município e a UF, mas o logradouro (e às vezes o bairro) vem vazio. A API
 * completa pelo CEP só o que veio vazio (ADR 0075, item 5: preencher só os vazios; pesquisa de CEP da RN-CORE-75, BrasilAPI e
 * ViaCEP). Endereços e CEPs fictícios.
 */
const BRASILAPI_MEI = {
  ...BRASILAPI_BB,
  cnpj: OUTRO,
  razao_social: 'EMPRESA FICTICIA ME',
  descricao_tipo_de_logradouro: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  municipio: 'MANAUS',
  uf: 'AM',
  cep: '69000001',
  qsa: [],
};
const CEP_FICTICIO = { logradouro: 'Rua das Flores Ficticias', bairro: 'Bairro Ficticio', cidade: 'Outra Cidade', uf: 'PA' };

describe('endereço completado pelo CEP (ADR 0075, item 5; RN-CORE-75)', () => {
  const montarComCep = (corpo: unknown, completarCep: (cep: string) => Promise<typeof CEP_FICTICIO | null>, extra: { agora?: () => number; prazoCepMs?: number } = {}) => {
    const ceps: string[] = [];
    const a = falso(() => json(200, corpo));
    const c = criarConsultaCnpj({
      fontes: [fonteBrasilApi(a.buscar)],
      prazoMs: 1_000,
      completarCep: (cep) => {
        ceps.push(cep);
        return completarCep(cep);
      },
      ...extra,
    });
    return { c, ceps, urls: a.urls };
  };

  it('Receita sem logradouro e sem bairro + CEP achado: os dois vêm do CEP, como estão, e pelo_cep diz quais', async () => {
    const { c, ceps } = montarComCep(BRASILAPI_MEI, async () => CEP_FICTICIO);
    const r = await c.consultar(OUTRO);
    expect(ceps).toEqual(['69000001']);
    expect(r).toMatchObject({ resultado: 'ok', cache: false, cep_completado: 2 });
    if (r.resultado !== 'ok') throw new Error('esperava ok');
    expect(r.dados.endereco).toEqual({ logradouro: 'Rua das Flores Ficticias', numero: null, complemento: null, bairro: 'Bairro Ficticio' });
    expect(r.dados.pelo_cep).toEqual(['logradouro', 'bairro']);
    // o que a Receita trouxe não muda, mesmo diferente do CEP
    expect(r.dados).toMatchObject({ municipio: 'MANAUS', uf: 'AM', cep: '69000001', razao_social: 'EMPRESA FICTICIA ME' });
    expect(ConsultaCnpjRespostaSchema.safeParse(r.dados).success).toBe(true);
  });

  it('Receita sem município e UF: vêm do CEP (UF validada); campo vazio no CEP não preenche', async () => {
    const corpo = { ...BRASILAPI_MEI, municipio: '', uf: '', bairro: 'CENTRO' };
    const { c } = montarComCep(corpo, async () => ({ logradouro: '', bairro: 'Outro', cidade: 'Manaus', uf: 'AM' }));
    const r = await c.consultar(OUTRO);
    if (r.resultado !== 'ok') throw new Error('esperava ok');
    expect(r.dados).toMatchObject({ municipio: 'Manaus', uf: 'AM', endereco: { logradouro: null, bairro: 'CENTRO' }, pelo_cep: ['municipio', 'uf'] });
  });

  const semRetorno = async (): Promise<null> => null;
  const foraDoAr = (): Promise<null> => Promise.reject(new Error('ECONNRESET'));
  const semFim = (): Promise<null> => new Promise<null>(() => undefined);
  it.each([
    ['sem retorno', semRetorno],
    ['fora do ar', foraDoAr],
    ['prazo estourado', semFim],
  ] as const)('CEP %s: só o que veio da Receita, sem erro e sem pelo_cep', async (_n, completar) => {
    const { c, ceps } = montarComCep(BRASILAPI_MEI, completar, { prazoCepMs: 20 });
    const r = await c.consultar(OUTRO);
    expect(ceps).toHaveLength(1);
    expect(r).toMatchObject({ resultado: 'ok', cep_completado: 0 });
    if (r.resultado !== 'ok') throw new Error('esperava ok');
    expect(r.dados).toEqual(daBrasilApi(OUTRO, BRASILAPI_MEI));
    expect(r.dados).not.toHaveProperty('pelo_cep');
  });

  it('Receita com o endereço completo: nem chama o CEP', async () => {
    const { c, ceps } = montarComCep(BRASILAPI_BB, async () => CEP_FICTICIO);
    const r = await c.consultar(BB);
    expect(ceps).toEqual([]);
    if (r.resultado !== 'ok') throw new Error('esperava ok');
    expect(r.dados).toEqual(daBrasilApi(BB, BRASILAPI_BB));
    expect(r).not.toHaveProperty('cep_completado');
  });

  it('sem CEP na Receita: nem chama', async () => {
    const { c, ceps } = montarComCep({ ...BRASILAPI_MEI, cep: '' }, async () => CEP_FICTICIO);
    const r = await c.consultar(OUTRO);
    expect(ceps).toEqual([]);
    if (r.resultado !== 'ok') throw new Error('esperava ok');
    expect(r.dados.endereco.logradouro).toBeNull();
    expect(r.dados).not.toHaveProperty('pelo_cep');
  });

  it('cache: a 2ª consulta já vem completa e não chama a fonte nem o CEP de novo', async () => {
    const { c, ceps, urls } = montarComCep(BRASILAPI_MEI, async () => CEP_FICTICIO);
    await c.consultar(OUTRO);
    const r2 = await c.consultar(OUTRO);
    expect(r2).toMatchObject({ resultado: 'ok', cache: true, dados: { endereco: { logradouro: 'Rua das Flores Ficticias' }, pelo_cep: ['logradouro', 'bairro'] } });
    expect(ceps).toHaveLength(1);
    expect(urls).toHaveLength(1);
  });

  describe('completarCepPelaRede: BrasilAPI CEP primeiro, ViaCEP de reserva, leitores do Core', () => {
    const leitores = {
      cepDaBrasilApi: (o: unknown) => {
        const b = o as { street: string; neighborhood: string; city?: string; state: string };
        return b.city === undefined ? null : { logradouro: b.street, bairro: b.neighborhood, cidade: b.city, uf: b.state };
      },
      cepDoViaCep: (o: unknown) => {
        const b = o as { logradouro: string; bairro: string; localidade: string; uf: string; erro?: boolean };
        return b.erro ? null : { logradouro: b.logradouro, bairro: b.bairro, cidade: b.localidade, uf: b.uf };
      },
    };
    const BRASILAPI_CEP = { street: 'Rua A', neighborhood: 'B', city: 'Manaus', state: 'AM' };
    const VIACEP = { logradouro: 'Rua V', bairro: 'BV', localidade: 'Manaus', uf: 'AM' };

    it('BrasilAPI achou: ViaCEP não é chamado', async () => {
      const f = falso(() => json(200, BRASILAPI_CEP));
      expect(await completarCepPelaRede(leitores, f.buscar)('69000001')).toEqual({ logradouro: 'Rua A', bairro: 'B', cidade: 'Manaus', uf: 'AM' });
      expect(f.urls).toEqual(['https://brasilapi.com.br/api/cep/v1/69000001']);
    });

    it.each([
      ['404', () => json(404, {})],
      ['500', () => json(500, {})],
      ['rede', () => Promise.reject(new Error('ENOTFOUND'))],
    ])('BrasilAPI %s → ViaCEP', async (_n, resp) => {
      const f = falso((url) => (url.includes('viacep') ? json(200, VIACEP) : resp()));
      expect(await completarCepPelaRede(leitores, f.buscar)('69000001')).toMatchObject({ logradouro: 'Rua V' });
      expect(f.urls).toEqual(['https://brasilapi.com.br/api/cep/v1/69000001', 'https://viacep.com.br/ws/69000001/json/']);
    });

    it('as duas sem retorno ou no prazo estourado = null, sem lançar', async () => {
      expect(await completarCepPelaRede(leitores, falso(() => json(200, { erro: true })).buscar)('69000001')).toBeNull();
      expect(await completarCepPelaRede(leitores, nunca, 20)('69000001')).toBeNull();
    });
  });
});

const SA: AcessoPortalAutenticado = { tipo: 'super_admin', id: '5a000000-0000-4000-8000-000000000001', sessao_id: '5e000000-0000-4000-8000-000000000001' };
const CLI: AcessoPortalAutenticado = {
  tipo: 'admin_cliente',
  sessao_id: '5e000000-0000-4000-8000-000000000002',
  empresa: { tenant_id: '0a000000-0000-4000-8000-000000000001', usuario_id: '0b000000-0000-4000-8000-000000000001' },
};

function montarApp(fontes: FonteCnpj[], consulta?: ConsultaCnpj) {
  const auditoria: LinhaAuditoriaPlataforma[] = [];
  const linhas: string[] = [];
  const stream = new Writable({
    write(c: Buffer, _e, cb) {
      linhas.push(c.toString());
      cb();
    },
  });
  const app = createApp(
    opcoesDeTeste(undefined, {
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async (h) => (h['x-quem'] === 'sa' ? SA : h['x-quem'] === 'cli' ? CLI : null),
      plataforma: { ...fontePlataformaNoBanco, auditar: async (l) => void auditoria.push(l) },
      consultaCnpj: consulta ?? criarConsultaCnpj({ fontes, prazoMs: 1_000 }),
      logger: { ...opcoesLogger('trace'), stream },
    }),
  );
  return { app, auditoria, log: () => linhas.join('') };
}

const URL_ROTA = '/v1/plataforma/cnpj';

describe('POST /v1/plataforma/cnpj (ADR 0048)', () => {
  const fontesOk = () => [fonteBrasilApi(falso(() => json(200, BRASILAPI_BB)).buscar), fonteCnpja(falso(() => json(200, CNPJA_OUTRO)).buscar)];

  it('sem sessão do portal = 401', async () => {
    const { app } = montarApp(fontesOk());
    const r = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: BB } });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ codigo: 'NAO_AUTENTICADO' });
  });

  it('super-admin e admin do cliente = 200 no contrato; auditoria da requisição', async () => {
    const { app, auditoria } = montarApp(fontesOk());
    for (const quem of ['sa', 'cli']) {
      const r = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: '00.000.000/0001-91' }, headers: { 'x-quem': quem } });
      expect(r.statusCode, r.body).toBe(200);
      expect(ConsultaCnpjRespostaSchema.parse(r.json())).toMatchObject({ cnpj: BB, uf: 'DF', fonte: 'brasilapi' });
    }
    expect(auditoria).toMatchObject([
      { ator_tipo: 'super_admin', rota: URL_ROTA, status: 200 },
      { ator_tipo: 'admin_cliente', rota: URL_ROTA, status: 200 },
    ]);
  });

  it('DV errado = 400 CNPJ_INVALIDO sem chamar a fonte; campo extra ou sem cnpj = 400 VALIDACAO', async () => {
    const a = falso(() => json(200, BRASILAPI_BB));
    const { app } = montarApp([fonteBrasilApi(a.buscar)]);
    const h = { 'x-quem': 'sa' };
    const r1 = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: '11222333000182' }, headers: h });
    expect(r1.statusCode).toBe(400);
    expect(r1.json()).toMatchObject({ codigo: 'CNPJ_INVALIDO' });
    const r2 = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: BB, uf: 'RS' }, headers: h });
    expect(r2.statusCode).toBe(400);
    expect(r2.json()).toMatchObject({ codigo: 'VALIDACAO' });
    const r3 = await app.inject({ method: 'POST', url: URL_ROTA, payload: {}, headers: h });
    expect(r3.json()).toMatchObject({ codigo: 'VALIDACAO' });
    expect(a.urls).toEqual([]);
  });

  it('404 nas duas = 404 CNPJ_NAO_ENCONTRADO; as duas fora = 503 CNPJ_FONTE_FORA', async () => {
    const n404 = falso(() => json(404, {})).buscar;
    const r1 = await montarApp([fonteBrasilApi(n404), fonteCnpja(n404)]).app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: OUTRO }, headers: { 'x-quem': 'cli' } });
    expect(r1.statusCode).toBe(404);
    expect(r1.json()).toMatchObject({ codigo: 'CNPJ_NAO_ENCONTRADO' });
    const fora = falso(() => json(502, {})).buscar;
    const r2 = await montarApp([fonteBrasilApi(fora), fonteCnpja(fora)]).app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: OUTRO }, headers: { 'x-quem': 'cli' } });
    expect(r2.statusCode).toBe(503);
    expect(r2.json()).toMatchObject({ codigo: 'CNPJ_FONTE_FORA' });
  });

  it('limite por sessão: a 21ª consulta no minuto = 429 CNPJ_LIMITE com Retry-After; outra sessão segue', async () => {
    const { app } = montarApp(fontesOk());
    for (let i = 0; i < 20; i++) {
      const r = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: BB }, headers: { 'x-quem': 'sa' } });
      expect(r.statusCode).toBe(200);
    }
    const r = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: BB }, headers: { 'x-quem': 'sa' } });
    expect(r.statusCode).toBe(429);
    expect(r.json()).toMatchObject({ codigo: 'CNPJ_LIMITE' });
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    const outra = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: BB }, headers: { 'x-quem': 'cli' } });
    expect(outra.statusCode).toBe(200);
  });

  it('log sem dado pessoal: nem o CNPJ, nem e-mail, telefone ou razão social; só fonte, resultado e duração', async () => {
    const { app, log } = montarApp(fontesOk());
    const r = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: '00.000.000/0001-91' }, headers: { 'x-quem': 'sa' } });
    expect(r.statusCode).toBe(200);
    const texto = log();
    expect(texto).toContain('consulta de CNPJ');
    expect(texto).toContain('"fonte":"brasilapi"');
    for (const proibido of [BB, '00.000.000/0001-91', 'secex@bb.com.br', '6134939002', 'BANCO DO BRASIL']) expect(texto).not.toContain(proibido);
  });

  it('log do CEP completado: só se completou e quantos campos; nunca o CEP nem o endereço', async () => {
    const consulta = criarConsultaCnpj({
      fontes: [fonteBrasilApi(falso(() => json(200, BRASILAPI_MEI)).buscar)],
      prazoMs: 1_000,
      completarCep: async () => CEP_FICTICIO,
    });
    const { app, log } = montarApp([], consulta);
    const r = await app.inject({ method: 'POST', url: URL_ROTA, payload: { cnpj: OUTRO }, headers: { 'x-quem': 'sa' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ pelo_cep: ['logradouro', 'bairro'] });
    const texto = log();
    expect(texto).toContain('"cep_completado":true');
    expect(texto).toContain('"cep_campos":2');
    for (const proibido of [OUTRO, '69000001', 'Flores', 'Bairro Ficticio', 'MANAUS', 'FICTICIA']) expect(texto).not.toContain(proibido);
  });
});

describe('CLI uf-do-cnpj (uso único: UF das empresas sem código UF+4)', () => {
  const rodar = async (args: string[], b1: Buscar, b2: Buscar) => {
    const saida: string[] = [];
    const erro: string[] = [];
    const codigo = await executarUfDoCnpj(args, {
      consulta: criarConsultaCnpj({ fontes: [fonteBrasilApi(b1), fonteCnpja(b2)], prazoMs: 1_000 }),
      saida: (l) => saida.push(l),
      erro: (l) => erro.push(l),
    });
    return { codigo, saida, erro };
  };
  const ok = falso(() => json(200, CNPJA_OUTRO)).buscar;
  const n404 = falso(() => json(404, {})).buscar;
  const fora = falso(() => json(500, {})).buscar;

  it('imprime só cnpj, uf e fonte', async () => {
    const r = await rodar(['11.222.333/0001-81'], n404, ok);
    expect(r).toEqual({ codigo: 0, saida: ['{"cnpj":"11222333000181","uf":"RS","fonte":"cnpja"}'], erro: [] });
  });

  it('inválido = 2, não encontrado = 3, fontes fora = 4, sem UF = 5, uso errado = 2', async () => {
    expect((await rodar(['11222333000182'], ok, ok)).codigo).toBe(2);
    expect((await rodar([OUTRO], n404, n404)).codigo).toBe(3);
    expect((await rodar([OUTRO], fora, fora)).codigo).toBe(4);
    const exterior = falso(() => json(200, { ...CNPJA_OUTRO, address: { ...CNPJA_OUTRO.address, state: 'EX' } })).buscar;
    expect((await rodar([OUTRO], n404, exterior)).codigo).toBe(5);
    expect((await rodar([], ok, ok)).codigo).toBe(2);
  });
});

describe('POST /v1/core/empresa/cadastro/receita', () => {
  const tenantA = '0a000000-0000-4000-8000-000000000011';
  const tenantB = '0a000000-0000-4000-8000-000000000012';
  const usuario = '0b000000-0000-4000-8000-000000000001';
  const url = '/v1/core/empresa/cadastro/receita';

  const montarRotaTenant = (consultados: string[] = []) => {
    const banco = bancoFalso().banco;
    return createApp(opcoesDeTeste(undefined, {
      banco: {
        ...banco,
        comTenant: (tenantId, fn) => banco.comTenant(tenantId, (db) => fn({
          query: <R>(sql: string, args?: unknown[]) => sql.includes('dados_da_empresa_atual()')
            ? Promise.resolve({ rows: [{ cnpj: tenantId === tenantA ? BB : OUTRO }] as R[], rowCount: 1 })
            : db.query<R>(sql, args),
        })),
      },
      autenticar: async (h) => {
        if (!h['x-teste-conta']) return null;
        return { tenant_id: h['x-teste-conta'] === 'b' ? tenantB : tenantA, id: usuario, perfil: h['x-teste-conta'] === 'restrita' ? 'vendedor' : 'admin' };
      },
      consultaCnpj: { consultar: async (cnpj) => {
        consultados.push(cnpj);
        return { resultado: 'ok', dados: daBrasilApi(cnpj, { ...BRASILAPI_BB, cnpj }), cache: false, tentativas: [] };
      } },
    }));
  };

  it('consulta só o cadastro do tenant autenticado e recusa número informado ou sessão sem permissão', async () => {
    const consultados: string[] = [];
    const app = montarRotaTenant(consultados);
    try {
      expect((await app.inject({ method: 'POST', url })).statusCode).toBe(401);
      expect((await app.inject({ method: 'POST', url, headers: { 'x-teste-conta': 'restrita' } })).statusCode).toBe(403);
      const a = { 'x-teste-conta': 'a', 'x-macuxi-tenant': tenantB };
      expect((await app.inject({ method: 'POST', url, headers: a, payload: { cnpj: OUTRO } })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: `${url}?tenant_id=${tenantB}`, headers: a })).statusCode).toBe(400);
      expect(consultados).toEqual([]);
      const primeiro = await app.inject({ method: 'POST', url, headers: a });
      expect(primeiro.statusCode).toBe(200);
      expect(primeiro.json().cnpj).toBe(BB);
      expect(primeiro.headers['cache-control']).toContain('no-store');
      const segundo = await app.inject({ method: 'POST', url, headers: { 'x-teste-conta': 'b' } });
      expect(segundo.json().cnpj).toBe(OUTRO);
      expect(consultados).toEqual([BB, OUTRO]);
    } finally {
      await app.close();
    }
  });

  it('limite por tenant e usuário: a 21ª consulta no minuto = 429 CNPJ_LIMITE com Retry-After; outro tenant segue', async () => {
    const app = montarRotaTenant();
    try {
      for (let i = 0; i < 20; i++) {
        const r = await app.inject({ method: 'POST', url, headers: { 'x-teste-conta': 'a' } });
        expect(r.statusCode).toBe(200);
      }
      const bloqueado = await app.inject({ method: 'POST', url, headers: { 'x-teste-conta': 'a' } });
      expect(bloqueado.statusCode).toBe(429);
      expect(bloqueado.json()).toMatchObject({ codigo: 'CNPJ_LIMITE', detalhes: { retry_after_s: expect.any(Number) } });
      expect(Number(bloqueado.headers['retry-after'])).toBeGreaterThan(0);
      const outro = await app.inject({ method: 'POST', url, headers: { 'x-teste-conta': 'b' } });
      expect(outro.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
