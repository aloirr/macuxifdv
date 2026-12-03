/**
 * Painel da credencial (T-0212, RN-INT-23; spec docs/design/v1044-copiar-chave.md), com `react-dom/server` e o modo falso:
 * - copiável: prefixo e máscara, "Copiar chave" (principal) à esquerda da barra e "Gerar nova chave" e "Desativar" à direita;
 * - não copiável: sem "Copiar chave" e "Gere uma vez para poder copiar depois."; quem não é admin: só prefixo e máscara, sem barra;
 * - a cópia: senha errada (422) no campo, bloqueio (429), sem cifra (409), indisponível (503, rede) e a chave copiada;
 * - a chave nunca aparece na tela nem na URL; a senha vai só no corpo do POST.
 */
import { ENTIDADES, type ConectorResumo } from '@macuxi/integracao/contracts';
import { textoDasBases } from '@macuxi/integracao/web';
import { destinoDaRecusa, TEXTOS_SEGREDO } from '@macuxi/ui/web';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ErroPortal, lerErroDaApi, type OpcoesChamada } from '@/lib/portal-api';
import { responderFalso, zerarModoFalso } from '@/lib/portal-falso';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import type { SessaoPortal } from '@/lib/portal-sessao';

import { criarCredencial, gerarChaveNova, type Chamar } from './aba-integracao';
import { copiarChave, PainelCredencial, podeCopiarChave, recusaDaCopia } from './painel-credencial';

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const nada = () => {};

const credencial = (x: Partial<ConectorResumo> = {}): ConectorResumo => ({
  id: '7c1d2e3f-4a5b-4c6d-8e9f-000000000003',
  conector_id: 'erp-api',
  nome: 'ERP',
  tipo: 'nuvem',
  ativo: true,
  recebe_pedidos: false,
  aceita_cancelamento: false,
  entidades: ['preco', 'estoque'],
  ips_permitidos: [],
  versao_conector: null,
  situacao_versao: 'sem_politica',
  ultimo_sinal_em: null,
  saude: 'nunca_conectou',
  chave: { prefixo: 'mxc_7f3a', criada_em: '2026-11-30T12:00:00.000Z', anterior_prefixo: null, anterior_valida_ate: null, expira_em: null },
  chave_copiavel: true,
  criado_em: '2026-11-14T12:00:00.000Z',
  ...x,
});

const painel = (alvo: ConectorResumo | null, podeCopiar = true) => renderToStaticMarkup(<PainelCredencial alvo={alvo} tenant={TENANT} podeCopiar={podeCopiar} agindo={false} aoAgir={nada} aoFechar={nada} />);
const texto = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

class Memoria {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

async function portalFalso() {
  const login = (await (await responderFalso('POST', ROTAS_PORTAL.login, { email: 'admin@uma.com.br', senha: 'certa-123' }, {})).json()) as { token: string };
  const cab = { Authorization: `Bearer ${login.token}`, 'Content-Type': 'application/json', 'x-macuxi-tenant': TENANT };
  const pedidos: { caminho: string; corpo: unknown }[] = [];
  const chamar = (async (caminho: string, o: OpcoesChamada<unknown>) => {
    pedidos.push({ caminho, corpo: o.corpo });
    const r = await responderFalso(o.metodo ?? 'GET', caminho, o.corpo, cab);
    const corpo: unknown = await r.json();
    if (!r.ok) throw lerErroDaApi(r.status, corpo);
    const p = o.schema?.safeParse(corpo);
    if (p && !p.success) throw new Error('formato inesperado');
    return p ? p.data : corpo;
  }) as Chamar;
  const listar = async () => ((await (await responderFalso('GET', ROTAS_PORTAL.conectores, undefined, cab)).json()) as { itens: ConectorResumo[] }).itens;
  return { chamar, pedidos, listar, cab };
}

beforeEach(() => {
  vi.stubGlobal('window', { sessionStorage: new Memoria() });
  zerarModoFalso();
});
afterEach(() => vi.unstubAllGlobals());

describe('painel da credencial', () => {
  it('copiável (API): título, Situação · Bases · Pedidos · Chave, a máscara e a barra [Copiar chave | Gerar nova chave, Desativar]', () => {
    const html = painel(credencial());
    const t = texto(html);
    expect(t).toContain('erp-api');
    expect(t).toContain('Credencial de API');
    const ordem = ['Situação', 'Ativo', 'Bases', 'Pedidos', 'Não', 'Chave'].map((x) => t.indexOf(x));
    expect(ordem.every((i) => i >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    expect(html).toContain('mxc_7f3a••••••••');
    expect(html).toContain('aria-label="mxc_7f3a, oculta"');
    // regra 12: a principal no início da barra; os destrutivos depois, no grupo da direita
    const inicio = html.indexOf('data-inicio-rodape');
    const direita = html.indexOf('data-botoes-rodape');
    expect(inicio).toBeGreaterThan(0);
    expect(direita).toBeGreaterThan(inicio);
    expect(html.slice(inicio, direita)).toMatch(/bg-accent text-white[^"]*"[^>]*data-testid="integracao\.api-chave-copiavel\.copiar"[^>]*>Copiar chave</);
    const barra = html.slice(direita);
    expect(barra.indexOf('integracao.nova-chave-erp-api')).toBeLessThan(barra.indexOf('integracao.desativar-erp-api'));
    expect(barra).toMatch(/data-testid="integracao\.desativar-erp-api"[^>]*>Desativar</);
    expect(t).not.toContain('Gere uma vez');
  });

  it('Conector: o mesmo painel, com a saúde, "Conector" na linha de baixo e o testId `integracao.chave-copiavel`', () => {
    const html = painel(credencial({ conector_id: 'erp', tipo: 'conector', recebe_pedidos: true }));
    expect(texto(html)).toContain('Conector');
    expect(html).toContain('data-testid="integracao.chave-copiavel.copiar"');
    expect(texto(html)).toContain('Pedidos Sim');
  });

  it('não copiável: prefixo e máscara, "Gere uma vez para poder copiar depois." e sem "Copiar chave"; "Gerar nova chave" continua', () => {
    const html = painel(credencial({ chave_copiavel: false }));
    expect(html).toContain('mxc_7f3a••••••••');
    expect(html).toContain('Gere uma vez para poder copiar depois.');
    expect(html).not.toContain('Copiar chave');
    expect(html).toContain('data-testid="integracao.nova-chave-erp-api"');
  });

  it('quem não é admin: só o prefixo e a máscara, sem botão, sem a frase de gerar e sem a barra', () => {
    const html = painel(credencial(), false);
    expect(html).toContain('mxc_7f3a••••••••');
    expect(html).not.toContain('Copiar chave');
    expect(html).not.toContain('Gere uma vez');
    expect(html).not.toContain('data-rodape');
    const sessao = (tipo: SessaoPortal['tipo']) => ({ tipo }) as SessaoPortal;
    expect(podeCopiarChave(sessao('admin_cliente'))).toBe(true);
    expect(podeCopiarChave(sessao('super_admin'))).toBe(true);
    expect(podeCopiarChave(null)).toBe(false);
    expect(podeCopiarChave(undefined)).toBe(false);
  });

  it('desativada: "Sem chave" e sem barra; de arquivo: sem a chave e só "Desativar"; fechado não renderiza', () => {
    const velha = painel(credencial({ ativo: false, chave: null, chave_copiavel: false }));
    expect(texto(velha)).toContain('Desativado');
    expect(velha).toContain('Sem chave');
    expect(velha).not.toContain('data-rodape');
    const arquivo = painel(credencial({ conector_id: 'csv', tipo: 'arquivo', chave: null, entidades: [] }));
    expect(arquivo).not.toContain('integracao.chave-copiavel');
    expect(arquivo).not.toContain('Gerar nova chave');
    expect(arquivo).toContain('data-testid="integracao.desativar-csv"');
    expect(painel(null)).toBe('');
  });

  it('bases na ordem de carga, pelo nome', () => {
    expect(textoDasBases({ entidades: [...ENTIDADES] }).split(', ')).toHaveLength(ENTIDADES.length);
    expect(textoDasBases({ entidades: [] })).toBe('—');
  });
});

describe('copiar a chave (respostas da API → kit)', () => {
  it('recusas: 422 senha, 429 bloqueio, 409 sem cifra; 403, 404, 503 e rede, indisponível', () => {
    const e = (status: number) => new ErroPortal(status, 'x', 'y');
    expect(recusaDaCopia(e(422))).toBe('senha_incorreta');
    expect(recusaDaCopia(e(429))).toBe('bloqueado');
    expect(recusaDaCopia(e(409))).toBe('nao_copiavel');
    for (const s of [403, 404, 503]) expect(recusaDaCopia(e(s))).toBe('indisponivel');
    expect(recusaDaCopia(new TypeError('fetch'))).toBe('indisponivel');
  });

  it('copiada: a chave vem do POST com a senha só no corpo, sem a chave na URL; a lista só traz o prefixo', async () => {
    const f = await portalFalso();
    const criado = await criarCredencial(TENANT, { conector_id: 'erp-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['preco'] }, f.chamar);
    const [linha] = await f.listar();
    expect(linha?.chave_copiavel).toBe(true);
    const r = await copiarChave(TENANT, criado.conector.id, 'certa-123', f.chamar);
    expect('chave' in r && r.chave.startsWith('mx_falso')).toBe(true);
    const pedido = f.pedidos.at(-1);
    expect(pedido?.caminho).toBe(`/integracao/conectores/${criado.conector.id}/chave/copia`);
    expect(pedido?.corpo).toEqual({ senha: 'certa-123' });
    expect(JSON.stringify(await f.listar())).not.toContain('chave":"mx_falso_');
    const cru = await responderFalso('POST', ROTAS_PORTAL.copiaChaveConector(criado.conector.id), { senha: 'certa-123' }, f.cab);
    expect(cru.headers.get('cache-control')).toBe('no-store');
  });

  it('senha errada: recusa e conta; 5 seguidas, bloqueado; `bloqueada`, bloqueado; `indisponivel`, indisponível', async () => {
    const f = await portalFalso();
    const { conector } = await criarCredencial(TENANT, { conector_id: 'erp-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['preco'] }, f.chamar);
    for (let i = 0; i < 5; i++) expect(await copiarChave(TENANT, conector.id, 'errada', f.chamar)).toEqual({ recusa: 'senha_incorreta' });
    expect(await copiarChave(TENANT, conector.id, 'certa-123', f.chamar)).toEqual({ recusa: 'bloqueado' });
    zerarModoFalso();
    const g = await portalFalso();
    const outro = await criarCredencial(TENANT, { conector_id: 'erp-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['preco'] }, g.chamar);
    expect(await copiarChave(TENANT, outro.conector.id, 'bloqueada', g.chamar)).toEqual({ recusa: 'bloqueado' });
    expect(await copiarChave(TENANT, outro.conector.id, 'indisponivel', g.chamar)).toEqual({ recusa: 'indisponivel' });
  });

  it('modo falso com os textos da API (RD-3830): 409, 422, 429 e 503 trazem os mesmos `TEXTOS_SEGREDO` do kit', async () => {
    const f = await portalFalso();
    const copiavel = await criarCredencial(TENANT, { conector_id: 'erp-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['preco'] }, f.chamar);
    const antiga = await criarCredencial(TENANT, { conector_id: 'antiga-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['estoque'] }, f.chamar);
    const mensagem = async (id: string, senha: string) => {
      const r = await responderFalso('POST', ROTAS_PORTAL.copiaChaveConector(id), { senha }, f.cab);
      return [r.status, ((await r.json()) as { mensagem?: string }).mensagem];
    };
    expect(await mensagem(antiga.conector.id, 'certa-123')).toEqual([409, TEXTOS_SEGREDO.naoCopiavel]);
    expect(await mensagem(copiavel.conector.id, 'errada')).toEqual([422, TEXTOS_SEGREDO.senhaIncorreta]);
    expect(await mensagem(copiavel.conector.id, 'bloqueada')).toEqual([429, TEXTOS_SEGREDO.bloqueado]);
    expect(await mensagem(copiavel.conector.id, 'indisponivel')).toEqual([503, TEXTOS_SEGREDO.indisponivel]);
  });

  it('bloqueio (429) fica só no diálogo, travado e sem toast; "Chave copiada." só quando a chave sai', async () => {
    const f = await portalFalso();
    const { conector } = await criarCredencial(TENANT, { conector_id: 'erp-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['preco'] }, f.chamar);
    const r = await copiarChave(TENANT, conector.id, 'bloqueada', f.chamar);
    expect(r).toEqual({ recusa: 'bloqueado' });
    const d = 'recusa' in r ? destinoDaRecusa(r.recusa) : null;
    expect(d).toEqual({ aviso: TEXTOS_SEGREDO.bloqueado, trava: true, limpaSenha: true });
    expect(d && 'fecha' in d).toBe(false);
  });

  it('chave antiga não copia (409); "Gerar nova chave" deixa copiável', async () => {
    const f = await portalFalso();
    const { conector } = await criarCredencial(TENANT, { conector_id: 'antiga-api', nome: 'ERP', tipo: 'nuvem', recebe_pedidos: false, entidades: ['preco'] }, f.chamar);
    expect((await f.listar())[0]?.chave_copiavel).toBe(false);
    expect(await copiarChave(TENANT, conector.id, 'certa-123', f.chamar)).toEqual({ recusa: 'nao_copiavel' });
    await gerarChaveNova(TENANT, conector.id, f.chamar);
    expect((await f.listar())[0]?.chave_copiavel).toBe(true);
    expect('chave' in (await copiarChave(TENANT, conector.id, 'certa-123', f.chamar))).toBe(true);
  });
});
