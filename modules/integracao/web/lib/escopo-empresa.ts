import { Uuid } from '../../contracts/base';

/** A identidade serve apenas para separar estado/cache entre sessões. A API verifica o JWT e decide a autorização. */
export function escopoDaEmpresa(usuario: { id?: string; tenant_id?: string } | null, token: string): string | null {
  if (!usuario || !Uuid.safeParse(usuario.id).success) return null;
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const claims: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    if (!claims || typeof claims !== 'object' || !('sub' in claims) || claims.sub !== usuario.id || !('tid' in claims)) return null;
    const empresa = Uuid.safeParse(claims.tid);
    if (!empresa.success || (usuario.tenant_id !== undefined && usuario.tenant_id !== empresa.data)) return null;
    return 'bko:' + empresa.data + ':' + usuario.id;
  } catch {
    return null;
  }
}
