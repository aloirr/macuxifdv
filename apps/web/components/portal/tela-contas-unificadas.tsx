'use client';

/**
 * Painel Unificado `Plataforma › Contas` no Macuxi FDV (T-0250 — Paridade 1:1 com Macuxi ERP).
 *
 * Regras atendidas integralmente:
 * - MENOS É MAIS: grade 12 colunas (`Buscar` 4 col, `Empresa` 3 col, `Sistema` 3 col, `Situação` 2 col);
 *   em `<= 640 px`, filtros 100% preenchidos sem buraco lateral e listagem empilhada sem corte horizontal;
 * - Botões sempre embaixo e juntos: barra única no rodapé do popup (`Salvar` à esquerda; `Cancelar` e `Inativar conta` à direita);
 * - Popup sobre a origem preservando filtros, busca, rolagem e devolvendo foco ao botão gatilho;
 *   cabeçalho branco no desktop (F13); folha tela cheia abaixo do topo com cabeçalho Azul noite e `← Voltar` 44 px em `<= 640 px`;
 * - Zero código da empresa nas colunas/popups; zero marca comercial de terceiros;
 * - RN-PRO-01 (promotor sem acesso a Vendedor/Pedidos) e RN-CORE-33 (vendedor/promotor/supervisor sem BKO/Plataforma).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContaUnificadaItem, PainelContasUnificadasResposta } from '@macuxi/platform-sdk';
import {
  alvoDoTab,
  Badge,
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  IconX,
  LoadingBlock,
  Notice,
  PageHeader,
  Panel,
  SelectField,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';

import { mensagemDoErro } from '@/lib/portal-api';
import {
  ajustarModulosFdvPorPerfil,
  atualizarContaUnificadaPortal,
  inativarContaUnificadaPortal,
  lerPainelContasUnificadas,
  MODULOS_ERP_CATALOGO,
  MODULOS_FDV_CATALOGO,
  PERFIS_ERP_OPCOES,
  PERFIS_FDV_OPCOES,
  resumoErpConta,
  resumoFdvSemDuplicacao,
} from '@/lib/portal-contas';

import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';

export const CHAVE_CONTAS_UNIFICADAS = ['portal', 'contas', 'unificadas'] as const;

type FiltroSistema = 'todos' | 'erp' | 'fdv' | 'email';
type FiltroSituacao = 'todas' | 'ativas' | 'inativas';

export function TelaContasUnificadas() {
  const pode = useTimeMacuxi();
  const q = useQuery({
    queryKey: CHAVE_CONTAS_UNIFICADAS,
    queryFn: lerPainelContasUnificadas,
    enabled: pode === true,
    retry: false,
  });

  if (pode === null) return <LoadingBlock label="Carregando painel unificado de contas…" />;
  if (!pode) return <SemAcessoTimeMacuxi testId="contas.sem-acesso" />;
  return <ConteudoContasUnificadas dados={q.data} carregando={q.isLoading} erro={q.error} aoRecarregar={() => void q.refetch()} />;
}

export function ConteudoContasUnificadas({
  dados,
  carregando = false,
  erro = null,
  aoRecarregar,
  aoSalvarConta = atualizarContaUnificadaPortal,
  aoInativarConta = inativarContaUnificadaPortal,
}: {
  dados?: PainelContasUnificadasResposta;
  carregando?: boolean;
  erro?: unknown;
  aoRecarregar?: () => void;
  aoSalvarConta?: typeof atualizarContaUnificadaPortal;
  aoInativarConta?: typeof inativarContaUnificadaPortal;
}) {
  const qc = useQueryClient();
  const [busca, setBusca] = useState('');
  const [filtroEmpresa, setFiltroEmpresa] = useState('');
  const [filtroSistema, setFiltroSistema] = useState<FiltroSistema>('todos');
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroSituacao>('todas');

  const [editando, setEditando] = useState<ContaUnificadaItem | null>(null);
  const gatilhoRef = useRef<HTMLButtonElement | null>(null);

  const [erpAtivo, setErpAtivo] = useState(false);
  const [erpPerfil, setErpPerfil] = useState('operador');
  const [erpModulos, setErpModulos] = useState<string[]>([]);
  const [fdvAtivo, setFdvAtivo] = useState(false);
  const [fdvPerfil, setFdvPerfil] = useState<
    'admin_cliente' | 'gestor' | 'supervisor' | 'vendedor' | 'promotor' | 'consulta' | 'integracao'
  >('vendedor');
  const [fdvModulos, setFdvModulos] = useState<string[]>([]);
  const [emailAtivo, setEmailAtivo] = useState(false);
  const [mailCargo, setMailCargo] = useState('');
  const [mailSecundario, setMailSecundario] = useState('');

  const [salvando, setSalvando] = useState(false);
  const [avisoPagina, setAvisoPagina] = useState<string | null>(null);
  const [erroPopup, setErroPopup] = useState<string | null>(null);

  const tituloModalId = useId();
  const modalRef = useRef<HTMLDivElement>(null);

  const empresasUnicas = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const e of dados?.empresas ?? []) mapa.set(e.nome, e.nome);
    for (const c of dados?.contas ?? []) mapa.set(c.empresa_nome, c.empresa_nome);
    return [...mapa.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [dados]);

  const contasFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (dados?.contas ?? []).filter((c) => {
      if (filtroEmpresa && c.empresa_nome !== filtroEmpresa) return false;
      if (filtroSistema === 'erp' && !c.erp_ativo) return false;
      if (filtroSistema === 'fdv' && !c.fdv_ativo) return false;
      if (filtroSistema === 'email' && !c.email_corporativo_ativo) return false;
      if (filtroSituacao === 'ativas' && !c.ativa) return false;
      if (filtroSituacao === 'inativas' && c.ativa) return false;
      if (!q) return true;
      return (
        c.nome.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.empresa_nome.toLowerCase().includes(q)
      );
    });
  }, [dados, busca, filtroEmpresa, filtroSistema, filtroSituacao]);

  function abrirEdicao(conta: ContaUnificadaItem, botao: HTMLButtonElement | null) {
    gatilhoRef.current = botao;
    setEditando(conta);
    setErpAtivo(conta.erp_ativo);
    setErpPerfil(conta.erp_perfil ?? 'operador');
    setErpModulos(conta.erp_modulos);
    setFdvAtivo(conta.fdv_ativo);
    const perfil = (conta.fdv_perfil ?? 'vendedor') as typeof fdvPerfil;
    setFdvPerfil(perfil);
    setFdvModulos(ajustarModulosFdvPorPerfil(perfil, conta.fdv_modulos));
    setEmailAtivo(conta.email_corporativo_ativo);
    setMailCargo(conta.mail_cargo ?? '');
    setMailSecundario(conta.mail_email_secundario ?? '');
    setErroPopup(null);
  }

  function fecharEdicao() {
    setEditando(null);
    setErroPopup(null);
    const botao = gatilhoRef.current;
    if (botao && typeof botao.focus === 'function') {
      requestAnimationFrame(() => botao.focus({ preventScroll: true }));
    }
  }

  useEffect(() => {
    if (!editando) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modalRef.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = anterior; };
  }, [editando]);

  useEffect(() => {
    if (!editando) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !salvando) {
        e.preventDefault();
        fecharEdicao();
        return;
      }
      if (e.key !== 'Tab' || !modalRef.current) return;
      const controles = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
        'a[href],button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex]:not([tabindex="-1"])',
      )).filter((el) => el.offsetParent !== null && el.tabIndex >= 0);
      if (!controles.length) {
        e.preventDefault();
        modalRef.current.focus({ preventScroll: true });
        return;
      }
      const alvo = alvoDoTab(controles.length, controles.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (alvo === null) return;
      e.preventDefault();
      controles[alvo]?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editando, salvando]);

  function alternarModuloErp(id: string) {
    setErpModulos((atual) => (atual.includes(id) ? atual.filter((m) => m !== id) : [...atual, id]));
  }

  function alternarModuloFdv(id: string) {
    if (fdvPerfil === 'promotor' && id === 'vendedor') return;
    setFdvModulos((atual) => (atual.includes(id) ? atual.filter((m) => m !== id) : [...atual, id]));
  }

  async function salvarAcessos() {
    if (!editando) return;
    setSalvando(true);
    setErroPopup(null);
    try {
      await aoSalvarConta(editando.email, {
        erp_ativo: erpAtivo,
        erp_perfil: erpPerfil,
        erp_modulos: erpModulos,
        fdv_ativo: fdvAtivo,
        fdv_perfil: fdvPerfil,
        fdv_modulos: ajustarModulosFdvPorPerfil(fdvPerfil, fdvModulos),
        email_corporativo_ativo: emailAtivo,
        mail_cargo: mailCargo.trim(),
        mail_email_secundario: mailSecundario.trim() || null,
      });
      setAvisoPagina(`Acessos atualizados para ${editando.nome}.`);
      fecharEdicao();
      await qc.invalidateQueries({ queryKey: CHAVE_CONTAS_UNIFICADAS });
      aoRecarregar?.();
    } catch (e) {
      setErroPopup(mensagemDoErro(e, 'Não foi possível salvar os acessos da conta.'));
    } finally {
      setSalvando(false);
    }
  }

  async function inativarConta() {
    if (!editando) return;
    setSalvando(true);
    setErroPopup(null);
    try {
      await aoInativarConta(editando.email);
      setAvisoPagina(`Conta ${editando.email} inativada em todos os sistemas.`);
      fecharEdicao();
      await qc.invalidateQueries({ queryKey: CHAVE_CONTAS_UNIFICADAS });
      aoRecarregar?.();
    } catch (e) {
      setErroPopup(mensagemDoErro(e, 'Não foi possível inativar a conta.'));
    } finally {
      setSalvando(false);
    }
  }

  if (carregando && !dados) return <LoadingBlock label="Carregando contas…" />;
  if (erro && !dados) {
    return (
      <ErrorBlock
        message={mensagemDoErro(erro, 'Não foi possível carregar o painel de contas.')}
        onRetry={aoRecarregar}
      />
    );
  }

  const perfilSemBko = fdvPerfil === 'vendedor' || fdvPerfil === 'promotor' || fdvPerfil === 'supervisor';

  return (
    <div
      className="flex min-w-0 max-w-full flex-col gap-4 pb-[calc(var(--mx-altura-rodape-legal,var(--faixa-rodape-altura,44px))+16px)]"
      data-testid="contas.pagina"
    >
      <PageHeader title="Contas" />

      {avisoPagina && (
        <Notice tone="success" onClose={() => setAvisoPagina(null)}>
          {avisoPagina}
        </Notice>
      )}

      {/* Filtros MENOS É MAIS — Grade 12 colunas: Buscar 4, Empresa 3, Sistema 3, Situação 2 */}
      <Panel>
        <div className="grid grid-cols-1 gap-3 min-[641px]:grid-cols-12" data-testid="contas.filtros">
          <label className="flex min-w-0 flex-col gap-1 text-[12px] font-semibold text-accent-ink min-[641px]:col-span-4">
            <span>Buscar</span>
            <input
              type="search"
              data-testid="contas.filtro.busca"
              placeholder="Nome, login (e-mail) ou empresa"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className={CLASSE_CAMPO}
            />
          </label>

          <div className="flex flex-col gap-1 min-[641px]:col-span-3">
            <SelectField
              label="Empresa"
              data-testid="contas.filtro.empresa"
              value={filtroEmpresa}
              onChange={(e) => setFiltroEmpresa(e.target.value)}
            >
              <option value="">Todas as empresas</option>
              {empresasUnicas.map((emp) => (
                <option key={emp} value={emp}>
                  {emp}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="flex flex-col gap-1 min-[641px]:col-span-3">
            <SelectField
              label="Sistema"
              data-testid="contas.filtro.sistema"
              value={filtroSistema}
              onChange={(e) => setFiltroSistema(e.target.value as FiltroSistema)}
            >
              <option value="todos">Todos os sistemas</option>
              <option value="erp">Macuxi ERP</option>
              <option value="fdv">Macuxi FDV</option>
              <option value="email">E-mail corporativo</option>
            </SelectField>
          </div>

          <div className="flex flex-col gap-1 min-[641px]:col-span-2">
            <SelectField
              label="Situação"
              data-testid="contas.filtro.situacao"
              value={filtroSituacao}
              onChange={(e) => setFiltroSituacao(e.target.value as FiltroSituacao)}
            >
              <option value="todas">Todas</option>
              <option value="ativas">Ativas</option>
              <option value="inativas">Inativas</option>
            </SelectField>
          </div>
        </div>
      </Panel>

      {/* Tabela densa desktop + lista empilhada mobile (<= 640 px) sem corte horizontal */}
      <Panel>
        <div className="hidden min-[641px]:block">
          <TableScroll minWidth={920}>
            <table className="w-full border-collapse text-left text-[14px]" data-testid="contas.tabela">
              <thead>
                <tr className="border-b border-line bg-ground/60">
                  <th className={th}>Usuário</th>
                  <th className={th}>Login (e-mail)</th>
                  <th className={th}>Empresa</th>
                  <th className={th}>ERP</th>
                  <th className={th}>FDV</th>
                  <th className={th}>E-mail</th>
                  <th className={th}>Situação</th>
                  <th className={cx(th, 'text-right')}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {contasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-[14px] text-ink-2">
                      Nenhuma conta encontrada para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  contasFiltradas.map((c) => {
                    const erpResumo = resumoErpConta(c);
                    const fdvResumo = resumoFdvSemDuplicacao(c);
                    return (
                      <tr key={c.email} className="border-b border-line last:border-b-0 hover:bg-ground/40">
                        <td className={cx(td, 'font-semibold text-ink')}>{c.nome}</td>
                        <td className={cx(td, 'font-mono text-[13px] text-ink')}>{c.email}</td>
                        <td className={td}>{c.empresa_nome}</td>
                        <td className={td}>
                          {erpResumo ? <span>{erpResumo}</span> : <Badge tone="neutral">• Sem acesso</Badge>}
                        </td>
                        <td className={td}>
                          {fdvResumo ? <span>{fdvResumo}</span> : <Badge tone="neutral">• Sem acesso</Badge>}
                        </td>
                        <td className={td}>
                          {c.email_corporativo_ativo ? (
                            <span className="font-medium text-ink">Ativo</span>
                          ) : (
                            <Badge tone="neutral">• Inativo</Badge>
                          )}
                        </td>
                        <td className={td}>
                          {c.ativa ? <span className="font-medium text-ink">Ativa</span> : <Badge tone="neutral">• Inativa</Badge>}
                        </td>
                        <td className={cx(td, 'text-right')}>
                          <button
                            type="button"
                            data-testid={`contas.editar.${c.email}`}
                            onClick={(e) => abrirEdicao(c, e.currentTarget)}
                            className="font-semibold text-brand hover:underline"
                          >
                            Editar
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </TableScroll>
        </div>

        {/* Cartões empilhados em <= 640 px sem corte horizontal */}
        <div className="flex flex-col gap-3 min-[641px]:hidden" data-testid="contas.lista-mobile">
          {contasFiltradas.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-ink-2">
              Nenhuma conta encontrada para os filtros selecionados.
            </p>
          ) : (
            contasFiltradas.map((c) => {
              const erpResumo = resumoErpConta(c);
              const fdvResumo = resumoFdvSemDuplicacao(c);
              return (
                <article
                  key={c.email}
                  className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-bold text-ink">{c.nome}</div>
                      <div className="break-all font-mono text-[13px] text-ink-2">{c.email}</div>
                      <div className="text-[13px] text-ink-2">{c.empresa_nome}</div>
                    </div>
                    {c.ativa ? <Badge tone="success">Ativa</Badge> : <Badge tone="neutral">• Inativa</Badge>}
                  </div>
                  <div className="grid grid-cols-1 gap-1 border-t border-line pt-2 text-[13px]">
                    <div>
                      <strong>ERP:</strong> {erpResumo ?? '• Sem acesso'}
                    </div>
                    <div>
                      <strong>FDV:</strong> {fdvResumo ?? '• Sem acesso'}
                    </div>
                    <div>
                      <strong>E-mail:</strong> {c.email_corporativo_ativo ? 'Ativo' : '• Inativo'}
                    </div>
                  </div>
                  <div className="flex justify-end border-t border-line pt-2">
                    <button
                      type="button"
                      onClick={(e) => abrirEdicao(c, e.currentTarget)}
                      className="h-11 px-3 font-semibold text-brand"
                    >
                      Editar
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </Panel>

      {/* Popup Editar acessos — cabeçalho branco desktop (F13); folha tela cheia Azul noite + ← Voltar 44 px em <= 640 px */}
      {editando && (
        <div
          className="fixed inset-x-0 top-16 bottom-0 z-[60] flex items-stretch justify-center bg-ink/45 min-[641px]:inset-0 min-[641px]:items-center min-[641px]:p-6"
          onMouseDown={(e) => e.target === e.currentTarget && !salvando && fecharEdicao()}
        >
          <div
            ref={modalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={tituloModalId}
            data-testid="contas.popup.editar"
            className="flex h-full w-full flex-col overflow-hidden bg-surface shadow-xl outline-none min-[641px]:h-auto min-[641px]:max-h-[90dvh] min-[641px]:max-w-[780px] min-[641px]:rounded-2xl"
          >
            {/* Cabeçalho: Azul noite com ← Voltar 44 px em <= 640 px; cabeçalho branco F13 em desktop */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-faixa px-4 py-3 text-white min-[641px]:bg-surface min-[641px]:px-6 min-[641px]:py-4 min-[641px]:text-ink">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={fecharEdicao}
                  disabled={salvando}
                  data-testid="contas.popup.voltar"
                  className="flex h-11 shrink-0 items-center gap-1 rounded-lg border border-faixa-texto px-3 text-[14px] font-semibold text-white min-[641px]:hidden"
                >
                  ← Voltar
                </button>
                <h2 id={tituloModalId} className="m-0 truncate text-[17px] font-bold">
                  Editar acessos — {editando.nome}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                disabled={salvando}
                onClick={fecharEdicao}
                className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-field bg-surface text-ink hover:bg-ground min-[641px]:flex"
              >
                <IconX size={18} />
              </button>
            </div>

            {/* Corpo rolável */}
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-5 pb-6 max-[641px]:[&_label:has(input[type=checkbox])]:min-h-11 max-[641px]:[&_select]:min-h-11">
              {/* Faixa de resumo estática (sem código da empresa, sem input readonly falso) */}
              <div
                data-testid="contas.popup.resumo"
                className="rounded-xl border border-line bg-ground/70 px-4 py-3 text-[14px] text-ink"
              >
                <div className="font-semibold">{editando.empresa_nome}</div>
                <div className="font-mono text-[13px] text-ink-2">{editando.email}</div>
              </div>

              {erroPopup && <Notice tone="danger">{erroPopup}</Notice>}

              {/* Bloco Macuxi ERP */}
              <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <label className="flex items-center gap-2.5 text-[15px] font-bold text-ink">
                  <input
                    type="checkbox"
                    checked={erpAtivo}
                    onChange={(e) => setErpAtivo(e.target.checked)}
                    data-testid="contas.popup.erp-ativo"
                    className="h-4 w-4"
                  />
                  Macuxi ERP
                </label>
                {erpAtivo && (
                  <div className="grid grid-cols-1 gap-3 min-[641px]:grid-cols-12">
                    <div className="min-[641px]:col-span-4">
                      <SelectField
                        label="Perfil no ERP"
                        data-testid="contas.popup.erp-perfil"
                        value={erpPerfil}
                        onChange={(e) => setErpPerfil(e.target.value)}
                      >
                        {PERFIS_ERP_OPCOES.map((o) => (
                          <option key={o.valor} value={o.valor}>
                            {o.rotulo}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                    <div className="min-[641px]:col-span-8">
                      <span className="mb-1.5 block text-[13px] font-semibold text-ink">Módulos ativos</span>
                      <div className="flex flex-wrap gap-2">
                        {MODULOS_ERP_CATALOGO.map((m) => (
                          <label
                            key={m.id}
                            className="flex items-center gap-1.5 rounded-lg border border-line bg-ground/50 px-3 py-1.5 text-[13px] text-ink"
                          >
                            <input
                              type="checkbox"
                              checked={erpModulos.includes(m.id)}
                              onChange={() => alternarModuloErp(m.id)}
                            />
                            {m.rotulo}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Bloco Macuxi FDV (RN-PRO-01 e RN-CORE-33) */}
              <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <label className="flex items-center gap-2.5 text-[15px] font-bold text-ink">
                  <input
                    type="checkbox"
                    checked={fdvAtivo}
                    onChange={(e) => setFdvAtivo(e.target.checked)}
                    data-testid="contas.popup.fdv-ativo"
                    className="h-4 w-4"
                  />
                  Macuxi FDV
                </label>
                {fdvAtivo && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-1 gap-3 min-[641px]:grid-cols-12">
                      <div className="min-[641px]:col-span-4">
                        <SelectField
                          label="Perfil no FDV"
                          data-testid="contas.popup.fdv-perfil"
                          value={fdvPerfil}
                          onChange={(e) => {
                            const novo = e.target.value as typeof fdvPerfil;
                            setFdvPerfil(novo);
                            setFdvModulos((atual) => ajustarModulosFdvPorPerfil(novo, atual));
                          }}
                        >
                          {PERFIS_FDV_OPCOES.map((o) => (
                            <option key={o.valor} value={o.valor}>
                              {o.rotulo}
                            </option>
                          ))}
                        </SelectField>
                      </div>
                      <div className="min-[641px]:col-span-8">
                        <span className="mb-1.5 block text-[13px] font-semibold text-ink">Módulos ativos</span>
                        <div className="flex flex-wrap gap-2">
                          {MODULOS_FDV_CATALOGO.map((m) => {
                            const bloqueadoPorPromotor = fdvPerfil === 'promotor' && m.id === 'vendedor';
                            return (
                              <label
                                key={m.id}
                                className={cx(
                                  'flex items-center gap-1.5 rounded-lg border border-line bg-ground/50 px-3 py-1.5 text-[13px] text-ink',
                                  bloqueadoPorPromotor && 'opacity-50',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  disabled={bloqueadoPorPromotor}
                                  checked={fdvModulos.includes(m.id)}
                                  onChange={() => alternarModuloFdv(m.id)}
                                />
                                {m.rotulo}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    {fdvPerfil === 'promotor' && (
                      <Notice tone="info">
                        Promotor não cria, edita, cancela nem aprova pedidos.
                      </Notice>
                    )}
                    {perfilSemBko && (
                      <Notice tone="info">
                        Este perfil acessa apenas os aplicativos de campo.
                      </Notice>
                    )}
                  </div>
                )}
              </section>

              {/* Bloco E-mail corporativo */}
              <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
                <label className="flex items-center gap-2.5 text-[15px] font-bold text-ink">
                  <input
                    type="checkbox"
                    checked={emailAtivo}
                    onChange={(e) => setEmailAtivo(e.target.checked)}
                    data-testid="contas.popup.email-ativo"
                    className="h-4 w-4"
                  />
                  E-mail corporativo
                </label>
                {emailAtivo && (
                  <div className="grid grid-cols-1 gap-3 min-[641px]:grid-cols-12">
                    <CampoFormulario rotulo="Cargo na assinatura" opcional className="min-[641px]:col-span-6">
                      <input
                        type="text"
                        value={mailCargo}
                        onChange={(e) => setMailCargo(e.target.value)}
                        className={CLASSE_CAMPO}
                      />
                    </CampoFormulario>
                    <CampoFormulario rotulo="E-mail secundário (recuperação)" opcional className="min-[641px]:col-span-6">
                      <input
                        type="email"
                        value={mailSecundario}
                        onChange={(e) => setMailSecundario(e.target.value)}
                        className={CLASSE_CAMPO}
                      />
                    </CampoFormulario>
                  </div>
                )}
              </section>
            </div>

            {/* Barra única no rodapé: Salvar à esquerda; Cancelar e Inativar conta à direita */}
            <div
              data-rodape
              data-testid="contas.popup.rodape"
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] max-[641px]:px-4 max-[641px]:[&_button]:min-h-11"
            >
              <Button
                variant="primary"
                disabled={salvando}
                onClick={() => void salvarAcessos()}
                data-testid="contas.popup.salvar"
              >
                {salvando ? 'Salvando…' : 'Salvar'}
              </Button>
              <div className="flex items-center gap-2">
                <Button disabled={salvando} onClick={fecharEdicao} data-testid="contas.popup.cancelar">
                  Cancelar
                </Button>
                <Button
                  variant="danger"
                  disabled={salvando || !editando.ativa}
                  onClick={() => void inativarConta()}
                  data-testid="contas.popup.inativar"
                >
                  Inativar conta
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
