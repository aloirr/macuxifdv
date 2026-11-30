import { describe, expect, it } from 'vitest';
import type { HistoricoCarteiraItem } from '../../contracts';
import { avisoDoResultado, botaoDesligado, csvDoHistorico, inicioDoPeriodo, clientesQueMudam, corpoDaOperacao, linhasDoHistorico, opcoesDoPara, porDoHistorico, rotaDaCarteira, rotuloDeClientes, rotuloDeTodos, rotuloDoBotao } from './carteira-operacoes';

const ID = (n: number) => `5d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('RN-CORE-86: Transferir carteira, botão e escolhas', () => {
  it('o botão diz o que vai acontecer e com quantos clientes (singular e plural)', () => {
    expect(rotuloDoBotao('transferir', 212)).toBe('Transferir 212 clientes');
    expect(rotuloDoBotao('acrescentar', 3)).toBe('Acrescentar 3 clientes');
    expect(rotuloDoBotao('retirar', 12)).toBe('Retirar 12 clientes');
    expect(rotuloDoBotao('transferir', 1)).toBe('Transferir 1 cliente');
    expect(rotuloDoBotao('transferir', 0)).toBe('Transferir clientes');
    expect(rotuloDeTodos(212)).toBe('Todos (212)');
    expect(rotuloDeClientes(212)).toBe('212 clientes');
    expect(rotuloDeClientes(1)).toBe('1 cliente');
  });

  it('"Abrir a carteira" leva a Parâmetros › Carteira filtrado pelo vendedor', () => {
    expect(rotaDaCarteira(ID(1))).toBe(`/parametros/carteira?usuario=${ID(1)}`);
    expect(rotaDaCarteira(ID(1), 'historico')).toBe(`/parametros/carteira?usuario=${ID(1)}&aba=historico`);
  });

  it('o botão fica desligado enquanto falta escolha: sem cliente, ou sem "Para" ao transferir', () => {
    expect(botaoDesligado({ op: 'transferir', clientes: 212, paraId: '', gravando: false })).toBe(true);
    expect(botaoDesligado({ op: 'transferir', clientes: 212, paraId: ID(2), gravando: false })).toBe(false);
    expect(botaoDesligado({ op: 'transferir', clientes: 0, paraId: ID(2), gravando: false })).toBe(true);
    expect(botaoDesligado({ op: 'retirar', clientes: 12, paraId: '', gravando: false })).toBe(false);
    expect(botaoDesligado({ op: 'acrescentar', clientes: 3, paraId: '', gravando: true })).toBe(true);
  });

  it('RN-CORE-90: o "Para" lista só os permitidos pela API, do mesmo papel, sem a origem, só o nome', () => {
    const permitidos = [
      { id: ID(1), name: 'Carlos Lima' },
      { id: ID(2), name: 'Otávio Reis' },
      { id: ID(3), name: 'Júlia Nunes' },
      { id: ID(4), name: 'Promotora Paula' },
    ];
    const papeis = { [ID(1)]: 'vendedor', [ID(2)]: 'vendedor', [ID(3)]: 'vendedor', [ID(4)]: 'promotor' } as const;
    expect(opcoesDoPara(permitidos, papeis, ID(1), 'vendedor').map((o) => o.name)).toEqual(['Júlia Nunes', 'Otávio Reis']);
    expect(opcoesDoPara(permitidos, papeis, ID(4), 'promotor')).toEqual([]);
  });

  it('RN-CORE-86: o corpo da API por operação (todos ou lista; acrescentar sempre com lista)', () => {
    const base = { id: ID(9), papel: 'vendedor' as const, origemId: ID(1), paraId: ID(2) };
    expect(corpoDaOperacao({ ...base, op: 'transferir', clienteIds: null })).toEqual({ id: ID(9), tipo: 'transferir', papel: 'vendedor', de_usuario_id: ID(1), para_usuario_id: ID(2), clientes: { todos: true } });
    expect(corpoDaOperacao({ ...base, op: 'retirar', clienteIds: [ID(5)] })).toEqual({ id: ID(9), tipo: 'retirar', papel: 'vendedor', de_usuario_id: ID(1), clientes: { ids: [ID(5)] } });
    expect(corpoDaOperacao({ ...base, op: 'acrescentar', clienteIds: [ID(5), ID(6)] })).toEqual({ id: ID(9), tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: ID(1), clientes: { ids: [ID(5), ID(6)] } });
  });

  it('o aviso ao gravar diz o resultado, com singular', () => {
    expect(avisoDoResultado('transferir', 212, 'Júlia Nunes')).toBe('212 clientes transferidos para Júlia Nunes');
    expect(avisoDoResultado('transferir', 1, 'Júlia Nunes')).toBe('1 cliente transferido para Júlia Nunes');
    expect(avisoDoResultado('acrescentar', 3)).toBe('3 clientes acrescentados');
    expect(avisoDoResultado('retirar', 12)).toBe('12 clientes retirados');
  });

  it('RN-CORE-86: o número do botão é o que a prévia diz que muda, não o que foi selecionado', () => {
    expect(clientesQueMudam(212, null)).toBe(212);
    expect(clientesQueMudam(212, undefined)).toBe(212);
    expect(clientesQueMudam(212, { afetados: 209 })).toBe(209);
    expect(clientesQueMudam(3, { afetados: 0 })).toBe(0);
    // a janela liga o botão com este número: se nenhum cliente muda, o botão fica desligado
    expect(botaoDesligado({ op: 'transferir', clientes: clientesQueMudam(3, { afetados: 0 }), paraId: ID(2), gravando: false })).toBe(true);
    expect(rotuloDoBotao('transferir', clientesQueMudam(212, { afetados: 209 }))).toBe('Transferir 209 clientes');
  });
});

describe('RN-CORE-87: histórico da carteira', () => {
  const mov = (n: number, p: Partial<HistoricoCarteiraItem>): HistoricoCarteiraItem => ({
    id: ID(100 + n),
    operacao_id: ID(50),
    operacao: 'transferir',
    origem: 'bko',
    ocorrido_em: '2026-11-30T14:00:00.000Z',
    cliente_id: ID(7),
    cliente_nome: 'Mercadinho Bom Preço',
    papel: 'vendedor',
    usuario_id: ID(1),
    usuario_nome: 'Carlos Lima',
    efeito: 'entrou',
    autor_id: ID(8),
    autor_nome: 'Ana Souza',
    motivo: null,
    ...p,
  });
  const data = (iso: string) => iso.slice(0, 10);
  const saiu = mov(1, { efeito: 'saiu', usuario_id: ID(2), usuario_nome: 'Júlia Nunes', outro_usuario_id: ID(1), outro_usuario_nome: 'Carlos Lima' });
  const entrou = mov(2, { efeito: 'entrou', usuario_id: ID(1), usuario_nome: 'Carlos Lima', outro_usuario_id: ID(2), outro_usuario_nome: 'Júlia Nunes' });

  it('com vendedor no filtro, "Outro vendedor" mostra só a outra ponta, com a direção', () => {
    const doCarlos = linhasDoHistorico([saiu, entrou], ID(1), data);
    expect(doCarlos).toHaveLength(1);
    expect(doCarlos[0]).toMatchObject({ cliente: 'Mercadinho Bom Preço', quando: '2026-11-30', operacao: 'Transferido', outroVendedor: 'de Júlia Nunes', por: 'Ana Souza' });
    expect(linhasDoHistorico([saiu, entrou], ID(2), data)[0]!.outroVendedor).toBe('para Carlos Lima');
  });

  it('sem a outra ponta, "—"; sem filtro, uma linha por operação e cliente com De e Para', () => {
    expect(linhasDoHistorico([{ ...entrou, outro_usuario_id: null, outro_usuario_nome: null }], ID(1), data)[0]!.outroVendedor).toBe('—');
    const todos = linhasDoHistorico([saiu, entrou], '', data);
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ de: 'Júlia Nunes', para: 'Carlos Lima' });
  });

  it('"Por" mostra a pessoa ou "Integração" quando não veio do BKO', () => {
    expect(porDoHistorico({ autor_nome: 'Ana Souza', origem: 'bko' })).toBe('Ana Souza');
    expect(porDoHistorico({ autor_nome: null, origem: 'erp' })).toBe('Integração');
    expect(porDoHistorico({ autor_nome: null, origem: 'csv' })).toBe('Integração');
  });

  it('RN-CORE-87: CSV com as colunas da tela (Outro vendedor com filtro; De e Para sem)', () => {
    const linhas = linhasDoHistorico([saiu, entrou], ID(1), data);
    const sem = (s: string) => s.replace(/"/g, '');
    expect(sem(csvDoHistorico(linhas, true).split('\r\n')[0]!)).toContain('Cliente;Quando;Operação;Outro vendedor;Por');
    expect(sem(csvDoHistorico(linhas, true))).toContain('Mercadinho Bom Preço;2026-11-30;Transferido;de Júlia Nunes;Ana Souza');
    expect(sem(csvDoHistorico(linhasDoHistorico([saiu, entrou], '', data), false))).toContain('Cliente;Quando;Operação;De;Para;Por');
  });

  it('o período "Últimos 30 dias" conta o dia de hoje', () => {
    expect(inicioDoPeriodo('2026-11-30', 30)).toBe('2026-11-01');
    expect(inicioDoPeriodo('2026-03-02', 7)).toBe('2026-02-24');
  });
});
