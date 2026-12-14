// Plano fechado. O operador seleciona apenas um índice, nunca ações, links ou credenciais.
import { casos as inicio } from './inicio.mjs';
import { casos as visitas } from './visitas.mjs';
import { casos as vendas } from './vendas.mjs';
import { casos as modulos } from './modulos.mjs';

export const casos = [...inicio, ...visitas, ...vendas, ...modulos];
export const perfis = { campo: ['vendedor', 'promotor'], gestao: ['gerente', 'supervisor'] };

export function* passos(lista) {
  for (const passo of lista) {
    yield passo;
    if (passo[0] === 'se') yield* passos(passo[2]);
  }
}

// Reserva espaço para API, instalação, abertura, login, carga e coleta no teto de 5 min.
// A estimativa distribui trabalho. O relógio do executor interrompe os casos excedentes.
function peso(caso, completo = false) {
  return [...passos(completo ? caso.passos : caso.passosBase ?? caso.passos)].reduce((n, [acao,, b]) => n +
    (acao === 'aguarde' && b ? b / 1000 : acao === 'segure' ? b / 1000 : acao === 'foto' ? 3 : 1.7), 5);
}

// Preserve lote e perfil. Redistribua apenas dentro do par se necessário.
// Nunca aceitar uma extensão que exceda a reserva do executor.
function incluirComplementos(par) {
  const itens = par.flatMap(p => p.casos);
  if (!itens.some(c => c.passosBase)) return par;
  for (const p of par) p.peso = p.casos.reduce((s,c) => s + peso(c,true), 0);
  if (par.every(p => p.peso <= 132)) return par;
  if (par.length !== 2 || par[0].perfil !== par[1].perfil) throw Error('Complemento excede o lote.');
  const grupos = par.map(p => ({ perfil:p.perfil, casos:[], peso:0 }));
  for (const item of itens.sort((a,b) => peso(b,true) - peso(a,true))) {
    const grupo = grupos[0].peso <= grupos[1].peso ? grupos[0] : grupos[1];
    grupo.casos.push(item);
    grupo.peso += peso(item,true);
    if (grupo.peso > 132) throw Error('Complemento excede o lote.');
  }
  return grupos;
}

export function lotes(variante) {
  const partes = [];
  for (const perfil of perfis[variante]) {
    // O primeiro par comprova entrada e consultas em dois perfis antes dos lotes longos.
    const piloto = {
      vendedor: ['clientes-busca', 'produtos-vitrine', 'venda-pedidos'],
      promotor: ['inicio-mais', 'loja-promotor'],
      gerente: ['gestao-equipe', 'gestao-aprovacoes', 'inicio-mais'],
      supervisor: ['gestao-alertas', 'inicio-perfil', 'inicio-mais'],
    }[perfil];
    const iniciais = piloto.map(id => casos.find(c => c.id === id && c.perfis.includes(perfil)));
    partes.splice(perfis[variante].indexOf(perfil), 0, { perfil, casos: iniciais, peso: iniciais.reduce((s,c) => s + peso(c), 0) });
    const grupos = [];
    const aplicaveis = casos.filter(c => c.perfis.includes(perfil) && !iniciais.includes(c)).sort((a,b) => peso(b) - peso(a));
    for (const item of aplicaveis) {
      let grupo = grupos.find(g => g.peso + peso(item) <= 132);
      if (!grupo) {
        grupo = { perfil, casos: [], peso: 0 };
        grupos.push(grupo);
      }
      grupo.casos.push(item);
      grupo.peso += peso(item);
    }
    partes.push(...grupos);
  }
  const lista = [];
  for (let i = 0; i < partes.length; i += 2) lista.push(incluirComplementos(partes.slice(i, i + 2)));
  return lista;
}

export function selecionar(variante, lote, aparelhos) {
  if (!/^[1-9]\d?$/.test(lote)) throw Error('Lote inválido.');
  const partes = lotes(variante)[Number(lote) - 1];
  if (partes?.length !== aparelhos) throw Error('Lote ou quantidade de aparelhos incompatível.');
  return partes;
}

export function distribuir(partes, numero) {
  if (partes.length === 1) return partes[0];
  if (!/^[012]$/.test(numero ?? '')) throw Error('Número do aparelho ausente.');
  // O número 1 faz a primeira abertura. O par cobre numeração iniciada em 0 ou 1.
  return partes[Number(numero) % 2];
}

if (import.meta.main) {
  for (const variante of Object.keys(perfis)) lotes(variante).forEach((partes, i) => {
    console.log(variante, i + 1, partes.length, ...partes.map(p => p.perfil + '=' + p.casos.map(c => c.id).join(',')));
  });
}

// O mesmo ZIP pode atender a vários lotes. A especificação só escolhe dentro da faixa autorizada.
export function loteDoHost(lote, args) {
  if (typeof lote === 'string' && lote.includes('-')) {
    const faixa = /^([1-9]|1[0-9]|2[01])-22$/.exec(lote);
    const valor = args[1];
    if (!faixa || args.length !== 2 || args[0] !== '--lote' || typeof valor !== 'string' ||
        !/^[1-9]\d?$/.test(valor) || Number(valor) < Number(faixa[1]) || Number(valor) > 22)
      throw Error('Especificação incompatível com a faixa.');
    return valor;
  }
  if (args.length && !(lote === undefined && args.length === 2 && args[0] === '--validar'))
    throw Error('Especificação inesperada.');
  return lote;
}
