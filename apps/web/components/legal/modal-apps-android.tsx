'use client';

/**
 * Modal "Apps Macuxi (Android)" (simulação aprovada 03_fdv_modal_apps_1366.png): aberto pelo botão "Baixar app oficial"
 * do rodapé azul dentro do BKO autenticado. Consulta `GET /core/apps/novidades` somente quando aberto, sem importar
 * nada de `modules/core/web` (fronteira limpa do `apps/web`).
 */
import { useEffect, useState } from 'react';
import { NOME_APP_VARIANTE, urlDePacoteValida, VARIANTES_APP, type VarianteApp } from '@macuxi/platform-sdk';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, classesDoBotao, cx, Dialog, ErrorBlock, LoadingBlock } from '@macuxi/ui/web';

export interface AppNovidadeItem {
  variante: VarianteApp;
  versao?: string | null;
  link?: string | null;
  motivo?: string | null;
}

interface NovidadesAppsModalResposta {
  apps: readonly AppNovidadeItem[];
}

const DETALHE_APP: Readonly<Record<VarianteApp, { subtitulo: string; icone: string }>> = {
  campo: {
    subtitulo: 'Vendedor e promotor · Android',
    icone: '/marca/icone-campo-128.png',
  },
  gestao: {
    subtitulo: 'Supervisor e gerente · Android',
    icone: '/marca/icone-gestao-128.png',
  },
};

export function motivoLegivel(motivo: string | null | undefined): string {
  switch (motivo) {
    case 'SEM_PERMISSAO':
      return 'Peça o link de instalação ao administrador da empresa.';
    case 'APP_SEM_LICENCA':
      return 'Módulo não contratado nesta empresa.';
    case 'APP_SEM_PACOTE':
      return 'Nenhuma versão oficial publicada no momento.';
    default:
      return 'Link de download indisponível no momento.';
  }
}

function maiorVersao(apps: readonly AppNovidadeItem[]): string | null {
  const versoes = apps.map((a) => a.versao?.trim()).filter((v): v is string => Boolean(v));
  if (versoes.length === 0) return null;
  return versoes.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null;
}

export function ConteudoModalAppsAndroid({
  apps,
  copiado,
  avisoCopia,
  onCopiar,
}: {
  apps: readonly AppNovidadeItem[];
  copiado: VarianteApp | null;
  avisoCopia?: string | null;
  onCopiar: (variante: VarianteApp, link: string) => void;
}) {
  const porVariante = new Map<VarianteApp, AppNovidadeItem>(apps.map((a) => [a.variante, a]));
  const producao = process.env.NODE_ENV === 'production';

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="modal-apps-android.grade">
        {VARIANTES_APP.map((variante) => {
          const nome = NOME_APP_VARIANTE[variante];
          const detalhe = DETALHE_APP[variante];
          const item = porVariante.get(variante);
          const linkSeguro = item?.link && urlDePacoteValida(item.link, producao) ? item.link : null;
          return (
            <section
              key={variante}
              data-testid={`modal-apps-android.${variante}`}
              className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4"
            >
              <div className="flex items-center gap-3">
                <img src={detalhe.icone} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-xl" />
                <div className="flex min-w-0 flex-col">
                  <h3 className="m-0 text-[15px] font-bold text-ink">{nome}</h3>
                  <span className="text-[12.5px] text-ink-2">{detalhe.subtitulo}</span>
                </div>
              </div>
              {linkSeguro ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={linkSeguro}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Baixar APK do ${nome}`}
                    data-testid={`modal-apps-android.${variante}.baixar`}
                    className={cx(classesDoBotao('secondary'), 'min-h-10 no-underline')}
                  >
                    Baixar APK
                  </a>
                  <Button
                    type="button"
                    aria-label={`Copiar link do ${nome}`}
                    data-testid={`modal-apps-android.${variante}.copiar`}
                    className="min-h-10"
                    onClick={() => onCopiar(variante, linkSeguro)}
                  >
                    {copiado === variante ? 'Link copiado' : 'Copiar link'}
                  </Button>
                </div>
              ) : (
                <p className="m-0 text-[13px] text-ink-2" data-testid={`modal-apps-android.${variante}.motivo`}>
                  {motivoLegivel(item?.motivo)}
                </p>
              )}
            </section>
          );
        })}
      </div>
      <p
        role="status"
        aria-live="polite"
        data-testid="modal-apps-android.status-copia"
        className={cx('m-0 text-[13px] text-ink-2', !avisoCopia && 'sr-only')}
      >
        {avisoCopia ?? ''}
      </p>
    </div>
  );
}

export function ModalAppsAndroid({ aberto, onFechar }: { aberto: boolean; onFechar: () => void }) {
  const [estado, setEstado] = useState<'ocioso' | 'carregando' | 'pronto' | 'erro'>('ocioso');
  const [apps, setApps] = useState<readonly AppNovidadeItem[]>([]);
  const [erro, setErro] = useState<string>('');
  const [copiado, setCopiado] = useState<VarianteApp | null>(null);
  const [avisoCopia, setAvisoCopia] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!aberto) return;
    let ativo = true;
    setEstado('carregando');
    setErro('');
    api<NovidadesAppsModalResposta>('/core/apps/novidades')
      .then((res) => {
        if (!ativo) return;
        setApps(Array.isArray(res?.apps) ? res.apps : []);
        setEstado('pronto');
      })
      .catch((e) => {
        if (!ativo) return;
        setErro(errorMessage(e));
        setEstado('erro');
      });
    return () => {
      ativo = false;
    };
  }, [aberto, tentativa]);

  useEffect(() => {
    if (!copiado && !avisoCopia) return;
    const t = setTimeout(() => {
      setCopiado(null);
      setAvisoCopia(null);
    }, 2600);
    return () => clearTimeout(t);
  }, [copiado, avisoCopia]);

  const copiar = (variante: VarianteApp, link: string) => {
    const nome = NOME_APP_VARIANTE[variante];
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setAvisoCopia(`Não foi possível copiar automaticamente. Use "Baixar APK" do ${nome}.`);
      return;
    }
    void navigator.clipboard
      .writeText(link)
      .then(() => {
        setCopiado(variante);
        setAvisoCopia(`Link do ${nome} copiado.`);
      })
      .catch(() => {
        setAvisoCopia(`Não foi possível copiar o link do ${nome}. Use "Baixar APK".`);
      });
  };

  const versao = maiorVersao(apps);
  const titulo = versao ? `Apps Macuxi (Android) · v${versao.replace(/^v/i, '')}` : 'Apps Macuxi (Android)';

  return (
    <Dialog
      open={aberto}
      title={titulo}
      largura="larga"
      onClose={onFechar}
      footer={
        <div className="flex w-full items-center gap-2">
          <Button type="button" data-testid="modal-apps-android.fechar" onClick={onFechar}>
            Fechar
          </Button>
        </div>
      }
    >
      {estado === 'carregando' || estado === 'ocioso' ? (
        <LoadingBlock label="Carregando links dos apps Android…" />
      ) : estado === 'erro' ? (
        <ErrorBlock message={erro || 'Não foi possível carregar os links dos apps.'} onRetry={() => setTentativa((n) => n + 1)} />
      ) : (
        <ConteudoModalAppsAndroid apps={apps} copiado={copiado} avisoCopia={avisoCopia} onCopiar={copiar} />
      )}
    </Dialog>
  );
}
