import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Mapeamento, MapeamentoItem } from '../../contracts';
import { alteradoDePara, avisoDeParaSalvo, buscaDaRotaDePara, filtrarMapeamentos, itemParaRascunho, lerRotaDePara, parAtivoDoMacuxi, rascunhoDeDuplicar, rascunhoNovo, ROTA_LISTA, urlComRotaDePara } from './de-para-rota';

const ID = '3f0c9a8e-1b2d-4c5e-8f90-a1b2c3d4e5f6';
const OUTRO = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const ITEM: MapeamentoItem = { id: ID, tipo: 'deposito', codigo_erp: 'D-01', codigo_macuxi: 'DEP1', descricao: 'Depósito central', ativo: false, atualizado_em: '2026-11-30T12:00:00Z' };

describe('RN-INT-08: a janela do de-para na URL (link compartilhável)', () => {
  it('lê ?editar=<id>, ?novo=1 e ?novo=1&de=<id>, e ignora o que não faz sentido', () => {
    expect(lerRotaDePara('')).toEqual(ROTA_LISTA);
    expect(lerRotaDePara(`?editar=${ID}`)).toEqual({ modo: 'editar', id: ID, de: '', macuxi: '' });
    expect(lerRotaDePara('?novo=1')).toEqual({ modo: 'novo', id: '', de: '', macuxi: '' });
    expect(lerRotaDePara(`?novo=1&de=${ID}`)).toEqual({ modo: 'novo', id: '', de: ID, macuxi: '' });
    expect(lerRotaDePara('?editar=abc')).toEqual(ROTA_LISTA);
    expect(lerRotaDePara('?novo=0')).toEqual(ROTA_LISTA);
    expect(lerRotaDePara('?novo=1&de=abc')).toEqual({ modo: 'novo', id: '', de: '', macuxi: '' });
  });

  it('RN-INT-08: o "Cadastrar" do alerta de pedido retido abre o novo com o código do Macuxi preenchido', () => {
    expect(lerRotaDePara('?novo=1&macuxi=30DD')).toEqual({ modo: 'novo', id: '', de: '', macuxi: '30DD' });
    expect(lerRotaDePara('?novo=1&macuxi=' + 'x'.repeat(61)).macuxi).toBe('');
  });

  it('editar vale mais que novo', () => {
    expect(lerRotaDePara(`?novo=1&editar=${ID}`).modo).toBe('editar');
  });

  it('grava só o que a rota usa, mantém os outros parâmetros da página e faz ida e volta', () => {
    expect(buscaDaRotaDePara(ROTA_LISTA)).toBe('');
    expect(buscaDaRotaDePara({ modo: 'editar', id: ID, de: '', macuxi: '' })).toBe(`?editar=${ID}`);
    expect(buscaDaRotaDePara({ modo: 'novo', id: '', de: ID, macuxi: '' })).toBe(`?novo=1&de=${ID}`);
    expect(buscaDaRotaDePara({ modo: 'novo', id: '', de: '', macuxi: '30DD' })).toBe('?novo=1&macuxi=30DD');
    expect(buscaDaRotaDePara({ modo: 'novo', id: '', de: '', macuxi: '' }, '?aba=integracao')).toBe('?aba=integracao&novo=1');
    expect(buscaDaRotaDePara(ROTA_LISTA, `?aba=integracao&editar=${ID}&novo=1&de=${OUTRO}&macuxi=x`)).toBe('?aba=integracao');
    const r = { modo: 'novo', id: '', de: ID, macuxi: '' } as const;
    expect(lerRotaDePara(buscaDaRotaDePara(r))).toEqual(r);
  });

  it('devolve a URL nova só quando muda algo (o hook só chama `replaceState` então)', () => {
    expect(urlComRotaDePara(ROTA_LISTA, { pathname: '/parametros/integracao', search: '' })).toBeNull();
    expect(urlComRotaDePara({ modo: 'editar', id: ID, de: '', macuxi: '' }, { pathname: '/parametros/integracao', search: '' })).toBe(`/parametros/integracao?editar=${ID}`);
    expect(urlComRotaDePara(ROTA_LISTA, { pathname: '/parametros/integracao', search: '?novo=1' })).toBe('/parametros/integracao');
  });

  it('o `replaceState` roda num efeito sobre a rota, não dentro do `setRota`', () => {
    const hook = readFileSync(new URL('./use-rota-de-para.ts', import.meta.url), 'utf8');
    expect(hook.slice(hook.indexOf('const abrir'))).not.toMatch(/replaceState/);
    expect(hook).toMatch(/useEffect\(\(\) => \{\s*const url = urlComRotaDePara\(rota, window\.location\);[\s\S]*?\}, \[rota\]\);/);
  });
});

describe('RN-INT-08: o rascunho da janela', () => {
  it('Editar traz o item como está (descrição vazia vira texto vazio)', () => {
    expect(itemParaRascunho(ITEM)).toEqual({ tipo: 'deposito', codigo_erp: 'D-01', codigo_macuxi: 'DEP1', descricao: 'Depósito central', ativo: false });
    expect(itemParaRascunho({ ...ITEM, descricao: null }).descricao).toBe('');
  });

  it('Duplicar copia a entidade e a descrição e ZERA os dois códigos (a chave é entidade + código Macuxi + código ERP), e o novo nasce ativo', () => {
    expect(rascunhoDeDuplicar(ITEM)).toEqual({ tipo: 'deposito', codigo_erp: '', codigo_macuxi: '', descricao: 'Depósito central', ativo: true });
  });

  it('Novo vem vazio, em Condição de pagamento; o "Cadastrar" do alerta traz o código do Macuxi', () => {
    expect(rascunhoNovo()).toEqual({ tipo: 'condicao_pagamento', codigo_erp: '', codigo_macuxi: '', descricao: '', ativo: true });
    expect(rascunhoNovo('30DD').codigo_macuxi).toBe('30DD');
  });

  it('só pede "Descartar as alterações?" se algo mudou de verdade (espaço nas pontas não conta)', () => {
    const base: Mapeamento = itemParaRascunho(ITEM);
    expect(alteradoDePara(base, { ...base })).toBe(false);
    expect(alteradoDePara(base, { ...base, descricao: '  Depósito central ' })).toBe(false);
    expect(alteradoDePara(base, { ...base, descricao: 'Outro' })).toBe(true);
    expect(alteradoDePara(base, { ...base, codigo_macuxi: 'DEP2' })).toBe(true);
    expect(alteradoDePara(rascunhoNovo(), rascunhoNovo())).toBe(false);
  });
});

describe('RN-INT-08: filtro da lista', () => {
  const itens = [ITEM, { ...ITEM, id: OUTRO, tipo: 'canal' as const, codigo_macuxi: 'VAREJO', codigo_erp: 'C9', descricao: null, ativo: true }];
  it('filtra por entidade e por texto no código do Macuxi, no do ERP e na descrição', () => {
    expect(filtrarMapeamentos(itens, '', '')).toHaveLength(2);
    expect(filtrarMapeamentos(itens, 'canal', '').map((m) => m.id)).toEqual([OUTRO]);
    expect(filtrarMapeamentos(itens, '', ' central ').map((m) => m.id)).toEqual([ID]);
    expect(filtrarMapeamentos(itens, '', 'c9').map((m) => m.id)).toEqual([OUTRO]);
    expect(filtrarMapeamentos(itens, 'status', '')).toEqual([]);
  });
});

describe('RN-INT-08: o código do Macuxi não repete em par ativo', () => {
  const ativo = { ...ITEM, ativo: true };
  it('acha o de-para ativo da mesma entidade que já usa o código, menos o que está em edição', () => {
    expect(parAtivoDoMacuxi([ativo], 'deposito', 'DEP1')).toBe(ativo);
    expect(parAtivoDoMacuxi([ativo], 'deposito', 'DEP1', 'D-01')).toBeUndefined();
    expect(parAtivoDoMacuxi([ativo], 'canal', 'DEP1')).toBeUndefined();
    expect(parAtivoDoMacuxi([ITEM], 'deposito', 'DEP1')).toBeUndefined();
    expect(parAtivoDoMacuxi([ativo], 'deposito', '  ')).toBeUndefined();
  });
});

describe('RN-INT-08: aviso ao salvar', () => {
  it('diz quantos pedidos retidos seguiram para o ERP, só quando seguiram', () => {
    expect(avisoDeParaSalvo(0)).toBe('De-para salvo');
    expect(avisoDeParaSalvo(1)).toBe('De-para salvo. 1 pedido seguiu para o ERP.');
    expect(avisoDeParaSalvo(3)).toBe('De-para salvo. 3 pedidos seguiram para o ERP.');
  });
});
