/**
 * Route Handler same-origin para consulta de CEP no portal Plataforma (`GET /api-proxy/portal/cep?cep=69053000`, T-0236).
 * Autenticado pelo cabeçalho `Authorization` da sessão do portal (mesmo padrão de `guia-conector.pdf/route.ts`).
 * Valida 8 dígitos, consulta BrasilAPI com fallback ViaCEP (timeout curto) e nunca grava CEP ou endereço em log.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { consultarCepNoServidor } from '@/lib/portal-cep';

const CABECALHOS_SEGUROS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function apiUrlBase(): string {
  const demo = process.env.NEXT_PUBLIC_API_MODO?.trim().toLowerCase() === 'demo';
  return (process.env.NEXT_PUBLIC_API_URL ?? (demo ? 'http://localhost:8000/v1' : 'http://localhost:8100/v1')).replace(/\/$/, '');
}

async function validarTokenNaApi(auth: string, request: NextRequest, fetcher: typeof fetch): Promise<boolean> {
  const headers: Record<string, string> = { Authorization: auth };
  const app = request.headers.get('x-macuxi-app');
  if (app) headers['x-macuxi-app'] = app;
  try {
    const res = await fetcher(`${apiUrlBase()}/plataforma/sessao`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function responderConsultaCepPortal(
  request: NextRequest,
  fetcher: typeof fetch = (...a) => fetch(...a),
): Promise<NextResponse> {
  const auth = request.headers.get('authorization')?.trim();
  if (!auth || !/^Bearer\s+\S+/i.test(auth)) {
    return NextResponse.json(
      { codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão ausente.' },
      { status: 401, headers: CABECALHOS_SEGUROS },
    );
  }

  const autenticado = await validarTokenNaApi(auth, request, fetcher);
  if (!autenticado) {
    return NextResponse.json(
      { codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão inválida ou expirada.' },
      { status: 401, headers: CABECALHOS_SEGUROS },
    );
  }

  const cep = request.nextUrl.searchParams.get('cep') ?? '';
  const resultado = await consultarCepNoServidor(cep, fetcher);
  if (!resultado.ok) {
    return NextResponse.json(
      { codigo: resultado.codigo, mensagem: resultado.mensagem },
      { status: resultado.status, headers: CABECALHOS_SEGUROS },
    );
  }

  return NextResponse.json(resultado.dados, { status: 200, headers: CABECALHOS_SEGUROS });
}

export async function GET(request: NextRequest) {
  return responderConsultaCepPortal(request);
}
