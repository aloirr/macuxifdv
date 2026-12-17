/**
 * FDV-UI-04 / T-0252 (`Plataforma → Empresas → + Nova empresa`):
 * Testes abrangentes do assistente em popup amplo (`JanelaNovaEmpresa`, 960 px) sobre `ListaEmpresas`:
 * 1. Abertura do popup sobre `ListaEmpresas` preservando a lista ao fundo, a busca e suporte a URL direta (`?novo=1` e `/config/empresas/nova`);
 * 2. Navegação entre as 3 etapas preservando 100% dos valores digitados ao avançar e voltar (CNPJ, MEI, razão social > 60 chars,
 *    IE isento, subdomínio corporativo sem código manual, plano/adicionais/ciclo/modo de início Master-only e admin inicial);
 * 3. Confirmação de descarte ao fechar com dados digitados (`Descartar as alterações?`) e fechamento direto sem dados;
 * 4. Criação bem-sucedida via `POST /v1/plataforma/empresas-com-plano` sem navegar para fora (`router.push` não chamado),
 *    fechando o popup, exibindo aviso `role="status"` e destacando a empresa recém-criada (`--mx-cor-nevoa` + filete lateral + selo `Nova`);
 * 5. Bloqueio de duplo clique no envio e ordem F12 dos botões no rodapé fixo único em todas as 3 etapas (inclusive fallback legado).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { acaoAoFechar, TEXTOS_JANELA } from '@macuxi/ui/web';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ErroPortal } from '@/lib/portal-api';
import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';
import {
  assistenteAlterado,
  avancarEtapaAssistente,
  criarEstadoInicialAssistente,
  erroDoCodigoOpcional,
  errosDaEtapa1,
  executarCriacaoEmpresaComPlano,
  normalizarCodigoSlug,
  porteDaConsulta,
  TEXTOS_ASSISTENTE_EMPRESA,
  voltarEtapaAssistente,
  type ChamarPortalFn,
  type EstadoAssistenteNovaEmpresa,
  type FormNovaEmpresa,
} from '@/lib/portal-nova-empresa';
import { PLANOS_EXEMPLO } from '@/lib/portal-planos.fixture';
import { CAMINHO_NOVA_EMPRESA, CAMINHO_NOVA_EMPRESA_POPUP, urlPedeNovaEmpresa } from '@/lib/portal-sessao';

const routerPush = vi.hoisted(() => vi.fn());
const routerReplace = vi.hoisted(() => vi.fn());
const sessaoSim = vi.hoisted(() => ({
  tipo: 'super_admin' as 'super_admin' | 'admin_cliente',
  perfil_plataforma: 'superadmin' as 'superadmin' | 'administrador' | 'consulta_equipe',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
}));

vi.mock('./base', async (original) => {
  const real = await original<typeof import('./base')>();
  return {
    ...real,
    useSessaoPortal: () => ({
      tipo: sessaoSim.tipo,
      token: 'tok',
      expira_em: '2026-12-08T12:00:00.000Z',
      sessao_expira_em: '2026-12-08T18:00:00.000Z',
      empresa: null,
      empresas: [],
      usuario: { nome: 'Time Macuxi', perfil: null, cargo: null },
    }),
  };
});

const { CHAVE_PLANOS } = await import('./seletor-plano');
const { CHAVE_EMPRESAS, ehEmpresaRecemCriada, ListaEmpresas, TelaNovaEmpresa } = await import('./tela-empresas');

const RAZAO_LONGA_MEI =
  'JOSE ALBERTO DA SILVA FERREIRA COMERCIO ATACADISTA E DISTRIBUIDORA DE PECAS AUTOMOTIVAS MEI 12345678901';

const EMPRESAS_BASE: EmpresaResumo[] = [
  {
    id: '0b6f1a52-5c1e-4c4e-9a43-000000000001',
    codigo: 'am2290',
    razao_social: 'Mercantil Rio Branco Ltda',
    cnpj: '11222333000181',
    plano: 'PME',
    em_teste: false,
    status: 'ativo',
    criada_em: '2026-11-01T12:00:00.000Z',
    fuso: 'America/Manaus',
    modulos: [{ modulo: 'core', licencas: null }],
  },
  {
    id: '0b6f1a52-5c1e-4c4e-9a43-000000000002',
    codigo: 'rr4410',
    razao_social: 'Atacado Norte Distribuidora Ltda',
    cnpj: '22333444000192',
    plano: 'Enterprise',
    em_teste: true,
    status: 'ativo',
    criada_em: '2026-11-10T12:00:00.000Z',
    fuso: 'America/Boa_Vista',
    modulos: [{ modulo: 'core', licencas: null }],
  },
];

function renderComCache(
  no: ReactNode,
  { empresas = EMPRESAS_BASE, semPlanos = false }: { empresas?: EmpresaResumo[]; semPlanos?: boolean } = {},
): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  qc.setQueryData(CHAVE_EMPRESAS, empresas);
  qc.setQueryData(['portal', 'sessao-ativa', sessaoSim.tipo, 'Time Macuxi'], {
    tipo: sessaoSim.tipo,
    perfil_plataforma: sessaoSim.perfil_plataforma,
    empresa_atual: null,
  });
  if (semPlanos) {
    qc.getQueryCache()
      .build(qc, { queryKey: CHAVE_PLANOS })
      .setState({ status: 'error', error: new ErroPortal(404, 'NAO_ENCONTRADO', 'Rota não encontrada.'), fetchStatus: 'idle' });
  } else {
    qc.setQueryData(CHAVE_PLANOS, PLANOS_EXEMPLO);
  }
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{no}</QueryClientProvider>);
}

function estadoPreenchido(parcial: Partial<EstadoAssistenteNovaEmpresa> = {}): EstadoAssistenteNovaEmpresa {
  return criarEstadoInicialAssistente('9a0c1e52-5c1e-4c4e-9a43-0000000000bb', {
    cnpj: '11.222.333/0001-81',
    estadoCnpj: 'encontrado',
    situacao: 'ativa',
    campos: {
      razao_social: RAZAO_LONGA_MEI,
      nome_fantasia: 'Auto Peças Amazônia',
      endereco: 'Av. Djalma Batista, 1000 · Chapada · 69050-010',
      municipio: 'Manaus',
      uf: 'AM',
      telefone: '(92) 99123-4567',
      email: 'contato@autopecas.com.br',
    },
    slug_subdominio: 'norte-pecas',
    numero: '1000',
    cnae: '4530-7/03 · Comércio a varejo de peças e acessórios',
    porte: 'MEI',
    ie_isento: true,
    inscricao_estadual: 'ISENTO',
    fuso: 'America/Manaus',
    escolha: { plano: 'pme', ciclo: 'mensal', adicionais: { promotor: '3', pesquisa: '10' }, teste: true },
    admin: { nome: 'Ana Souza', email: 'ana.souza', senha: 'Norte#2026' },
    ...parcial,
  });
}

describe('FDV-UI-04: assistente Nova empresa em popup amplo sobre ListaEmpresas', () => {
  beforeEach(() => {
    routerPush.mockReset();
    routerReplace.mockReset();
    sessaoSim.tipo = 'super_admin';
    sessaoSim.perfil_plataforma = 'superadmin';
  });

  it('1. abre popup amplo (960 px) sobre ListaEmpresas preservando a lista ao fundo, a busca e URLs diretas (?novo=1 e /config/empresas/nova)', () => {
    // Botão no RodapeFixo não é mais link para /config/empresas/nova, é <button>
    const fechado = renderComCache(<ListaEmpresas />);
    expect(fechado).toContain('data-testid="empresas.nova"');
    expect(fechado).toMatch(/data-testid="empresas\.nova"[^>]*>\+ Novo<\/button>/);
    expect(fechado).not.toContain('+ Nova empresa');
    expect(fechado).not.toContain(`href="${CAMINHO_NOVA_EMPRESA}"`);
    expect(fechado).not.toContain('data-testid="empresas.nova-janela"');

    // Com o popup aberto e busca preenchida: lista filtrada e input de busca permanecem intactos ao fundo
    const aberto = renderComCache(<ListaEmpresas abrirNovoInicial buscaInicial="Mercantil" />);
    expect(aberto).toContain('data-testid="empresas.lista"');
    expect(aberto).toContain('Mercantil Rio Branco Ltda');
    expect(aberto).not.toContain('Atacado Norte Distribuidora Ltda');
    expect(aberto).toContain('value="Mercantil"');
    expect(aberto).toContain('data-testid="empresas.nova-janela"');
    expect(aberto).toContain('data-janela="grande"');
    expect(aberto).toContain('sm:max-w-[960px]');
    expect(aberto).toContain('min-[641px]:items-center min-[641px]:p-8');
    expect(aberto).toContain('max-[641px]:p-4');
    expect(aberto).toContain('role="dialog"');
    expect(aberto).toContain('aria-modal="true"');

    // Suporte a URL direta ?novo=1 e /config/empresas/nova
    expect(CAMINHO_NOVA_EMPRESA_POPUP).toBe('/config/empresas?novo=1');
    expect(urlPedeNovaEmpresa('?novo=1')).toBe(true);
    expect(urlPedeNovaEmpresa('?filtro=ativas&novo=1')).toBe(true);
    expect(urlPedeNovaEmpresa('?novo=0')).toBe(false);
    expect(urlPedeNovaEmpresa('')).toBe(false);

    // Rota legada /config/empresas/nova monta a lista com o popup aberto
    const rotaLegada = renderComCache(<TelaNovaEmpresa />);
    expect(rotaLegada).toContain('data-testid="empresas.lista"');
    expect(rotaLegada).toContain('data-testid="empresas.nova-janela"');
  });

  it('2. navega pelas 3 etapas preservando 100% dos valores ao avançar e voltar (MEI, razão social > 60 chars, IE isento, subdomínio, plano e admin)', () => {
    expect(RAZAO_LONGA_MEI.length).toBeGreaterThan(60);
    expect(porteDaConsulta({ porte: null, regime_tributario: 'mei' })).toBe('MEI');
    expect(normalizarCodigoSlug('AM-7788!!')).toBe('am-7788');
    expect(erroDoCodigoOpcional('')).toBeNull();
    expect(erroDoCodigoOpcional('am7788')).toBeNull();
    expect(erroDoCodigoOpcional('a')).toBe(TEXTOS_ASSISTENTE_EMPRESA.codigoInvalido);

    // Etapa 1 sem CNPJ consultado bloqueia o avanço
    const vazio = criarEstadoInicialAssistente('p1');
    const bloqueado1 = avancarEtapaAssistente(vazio);
    expect(bloqueado1.etapa).toBe(1);
    expect(bloqueado1.erros.cnpj).toBeTruthy();
    expect(bloqueado1.erros.razao_social).toBeTruthy();
    expect(bloqueado1.erros.uf).toBeTruthy();
    expect(bloqueado1.erros.numero).toBeTruthy();

    // Etapa 1 válida com MEI e razão social > 60 chars avança para 2 → 3
    const e1 = estadoPreenchido({ etapa: 1, slug_subdominio: 'norte-pecas' });
    expect(
      errosDaEtapa1({
        cnpj: e1.cnpj,
        estadoCnpj: e1.estadoCnpj,
        situacao: e1.situacao,
        razao_social: e1.campos.razao_social,
        uf: e1.campos.uf,
        fuso: e1.fuso,
        numero: e1.numero,
        slug_subdominio: e1.slug_subdominio,
      }),
    ).toEqual({});

    const e2 = avancarEtapaAssistente(e1);
    expect(e2.etapa).toBe(2);
    const e3 = avancarEtapaAssistente(e2);
    expect(e3.etapa).toBe(3);

    // Voltar 3 → 2 → 1 preserva 100% de todos os valores digitados
    const volta2 = voltarEtapaAssistente(e3);
    const volta1 = voltarEtapaAssistente(volta2);
    expect(volta2.etapa).toBe(2);
    expect(volta1.etapa).toBe(1);
    expect(volta1.cnpj).toBe(e1.cnpj);
    expect(volta1.campos).toEqual(e1.campos);
    expect(volta1.slug_subdominio).toBe('norte-pecas');
    expect(volta1.porte).toBe('MEI');
    expect(volta1.escolha).toEqual(e1.escolha);
    expect(volta1.admin).toEqual(e1.admin);

    // Renderização visual das 3 etapas com valores preservados (sem código manual da empresa e sem jargão BKO)
    const html1 = renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={volta1} />);
    expect(html1).toContain('method="post"');
    expect(html1.match(/data-botoes-rodape/g)).toHaveLength(1);
    expect(html1).toContain('data-testid="empresa.etapas"');
    expect(html1).toContain('aria-current="step"');
    expect(html1).toContain('Dados e Endereço');
    expect(html1).toContain('Plano e Licenças');
    expect(html1).toContain('Administrador');
    expect(html1).toContain(RAZAO_LONGA_MEI);
    expect(html1).toContain('Buscar CEP');
    expect(html1).toContain('Inscrição estadual');
    expect(html1).toContain('lg:col-span-3');
    expect(html1).toContain('max-[641px]:h-11');
    expect(html1).toContain('Isento');
    expect(html1).toMatch(/data-testid="empresa\.ie"[^>]*disabled=""[^>]*value="ISENTO"|disabled=""[^>]*data-testid="empresa\.ie"[^>]*value="ISENTO"/);
    expect(html1).toContain('Subdomínio da empresa');
    expect(html1).toContain('.macuxifdv.com.br');
    expect(html1).not.toContain('Código da empresa');

    const html2 = renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={volta2} />);
    expect(html2.match(/data-botoes-rodape/g)).toHaveLength(1);
    expect(html2).toContain('data-testid="empresa.plano-pme"');
    expect(html2).toContain('data-testid="empresa.total"');
    expect(html2).toContain('Total: R$ 1.537,00/mês');
    expect(html2).toContain('Piloto interno — sem cobrança');
    expect(html2).not.toContain('BKO');

    // Não-Master (`administrador` da equipe) não vê opção "Piloto interno — sem cobrança"
    sessaoSim.perfil_plataforma = 'administrador';
    const html2NaoMaster = renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={volta2} />);
    expect(html2NaoMaster).not.toContain('Piloto interno — sem cobrança');
    sessaoSim.perfil_plataforma = 'superadmin';

    const html3 = renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={e3} />);
    expect(html3.match(/data-botoes-rodape/g)).toHaveLength(1);
    expect(html3).toContain('data-testid="empresa.admin"');
    expect(html3).toContain('value="Ana Souza"');
    expect(html3).toContain('@norte-pecas.macuxifdv.com.br');
    expect(html3).toContain('Ativar caixa postal em Plataforma › E-mail');
    expect(html3).not.toContain('BKO');
  });

  it('3. guarda alterado: fecha direto sem dados digitados e pede "Descartar as alterações?" quando há dados digitados', () => {
    const limpo = criarEstadoInicialAssistente('p1');
    expect(assistenteAlterado(limpo)).toBe(false);
    expect(acaoAoFechar(assistenteAlterado(limpo))).toBe('fechar');

    const comDados = estadoPreenchido({ etapa: 1 });
    expect(assistenteAlterado(comDados)).toBe(true);
    expect(acaoAoFechar(assistenteAlterado(comDados))).toBe('confirmar');

    const htmlDescarte = renderComCache(
      <ListaEmpresas abrirNovoInicial estadoAssistenteInicial={comDados} confirmandoDescarteInicial />,
    );
    expect(htmlDescarte).toContain(TEXTOS_JANELA.descartarTitulo);
    expect(htmlDescarte).toContain('data-testid="empresas.nova-janela.descartar"');
    expect(htmlDescarte).toContain('data-testid="empresas.nova-janela.continuar"');
  });

  it('4. criação bem-sucedida não navega para fora, fecha popup, exibe aviso role="status" e destaca empresa criada com nevoa + filete + selo Nova', async () => {
    const chamadas: { caminho: string; corpo: unknown }[] = [];
    const chamarMock: ChamarPortalFn = async (caminho, opcoes) => {
      chamadas.push({ caminho, corpo: opcoes?.corpo });
      return {
        tenant_id: '0b6f1a52-5c1e-4c4e-9a43-000000000099',
        codigo: 'am7788',
        resultado: 'criado',
        modulos_adicionados: ['core', 'vendedor', 'integracao'],
        parametros_gravados: [],
        avisos: [],
      } as never;
    };

    const form: FormNovaEmpresa = {
      cnpj: '11.222.333/0001-81',
      razao_social: RAZAO_LONGA_MEI,
      uf: 'AM',
      fuso: 'America/Manaus',
      codigo: 'am7788',
      slug_subdominio: 'norte-pecas',
      escolha: { plano: 'pme', ciclo: 'mensal', adicionais: {}, teste: false },
      admin: { nome: 'Ana Souza', email: 'ana@norte-pecas.macuxifdv.com.br', senha: 'Norte#2026' },
      pedido_id: '9a0c1e52-5c1e-4c4e-9a43-0000000000bb',
    };

    const criada = await executarCriacaoEmpresaComPlano(form, { chamar: chamarMock, sortearNumero: () => 4821 });
    expect(criada).toEqual({
      tenant_id: '0b6f1a52-5c1e-4c4e-9a43-000000000099',
      codigo: 'am7788',
      razao_social: RAZAO_LONGA_MEI,
      slug_subdominio: 'norte-pecas',
    });
    // 1 simular + 1 criar, sem chamar router.push
    expect(chamadas).toHaveLength(2);
    expect((chamadas[0]?.corpo as { simular: boolean }).simular).toBe(true);
    expect((chamadas[1]?.corpo as { simular: boolean }).simular).toBe(false);
    expect(routerPush).not.toHaveBeenCalled();

    // Lista atualizada com a empresa criada destacada (popup fechado, aviso role="status", nevoa + filete + selo Nova)
    const novaNaLista: EmpresaResumo = {
      id: criada.tenant_id,
      codigo: criada.codigo,
      razao_social: criada.razao_social,
      cnpj: '11222333000181',
      plano: 'PME',
      em_teste: false,
      status: 'ativo',
      criada_em: '2026-12-08T00:30:00.000Z',
      fuso: 'America/Manaus',
      modulos: [{ modulo: 'core', licencas: null }],
    };
    expect(ehEmpresaRecemCriada(novaNaLista, criada)).toBe(true);
    expect(ehEmpresaRecemCriada(EMPRESAS_BASE[0]!, criada)).toBe(false);

    const htmlPos = renderComCache(<ListaEmpresas recemCriadaInicial={criada} />, {
      empresas: [novaNaLista, ...EMPRESAS_BASE],
    });
    expect(htmlPos).not.toContain('data-testid="empresas.nova-janela"');
    expect(htmlPos).toContain('data-testid="empresas.criada-aviso"');
    expect(htmlPos).toContain('role="status"');
    expect(htmlPos).toContain(`Empresa ${RAZAO_LONGA_MEI} (AM7788) criada.`);

    const iLinha = htmlPos.indexOf('data-testid="empresas.linha-am7788"');
    const trCriada = htmlPos.slice(iLinha, htmlPos.indexOf('</tr>', iLinha));
    expect(trCriada).toContain('data-destaque="recem-criada"');
    expect(trCriada).toContain('bg-[var(--mx-cor-nevoa)]');
    expect(trCriada).toContain('border-l-4 border-l-accent');
    expect(trCriada).toContain('data-testid="empresas.nova-selo-am7788"');
    expect(trCriada).toContain('>Nova<');
  });

  it('5. ordem F12 dos botões no rodapé fixo único nas 3 etapas, bloqueio durante envio e fallback legado sem planos', () => {
    const extrairRodapeJanela = (html: string) => {
      const i = html.indexOf('data-rodape');
      expect(i).toBeGreaterThan(-1);
      return html.slice(i);
    };

    // Etapa 1: Continuar -> Cancelar juntos à esquerda (ACH-3B-12: justify-start, sem justify-between)
    const r1 = extrairRodapeJanela(renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={estadoPreenchido({ etapa: 1 })} />));
    expect(r1).toContain('justify-start');
    expect(r1).not.toContain('justify-between');
    expect(r1).toContain('data-testid="empresa.continuar"');
    expect(r1).not.toContain('data-testid="empresa.voltar"');
    expect(r1).toContain('data-testid="empresas.nova-janela.cancelar"');
    expect(r1.indexOf('empresa.continuar')).toBeLessThan(r1.indexOf('empresas.nova-janela.cancelar'));

    // Etapa 2: Continuar -> Etapa anterior -> Cancelar
    const r2 = extrairRodapeJanela(renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={estadoPreenchido({ etapa: 2 })} />));
    expect(r2).toContain('>Etapa anterior</button>');
    expect(r2.indexOf('empresa.continuar')).toBeLessThan(r2.indexOf('empresa.voltar'));
    expect(r2.indexOf('empresa.voltar')).toBeLessThan(r2.indexOf('empresas.nova-janela.cancelar'));

    // Etapa 3: Criar empresa -> Etapa anterior -> Cancelar
    const r3 = extrairRodapeJanela(renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={estadoPreenchido({ etapa: 3 })} />));
    expect(r3).toContain('>Criar empresa</button>');
    expect(r3).toContain('>Etapa anterior</button>');
    expect(r3.indexOf('empresa.gravar')).toBeLessThan(r3.indexOf('empresa.voltar'));
    expect(r3.indexOf('empresa.voltar')).toBeLessThan(r3.indexOf('empresas.nova-janela.cancelar'));

    // Bloqueio visual durante envio (trava de duplo clique)
    const r3Enviando = extrairRodapeJanela(
      renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={estadoPreenchido({ etapa: 3 })} enviandoInicial />),
    );
    expect(r3Enviando).toMatch(/data-testid="empresa\.gravar"[^>]*disabled=""|disabled=""[^>]*data-testid="empresa\.gravar"/);
    expect(r3Enviando).toContain('>Criando…</button>');

    // Fallback legado (servidor sem catálogo de planos) também abre em popup de 3 etapas com ordem F12
    const htmlLegado2 = renderComCache(<ListaEmpresas abrirNovoInicial estadoAssistenteInicial={{ etapa: 2 }} />, { semPlanos: true });
    expect(htmlLegado2).toContain('data-testid="empresas.nova-janela"');
    expect(htmlLegado2).toContain('data-testid="empresa.modulo-vendedor"');
    const rLeg2 = extrairRodapeJanela(htmlLegado2);
    expect(rLeg2.indexOf('empresa.continuar')).toBeLessThan(rLeg2.indexOf('empresa.voltar'));
    expect(rLeg2.indexOf('empresa.voltar')).toBeLessThan(rLeg2.indexOf('empresas.nova-janela.cancelar'));
  });
});
