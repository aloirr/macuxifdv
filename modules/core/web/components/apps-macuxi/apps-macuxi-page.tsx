'use client';

/**
 * "Apps Macuxi" (T-0218; RN-CORE-67; simulação sino-rodape-download-cabecalho, `?v=download`): destaque da versão vigente, um cartão por app com
 * o link fixo (T-0219: endereço, "Copiar link" e QR; só para quem administra) ou o motivo, "O que mudou na <versão>" e "Versões anteriores"
 * (cada linha abre o que mudou). Lê `GET /v1/core/apps/novidades`. Página em `/apps`, sem item de menu.
 * testIDs: `apps-macuxi` · `.destaque` · `.app.<variante>` · `.<variante>.link` · `.<variante>.copiar` · `.app.<variante>.motivo` · `.sem-permissao` · `.mudou` · `.anteriores` · `.anterior.<versao>`.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { urlDePacoteValida, type VarianteApp } from '@macuxi/platform-sdk';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, Dialog, ErrorBlock, IconChevronRight, IconCopiar, LoadingBlock, Panel, QrCodigo, useToast } from '@macuxi/ui/web';
import {
  NovidadesAppsRespostaSchema,
  type NovidadesAppsResposta,
  type VersaoComVigencia,
} from '../../../contracts';
import {
  API_NOVIDADES_APPS,
  copiarTexto,
  DESCRICAO_APP,
  dataCurtaDaVersao,
  dataDaVersao,
  ICONE_APP,
  nomeDoApp,
  semPermissaoNosDois,
  textoDoMotivo,
  TEXTO_LINK_INVALIDO,
  TEXTO_NAO_COPIOU,
  TEXTO_SEM_PERMISSAO,
  versaoParaInicio,
} from '../../lib/apps-macuxi';
import { divisaoDasVersoes } from '../../../domain';

const TITULO = 'm-0 text-[12px] font-semibold uppercase tracking-wide text-ink-2';

export const useNovidadesApps = () =>
  useQuery({
    queryKey: ['core', 'apps-novidades'],
    queryFn: async () => NovidadesAppsRespostaSchema.parse(await api<unknown>(API_NOVIDADES_APPS)),
  });

function Icone({ variante, className }: { variante: VarianteApp; className: string }) {
  // decorativo: o nome do app já está ao lado
  return <img src={ICONE_APP[variante]} alt="" width={48} height={48} className={className} />;
}

function Grupo({ titulo, itens }: { titulo: string; itens: readonly string[] }) {
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="m-0 text-[15px] font-bold text-ink">{titulo}</h3>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[15px] text-ink">
        {itens.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

/** Novidades e correções de uma versão; sem nenhuma nota, a versão aparece sem lista. */
export function NotasDaVersao({ v }: { v: VersaoComVigencia }) {
  if (v.novidades.length === 0 && v.correcoes.length === 0)
    return <p className="m-0 text-[15px] text-ink-2">Sem notas desta versão.</p>;
  return (
    <div className="flex flex-col gap-3">
      <Grupo titulo="Novidades" itens={v.novidades} />
      <Grupo titulo="Correções" itens={v.correcoes} />
    </div>
  );
}

/** Link fixo do app (T-0219): endereço selecionável, "Copiar link" e o QR do mesmo link (permanente, pode ser impresso). */
export function LinkFixoDoApp({ variante, link, onCopiar }: { variante: VarianteApp; link: string; onCopiar: (texto: string) => void }) {
  const nome = nomeDoApp(variante);
  const seguro = urlDePacoteValida(link, process.env.NODE_ENV === 'production');
  if (!seguro) return <span className="text-[13px] text-ink-2" data-testid={`apps-macuxi.${variante}.link-invalido`}>{TEXTO_LINK_INVALIDO}</span>;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <QrCodigo valor={link} rotulo={`QR code do link do ${nome}`} tamanho={128} className="shrink-0 self-center rounded-xl border border-line sm:self-start" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <code className="min-w-0 select-all break-all rounded-lg bg-surface-2 px-3 py-2 font-mono text-[13px] text-ink" data-testid={`apps-macuxi.${variante}.link`}>
          {link}
        </code>
        <Button className="min-h-11 w-full sm:w-auto sm:self-start" data-testid={`apps-macuxi.${variante}.copiar`} aria-label={`Copiar link do ${nome}`} onClick={() => onCopiar(link)}>
          <IconCopiar size={16} /> Copiar link
        </Button>
      </div>
    </div>
  );
}

function CartaoDoApp({ app, onCopiar }: { app: NovidadesAppsResposta['apps'][number]; onCopiar: (texto: string) => void }) {
  const motivo = textoDoMotivo(app.motivo);
  const nome = nomeDoApp(app.variante);
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-surface p-4" data-testid={`apps-macuxi.app.${app.variante}`}>
      <div className="flex items-center gap-3">
        <Icone variante={app.variante} className="h-12 w-12 shrink-0 rounded-xl" />
        <div className="flex min-w-0 flex-col">
          <h2 className="m-0 text-[17px] font-bold text-ink">{nome}</h2>
          <span className="text-[13px] text-ink-2">
            {DESCRICAO_APP[app.variante]}
            {app.versao ? ` · versão ${app.versao}` : ''}
          </span>
        </div>
      </div>
      {app.link ? (
        <LinkFixoDoApp variante={app.variante} link={app.link} onCopiar={onCopiar} />
      ) : motivo && motivo.tipo !== 'sem-permissao' ? (
        <span className="text-[13px] text-ink-2" data-testid={`apps-macuxi.app.${app.variante}.motivo`}>
          {motivo.texto}
        </span>
      ) : null}
    </li>
  );
}

type Aberta = { tipo: 'versao'; versao: string } | null;

/** Visão pura da página. `inicial` abre a janela já no estado dado (teste). */
export function AppsMacuxiView({
  dados,
  inicial = null,
}: {
  dados: NovidadesAppsResposta;
  inicial?: Aberta;
}) {
  const [aberta, setAberta] = useState<Aberta>(inicial);
  const { vigente, atual: nova, anteriores } = divisaoDasVersoes(dados.versoes, versaoParaInicio(dados.apps));
  const toast = useToast();
  const copiar = (texto: string) => {
    void copiarTexto(texto).then((ok) => (ok ? toast('success', 'Link copiado.') : toast('warning', TEXTO_NAO_COPIOU)));
  };
  const doDialog =
    aberta ? dados.versoes.find((v) => v.versao === aberta.versao) : undefined;
  const fechar = () => setAberta(null);
  return (
    <div className="flex flex-col gap-4" data-testid="apps-macuxi">
      <header className="flex flex-col gap-0.5">
        <h1 className="m-0 text-[24px] font-bold text-ink">Apps Macuxi</h1>
        <span className="text-[15px] text-ink-2">
          Novidades, histórico e link fixo dos apps Android
        </span>
      </header>

      <section
        aria-label="Versão vigente"
        className="flex items-center justify-between gap-4 rounded-2xl bg-accent p-5 text-on-accent"
        data-testid="apps-macuxi.destaque"
      >
        <div className="flex min-w-0 flex-col items-start gap-2">
          {vigente && (
            <span className="rounded-full bg-accent-light px-3 py-1 text-[13px] font-bold text-ink">
              Novo · {vigente}
              {nova ? ` · ${dataDaVersao(nova.data)}` : ''}
            </span>
          )}
          <p className="m-0 text-[20px] font-bold">
            {nova?.destaque?.titulo ?? (nova ? `Versão ${nova.versao}` : 'Apps Macuxi')}
          </p>
          {nova?.destaque && <p className="m-0 text-[15px]">{nova.destaque.texto}</p>}
        </div>
        <div className="hidden shrink-0 gap-3 sm:flex" aria-hidden>
          <Icone variante="campo" className="h-14 w-14 rounded-xl" />
          <Icone variante="gestao" className="h-14 w-14 rounded-xl" />
        </div>
      </section>

      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2">
        {dados.apps.map((a) => (
          <CartaoDoApp key={a.variante} app={a} onCopiar={copiar} />
        ))}
      </ul>
      {semPermissaoNosDois(dados.apps) && (
        <p className="m-0 text-[15px] font-semibold text-ink" data-testid="apps-macuxi.sem-permissao">
          {TEXTO_SEM_PERMISSAO}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        {nova && (
          <Panel
            label={`O que mudou na ${nova.versao}`}
            title={<span className={TITULO}>O que mudou na {nova.versao}</span>}
          >
            <div data-testid="apps-macuxi.mudou">
              <NotasDaVersao v={nova} />
            </div>
          </Panel>
        )}
        {anteriores.length > 0 && (
          <Panel label="Versões anteriores" title={<span className={TITULO}>Versões anteriores</span>}>
            <div
              className="flex gap-3 border-b border-line pb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2"
              aria-hidden
            >
              <span className="w-14 shrink-0">Versão</span>
              <span className="w-12 shrink-0">Data</span>
              <span className="min-w-0 flex-1">Destaque</span>
            </div>
            <ul className="m-0 flex list-none flex-col p-0" data-testid="apps-macuxi.anteriores">
              {anteriores.map((v) => (
                <li key={v.versao} className="border-t border-line first:border-t-0">
                  <button
                    type="button"
                    data-testid={`apps-macuxi.anterior.${v.versao}`}
                    onClick={() => setAberta({ tipo: 'versao', versao: v.versao })}
                    className="flex min-h-11 w-full items-start gap-3 bg-transparent py-2 text-left text-[15px] text-ink"
                  >
                    <span className="w-14 shrink-0 font-semibold tabular-nums">{v.versao}</span>
                    <span className="w-12 shrink-0 tabular-nums text-ink-2">{dataCurtaDaVersao(v.data)}</span>
                    <span className="min-w-0 flex-1 break-words">{v.destaque?.titulo ?? ''}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
                      Ver <IconChevronRight size={14} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>

      {doDialog && (
        <Dialog
          open
          title={`O que mudou na ${doDialog.versao}`}
          subtitle={dataDaVersao(doDialog.data)}
          onClose={fechar}
          footer={
            <Button
              variant="primary"
              className="min-h-11"
              data-testid="apps-macuxi.versao.fechar"
              onClick={fechar}
            >
              Fechar
            </Button>
          }
        >
          <div data-testid="apps-macuxi.versao">
            {doDialog.destaque && (
              <p className="mt-0 mb-3 text-[15px] font-semibold">{doDialog.destaque.titulo}</p>
            )}
            <NotasDaVersao v={doDialog} />
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function AppsMacuxiPage() {
  const q = useNovidadesApps();
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingBlock label="Carregando os apps…" />;
  return <AppsMacuxiView dados={q.data} />;
}
