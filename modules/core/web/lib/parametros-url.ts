/**
 * Parâmetros de URL dos painéis de /parametros/acesso. Os painéis Perfis e Módulos dividem a rota,
 * então cada um lê só o seu parâmetro: um não abre o outro.
 */
export const PARAM_EDITAR_PERFIL = 'editar_perfil';
export const PARAM_MODULOS_PERFIL = 'modulos_perfil';

interface Leitor {
  get(nome: string): string | null;
}

/** Janela de criação de perfil (`?novo=1`). Só abre se não houver perfil em edição explícito. */
export function novoPerfilAberto(params: Leitor): boolean {
  const v = params.get('novo');
  return Boolean(v && v !== '0' && v !== 'false');
}

/**
 * Perfil em edição no painel Perfis: suporta `?editar_perfil=X`, `?editar=X` e o link antigo `?perfil=X`
 * (este último só vale sem `nivel`/`modulos_perfil`, que são do painel Módulos).
 */
export function perfilEmEdicao(params: Leitor): string | null {
  const novo = params.get(PARAM_EDITAR_PERFIL);
  if (novo) return novo;
  const editar = params.get('editar');
  if (editar) return editar;
  const antigo = params.get('perfil');
  if (antigo && !params.get('nivel') && !params.get(PARAM_MODULOS_PERFIL)) return antigo;
  return null;
}

/** Perfil filtrado no painel Módulos: `?modulos_perfil=` ou, no link antigo, `?nivel=…&perfil=X` sem `editar_perfil`/`editar`. */
export function perfilDosModulos(params: Leitor): string | null {
  const novo = params.get(PARAM_MODULOS_PERFIL);
  if (novo) return novo;
  const antigo = params.get('perfil');
  if (antigo && params.get('nivel') && !params.get(PARAM_EDITAR_PERFIL) && !params.get('editar')) return antigo;
  return null;
}

/** Monta a URL preservando parâmetros de outros painéis (ex.: Módulos) e atualizando apenas os parâmetros de Perfis. */
export function urlDaJanelaDePerfil(
  pathname: string,
  atual: { toString(): string },
  alvo: { tipo: 'fechar' } | { tipo: 'novo' } | { tipo: 'editar'; codigo: string },
): string {
  const next = new URLSearchParams(atual.toString());
  next.delete('novo');
  next.delete(PARAM_EDITAR_PERFIL);
  next.delete('editar');
  if (!next.get('nivel') && !next.get(PARAM_MODULOS_PERFIL)) next.delete('perfil');
  if (alvo.tipo === 'novo') next.set('novo', '1');
  else if (alvo.tipo === 'editar') next.set(PARAM_EDITAR_PERFIL, alvo.codigo);
  const qs = next.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
