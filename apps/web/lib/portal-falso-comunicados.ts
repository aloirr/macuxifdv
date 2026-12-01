/**
 * T-0217: comunicados do portal no modo falso (só na memória da aba), como a API (`apps/api/src/comunicados.ts`): só o time da
 * Macuxi; `POST` idempotente pelo `id`; "Todas" = as empresas ativas agora; `PATCH` muda só título, texto e link; `DELETE` 204.
 */
import {
  ComunicadoAlteracaoSchema,
  ComunicadoEntradaSchema,
  type ComunicadoPortal,
} from '@macuxi/platform-sdk';

export const COMUNICADO_FALSO_M = /^\/plataforma\/comunicados(?:\/([^/]+))?$/;

const comunicados = new Map<string, ComunicadoPortal>();

export function zerarComunicadosFalsos() {
  comunicados.clear();
}

const json = (status: number, corpo: unknown) => new Response(status === 204 ? null : JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
const erro = (status: number, codigo: string, mensagem: string) => json(status, { codigo, mensagem });

export interface ContextoComunicadosFalsos {
  superAdmin: boolean;
  /** Ids das empresas ativas agora. */
  ativas: readonly string[];
}

export function responderComunicadosFalsos(metodo: string, id: string | undefined, ctx: ContextoComunicadosFalsos, corpo: unknown): Response {
  if (!ctx.superAdmin) return erro(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi publica comunicados.');
  if (metodo === 'GET' && !id) return json(200, { itens: [...comunicados.values()].sort((a, b) => b.publicado_em.localeCompare(a.publicado_em)) });
  if (metodo === 'POST' && !id) {
    const p = ComunicadoEntradaSchema.safeParse(corpo);
    if (!p.success) return erro(400, 'VALIDACAO', p.error.issues[0]?.message ?? 'Dados inválidos.');
    const c = p.data;
    const novoId = c.id ?? crypto.randomUUID();
    const existente = comunicados.get(novoId);
    if (existente) return json(201, existente);
    const alvo = c.tenant_alvo_id ?? null;
    if (alvo !== null && !ctx.ativas.includes(alvo)) return erro(422, 'EMPRESA_NAO_ENCONTRADA', 'Empresa não encontrada ou não ativa.');
    const novo: ComunicadoPortal = {
      id: novoId,
      tipo: c.tipo,
      titulo: c.titulo,
      texto: c.texto,
      link: c.link ?? null,
      tenant_alvo_id: alvo,
      empresas: alvo === null ? ctx.ativas.length : 1,
      publicado_em: new Date().toISOString(),
    };
    comunicados.set(novoId, novo);
    return json(201, novo);
  }
  const atual = id ? comunicados.get(id) : undefined;
  if (id && metodo === 'PATCH') {
    if (!atual) return erro(404, 'COMUNICADO_NAO_ENCONTRADO', 'Comunicado não encontrado.');
    const p = ComunicadoAlteracaoSchema.safeParse(corpo);
    if (!p.success) return erro(400, 'VALIDACAO', p.error.issues[0]?.message ?? 'Dados inválidos.');
    const novo: ComunicadoPortal = { ...atual, ...p.data, link: p.data.link === undefined ? atual.link : p.data.link };
    comunicados.set(atual.id, novo);
    return json(200, novo);
  }
  if (id && metodo === 'DELETE') {
    comunicados.delete(id);
    return json(204, null);
  }
  return erro(404, 'NAO_ENCONTRADO', 'Rota não encontrada.');
}
