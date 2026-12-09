'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CATEGORIAS_SISTEMAS_BIBLIOTECA,
  MANUAIS_TECNICOS_ORDEM_ALFABETICA,
  type BibliotecaManualDetalhe,
  type BibliotecaManualResumo,
  type BibliotecaPesquisaResposta,
  type BibliotecaUsuario,
} from '@macuxi/platform-sdk';
import {
  ErroBibliotecaApi,
  lerSessaoBiblioteca,
  limparSessaoBiblioteca,
  listarManuaisBiblioteca,
  obterEuBiblioteca,
  obterManualBiblioteca,
  pesquisarBiblioteca,
} from '@/lib/biblioteca-api';

type FiltroBiblioteca = 'Todos' | 'E-mail' | 'ERP' | 'FDV' | 'Técnico';

export interface TelaBibliotecaProps {
  /** Dados iniciais opcionais para renderização determinística em testes sem rede. */
  sessaoInicial?: { token: string; usuario: BibliotecaUsuario } | null;
  manuaisIniciais?: BibliotecaManualResumo[];
  manualAbertoInicial?: BibliotecaManualDetalhe | null;
  pesquisaInicial?: BibliotecaPesquisaResposta | null;
}

/**
 * Biblioteca de Conhecimento oficial (`https://biblioteca.macuxifdv.com.br`, T-0251).
 * - Topo Azul noite (`48 px` desktop / `52 px` celular): `Biblioteca` à esquerda; identidade por e-mail + `Sair` à direita.
 * - Menu lateral Grafite (`#16202A`) com `/marca/macuxi-logo-negativo-grafite.svg` no topo (MC-0056), sem contadores:
 *   - `SISTEMAS`: `Todos`, `E-mail`, `ERP`, `FDV`
 *   - `TÉCNICO` (restrito a `analista`, `admin`, `superadmin`): 6 manuais em ordem alfabética estrita.
 * - Cabeçalho em 12 colunas direto sobre Pérola (`#F8F6F1`), sem moldura dupla (Padrão 124 A):
 *   `Título · N` (`5/12`) + `Pergunte em linguagem natural` e `Pesquisar` (`7/12`).
 * - Grade horizontalmente preenchida esticando a última linha (`MENOS É MAIS`), selo único por cartão visível apenas em `Todos`.
 * - Leitura em popup (`T-0147`/`F13`, `<= 640 px`: tela cheia Azul noite + `← Voltar` `44 px`, rodapé `Copiar link` | `Fechar`, devolução de foco).
 */
export function TelaBiblioteca({
  sessaoInicial,
  manuaisIniciais,
  manualAbertoInicial = null,
  pesquisaInicial = null,
}: TelaBibliotecaProps = {}) {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(sessaoInicial?.token ?? null);
  const [usuario, setUsuario] = useState<BibliotecaUsuario | null>(sessaoInicial?.usuario ?? null);
  const [carregando, setCarregando] = useState(!sessaoInicial);
  const [manuais, setManuais] = useState<BibliotecaManualResumo[]>(manuaisIniciais ?? []);
  const [filtro, setFiltro] = useState<FiltroBiblioteca>('Todos');
  const [consulta, setConsulta] = useState('');
  const [pesquisando, setPesquisando] = useState(false);
  const [resultadoPesquisa, setResultadoPesquisa] = useState<BibliotecaPesquisaResposta | null>(pesquisaInicial);
  const [erro, setErro] = useState<string | null>(null);
  const [menuMovelAberto, setMenuMovelAberto] = useState(false);

  const [manualAberto, setManualAberto] = useState<BibliotecaManualDetalhe | null>(manualAbertoInicial);
  const [carregandoManual, setCarregandoManual] = useState(false);
  const [linkCopiado, setLinkCopiado] = useState(false);

  const refOrigemFoco = useRef<HTMLElement | null>(null);
  const refBotaoFecharModal = useRef<HTMLButtonElement>(null);

  const rotaEntrar = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.hostname.startsWith('biblioteca.')) {
      return '/entrar';
    }
    return '/biblioteca/entrar';
  }, []);

  useEffect(() => {
    if (sessaoInicial) return;
    const salva = lerSessaoBiblioteca();
    if (!salva) {
      router.replace(rotaEntrar());
      return;
    }
    let ativo = true;
    setToken(salva.token);
    setUsuario(salva.usuario);
    void (async () => {
      try {
        const [eu, lista] = await Promise.all([
          obterEuBiblioteca(salva.token),
          listarManuaisBiblioteca(salva.token),
        ]);
        if (!ativo) return;
        setUsuario(eu);
        setManuais(lista.manuais);
        const manualQuery =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('manual') : null;
        if (manualQuery) {
          const det = await obterManualBiblioteca(salva.token, manualQuery).catch(() => null);
          if (ativo && det) setManualAberto(det);
        }
      } catch (e) {
        if (!ativo) return;
        if (e instanceof ErroBibliotecaApi && e.status === 401) {
          limparSessaoBiblioteca();
          router.replace(rotaEntrar());
          return;
        }
        setErro(e instanceof Error ? e.message : 'Não foi possível carregar os manuais.');
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [router, rotaEntrar, sessaoInicial]);

  const abrirManual = useCallback(
    async (slug: string, gatilho?: HTMLElement | null) => {
      if (gatilho) refOrigemFoco.current = gatilho;
      setErro(null);
      setLinkCopiado(false);
      if (!token) return;
      setCarregandoManual(true);
      try {
        const det = await obterManualBiblioteca(token, slug);
        setManualAberto(det);
      } catch (e) {
        if (e instanceof ErroBibliotecaApi && e.status === 401) {
          limparSessaoBiblioteca();
          router.replace(rotaEntrar());
          return;
        }
        setErro(e instanceof Error ? e.message : 'Manual indisponível para o seu perfil.');
      } finally {
        setCarregandoManual(false);
      }
    },
    [router, rotaEntrar, token],
  );

  const fecharManual = useCallback(() => {
    setManualAberto(null);
    setLinkCopiado(false);
    queueMicrotask(() => refOrigemFoco.current?.focus());
  }, []);

  useEffect(() => {
    if (!manualAberto) return;
    refBotaoFecharModal.current?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        fecharManual();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manualAberto, fecharManual]);

  const manuaisVisiveis = useMemo(() => {
    if (filtro === 'Todos') return manuais;
    if (filtro === 'Técnico') return manuais.filter((m) => m.grupo === 'tecnico');
    return manuais.filter((m) => m.grupo === 'sistemas' && m.categoria === filtro);
  }, [manuais, filtro]);

  const manuaisTecnicosOrdenados = useMemo(() => {
    if (!usuario?.pode_tecnico) return [];
    const tecnicos = manuais.filter((m) => m.grupo === 'tecnico');
    if (tecnicos.length > 0) {
      return [...tecnicos].sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
    }
    return MANUAIS_TECNICOS_ORDEM_ALFABETICA.map((titulo, i) => {
      const slug = titulo
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      return {
        id: `tecnico-${i}`,
        slug: `tecnico-${slug}`,
        grupo: 'tecnico' as const,
        categoria: 'Técnico' as const,
        titulo,
        resumo: '',
        ordem: i,
      };
    });
  }, [manuais, usuario?.pode_tecnico]);

  async function aoPesquisar(ev: FormEvent) {
    ev.preventDefault();
    const q = consulta.trim();
    if (q.length < 2 || !token) return;
    setErro(null);
    setPesquisando(true);
    try {
      const resp = await pesquisarBiblioteca(token, q);
      setResultadoPesquisa(resp);
    } catch (e) {
      if (e instanceof ErroBibliotecaApi && e.status === 401) {
        limparSessaoBiblioteca();
        router.replace(rotaEntrar());
        return;
      }
      setErro(e instanceof Error ? e.message : 'Não foi possível pesquisar agora.');
    } finally {
      setPesquisando(false);
    }
  }

  function limparPesquisa() {
    setConsulta('');
    setResultadoPesquisa(null);
    setErro(null);
  }

  function sair() {
    limparSessaoBiblioteca();
    router.replace(rotaEntrar());
  }

  async function copiarLinkManual(slug: string) {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?manual=${encodeURIComponent(slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopiado(true);
    } catch {
      setLinkCopiado(false);
    }
  }

  const tituloSecao = filtro === 'Todos' ? 'Todos os manuais' : filtro === 'Técnico' ? 'Documentação técnica' : filtro;

  const conteudoMenuLateral = (
    <div className="flex h-full flex-col bg-[#16202A] text-white">
      <div className="border-b border-[#2B3743] px-4 py-4">
        <img
          src="/marca/macuxi-logo-negativo-grafite.svg"
          alt="Macuxi"
          className="h-7 w-auto object-contain"
        />
      </div>

      <nav aria-label="Navegação da Biblioteca" className="flex-1 overflow-y-auto px-3 py-4">
        <p className="px-2.5 text-[11px] font-bold tracking-wider text-[#F59A52] uppercase">
          SISTEMAS
        </p>
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {(['Todos', ...CATEGORIAS_SISTEMAS_BIBLIOTECA] as const).map((cat) => {
            const ativo = filtro === cat;
            return (
              <li key={cat}>
                <button
                  type="button"
                  onClick={() => {
                    setFiltro(cat);
                    setMenuMovelAberto(false);
                  }}
                  aria-current={ativo ? 'page' : undefined}
                  className={`flex min-h-11 w-full cursor-pointer items-center rounded-md px-3 text-left text-[14px] transition-colors ${
                    ativo
                      ? 'border-l-2 border-[#F59A52] bg-[#2B3743] font-semibold text-white'
                      : 'text-[#C9CED5] hover:bg-[#2B3743]/70 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              </li>
            );
          })}
        </ul>

        {usuario?.pode_tecnico && (
          <div className="mt-6" data-testid="biblioteca-menu-tecnico">
            <p className="px-2.5 text-[11px] font-bold tracking-wider text-[#F59A52] uppercase">
              TÉCNICO
            </p>
            <ul className="mt-1.5 flex flex-col gap-0.5">
              {manuaisTecnicosOrdenados.map((item) => (
                <li key={item.slug}>
                  <button
                    type="button"
                    onClick={(ev) => {
                      setFiltro('Técnico');
                      setMenuMovelAberto(false);
                      void abrirManual(item.slug, ev.currentTarget);
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center rounded-md px-3 text-left text-[13px] text-[#C9CED5] transition-colors hover:bg-[#2B3743] hover:text-white"
                  >
                    {item.titulo}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
    </div>
  );

  if (carregando) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F6F1] text-[15px] text-[#4A5562]">
        Carregando Biblioteca de Conhecimento…
      </div>
    );
  }

  return (
    <div data-testid="tela-biblioteca" className="flex min-h-screen w-full flex-col bg-[#F8F6F1] text-[#16202A]">
      {/* Topo Azul noite: 48 px desktop / 52 px celular */}
      <header className="sticky top-0 z-30 flex h-[52px] w-full items-center justify-between gap-3 bg-[#1E3350] px-4 text-white md:h-12 md:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            aria-label="Abrir menu da Biblioteca"
            aria-expanded={menuMovelAberto}
            onClick={() => setMenuMovelAberto((v) => !v)}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-white hover:bg-[#2B3743] md:hidden"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <span className="truncate text-[16px] font-semibold tracking-tight text-white">Biblioteca</span>
        </div>

        <div className="flex min-w-0 items-center gap-3">
          {usuario?.email && (
            <span
              data-testid="biblioteca-identidade"
              className="hidden max-w-[320px] truncate text-[13px] text-[#C9CED5] sm:inline"
              title={usuario.email}
            >
              {usuario.email}
            </span>
          )}
          <button
            type="button"
            onClick={sair}
            className="min-h-9 shrink-0 cursor-pointer rounded-md border border-[#C9CED5]/50 px-3 text-[13px] font-medium text-white hover:bg-[#2B3743] focus-visible:outline-2 focus-visible:outline-[#F59A52]"
          >
            Sair
          </button>
        </div>
      </header>

      <div className="flex min-w-0 flex-1">
        {/* Menu lateral Grafite desktop */}
        <aside className="hidden w-[240px] shrink-0 md:block">{conteudoMenuLateral}</aside>

        {/* Gaveta móvel */}
        {menuMovelAberto && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div className="w-[260px] max-w-[82vw] shadow-xl">{conteudoMenuLateral}</div>
            <button
              type="button"
              aria-label="Fechar menu"
              onClick={() => setMenuMovelAberto(false)}
              className="flex-1 bg-black/40"
            />
          </div>
        )}

        {/* Área principal sobre Pérola (MENOS É MAIS) */}
        <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 py-5 md:px-7 md:py-6">
          {/* Cabeçalho em 12 colunas direto sobre Pérola sem moldura dupla (Padrão 124 A) */}
          <section
            aria-label="Título e pesquisa"
            className="grid grid-cols-12 items-center gap-3"
          >
            <div className="col-span-12 flex items-baseline gap-2 lg:col-span-5">
              <h1 className="text-[20px] font-semibold text-[#16202A]">
                {tituloSecao} <span className="text-[15px] font-normal text-[#4A5562]">· {manuaisVisiveis.length}</span>
              </h1>
            </div>

            <form
              onSubmit={(ev) => void aoPesquisar(ev)}
              className="col-span-12 flex flex-col gap-2 sm:flex-row lg:col-span-7"
            >
              <label htmlFor="bib-busca" className="sr-only">
                Pergunte em linguagem natural
              </label>
              <input
                id="bib-busca"
                type="search"
                value={consulta}
                onChange={(e) => setConsulta(e.target.value)}
                placeholder="Pergunte em linguagem natural"
                className="h-11 min-w-0 flex-1 rounded-lg border border-[#7A8593] bg-white px-3.5 text-[15px] text-[#16202A] focus-visible:outline-2 focus-visible:outline-[#1E3350]"
              />
              <button
                type="submit"
                disabled={pesquisando || consulta.trim().length < 2}
                className="h-11 shrink-0 cursor-pointer rounded-lg bg-[#1E3350] px-5 text-[14px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50"
              >
                {pesquisando ? 'Pesquisando…' : 'Pesquisar'}
              </button>
            </form>
          </section>

          {erro && (
            <div role="alert" className="rounded-lg border border-[#A8261B] bg-[#FDE8E6] px-4 py-3 text-[14px] text-[#A8261B]">
              {erro}
            </div>
          )}

          {/* Resposta sintetizada com barra única de botões no rodapé */}
          {resultadoPesquisa && (
            <section
              data-testid="biblioteca-resposta-sintese"
              aria-label="Resposta da pesquisa"
              className="rounded-xl border border-[#DFE2E6] bg-white p-5"
            >
              <p className="text-[12px] font-semibold tracking-wide text-[#1E3350] uppercase">
                Resposta para &ldquo;{resultadoPesquisa.consulta}&rdquo;
              </p>
              <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-[#16202A]">
                {resultadoPesquisa.resposta}
              </p>

              {resultadoPesquisa.resultados.length > 1 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {resultadoPesquisa.resultados.slice(1, 4).map((item) => (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={(ev) => void abrirManual(item.slug, ev.currentTarget)}
                      className="cursor-pointer rounded-md border border-[#DFE2E6] bg-[#F8F6F1] px-2.5 py-1 text-[13px] font-medium text-[#1E3350] hover:bg-[#ECEEF1]"
                    >
                      {item.titulo}
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#DFE2E6] pt-3">
                {resultadoPesquisa.manual_principal ? (
                  <button
                    type="button"
                    onClick={(ev) => void abrirManual(resultadoPesquisa.manual_principal!.slug, ev.currentTarget)}
                    className="min-h-11 cursor-pointer rounded-lg bg-[#1E3350] px-4 text-[14px] font-semibold text-white hover:opacity-95"
                  >
                    Abrir: {resultadoPesquisa.manual_principal.titulo}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={limparPesquisa}
                  className="min-h-11 cursor-pointer rounded-lg border border-[#DFE2E6] bg-white px-4 text-[14px] font-medium text-[#16202A] hover:bg-[#ECEEF1]"
                >
                  Limpar
                </button>
              </div>
            </section>
          )}

          {/* Grade horizontalmente preenchida esticando a última linha (MENOS É MAIS) */}
          <section aria-label="Lista de manuais" className="flex flex-wrap gap-4" data-testid="biblioteca-grade">
            {manuaisVisiveis.map((manual) => (
              <article
                key={manual.slug}
                className="flex min-w-[280px] flex-[1_1_300px] flex-col justify-between rounded-xl border border-[#DFE2E6] bg-white p-4 transition-colors hover:border-[#1E3350]/50"
              >
                <div>
                  {filtro === 'Todos' && (
                    <span
                      data-testid="biblioteca-cartao-selo"
                      className={`inline-block rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                        manual.grupo === 'tecnico'
                          ? 'bg-[#FFF1D6] text-[#7A4F00]'
                          : 'bg-[#ECEEF1] text-[#1E3350]'
                      }`}
                    >
                      {manual.grupo === 'tecnico' ? 'Técnico · Restrito' : manual.categoria}
                    </span>
                  )}
                  <h2 className="mt-2 text-[16px] font-semibold leading-snug text-[#16202A]">
                    {manual.titulo}
                  </h2>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#4A5562]">{manual.resumo}</p>
                </div>

                <div className="mt-4 flex items-center justify-start border-t border-[#ECEEF1] pt-3">
                  <button
                    type="button"
                    onClick={(ev) => void abrirManual(manual.slug, ev.currentTarget)}
                    className="min-h-10 cursor-pointer rounded-lg bg-[#1E3350] px-3.5 text-[13px] font-semibold text-white hover:opacity-95 focus-visible:outline-2 focus-visible:outline-[#1E3350]"
                  >
                    Ler manual
                  </button>
                </div>
              </article>
            ))}

            {manuaisVisiveis.length === 0 && (
              <p className="w-full rounded-xl border border-[#DFE2E6] bg-white p-6 text-[14px] text-[#4A5562]">
                Nenhum manual disponível nesta categoria.
              </p>
            )}
          </section>
        </main>
      </div>

      {/* Popup de leitura (T-0147 / F13): desktop modal branco; <= 640 px folha tela cheia Azul noite + ← Voltar 44 px */}
      {(manualAberto || carregandoManual) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bib-modal-titulo"
          data-testid="biblioteca-popup-manual"
          className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 sm:items-center sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) fecharManual();
          }}
        >
          <div className="flex h-full w-full flex-col overflow-hidden bg-white sm:max-h-[88vh] sm:max-w-[780px] sm:rounded-xl sm:border sm:border-[#DFE2E6] sm:shadow-2xl">
            {/* Cabeçalho: Azul noite com ← Voltar 44 px em <= 640 px; branco limpo no desktop */}
            <header className="flex min-h-[56px] items-center justify-between gap-3 border-b border-[#DFE2E6] bg-[#1E3350] px-4 py-3 text-white sm:bg-white sm:px-6 sm:text-[#16202A]">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={fecharManual}
                  className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg px-2 text-[14px] font-semibold text-white hover:bg-[#2B3743] sm:hidden"
                >
                  ← Voltar
                </button>
                <div className="min-w-0">
                  <h2 id="bib-modal-titulo" className="truncate text-[17px] font-semibold sm:text-[19px]">
                    {manualAberto?.titulo ?? 'Carregando manual…'}
                  </h2>
                  {manualAberto && (
                    <p className="text-[12px] text-[#C9CED5] sm:text-[#4A5562]">
                      {manualAberto.grupo === 'tecnico' ? 'Técnico · Restrito' : manualAberto.categoria}
                    </p>
                  )}
                </div>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              {carregandoManual ? (
                <p className="text-[14px] text-[#4A5562]">Carregando conteúdo…</p>
              ) : manualAberto ? (
                <article className="space-y-4">
                  <p className="rounded-lg bg-[#F8F6F1] px-4 py-3 text-[14px] font-medium text-[#16202A]">
                    {manualAberto.resumo}
                  </p>
                  <div className="whitespace-pre-line text-[15px] leading-relaxed text-[#16202A]">
                    {manualAberto.conteudo}
                  </div>
                </article>
              ) : null}
            </div>

            {/* Rodapé único do popup: Copiar link à esquerda, Fechar à direita */}
            <footer className="flex items-center justify-between gap-3 border-t border-[#DFE2E6] bg-[#F8F6F1] px-5 py-3 sm:px-6">
              <button
                type="button"
                disabled={!manualAberto}
                onClick={() => manualAberto && void copiarLinkManual(manualAberto.slug)}
                className="min-h-11 cursor-pointer rounded-lg bg-[#1E3350] px-4 text-[14px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {linkCopiado ? 'Link copiado' : 'Copiar link'}
              </button>
              <button
                ref={refBotaoFecharModal}
                type="button"
                onClick={fecharManual}
                className="min-h-11 cursor-pointer rounded-lg border border-[#DFE2E6] bg-white px-4 text-[14px] font-medium text-[#16202A] hover:bg-[#ECEEF1]"
              >
                Fechar
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
