/**
 * Proxy same-origin do Guia do Conector em PDF (`GET /api-proxy/portal/integracao/guia-conector.pdf`, T-0235).
 * Consulta `POST /v1/integracao/conector/download` com a sessão do operador para obter o link temporário real
 * de download do instalador do Conector (auditado pela API) e gera o PDF com esse link clicável + passo a passo
 * de instalação. Se o pacote ainda não estiver publicado (404/501/503), devolve o PDF do guia sem o link presign.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { CODIGO_CONECTOR_SEM_PACOTE, LinkDownloadConectorSchema, type LinkDownloadConector } from '@macuxi/integracao/contracts';
import { gerarPdfGuiaConector, NOME_ARQUIVO_GUIA_CONECTOR } from '@macuxi/integracao/web';
import { CABECALHO_TENANT_PLATAFORMA } from '@macuxi/platform-sdk';

function apiUrlBase(): string {
  const demo = process.env.NEXT_PUBLIC_API_MODO?.trim().toLowerCase() === 'demo';
  return (process.env.NEXT_PUBLIC_API_URL ?? (demo ? 'http://localhost:8000/v1' : 'http://localhost:8100/v1')).replace(/\/$/, '');
}

async function lerJsonSeguro(res: Response): Promise<{ codigo?: string; mensagem?: string } | null> {
  try {
    return (await res.json()) as { codigo?: string; mensagem?: string };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization');
  if (!auth) {
    return NextResponse.json({ codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão ausente.' }, { status: 401 });
  }

  const cabecalhos: Record<string, string> = {
    Authorization: auth,
    'Content-Type': 'application/json',
  };
  const tenant = request.headers.get(CABECALHO_TENANT_PLATAFORMA);
  if (tenant) cabecalhos[CABECALHO_TENANT_PLATAFORMA] = tenant;
  const app = request.headers.get('x-macuxi-app');
  if (app) cabecalhos['x-macuxi-app'] = app;

  let link: LinkDownloadConector | null = null;
  try {
    const res = await fetch(`${apiUrlBase()}/integracao/conector/download`, {
      method: 'POST',
      headers: cabecalhos,
      body: '{}',
      cache: 'no-store',
    });

    if (res.ok) {
      const parsed = LinkDownloadConectorSchema.safeParse(await lerJsonSeguro(res));
      if (parsed.success) link = parsed.data;
    } else {
      const corpo = await lerJsonSeguro(res);
      const semPacote =
        (res.status === 404 && (!corpo?.codigo || corpo.codigo === CODIGO_CONECTOR_SEM_PACOTE || corpo.codigo === 'NAO_ENCONTRADO')) ||
        res.status === 501 ||
        res.status === 503;
      if (!semPacote) {
        return NextResponse.json(
          corpo ?? { codigo: `http_${res.status}`, mensagem: 'Não foi possível gerar o Guia do Conector.' },
          { status: res.status },
        );
      }
    }
  } catch {
    // Sem alcance à API de download: ainda entrega o guia com o passo a passo de instalação.
    link = null;
  }

  const fuso = request.nextUrl.searchParams.get('fuso') ?? undefined;
  const pdf = gerarPdfGuiaConector({ link, fuso });

  return new NextResponse(Buffer.from(pdf), {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${NOME_ARQUIVO_GUIA_CONECTOR}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
