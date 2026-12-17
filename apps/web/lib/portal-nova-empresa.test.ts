/**
 * Spec docs/design/telas/portal-config-enxuto.md §4 e §11 (ADR 0047): corpo e erros da "Nova empresa" com plano, contra o
 * `CriarEmpresaComPlanoSchema` do SDK; código da licença UF + 4 dígitos; formatos do portal num lugar só (RD-0263).
 */
import { describe, expect, it } from 'vitest';
import { CriarEmpresaComPlanoSchema, valorDaAssinatura } from '@macuxi/platform-sdk';

import { ErroPortal } from './portal-api';
import { codigoDaLicenca, diaCivil, FUSO_DA_UF, formatarTelefone, mascararCnpj, rotuloCurtoDoFuso, rotuloDoFuso } from './portal-formato';
import {
  codigoDaUf,
  codigoLivre,
  corpoDaNovaEmpresa,
  criarEstadoInicialAssistente,
  criarTravaDeEnvio,
  erroDoAdminNaApi,
  erroDoSubdominio,
  errosDaEtapa1,
  errosDaNovaEmpresa,
  errosDoAdmin,
  executarCriacaoEmpresaComPlano,
  guardarEmpresaCriada,
  montarEmailCorporativoFdv,
  montarFichaDoAssistente,
  normalizarSubdominio,
  normalizarUsuarioCorporativo,
  problemasDoPlano,
  retirarEmpresaCriada,
  semChaves,
  sugerirSubdominio,
  TEXTOS_ADMIN,
  TEXTOS_ASSISTENTE_EMPRESA,
  TEXTOS_NOVA_EMPRESA,
  type ChamarPortalFn,
  type FormNovaEmpresa,
} from './portal-nova-empresa';
import { planoExemplo } from './portal-planos.fixture';

const form: FormNovaEmpresa = {
  cnpj: '11.222.333/0001-81',
  razao_social: 'Distribuidora Uma Ltda',
  uf: 'AM',
  fuso: 'America/Manaus',
  escolha: { plano: 'pme', ciclo: 'mensal', adicionais: { promotor: '3', pesquisa: '10' }, teste: false },
  admin: { nome: 'Ana Souza', email: 'Ana@Uma.com.br', senha: 'Norte#2026' },
  pedido_id: '9a0c1e52-5c1e-4c4e-9a43-0000000000bb',
};

describe('formatos do portal (RD-0263)', () => {
  it('CNPJ, fuso longo e curto, código em maiúsculas, telefone e dia civil', () => {
    expect(mascararCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(mascararCnpj('112223')).toBe('11.222.3');
    expect(rotuloDoFuso('America/Manaus')).toBe('Manaus (AM, RR, RO) — UTC−4');
    expect(rotuloDoFuso('Europe/Lisbon')).toBe('Europe/Lisbon');
    expect(rotuloCurtoDoFuso('America/Manaus')).toBe('Manaus (UTC−4)');
    expect(rotuloCurtoDoFuso('America/Sao_Paulo')).toBe('São Paulo (UTC−3)');
    expect(rotuloCurtoDoFuso('Europe/Lisbon')).toBe('Europe/Lisbon');
    expect(FUSO_DA_UF.AM).toBe('America/Manaus');
    expect(FUSO_DA_UF.AC).toBe('America/Rio_Branco');
    expect(codigoDaLicenca('am4821')).toBe('AM4821');
    expect(formatarTelefone('92991234567')).toBe('(92) 99123-4567');
    expect(formatarTelefone(null)).toBe('');
    expect(diaCivil('2026-11-27')).toBe('27/11/2026');
  });
});

describe('código da licença (UF + 4 dígitos; migração 0068)', () => {
  it('sigla da UF e 4 dígitos com zeros à esquerda; passa no contrato', () => {
    expect(codigoDaUf('AM', 4821)).toBe('am4821');
    expect(codigoDaUf('rr', 7)).toBe('rr0007');
    expect(() => codigoDaUf('XX', 1)).toThrow(RangeError);
    expect(() => codigoDaUf('AM', 10_000)).toThrow(RangeError);
    expect(CriarEmpresaComPlanoSchema.parse(corpoDaNovaEmpresa(form, codigoDaUf('AM', 4821), true)).codigo).toBe('am4821');
  });
  it('o simular só libera o código com "criado" (outro = empresa que já existe)', () => {
    expect(codigoLivre({ resultado: 'criado' })).toBe(true);
    expect(codigoLivre({ resultado: 'atualizado' })).toBe(false);
    expect(codigoLivre({ resultado: 'sem_mudanca' })).toBe(false);
  });
});

describe('corpo da Nova empresa (§4, §11.3)', () => {
  it('sem módulos nem parâmetros; plano, ciclo, adicionais, teste e pedido_id; senha sem trim', () => {
    const c = CriarEmpresaComPlanoSchema.parse(corpoDaNovaEmpresa({ ...form, admin: { ...form.admin, senha: ' Norte#2026 ' } }, 'am4821', false));
    expect(c).toMatchObject({
      codigo: 'am4821',
      cnpj: '11222333000181',
      fuso: 'America/Manaus',
      simular: false,
      admin: { nome: 'Ana Souza', email: 'ana@uma.com.br', senha: ' Norte#2026 ' },
      assinatura: {
        plano: 'pme',
        ciclo: 'mensal',
        adicionais: [
          { adicional: 'promotor', quantidade: 3 },
          { adicional: 'pesquisa', quantidade: 10 },
        ],
        com_teste: false,
        pedido_id: form.pedido_id,
      },
    });
    expect(c).not.toHaveProperty('modulos');
    // o "Total" da tela é o mesmo que a API devolve em `valor` (RN-PLA-06)
    expect(valorDaAssinatura(planoExemplo('pme'), c.assinatura.adicionais, 'mensal').por_ciclo_centavos).toBe(153_700);
    expect(errosDaNovaEmpresa(form)).toEqual({});
  });
  it('erros por campo: UF, razão social, plano, quantidade e o administrador', () => {
    const e = errosDaNovaEmpresa({
      ...form,
      uf: '',
      razao_social: 'A',
      escolha: { plano: null, ciclo: 'mensal', adicionais: { promotor: '0' }, teste: false },
      admin: { nome: '', email: '', senha: '' },
    });
    expect(e).toEqual({
      uf: 'Escolha a UF.',
      razao_social: 'Informe a razão social, de 2 a 200 caracteres.',
      plano: 'Escolha o plano.',
      'adicional-promotor': 'Informe a quantidade.',
      'admin.nome': TEXTOS_ADMIN.nomeVazio,
      'admin.email': TEXTOS_ADMIN.emailVazio,
      'admin.senha': TEXTOS_ADMIN.senhaVazia,
    });
  });
  it('administrador: RN-CORE-32 pela regra do Core; nome curto e e-mail inválido em pt-BR', () => {
    expect(errosDoAdmin({ ...form.admin, senha: 'Norte2026' })['admin.senha']).toBe('Falta um caractere especial.');
    expect(errosDoAdmin({ nome: 'A', email: 'ana@', senha: 'Norte#2026' })).toEqual({ 'admin.nome': TEXTOS_ADMIN.nomeCurto, 'admin.email': TEXTOS_ADMIN.emailInvalido });
    expect(TEXTOS_ADMIN.passeASenha).toBe('Passe esta senha ao administrador.');
  });
  it('422: administrador (RN-CORE-34 no bloco, RN-CORE-32 no campo) e problemas do plano', () => {
    expect(erroDoAdminNaApi(new ErroPortal(422, 'RN-CORE-34', 'x'), '')).toEqual({ bloco: 'Informe o administrador da empresa.' });
    expect(erroDoAdminNaApi(new ErroPortal(422, 'RN-CORE-34', 'x', { campo: 'admin' }), '')).toEqual({ bloco: 'Informe o administrador da empresa.' });
    expect(erroDoAdminNaApi(new ErroPortal(422, 'RN-CORE-32', 'x', { faltas: ['numero', 'especial'] }), 'Senhaforte')).toEqual({ senha: 'Faltam um número e um caractere especial.' });
    expect(erroDoAdminNaApi(new ErroPortal(422, 'RN-CORE-32', 'A senha não pode ser igual ao e-mail.', { faltas: [] }), 'ana@empresa.com.br')).toEqual({ senha: 'A senha não pode ser igual ao e-mail.' });
    expect(erroDoAdminNaApi(new ErroPortal(422, 'PLANO_INATIVO', 'x'), '')).toBeNull();
    expect(erroDoAdminNaApi(new Error('x'), '')).toBeNull();
    expect(problemasDoPlano(new ErroPortal(422, 'PLANO_INATIVO', 'O plano Light não está mais à venda.', { problemas: [{ codigo: 'PLANO_INATIVO', mensagem: 'O plano Light não está mais à venda.' }] }))).toEqual([
      'O plano Light não está mais à venda.',
    ]);
    expect(problemasDoPlano(new ErroPortal(422, 'RN-CORE-31', 'x'))).toBeNull();
  });
  it('semChaves: tira só as chaves dadas, sem mudar o original', () => {
    const e = { cnpj: 'a', uf: 'b', 'admin.nome': 'c' };
    expect(semChaves(e, 'cnpj', 'admin.nome')).toEqual({ uf: 'b' });
    expect(semChaves(e)).toEqual(e);
    expect(e).toEqual({ cnpj: 'a', uf: 'b', 'admin.nome': 'c' });
  });
  it('sucesso: aviso uma vez, sem o código (já está no cabeçalho, RD-2614)', () => {
    expect(TEXTOS_NOVA_EMPRESA.criada).toBe('Empresa criada.');
    guardarEmpresaCriada('t1', 'am4821');
    expect(retirarEmpresaCriada('t1')).toBe('am4821');
    expect(retirarEmpresaCriada('t1')).toBeNull();
  });
});

describe('T-0252: subdomínio, ficha cadastral completa, modos de início e e-mail corporativo', () => {
  it('sugerirSubdominio, normalizarSubdominio e erroDoSubdominio respeitam reservados do SDK', () => {
    expect(sugerirSubdominio('Auto Peças Amazônia S/A')).toBe('auto-pecas-amazonia-s-a');
    for (const res of ['erp', 'mail', 'macuxi', 'referencia', 'plataforma']) {
      expect(sugerirSubdominio(res)).toBe('');
      expect(erroDoSubdominio(res)).toBe(TEXTOS_ASSISTENTE_EMPRESA.subdominioReservado);
    }
    expect(normalizarSubdominio('Norte--Peças 2026!')).toBe('norte-pecas2026');
    expect(erroDoSubdominio('')).toBeNull();
    expect(erroDoSubdominio('a')).toBe(TEXTOS_ASSISTENTE_EMPRESA.subdominioInvalido);
    expect(erroDoSubdominio('-norte')).toBe(TEXTOS_ASSISTENTE_EMPRESA.subdominioInvalido);
    expect(erroDoSubdominio('norte-')).toBe(TEXTOS_ASSISTENTE_EMPRESA.subdominioInvalido);
    expect(erroDoSubdominio('norte-pecas')).toBeNull();
  });

  it('errosDaEtapa1 valida Número obrigatório, CEP, IBGE, IE não isenta, e-mail fiscal, telefone e subdomínio reservado', () => {
    const base = {
      cnpj: '11.222.333/0001-81',
      estadoCnpj: 'encontrado' as const,
      situacao: 'ativa' as const,
      razao_social: 'Distribuidora Norte Ltda',
      uf: 'AM',
      fuso: 'America/Manaus',
    };
    expect(
      errosDaEtapa1({
        ...base,
        numero: '   ',
        slug_subdominio: 'macuxi',
        cep: '69050',
        municipio_ibge: '13026',
        ie_isento: false,
        inscricao_estadual: '1',
        email: 'invalido',
        telefone: '123',
      }),
    ).toMatchObject({
      numero: 'Informe o número do endereço (ou S/N).',
      slug_subdominio: TEXTOS_ASSISTENTE_EMPRESA.subdominioReservado,
      cep: 'CEP deve ter 8 dígitos.',
      municipio_ibge: 'Código IBGE deve ter 7 dígitos.',
      inscricao_estadual: expect.stringContaining('Inscrição estadual inválida'),
      email: 'Informe um e-mail fiscal válido.',
      telefone: expect.stringContaining('telefone válido'),
    });

    expect(
      errosDaEtapa1({
        ...base,
        numero: '1500',
        slug_subdominio: 'norte-pecas',
        cep: '69050-001',
        municipio_ibge: '1302603',
        ie_isento: true,
        inscricao_estadual: 'ISENTO',
        email: 'fiscal@norte.invalid',
        telefone: '(92) 99123-4567',
      }),
    ).toEqual({});
  });

  it('montarFichaDoAssistente mapeia IE ISENTO, IE numérica, vazia, CEP, IBGE, IM, porte, regime e CNAE', () => {
    const base = criarEstadoInicialAssistente('9a0c1e52-5c1e-4c4e-9a43-0000000000bb', {
      campos: {
        razao_social: 'Distribuidora Norte Ltda',
        nome_fantasia: 'Norte Peças',
        endereco: 'Av. Antiga',
        municipio: 'Manaus',
        uf: 'AM',
        telefone: '(92) 3234-5678',
        email: 'fiscal@norte.invalid',
      },
      ie_isento: true,
      inscricao_estadual: 'ISENTO',
      inscricao_municipal: '654321',
      cep: '69050-001',
      logradouro: 'Av. Constantino Nery',
      numero: '1500',
      complemento: 'Galpão 2',
      bairro: 'Chapada',
      municipio_ibge: '1302603',
      porte: 'EPP',
      regime_tributario: 'simples',
      cnaeCodigo: '4530-7/01',
      cnaeDescricao: 'Comércio por atacado de peças',
      situacao: 'ativa',
    });
    expect(montarFichaDoAssistente(base)).toEqual({
      nome_fantasia: 'Norte Peças',
      logradouro: 'Av. Constantino Nery',
      numero: '1500',
      complemento: 'Galpão 2',
      bairro: 'Chapada',
      municipio: 'Manaus',
      municipio_ibge: '1302603',
      uf: 'AM',
      cep: '69050001',
      telefone: '(92) 3234-5678',
      email: 'fiscal@norte.invalid',
      inscricao_estadual: 'ISENTO',
      inscricao_municipal: '654321',
      porte: 'EPP',
      regime_tributario: 'simples',
      cnae_principal: '4530-7/01',
      cnae_principal_descricao: 'Comércio por atacado de peças',
      situacao_cadastral: 'ativa',
    });

    expect(montarFichaDoAssistente({ ...base, ie_isento: false, inscricao_estadual: '041234567' }).inscricao_estadual).toBe('041234567');
    expect(montarFichaDoAssistente({ ...base, ie_isento: false, inscricao_estadual: '   ' }).inscricao_estadual).toBeNull();
  });

  it('corpoDaNovaEmpresa envia slug_subdominio, ficha, modo_inicio (ativa/teste_14_dias/piloto + bloqueio não-Master) e opções do admin válidos no SDK', () => {
    const ficha = montarFichaDoAssistente(
      criarEstadoInicialAssistente('9a0c1e52-5c1e-4c4e-9a43-0000000000bb', {
        ie_isento: true,
        cep: '69050-001',
        municipio_ibge: '1302603',
        inscricao_municipal: '12345',
      }),
    );
    const formCompleto: FormNovaEmpresa = {
      ...form,
      slug_subdominio: 'norte-pecas',
      ficha,
      escolha: { ...form.escolha, modo_inicio: 'teste_14_dias', teste: true },
      admin: { nome: 'Ana Souza', email: 'ana.souza', senha: 'Norte#2026', deve_trocar_senha: true, ativar_email_corporativo: true },
    };
    const parsedTeste = CriarEmpresaComPlanoSchema.parse(corpoDaNovaEmpresa(formCompleto, 'am4821', false, { podeUsarPiloto: true }));
    expect(parsedTeste).toMatchObject({
      slug_subdominio: 'norte-pecas',
      ficha: { inscricao_estadual: 'ISENTO', cep: '69050001', municipio_ibge: '1302603', inscricao_municipal: '12345' },
      assinatura: { modo_inicio: 'teste_14_dias', com_teste: true },
      admin: { email: 'ana.souza@norte-pecas.macuxifdv.com.br', deve_trocar_senha: true, ativar_email_corporativo: true },
    });

    const formPiloto: FormNovaEmpresa = { ...formCompleto, escolha: { ...form.escolha, modo_inicio: 'piloto', teste: false } };
    const parsedPilotoMaster = CriarEmpresaComPlanoSchema.parse(corpoDaNovaEmpresa(formPiloto, 'am4821', false, { podeUsarPiloto: true }));
    expect(parsedPilotoMaster.assinatura).toMatchObject({ modo_inicio: 'piloto', com_teste: false });

    const parsedPilotoSemPerm = CriarEmpresaComPlanoSchema.parse(corpoDaNovaEmpresa(formPiloto, 'am4821', false, { podeUsarPiloto: false }));
    expect(parsedPilotoSemPerm.assinatura).toMatchObject({ modo_inicio: 'ativa', com_teste: false });
  });

  it('montarEmailCorporativoFdv, normalizarUsuarioCorporativo e errosDoAdmin cobrem todas as regras da senha global (8+, letra, especial)', () => {
    expect(normalizarUsuarioCorporativo('Ana.Souza@outra.com')).toBe('ana.souza');
    expect(montarEmailCorporativoFdv('ana.souza', 'norte-pecas')).toBe('ana.souza@norte-pecas.macuxifdv.com.br');
    expect(montarEmailCorporativoFdv('ana@externo.com', 'norte-pecas')).toBe('ana@externo.com');
    expect(montarEmailCorporativoFdv('ana.souza', '')).toBe('ana.souza@macuxifdv.com.br');

    expect(errosDoAdmin({ nome: 'Ana Souza', email: 'ana.souza', senha: 'Ab#1' }, 'norte-pecas')['admin.senha']).toContain('8 caracteres');
    expect(errosDoAdmin({ nome: 'Ana Souza', email: 'ana.souza', senha: '1234567#' }, 'norte-pecas')['admin.senha']).toContain('letra');
    expect(errosDoAdmin({ nome: 'Ana Souza', email: 'ana.souza', senha: 'Abcdef12' }, 'norte-pecas')['admin.senha']).toContain('especial');
    expect(errosDoAdmin({ nome: 'Ana Souza', email: '.invalido', senha: 'Norte#2026' }, 'norte-pecas')['admin.email']).toBe(TEXTOS_ADMIN.emailInvalido);
    expect(errosDoAdmin({ nome: 'Ana Souza', email: 'ana.souza', senha: 'Norte#2026' }, 'norte-pecas')).toEqual({});
  });
});

describe('assistente em popup: trava de duplo clique e reserva de código (FDV-UI-04)', () => {
  it('bloqueia duplo clique concorrente no envio e libera após finalizar', async () => {
    const trava = criarTravaDeEnvio();
    let execucoes = 0;
    let liberar!: () => void;
    const espera = new Promise<void>((resolve) => {
      liberar = resolve;
    });

    const p1 = trava(async () => {
      execucoes += 1;
      await espera;
      return 'criada';
    });
    const p2 = trava(async () => {
      execucoes += 1;
      return 'duplicada';
    });

    liberar();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(execucoes).toBe(1);
    expect(r1).toBe('criada');
    expect(r2).toBeUndefined();

    const r3 = await trava(async () => {
      execucoes += 1;
      return 'nova-tentativa';
    });
    expect(execucoes).toBe(2);
    expect(r3).toBe('nova-tentativa');
  });

  it('sorteia código livre pela UF quando o campo código/slug fica vazio e recusa código manual já em uso', async () => {
    const codigosSimulados: string[] = [];
    const chamarSorteio: ChamarPortalFn = async (_caminho, opcoes) => {
      const corpo = opcoes?.corpo as { codigo: string; simular: boolean };
      if (corpo.simular) {
        codigosSimulados.push(corpo.codigo);
        return {
          tenant_id: null,
          codigo: corpo.codigo,
          resultado: codigosSimulados.length === 1 ? 'sem_mudanca' : 'criado',
          modulos_adicionados: [],
          parametros_gravados: [],
          avisos: [],
        } as never;
      }
      return {
        tenant_id: '0b6f1a52-5c1e-4c4e-9a43-000000000088',
        codigo: corpo.codigo,
        resultado: 'criado',
        modulos_adicionados: ['core'],
        parametros_gravados: [],
        avisos: [],
      } as never;
    };

    const numeros = [1001, 2002];
    const criada = await executarCriacaoEmpresaComPlano(form, {
      chamar: chamarSorteio,
      sortearNumero: () => numeros.shift() ?? 3003,
    });
    expect(codigosSimulados).toEqual(['am1001', 'am2002']);
    expect(criada.codigo).toBe('am2002');

    const chamarEmUso: ChamarPortalFn = async () =>
      ({
        tenant_id: null,
        codigo: 'am2290',
        resultado: 'sem_mudanca',
        modulos_adicionados: [],
        parametros_gravados: [],
        avisos: [],
      }) as never;

    await expect(
      executarCriacaoEmpresaComPlano({ ...form, codigo: 'am2290' }, { chamar: chamarEmUso, sortearNumero: () => 1 }),
    ).rejects.toMatchObject({ status: 409, codigo: 'CODIGO_EM_USO', message: TEXTOS_ASSISTENTE_EMPRESA.codigoEmUso });
  });
});
