'use client';
import {
  BibliotecaEsqueciSenhaEntrada,
  BibliotecaLoginEntrada,
  BibliotecaManualDetalheSchema,
  BibliotecaManualResumoSchema,
  BibliotecaPesquisaEntrada,
  BibliotecaPesquisaResposta,
  BibliotecaSessaoResposta,
  BibliotecaUsuarioSchema,
  SuporteChamadoEntrada,
  SuporteChamadoResposta,
  type BibliotecaManualDetalhe,
  type BibliotecaManualResumo,
  type BibliotecaPesquisaResposta as RespostaPesquisaBiblioteca,
  type BibliotecaSessaoResposta as SessaoBiblioteca,
  type BibliotecaUsuario,
  type SuporteChamadoEntrada as EntradaChamadoSuporte,
  type SuporteChamadoResposta as RespostaChamadoSuporte,
} from '@macuxi/platform-sdk';
import { z } from 'zod';

export const CHAVE_SESSAO_BIBLIOTECA = 'macuxi.biblioteca.sessao';

export class ErroBibliotecaApi extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codigo?: string,
  ) {
    super(message);
    this.name = 'ErroBibliotecaApi';
  }
}

export function lerSessaoBiblioteca(): SessaoBiblioteca | null {
  if (typeof window === 'undefined') return null;
  try {
    const bruto = window.sessionStorage.getItem(CHAVE_SESSAO_BIBLIOTECA);
    if (!bruto) return null;
    const parsed = BibliotecaSessaoResposta.safeParse(JSON.parse(bruto));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function salvarSessaoBiblioteca(sessao: SessaoBiblioteca): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(CHAVE_SESSAO_BIBLIOTECA, JSON.stringify(sessao));
}

export function limparSessaoBiblioteca(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(CHAVE_SESSAO_BIBLIOTECA);
}

async function requisitarJson<T>(
  caminho: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  token?: string | null,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('content-type') && init.body) {
    headers.set('content-type', 'application/json');
  }
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  const resp = await fetch(`/api-proxy${caminho}`, {
    ...init,
    headers,
    cache: 'no-store',
  });
  const corpo = (await resp.json().catch(() => null)) as {
    mensagem?: string;
    message?: string;
    codigo?: string;
  } | null;
  if (!resp.ok) {
    throw new ErroBibliotecaApi(
      corpo?.mensagem || corpo?.message || 'Não foi possível concluir a solicitação agora.',
      resp.status,
      corpo?.codigo,
    );
  }
  return schema.parse(corpo);
}

export async function entrarBiblioteca(email: string, senha: string): Promise<SessaoBiblioteca> {
  const payload = BibliotecaLoginEntrada.parse({ email, senha });
  const sessao = await requisitarJson(
    '/biblioteca/auth/login',
    { method: 'POST', body: JSON.stringify(payload) },
    BibliotecaSessaoResposta,
  );
  salvarSessaoBiblioteca(sessao);
  return sessao;
}

export async function pedirRedefinicaoSenhaBiblioteca(
  email: string,
): Promise<{ ok: boolean; validade_horas: number; mensagem: string }> {
  const payload = BibliotecaEsqueciSenhaEntrada.parse({ email });
  return requisitarJson(
    '/biblioteca/auth/esqueci-senha',
    { method: 'POST', body: JSON.stringify(payload) },
    z.object({ ok: z.boolean(), validade_horas: z.number(), mensagem: z.string() }),
  );
}

export async function obterEuBiblioteca(token: string): Promise<BibliotecaUsuario> {
  const res = await requisitarJson(
    '/biblioteca/eu',
    { method: 'GET' },
    z.object({ usuario: BibliotecaUsuarioSchema }),
    token,
  );
  return res.usuario;
}

export async function listarManuaisBiblioteca(
  token: string,
  categoria?: string | null,
): Promise<{ manuais: BibliotecaManualResumo[]; pode_tecnico: boolean }> {
  const qs = categoria && categoria !== 'Todos' ? `?categoria=${encodeURIComponent(categoria)}` : '';
  return requisitarJson(
    `/biblioteca/manuais${qs}`,
    { method: 'GET' },
    z.object({
      manuais: z.array(BibliotecaManualResumoSchema),
      pode_tecnico: z.boolean(),
    }),
    token,
  );
}

export async function obterManualBiblioteca(token: string, slug: string): Promise<BibliotecaManualDetalhe> {
  const res = await requisitarJson(
    `/biblioteca/manuais/${encodeURIComponent(slug)}`,
    { method: 'GET' },
    z.object({ manual: BibliotecaManualDetalheSchema }),
    token,
  );
  return res.manual;
}

export async function pesquisarBiblioteca(
  token: string,
  consulta: string,
): Promise<RespostaPesquisaBiblioteca> {
  const payload = BibliotecaPesquisaEntrada.parse({ consulta });
  return requisitarJson(
    '/biblioteca/pesquisar',
    { method: 'POST', body: JSON.stringify(payload) },
    BibliotecaPesquisaResposta,
    token,
  );
}

export async function enviarChamadoSuporte(
  entrada: EntradaChamadoSuporte,
  token?: string | null,
): Promise<RespostaChamadoSuporte> {
  const payload = SuporteChamadoEntrada.parse(entrada);
  return requisitarJson(
    '/suporte/chamados',
    { method: 'POST', body: JSON.stringify(payload) },
    SuporteChamadoResposta,
    token,
  );
}
