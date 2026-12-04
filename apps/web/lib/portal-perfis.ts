/**
 * Regras puras e textos da tela Plataforma › Perfis (P1-3, P1P2-SIM aprovado 03/12/2026; prints 01..03 e 07):
 * - 3 perfis fixos do time Macuxi (`superadmin` = Master em somente leitura, `administrador` = Administrador, `consulta_equipe` = Analista);
 * - matriz de 7 linhas em ordem alfabética pt-BR (6 assuntos editáveis + linha fixa `Perfis [Só o Master]`);
 * - trava D3 preservada: pares em `item.travados` (ex.: `usuarios_plataforma.{criar,editar,inativar}` no Analista) ficam fixos;
 * - apenas o Master (`perfil_plataforma === 'superadmin'`) vê o item no menu e edita a matriz.
 */
import {
  ROTULO_ASSUNTO_PLATAFORMA,
  ROTULO_PERFIL_PLATAFORMA,
  VERBOS_PLATAFORMA,
  verboPlataformaSeAplica,
  type AssuntoPlataforma,
  type EditarPerfilPlataformaEntrada,
  type MatrizPerfisPlataforma,
  type PerfilPlataforma,
  type PerfilPlataformaEditavelItem,
  type SessaoAtivaPortal,
  type VerboPlataforma,
} from '@macuxi/platform-sdk';

import { noPortal } from './portal';

export const CAMINHO_PERFIS = noPortal('/perfis');

export type LinhaMatrizPlataforma =
  | { tipo: 'assunto'; assunto: AssuntoPlataforma; rotulo: string }
  | { tipo: 'perfis'; rotulo: string };

/** As 7 linhas da matriz de permissões em ordem alfabética pt-BR (prints 02 e 07). */
export const LINHAS_MATRIZ_PLATAFORMA: readonly LinhaMatrizPlataforma[] = [
  { tipo: 'assunto', assunto: 'auditoria', rotulo: ROTULO_ASSUNTO_PLATAFORMA.auditoria },
  { tipo: 'assunto', assunto: 'empresas', rotulo: ROTULO_ASSUNTO_PLATAFORMA.empresas },
  { tipo: 'assunto', assunto: 'integracao', rotulo: ROTULO_ASSUNTO_PLATAFORMA.integracao },
  { tipo: 'assunto', assunto: 'notificacoes', rotulo: ROTULO_ASSUNTO_PLATAFORMA.notificacoes },
  { tipo: 'perfis', rotulo: 'Perfis' },
  { tipo: 'assunto', assunto: 'usuarios_plataforma', rotulo: ROTULO_ASSUNTO_PLATAFORMA.usuarios_plataforma },
  { tipo: 'assunto', assunto: 'usuarios_clientes', rotulo: ROTULO_ASSUNTO_PLATAFORMA.usuarios_clientes },
];

export const TEXTOS_PORTAL_PERFIS = {
  trilhaGrupo: 'Plataforma',
  trilhaPagina: 'Perfis',
  titulo: 'Perfis da plataforma',
  contagemFixa: '3 perfis',
  carregando: 'Carregando perfis da plataforma…',
  semAcesso: 'Só o Master acessa os perfis da plataforma.',
  somenteLeitura: 'Somente leitura',
  seloMaster: 'Só o Master',
  seloFixo: 'Fixo',
  salvo: 'Perfil atualizado.',
  nadaAlterado: 'Nenhuma permissão foi alterada.',
  salvar: 'Salvar',
  salvando: 'Salvando…',
  cancelar: 'Cancelar',
} as const;

export function ehMasterNaSessao(sessaoAtiva: SessaoAtivaPortal | null | undefined): boolean {
  return sessaoAtiva?.tipo === 'super_admin' && sessaoAtiva.perfil_plataforma === 'superadmin';
}

export function rotuloUsuariosPerfil(n: number): string {
  return n === 1 ? '1 usuário' : `${n} usuários`;
}

export function tituloDialogoPerfil(perfil: PerfilPlataforma): string {
  return `Editar perfil · ${ROTULO_PERFIL_PLATAFORMA[perfil]}`;
}

export function parTravadoPlataforma(
  item: Pick<PerfilPlataformaEditavelItem, 'travados'>,
  assunto: AssuntoPlataforma,
  verbo: VerboPlataforma,
): boolean {
  return item.travados.includes(`${assunto}.${verbo}`);
}

export function assuntoComFixoPlataforma(
  item: Pick<PerfilPlataformaEditavelItem, 'travados'>,
  assunto: AssuntoPlataforma,
): boolean {
  return VERBOS_PLATAFORMA.some((v) => parTravadoPlataforma(item, assunto, v));
}

export function clonarMatrizPlataforma(m: MatrizPerfisPlataforma): MatrizPerfisPlataforma {
  return {
    auditoria: { ...m.auditoria },
    empresas: { ...m.empresas },
    integracao: { ...m.integracao },
    notificacoes: { ...m.notificacoes },
    usuarios_plataforma: { ...m.usuarios_plataforma },
    usuarios_clientes: { ...m.usuarios_clientes },
  };
}

/**
 * Alterna um par `(assunto, verbo)` na matriz de edição. Respeita `verboPlataformaSeAplica` e os pares travados (D3).
 * Ao ligar uma ação de escrita (`criar`/`editar`/`inativar`), garante `ver = true` se `ver` não estiver travado.
 * Ao desligar `ver`, desliga os verbos de escrita não travados daquele assunto.
 */
export function alternarPermissaoPlataforma(
  matriz: MatrizPerfisPlataforma,
  item: Pick<PerfilPlataformaEditavelItem, 'travados'>,
  assunto: AssuntoPlataforma,
  verbo: VerboPlataforma,
  marcado: boolean,
): MatrizPerfisPlataforma {
  if (!verboPlataformaSeAplica(assunto, verbo) || parTravadoPlataforma(item, assunto, verbo)) {
    return matriz;
  }
  const linha = { ...matriz[assunto] };
  if (verbo === 'ver') {
    linha.ver = marcado;
    if (!marcado) {
      for (const v of ['criar', 'editar', 'inativar'] as const) {
        if (verboPlataformaSeAplica(assunto, v) && !parTravadoPlataforma(item, assunto, v)) {
          linha[v] = false;
        }
      }
    }
  } else {
    linha[verbo] = marcado;
    if (marcado && !parTravadoPlataforma(item, assunto, 'ver')) {
      linha.ver = true;
    }
  }
  return { ...matriz, [assunto]: linha };
}

/** Calcula apenas os pares alterados entre a matriz original e a editada; devolve `null` se nada mudou. */
export function diferencaMatrizPlataforma(
  original: MatrizPerfisPlataforma,
  editada: MatrizPerfisPlataforma,
): EditarPerfilPlataformaEntrada['permissoes'] | null {
  const diff: EditarPerfilPlataformaEntrada['permissoes'] = {};
  let mudou = false;
  for (const l of LINHAS_MATRIZ_PLATAFORMA) {
    if (l.tipo !== 'assunto') continue;
    const par: Partial<Record<VerboPlataforma, boolean>> = {};
    let mudouAssunto = false;
    for (const v of VERBOS_PLATAFORMA) {
      if (!verboPlataformaSeAplica(l.assunto, v)) continue;
      if (original[l.assunto][v] !== editada[l.assunto][v]) {
        par[v] = editada[l.assunto][v];
        mudouAssunto = true;
        mudou = true;
      }
    }
    if (mudouAssunto) diff[l.assunto] = par;
  }
  return mudou ? diff : null;
}
