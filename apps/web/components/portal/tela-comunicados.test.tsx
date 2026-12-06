/**
 * T-0217 (desenho docs/desenho/T-0217.md §7; RN-CORE-93 e RN-CORE-95): Portal › Comunicados. Regras puras da tela, a tabela
 * renderizada (react-dom/server, lista no cache do React Query) e o modo falso com as regras da API (só super-admin, "Todas" =
 * empresas ativas, publicar idempotente pelo `id`, editar só título, texto e link, retirar).
 */
import { ComunicadoPortalSchema, ComunicadosPortalListaSchema, SessaoPortalSchema, type ComunicadoPortal } from '@macuxi/platform-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { itemAtivoDaPlataforma, MENU_PLATAFORMA } from '@/lib/portal-plataforma';
import {
  contadorDoTexto,
  contadorDoTitulo,
  corpoDaAlteracao,
  corpoDaPublicacao,
  cortarTexto,
  cortarTitulo,
  destinoDoComunicado,
  errosDoFormulario,
  FORMULARIO_VAZIO,
  formularioDe,
  OPCOES_TIPO,
  perguntaRetirar,
} from '@/lib/portal-comunicados';
import { responderFalso, zerarModoFalso } from '@/lib/portal-falso';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';

const sessaoSim = vi.hoisted(() => ({ tipo: 'super_admin' as 'super_admin' | 'admin_cliente' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: () => undefined, push: () => undefined }), usePathname: () => '/comunicados' }));
vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.tipo === 'super_admin',
  };
});
vi.mock('@/components/portal/moldura-plataforma', () => ({
  MolduraPlataforma: ({ children, titulo }: { children: React.ReactNode; titulo?: React.ReactNode }) => (
    <div>
      {titulo}
      {children}
    </div>
  ),
}));
const { TelaComunicados } = await import('@/components/portal/tela-comunicados');

const UMA = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const comunicado = (n: number, extra: Partial<ComunicadoPortal> = {}): ComunicadoPortal => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  tipo: 'versao',
  titulo: `Macuxi ERP 0.3.${n} no ar`,
  texto: 'Cabeçalho com data e trilha.',
  link: null,
  tenant_alvo_id: null,
  empresas: 3,
  publicado_em: '2026-11-30T18:05:00.000Z',
  ...extra,
});

describe('regras da tela', () => {
  it('menu: "Comunicados" depois de "Frases da carga"; item ativo pelo caminho', () => {
    expect(MENU_PLATAFORMA.find((g) => g.id === 'plataforma')?.itens.map((i) => i.rotulo)).toEqual(['Assistente IA', 'Comunicados', 'Diagnósticos', 'Empresas', 'Frases da carga']);
    expect(itemAtivoDaPlataforma('/comunicados')).toBe('/config/comunicados');
    expect(itemAtivoDaPlataforma('/config/comunicados')).toBe('/config/comunicados');
  });

  it('tipos na ordem do contrato, com o rótulo do chip do sino', () => {
    expect(OPCOES_TIPO.map((o) => o.rotulo)).toEqual(['Lançamento', 'Nova versão', 'Aviso']);
  });

  it('título para em 80 e texto em 280; contadores "n de 80" e "n de 280"', () => {
    expect(Array.from(cortarTitulo('á'.repeat(90)))).toHaveLength(80);
    expect(Array.from(cortarTexto('b'.repeat(300)))).toHaveLength(280);
    expect(contadorDoTitulo('Aviso')).toBe('5 de 80');
    expect(contadorDoTexto('')).toBe('0 de 280');
  });

  it('destino: "Todas · n empresas" ou o nome da empresa', () => {
    const nomes = new Map([[UMA, 'Distribuidora Uma Ltda']]);
    expect(destinoDoComunicado({ tenant_alvo_id: null, empresas: 3 }, nomes)).toBe('Todas · 3 empresas');
    expect(destinoDoComunicado({ tenant_alvo_id: null, empresas: 1 }, nomes)).toBe('Todas · 1 empresa');
    expect(destinoDoComunicado({ tenant_alvo_id: UMA, empresas: 1 }, nomes)).toBe('Distribuidora Uma Ltda');
  });

  it('erros antes de enviar: título vazio e link fora da régua (RN-CORE-95)', () => {
    expect(errosDoFormulario({ titulo: '  ', link: '' })).toEqual({ titulo: 'Escreva o título.' });
    expect(errosDoFormulario({ titulo: 'Ok', link: 'http://x.com' }).link).toBe('Use uma rota interna (/...) ou um endereço https://.');
    expect(errosDoFormulario({ titulo: 'Ok', link: '/bko/apps' })).toEqual({});
    expect(errosDoFormulario({ titulo: 'Ok', link: 'https://macuxi.com.br/novidades' })).toEqual({});
  });

  it('corpo do POST: id do navegador, textos aparados, link vazio = null, empresa vazia = todas', () => {
    const f = { ...FORMULARIO_VAZIO, tipo: 'lancamento' as const, titulo: ' Campo 1.0.44 ', texto: ' Novidades. ', link: ' ' };
    expect(corpoDaPublicacao(f, 'x')).toEqual({ id: 'x', tipo: 'lancamento', titulo: 'Campo 1.0.44', texto: 'Novidades.', link: null, tenant_alvo_id: null });
    expect(corpoDaPublicacao({ ...f, empresa: UMA }, 'x').tenant_alvo_id).toBe(UMA);
  });

  it('corpo do PATCH: só o que mudou; nada mudou = null', () => {
    const c = comunicado(1);
    expect(corpoDaAlteracao(c, formularioDe(c))).toBeNull();
    expect(corpoDaAlteracao(c, { ...formularioDe(c), texto: '' })).toEqual({ texto: '' });
    expect(corpoDaAlteracao(c, { ...formularioDe(c), link: '/bko/apps', titulo: 'Novo' })).toEqual({ titulo: 'Novo', link: '/bko/apps' });
    expect(corpoDaAlteracao({ ...c, link: '/bko' }, { ...formularioDe(c), link: '' })).toEqual({ link: null });
    expect(perguntaRetirar('Aviso')).toBe('Retirar "Aviso" do sino?');
  });
});

function renderizar(lista: ComunicadoPortal[]): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(['portal', 'comunicados'], lista);
  qc.setQueryData(['portal', 'empresas'], []);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <TelaComunicados />
    </QueryClientProvider>,
  );
}
const texto = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('tela', () => {
  beforeEach(() => {
    sessaoSim.tipo = 'super_admin';
  });

  it('título, "Publicar comunicado" e a tabela com tipo, título, texto, destino e botão único "Ações" (T-0233)', () => {
    const html = renderizar([comunicado(37), comunicado(38, { tipo: 'aviso', texto: '', titulo: 'Manutenção programada' })]);
    const t = texto(html);
    expect(t).toContain('Comunicados');
    expect(t).toContain('Publicar comunicado');
    expect(html).toContain('data-testid="comunicados.lista"');
    expect(t).toContain('Publicado Tipo Comunicado Destino');
    expect(t).toContain('30/11 14:05 Nova versão Macuxi ERP 0.3.37 no ar Cabeçalho com data e trilha. Todas · 3 empresas Ações');
    expect(t).toContain('Aviso Manutenção programada Todas · 3 empresas');
    expect(html).toContain(`data-testid="comunicados.acoes-${comunicado(37).id}"`);
    const rodape = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const fora = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodape).toContain('data-testid="comunicados.publicar"');
    expect(rodape).toContain('data-testid="comunicados.atualizar"');
    expect(rodape.indexOf('comunicados.publicar')).toBeLessThan(rodape.indexOf('comunicados.atualizar'));
    expect([...rodape.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...fora.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
  });

  it('abaixo de 640 px, um cartão por comunicado (título, tipo, hora · destino, Ações); o link não aparece na lista', () => {
    const html = renderizar([comunicado(37, { link: 'https://macuxi.com.br/novidades' })]);
    const cartoes = html.slice(html.indexOf('data-testid="comunicados.cartoes"'), html.indexOf('data-testid="comunicados.lista"'));
    expect(texto(`<${cartoes}`)).toContain('Macuxi ERP 0.3.37 no ar Nova versão Cabeçalho com data e trilha. 30/11 14:05 · Todas · 3 empresas Ações');
    expect(html).not.toContain('macuxi.com.br/novidades');
  });

  it('lista vazia: "Nenhum comunicado publicado."', () => {
    expect(texto(renderizar([]))).toContain('Nenhum comunicado publicado.');
  });

  it('admin do cliente: sem o botão e com "Esta área é só do time Macuxi."', () => {
    sessaoSim.tipo = 'admin_cliente';
    const html = renderizar([comunicado(1)]);
    expect(html).not.toContain('comunicados.publicar');
    expect(html).not.toContain('comunicados.atualizar');
    expect(html).toContain('data-testid="comunicados.sem-acesso"');
  });
});

class Memoria {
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

describe('modo falso (mesmas regras da API)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { sessionStorage: new Memoria() });
    zerarModoFalso();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const entrar = async (email: string) => SessaoPortalSchema.parse(await (await responderFalso('POST', ROTAS_PORTAL.login, { email, senha: 'Senha#Forte2026' }, {})).json());
  const com = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('time da Macuxi: publica para todas (as ativas), reenvio idempotente, uma empresa, edita, retira', async () => {
    const s = await entrar('time@macuxi.com.br');
    const id = crypto.randomUUID();
    const corpo = { id, tipo: 'versao', titulo: 'ERP 0.3.37 no ar', texto: '', link: null, tenant_alvo_id: null };
    const r = await responderFalso('POST', ROTAS_PORTAL.comunicados, corpo, com(s.token));
    expect(r.status).toBe(201);
    const pub = ComunicadoPortalSchema.parse(await r.json());
    expect(pub).toMatchObject({ id, tenant_alvo_id: null });
    expect(pub.empresas).toBeGreaterThan(0);
    const de_novo = ComunicadoPortalSchema.parse(await (await responderFalso('POST', ROTAS_PORTAL.comunicados, corpo, com(s.token))).json());
    expect(de_novo.publicado_em).toBe(pub.publicado_em);

    const uma = await responderFalso('POST', ROTAS_PORTAL.comunicados, { ...corpo, id: crypto.randomUUID(), tenant_alvo_id: UMA }, com(s.token));
    expect(ComunicadoPortalSchema.parse(await uma.json())).toMatchObject({ tenant_alvo_id: UMA, empresas: 1 });
    const fora = await responderFalso('POST', ROTAS_PORTAL.comunicados, { ...corpo, id: crypto.randomUUID(), tenant_alvo_id: crypto.randomUUID() }, com(s.token));
    expect([fora.status, ((await fora.json()) as { codigo: string }).codigo]).toEqual([422, 'EMPRESA_NAO_ENCONTRADA']);

    const ed = await responderFalso('PATCH', ROTAS_PORTAL.comunicado(id), { titulo: 'ERP 0.3.38 no ar', link: '/bko' }, com(s.token));
    expect(ComunicadoPortalSchema.parse(await ed.json())).toMatchObject({ titulo: 'ERP 0.3.38 no ar', link: '/bko', tipo: 'versao' });
    expect((await responderFalso('PATCH', ROTAS_PORTAL.comunicado(id), { tipo: 'aviso' }, com(s.token))).status).toBe(400);

    expect((await responderFalso('DELETE', ROTAS_PORTAL.comunicado(id), undefined, com(s.token))).status).toBe(204);
    const lista = ComunicadosPortalListaSchema.parse(await (await responderFalso('GET', ROTAS_PORTAL.comunicados, undefined, com(s.token))).json()).itens;
    expect(lista.map((c) => c.id)).not.toContain(id);
    expect(lista).toHaveLength(1);
  });

  it('admin do cliente: 403', async () => {
    const s = await entrar('admin@uma.com.br');
    expect((await responderFalso('GET', ROTAS_PORTAL.comunicados, undefined, com(s.token))).status).toBe(403);
  });
});
