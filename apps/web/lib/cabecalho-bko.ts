/**
 * Regras puras do cabeçalho do BKO (`components/cabecalho-bko.tsx`; T-0216, CAB-F1, o mesmo cabeçalho do ERP da T-0149): a data por
 * extenso com a hora de 24 h no fuso do tenant e a trilha da tela, montada a partir do menu (grupo › tela).
 */
import { DEFAULT_TZ } from '@macuxi/ui/web';

import type { GrupoMenuBko } from './menu-bko';
import { PAGINA_NOTIFICACOES } from './notificacoes-bko';
import { INICIO_DO_BKO } from './portal';

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] as const;
const DIAS_CURTOS = ['Dom.', 'Seg.', 'Ter.', 'Qua.', 'Qui.', 'Sex.', 'Sáb.'] as const;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'] as const;
const MESES_CURTOS = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'] as const;

/**
 * `longa`: "Segunda, 30 de novembro de 2026 - 15:45". Abaixo de 640 px: `diaCurto` ("Seg., 30 nov.", sem o ano, que fica na
 * longa; MC-2410) e `hora` ("15:45"), separados para a hora nunca ser cortada; a reticência do dia é só rede de segurança (T-0224, item 3).
 */
export interface DataHoraDoCabecalho {
  longa: string;
  diaCurto: string;
  hora: string;
}

function partesNoFuso(agora: Date, fuso: string): Record<string, string> {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return Object.fromEntries(f.formatToParts(agora).map((p) => [p.type, p.value]));
}

/** Data e hora (24 h) no fuso do tenant; fuso vazio ou inválido = o padrão (America/Manaus). */
export function dataHoraDoCabecalho(agora: Date, fuso?: string | null): DataHoraDoCabecalho {
  let p: Record<string, string>;
  try {
    p = partesNoFuso(agora, fuso || DEFAULT_TZ);
  } catch {
    p = partesNoFuso(agora, DEFAULT_TZ);
  }
  const ano = Number(p.year);
  const mes = Number(p.month) - 1;
  const dia = Number(p.day);
  const semana = new Date(Date.UTC(ano, mes, dia)).getUTCDay();
  const hora = `${p.hour}:${p.minute}`;
  return {
    longa: `${DIAS[semana]}, ${dia} de ${MESES[mes]} de ${ano} - ${hora}`,
    diaCurto: `${DIAS_CURTOS[semana]}, ${dia} ${MESES_CURTOS[mes]}`,
    hora,
  };
}

/** Milissegundos até a virada do próximo minuto (o relógio do cabeçalho muda junto com o do sistema). */
export function msAteOProximoMinuto(agora: Date): number {
  return 60_000 - (agora.getTime() % 60_000);
}

/** Nível da trilha: com `href`, é link; o último nível (a tela atual) nunca tem. */
export interface NivelDaTrilha {
  rotulo: string;
  href?: string;
}

/**
 * Trilha da tela a partir do menu: "Grupo › Tela", com o grupo levando à 1ª tela dele (sem link quando ela é a atual). Grupo com o
 * mesmo nome da tela (ex.: "Trade › Trade") fica com 1 nível. Início do BKO (fora do menu) = "Início"; outra tela fora do menu, sem trilha.
 */
export function trilhaDoMenu(grupos: readonly GrupoMenuBko[], ativo: string | null, pathname: string): NivelDaTrilha[] {
  const grupo = ativo === null ? undefined : grupos.find((g) => !g.bloqueado && g.itens.some((i) => i.href === ativo));
  const item = grupo?.itens.find((i) => i.href === ativo);
  if (!grupo || !item) {
    if (pathname === INICIO_DO_BKO) return [{ rotulo: 'Início' }];
    if (pathname === '/perfil') return [{ rotulo: 'Início', href: INICIO_DO_BKO }, { rotulo: 'Meu perfil' }];
    if (pathname === '/suporte') return [{ rotulo: 'Início', href: INICIO_DO_BKO }, { rotulo: 'Suporte técnico' }];
    // T-0217: "Ver todas" do sino fica fora do menu
    return pathname === PAGINA_NOTIFICACOES ? [{ rotulo: 'Notificações' }] : [];
  }
  if (grupo.titulo.localeCompare(item.label, 'pt-BR', { sensitivity: 'base' }) === 0) return [{ rotulo: item.label }];
  const primeira = grupo.itens[0];
  const nivelDoGrupo: NivelDaTrilha = primeira && primeira.href !== item.href ? { rotulo: grupo.titulo, href: primeira.href } : { rotulo: grupo.titulo };
  if (item.href === '/config/empresas' && pathname.startsWith('/config/empresas/nova')) {
    return [nivelDoGrupo, { rotulo: item.label, href: item.href }, { rotulo: 'Nova empresa' }];
  }
  return [nivelDoGrupo, { rotulo: item.label }];
}
