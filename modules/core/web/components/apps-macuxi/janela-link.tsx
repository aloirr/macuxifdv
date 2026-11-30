'use client';

/**
 * Janela do link de download (T-0218; RN-CORE-67): "Baixar <arquivo>", QR code, "Copiar link", tamanho, validade no fuso da empresa e SHA-256
 * recolhido. O clique em "Gerar link" chama `POST /v1/core/apps/download` (`gerarLinkDoApp`, uma vez por clique) e valida a URL (`urlDePacoteValida`) antes de virar `href` ou QR. O link nunca é
 * guardado: fechar descarta, abrir de novo gera outro. testIDs: `apps-macuxi.janela` · `.baixar` · `.qr` · `.copiar` · `.validade` · `.sha` · `.falha`.
 */
import { urlDePacoteValida, type VarianteApp } from '@macuxi/platform-sdk';
import { api } from '@macuxi/platform-sdk/web';
import {
  Button,
  classesDoBotao,
  cx,
  Dialog,
  formatDateTime,
  IconCopiar,
  IconDownload,
  LoadingBlock,
  Notice,
  QrCodigo,
  useToast,
} from '@macuxi/ui/web';
import { LinkDownloadAppSchema, type LinkDownloadApp } from '../../../contracts';
import {
  API_DOWNLOAD_APP,
  copiarTexto,
  falhaDoLink,
  nomeDoApp,
  tamanhoLegivel,
  TEXTO_LINK_INVALIDO,
  TEXTO_NAO_COPIOU,
  type FalhaDoLink,
} from '../../lib/apps-macuxi';

export type EstadoDoLink =
  { fase: 'gerando' } | { fase: 'pronto'; link: LinkDownloadApp } | { fase: 'falha'; falha: FalhaDoLink };

/** Gera o link (chamado só pelo clique em "Gerar link"). Resposta fora do contrato ou com URL insegura vira falha (a URL nunca chega ao `href`). */
export async function gerarLinkDoApp(variante: VarianteApp): Promise<EstadoDoLink> {
  try {
    const corpo = await api<unknown>(API_DOWNLOAD_APP, { method: 'POST', body: { variante } });
    const r = LinkDownloadAppSchema.safeParse(corpo);
    if (r.success && urlDePacoteValida(r.data.url, process.env.NODE_ENV === 'production'))
      return { fase: 'pronto', link: r.data };
    return { fase: 'falha', falha: { tipo: 'erro', texto: TEXTO_LINK_INVALIDO } };
  } catch (e) {
    return { fase: 'falha', falha: falhaDoLink(e) };
  }
}

/** Corpo da janela, sem efeitos (testável sem DOM). */
export function ConteudoDoLink({
  estado,
  fuso,
  onCopiar,
}: {
  estado: EstadoDoLink;
  fuso: string;
  onCopiar: (texto: string, sha: boolean) => void;
}) {
  if (estado.fase === 'gerando') return <LoadingBlock label="Gerando o link…" />;
  if (estado.fase === 'falha') {
    const { falha } = estado;
    return (
      <div data-testid="apps-macuxi.janela.falha" data-tipo={falha.tipo}>
        <Notice tone={falha.tipo === 'aviso' || falha.tipo === 'em-breve' ? 'warning' : 'danger'}>
          {falha.texto}
        </Notice>
      </div>
    );
  }
  const l = estado.link;
  return (
    <div className="flex flex-col items-center gap-3 py-2 text-center">
      <QrCodigo
        valor={l.url}
        rotulo="QR code do link de download"
        tamanho={176}
        className="rounded-xl border border-line"
      />
      <a
        href={l.url}
        target="_blank"
        rel="noreferrer noopener"
        data-testid="apps-macuxi.janela.baixar"
        className={cx(classesDoBotao('primary', 'md'), 'min-h-11 w-full no-underline sm:w-auto')}
      >
        <IconDownload size={16} /> Baixar {l.arquivo}
      </a>
      <Button
        data-testid="apps-macuxi.janela.copiar"
        className="min-h-11 w-full sm:w-auto"
        onClick={() => onCopiar(l.url, false)}
      >
        <IconCopiar size={16} /> Copiar link
      </Button>
      {l.tamanho_bytes ? (
        <span className="text-[13px] tabular-nums text-ink-2">{tamanhoLegivel(l.tamanho_bytes)}</span>
      ) : null}
      <span className="text-[13px] text-ink-2" data-testid="apps-macuxi.janela.validade">
        O link vale até {formatDateTime(l.expira_em, fuso)}
      </span>
      {l.sha256 && (
        <details data-testid="apps-macuxi.janela.sha" className="w-full text-left text-[12px] text-ink-2">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold select-none">SHA-256</summary>
          <div className="flex flex-wrap items-center gap-2 pb-2">
            <code className="min-w-0 font-mono break-all">{l.sha256}</code>
            <Button size="sm" className="min-h-11" onClick={() => onCopiar(l.sha256 ?? '', true)}>
              Copiar SHA-256
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}

export function JanelaDoLink({
  variante,
  fuso,
  onClose,
  estado,
}: {
  variante: VarianteApp;
  fuso: string;
  onClose: () => void;
  estado: EstadoDoLink;
}) {
  const toast = useToast();
  const copiar = (texto: string, sha: boolean) => {
    void copiarTexto(texto).then((ok) =>
      ok ? toast('success', sha ? 'SHA-256 copiado.' : 'Link copiado.') : toast('warning', TEXTO_NAO_COPIOU),
    );
  };
  return (
    <Dialog
      open
      title={`Link do ${nomeDoApp(variante)}`}
      onClose={onClose}
      footer={
        <Button className="min-h-11" data-testid="apps-macuxi.janela.fechar" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      <div data-testid="apps-macuxi.janela">
        <ConteudoDoLink estado={estado} fuso={fuso} onCopiar={copiar} />
      </div>
    </Dialog>
  );
}
