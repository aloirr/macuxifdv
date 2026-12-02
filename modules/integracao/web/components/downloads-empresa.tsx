'use client';

import { useState } from 'react';
import { ApiRequestError, downloadBlob, filenameFromDisposition } from '@macuxi/platform-sdk/web';
import { Button, formatTime, IconDownload, Panel, useToast } from '@macuxi/ui/web';
import { CODIGO_CONECTOR_SEM_PACOTE, type LinkDownloadConector } from '../../contracts/conector-download';

const textoIndisponivel = 'Ainda não disponível neste servidor.';

export function mensagemDaIntegracao(erro: unknown): string {
  if (erro instanceof ApiRequestError) {
    if (erro.status === 404 && ['NAO_ENCONTRADO', 'http_404'].includes(erro.code)) return textoIndisponivel;
    if (erro.message.trim() && !/^(\{|\[)|\n\s+at\s/.test(erro.message)) return erro.message;
  }
  return 'Algo deu errado. Tente de novo; se continuar, avise o suporte.';
}

export function BaixarConectorEmpresa({ baixar, fuso }: { baixar: () => Promise<LinkDownloadConector>; fuso?: string }) {
  const toast = useToast();
  const [link, setLink] = useState<LinkDownloadConector | null>(null);
  const [emBreve, setEmBreve] = useState(false);
  const [gerando, setGerando] = useState(false);
  const testId = 'integracao.baixar-conector';
  async function gerar() {
    if (gerando) return;
    setGerando(true);
    setLink(null);
    try {
      setLink(await baixar());
    } catch (e) {
      if (e instanceof ApiRequestError && ((e.status === 404 && [CODIGO_CONECTOR_SEM_PACOTE, 'NAO_ENCONTRADO', 'http_404'].includes(e.code)) || [501, 503].includes(e.status))) setEmBreve(true);
      else if (e instanceof ApiRequestError && e.status === 429) toast('warning', 'Muitos links seguidos. Espere um minuto e tente de novo.');
      else toast('danger', mensagemDaIntegracao(e));
    } finally {
      setGerando(false);
    }
  }
  if (emBreve) return <span data-testid={testId}>Baixar o Conector: <span className="text-ink-2">em breve.</span></span>;
  const bytes = link?.tamanho_bytes;
  const pacote = bytes && (bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR') + ' KB');
  return (
    <div data-testid={testId} className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="link" data-testid={testId + '-gerar'} onClick={() => void gerar()} disabled={gerando}>
          <IconDownload size={14} /> {gerando ? 'Gerando o link…' : 'Gerar o link do Conector'}
        </Button>
      </div>
      {link && (
        <div data-testid={testId + '-link'} className="flex flex-col gap-0.5 text-[13px]">
          <a href={link.url} target="_blank" rel="noreferrer noopener" className="font-semibold text-accent-ink no-underline hover:underline">{link.arquivo ? 'Baixar ' + link.arquivo : 'Baixar o Conector'}</a>
          {pacote && <span className="text-[12px] text-ink-2">{pacote}</span>}
          <span className="text-[12px] text-ink-2">O link vale até {formatTime(link.expira_em, fuso)}.</span>
          {link.sha256 && <span className="break-all font-mono text-[12px] text-ink-2">SHA-256 {link.sha256}</span>}
        </div>
      )}
    </div>
  );
}

const documentos = {
  guia: { caminho: '/api-proxy/_publico/integracao/v1/guia.pdf', nome: 'macuxi-guia-api-v1.pdf' },
  openapi: { caminho: '/api-proxy/_publico/integracao/v1/openapi.json', nome: 'macuxi-openapi-hub-v1.json' },
};

export function GuiaEmpresa() {
  const toast = useToast();
  const [indisponivel, setIndisponivel] = useState(false);
  async function baixar(arquivo: keyof typeof documentos) {
    const doc = documentos[arquivo];
    try {
      const res = await fetch(doc.caminho, { method: 'GET', cache: 'no-store', credentials: 'omit' });
      if (res.status === 404) return setIndisponivel(true);
      if (res.status === 429) return toast('warning', 'Muitos downloads seguidos deste endereço. Espere um minuto e tente de novo.');
      if (!res.ok) throw new Error();
      downloadBlob(await res.blob(), filenameFromDisposition(res.headers.get('content-disposition'), doc.nome));
    } catch {
      toast('danger', 'Não foi possível baixar o documento. Tente de novo.');
    }
  }
  return <Panel title="Guia"><div className="flex flex-wrap items-center gap-x-4 gap-y-2">
    <Button data-testid="integracao.guia" onClick={() => void baixar('guia')}>Baixar o guia (PDF)</Button>
    <Button variant="link" data-testid="integracao.openapi" onClick={() => void baixar('openapi')}>Documentação (OpenAPI 3.1)</Button>
    {indisponivel && <span className="text-[12px] text-ink-2">{textoIndisponivel}</span>}
  </div></Panel>;
}
