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
    if (['se', 'sem-sinal'].includes(passo[0])) yield* passos(passo[2]);
  }
}

// Reserva espaço para API, instalação, abertura, login, carga e coleta no teto de 5 min.
// A estimativa distribui trabalho. O relógio do executor interrompe os casos excedentes.
function peso(caso) {
  return [...passos(caso.passos)].reduce((n, [acao, a, b]) => n +
    (acao === 'aguarde' && b ? b / 1000 : acao === 'segure' ? b / 1000 : acao === 'foto' ? 3 : 1.7), 5);
}

export function lotes(variante) {
  const partes = [];
  for (const perfil of perfis[variante]) {
    // O primeiro par comprova entrada e consultas em dois perfis antes dos lotes longos.
    const piloto = {
      vendedor: ['clientes-busca', 'produtos-vitrine', 'venda-pedidos'],
      promotor: ['inicio-mais', 'loja-promotor'],
      gerente: ['gestao-equipe', 'gestao-aprovacoes'],
      supervisor: ['gestao-alertas', 'inicio-perfil'],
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
  for (let i = 0; i < partes.length; i += 2) lista.push(partes.slice(i, i + 2));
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
