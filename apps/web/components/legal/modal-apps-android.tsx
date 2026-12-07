'use client';

/**
 * Modal "Apps Macuxi (Android)" (simulação aprovada 03_fdv_modal_apps_1366.png): aberto pelo botão "Baixar app oficial"
 * do rodapé azul em qualquer página (`/config`, `/login`, `/termos`, `/privacidade` e BKO), sem exigir login de tenant.
 * Consulta as rotas públicas `GET /v1/app/versao?variante=<campo|gestao>&contrato=3` (pelo proxy same-origin `/api-proxy`
 * na API real, sem `Authorization`) e combina com os links fixos públicos `<urlApiPublica>/v1/apps/baixar/<variante>`.
 */
import { useEffect, useState } from 'react';
import {
  AppVersaoPublicadaV3Schema,
  CONTRATO_APP_VERSAO_V3,
  linkFixoDoApp,
  NOME_APP_VARIANTE,
  URL_API_PUBLICA_PADRAO,
  urlDePacoteValida,
  VARIANTES_APP,
  type VarianteApp,
} from '@macuxi/platform-sdk';
import { baseDaChamada, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, classesDoBotao, cx, Dialog, ErrorBlock, LoadingBlock } from '@macuxi/ui/web';

export interface AppNovidadeItem {
  variante: VarianteApp;
  versao?: string | null;
  publicada_em?: string | null;
  link?: string | null;
  motivo?: string | null;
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

/**
 * Base pública HTTPS da API para montar os links fixos `<base>/v1/apps/baixar/<variante>`.
 * No container de produção, `NEXT_PUBLIC_API_URL` é interno (`http://api:8100/v1`), então cai em
 * `URL_API_PUBLICA_PADRAO` (`https://api.macuxifdv.com.br`). Se já for `https://<host>(/v1)?`, preserva o host.
 */
export function resolverUrlApiPublica(apiUrlEnv: string | undefined = process.env.NEXT_PUBLIC_API_URL): string {
  const limpa = apiUrlEnv?.trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  if (limpa && /^https:\/\/[^\s/?#@]+$/.test(limpa)) return limpa;
  return URL_API_PUBLICA_PADRAO;
}

/** Formata data ISO UTC em `dd/MM/yyyy` no fuso de Manaus; ausente ou inválida = `null`. */
export function formatarDataPublicacaoApp(isoUtc: string | null | undefined): string | null {
  if (!isoUtc) return null;
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

/**
 * Consulta as duas variantes nas rotas 100% públicas `GET /v1/app/versao?variante=<v>&contrato=3` (via proxy same-origin
 * `/api-proxy/app/versao?...` na API real, sem header `Authorization` e sem sessão de tenant) e combina com os links fixos
 * públicos `<urlApiPublica>/v1/apps/baixar/<variante>`. Trata 404 por variante graciosamente sem derrubar a outra.
 */
export async function carregarAppsPublicos(
  fetchImpl: typeof fetch = fetch,
  urlApiPublica: string = resolverUrlApiPublica(),
  baseConsulta: string = baseDaChamada('GET'),
): Promise<readonly AppNovidadeItem[]> {
  let falhasTecnicas = 0;
  let ultimoErro = '';

  const itens = await Promise.all(
    VARIANTES_APP.map(async (variante): Promise<AppNovidadeItem> => {
      const url = `${baseConsulta}/app/versao?variante=${variante}&contrato=${CONTRATO_APP_VERSAO_V3}`;
      try {
        const res = await fetchImpl(url, { cache: 'no-store' });
        if (res.status === 404) {
          return { variante, versao: null, publicada_em: null, link: null, motivo: 'APP_SEM_PACOTE' };
        }
        if (!res.ok) {
          falhasTecnicas += 1;
          ultimoErro = `Não foi possível consultar o ${NOME_APP_VARIANTE[variante]} (HTTP ${res.status}).`;
          return { variante, versao: null, publicada_em: null, link: null, motivo: null };
        }
        const bruto: unknown = await res.json();
        const parsed = AppVersaoPublicadaV3Schema.safeParse(bruto);
        if (!parsed.success) {
          falhasTecnicas += 1;
          ultimoErro = 'Resposta inesperada ao consultar os apps Android.';
          return { variante, versao: null, publicada_em: null, link: null, motivo: null };
        }
        const dados = parsed.data;
        return {
          variante,
          versao: dados.versao,
          publicada_em: dados.publicada_em,
          link: dados.apk_url ?? linkFixoDoApp(urlApiPublica, variante),
          motivo: null,
        };
      } catch (e) {
        falhasTecnicas += 1;
        ultimoErro = errorMessage(e);
        return { variante, versao: null, publicada_em: null, link: null, motivo: null };
      }
    }),
  );

  if (falhasTecnicas === VARIANTES_APP.length) {
    throw new Error(ultimoErro || 'Não foi possível carregar os links dos apps.');
  }
  return itens;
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
          const versaoLimpa = item?.versao?.trim().replace(/^v/i, '') || null;
          const dataPublicacao = formatarDataPublicacaoApp(item?.publicada_em);
          const metaVersao = versaoLimpa ? `v${versaoLimpa}${dataPublicacao ? ` · ${dataPublicacao}` : ''}` : null;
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
                  {metaVersao && (
                    <span
                      data-testid={`modal-apps-android.${variante}.versao`}
                      className="text-[12px] text-ink-2 tabular-nums"
                    >
                      {metaVersao}
                    </span>
                  )}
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
    carregarAppsPublicos()
      .then((itens) => {
        if (!ativo) return;
        setApps(itens);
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
