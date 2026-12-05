'use client';

/**
 * Tela Nova de Licenças do portal Plataforma (`/config/empresa/licencas`, paridade 1:1 com BKO e Macuxi ERP):
 * - Cabeçalho: `<PageHeader>` com `<h1>Licenças</h1>`, selo discreto do plano atual (ex.: `Plano PME`) e linha de
 *   contexto `Nome da empresa · CÓDIGO` (trilha `Empresa › Licenças` vem da `MolduraPlataforma`).
 * - Tabela Padrão Modelo 1 única no desktop e no mobile com rolagem horizontal limpa (`CLASSE_MOLDURA_TABELA` + `TableScroll`):
 *   `MÓDULO | USUÁRIOS | CONTRATADAS | SITUAÇÃO | AÇÕES`.
 * - Selo só na exceção: `Regular` em texto limpo; selos apenas para `No limite` (warning), `Excedida` (danger) e `Inativa` (neutral).
 * - `<MenuAcoes variante="acoes">` (`Ações ▾`) com as ações reais da API do Portal (`Ativar módulo`, `Inativar módulo`, `Trocar plano` / `Escolher plano`).
 * - Barra única no rodapé (`<RodapeFixo>`, estática e empilhada `w-full` no mobile ≤ 640 px): `Salvar` · `Trocar plano` / `Escolher plano` · `+ Adicionar módulo`.
 * - 100% compatível com a API real do Portal (`GET`/`PUT`/`POST ROTAS_PORTAL.assinatura` e `POST ROTAS_PORTAL.empresas`) e com `portal-falso`.
 */
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CAMINHO_APPS } from '@macuxi/core/web';
import {
  ADICIONAIS,
  CriarEmpresaRespostaSchema,
  FichaAssinaturaSchema,
  MODULOS,
  type Adicional,
  type AdicionalContratado,
  type FichaAssinatura,
  type ItemContado,
  type ModuloId,
} from '@macuxi/platform-sdk';
import {
  Badge,
  Button,
  CLASSE_MOLDURA_TABELA,
  classesDoBotao,
  cx,
  Dialog,
  ErrorBlock,
  IconDownload,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  RodapeFixo,
  TableScroll,
  td,
  th,
  type AcaoDoMenu,
} from '@macuxi/ui/web';

import { chamarPortal, ehRotaAusente, ErroPortal, mensagemDoErro } from '@/lib/portal-api';
import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { diaCivil } from '@/lib/portal-formato';
import { ehModuloSempre, modulosDoPortal } from '@/lib/portal-modulos';
import {
  emTeste,
  fichaSemPlano,
  mensagensDosProblemas,
  problemasDaTroca,
  QUANTIDADE_MAXIMA,
  rotuloDoItem,
  TEXTOS_PLANO,
} from '@/lib/portal-planos';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';

import { chaveDaFicha, DialogoEscolherPlano, DialogoTrocarPlano, useFicha } from './cartao-plano';
import { CHAVE_EMPRESAS } from './tela-empresas';

export interface EmpresaParaLicencas {
  id: string;
  codigo: string;
  razao_social: string;
  cnpj: string | null;
  fuso: string;
  modulos: EmpresaResumo['modulos'];
}

export interface PropsTelaLicencasPortal {
  tenant: string;
  modulos: EmpresaResumo['modulos'];
  /** Dados completos da empresa (para linha de contexto `Nome · CÓDIGO` e gravação de novos módulos em empresa sem plano). */
  empresa?: EmpresaParaLicencas;
  /** Falso para o admin do cliente: somente leitura, sem botões de edição nem troca/escolha de plano (RN-CORE-33). */
  timeMacuxi?: boolean;
  /** Chamado após gravar novos módulos na empresa sem plano para atualizar a lista de empresas no cache. */
  aoAtualizarEmpresa?: () => void;
}

const MODULOS_PORTAL = modulosDoPortal(MODULOS);

function ehAdicional(item: ItemContado): item is Adicional {
  return (ADICIONAIS as readonly string[]).includes(item);
}

function textoUsuarios(n: number): string {
  return n === 1 ? '1 usuário' : `${n} usuários`;
}

function baseInclusaDoAdicional(ficha: FichaAssinatura, adicional: Adicional): number | null {
  if (adicional === 'promotor') return ficha.plano.licencas.promotor;
  const doPlano = ficha.plano.adicionais.find((a) => a.adicional === adicional);
  if (doPlano) return doPlano.incluidos;
  return ficha.plano.modulos.includes(adicional) ? null : 0;
}

function quantidadeExtraSalva(ficha: FichaAssinatura, adicional: Adicional): number {
  return ficha.adicionais.find((a) => a.adicional === adicional)?.quantidade ?? 0;
}

function adicionaisEditadosParaContrato(
  ficha: FichaAssinatura,
  rascunho: Partial<Record<Adicional, number>>,
): AdicionalContratado[] {
  return ADICIONAIS.flatMap((adicional) => {
    const qtd = rascunho[adicional] ?? quantidadeExtraSalva(ficha, adicional);
    return qtd >= 1 ? [{ adicional, quantidade: qtd }] : [];
  });
}

function renderSituacao(emUso: number | null, contratadas: number | null, ativo: boolean) {
  if (!ativo || contratadas === 0) {
    return <Badge tone="neutral">Inativa</Badge>;
  }
  if (emUso !== null && contratadas !== null) {
    if (emUso > contratadas) return <Badge tone="danger">Excedida</Badge>;
    if (emUso === contratadas) return <Badge tone="warning">No limite</Badge>;
  }
  return <span className="text-ink-2">Regular</span>;
}

interface ItemDisponivelParaAdicionar {
  id: string;
  nome: string;
  aoAdicionar: () => void;
}

function ModalAdicionarModulo({
  itens,
  onFechar,
}: {
  itens: readonly ItemDisponivelParaAdicionar[];
  onFechar: () => void;
}) {
  return (
    <Dialog
      open
      title="Adicionar módulo"
      largura="padrao"
      onClose={onFechar}
      footer={
        <div className="flex w-full items-center justify-start gap-2">
          <Button type="button" onClick={onFechar}>
            Fechar
          </Button>
        </div>
      }
    >
      <div data-testid="empresa-licencas.modal-adicionar" className="flex flex-col gap-3">
        {itens.length === 0 ? (
          <p className="m-0 text-[14px] text-ink-2">Todos os módulos já estão ativos para esta empresa.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {itens.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[14px] font-semibold text-ink">{item.nome}</span>
                <Button
                  type="button"
                  data-testid={`empresa-licencas.adicionar.${item.id}`}
                  onClick={() => {
                    item.aoAdicionar();
                    onFechar();
                  }}
                >
                  Adicionar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

export function TelaLicencasPortal({
  tenant,
  modulos,
  empresa,
  timeMacuxi = true,
  aoAtualizarEmpresa,
}: PropsTelaLicencasPortal) {
  const qc = useQueryClient();
  const fichaQ = useFicha(tenant);
  const ficha = fichaQ.data ?? null;
  const semPlano = fichaQ.isError && fichaSemPlano(fichaQ.error);
  const podeEscolher = semPlano && timeMacuxi && !ehRotaAusente(fichaQ.error);

  const [rascunhoExtras, setRascunhoExtras] = useState<Partial<Record<Adicional, number>>>({});
  const [modulosSemPlanoPendentes, setModulosSemPlanoPendentes] = useState<ModuloId[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [errosSalvar, setErrosSalvar] = useState<string[] | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);
  const [modalTrocarAberto, setModalTrocarAberto] = useState(false);
  const [modalEscolherAberto, setModalEscolherAberto] = useState(false);
  const [modalAdicionarAberto, setModalAdicionarAberto] = useState(false);

  const alterarExtra = (adicional: Adicional, novaQtd: number) => {
    if (!ficha) return;
    setErrosSalvar(null);
    setMensagemSucesso(null);
    const salva = quantidadeExtraSalva(ficha, adicional);
    setRascunhoExtras((atual) => {
      const proximo = { ...atual };
      if (novaQtd === salva) delete proximo[adicional];
      else proximo[adicional] = novaQtd;
      return proximo;
    });
  };

  const adicionarModuloSemPlano = (m: ModuloId) => {
    setErrosSalvar(null);
    setMensagemSucesso(null);
    setModulosSemPlanoPendentes((atual) => (atual.includes(m) ? atual : [...atual, m]));
  };

  const removerModuloSemPlano = (m: ModuloId) => {
    setErrosSalvar(null);
    setMensagemSucesso(null);
    setModulosSemPlanoPendentes((atual) => atual.filter((x) => x !== m));
  };

  const adicionaisEditados = useMemo(
    () => (ficha ? adicionaisEditadosParaContrato(ficha, rascunhoExtras) : []),
    [ficha, rascunhoExtras],
  );

  const qtdAlteracoesComPlano = Object.keys(rascunhoExtras).length;
  const qtdAlteracoesSemPlano = modulosSemPlanoPendentes.length;
  const qtdAlteracoes = ficha ? qtdAlteracoesComPlano : qtdAlteracoesSemPlano;

  const problemasValidacao = useMemo(() => {
    if (!ficha || qtdAlteracoesComPlano === 0) return [];
    const adicionaisMapa: Partial<Record<Adicional, string>> = {};
    for (const a of adicionaisEditados) adicionaisMapa[a.adicional] = String(a.quantidade);
    return problemasDaTroca([ficha.plano], ficha, {
      plano: ficha.plano.codigo,
      ciclo: ficha.ciclo,
      adicionais: adicionaisMapa,
      teste: false,
    });
  }, [ficha, qtdAlteracoesComPlano, adicionaisEditados]);

  const adicionaisVendaveisDoPlano = useMemo(() => {
    if (!ficha) return new Set<Adicional>();
    return new Set(ficha.plano.adicionais.map((a) => a.adicional));
  }, [ficha]);

  const disponiveisParaAdicionar = useMemo<ItemDisponivelParaAdicionar[]>(() => {
    if (!timeMacuxi) return [];
    if (ficha) {
      return ficha.licencas.flatMap((l) => {
        if (!ehAdicional(l.item) || !adicionaisVendaveisDoPlano.has(l.item)) return [];
        const base = baseInclusaDoAdicional(ficha, l.item);
        if (base === null) return [];
        const extraAtual = rascunhoExtras[l.item] ?? quantidadeExtraSalva(ficha, l.item);
        if (base + extraAtual > 0) return [];
        const adicionalId = l.item;
        return [
          {
            id: adicionalId,
            nome: rotuloDoItem(adicionalId),
            aoAdicionar: () => alterarExtra(adicionalId, Math.max(1, l.em_uso)),
          },
        ];
      });
    }
    if (semPlano && empresa) {
      return MODULOS_PORTAL.filter(
        (m) => !modulos.some((x) => x.modulo === m.id) && !modulosSemPlanoPendentes.includes(m.id),
      ).map((m) => ({
        id: m.id,
        nome: m.nome,
        aoAdicionar: () => adicionarModuloSemPlano(m.id),
      }));
    }
    return [];
  }, [
    timeMacuxi,
    ficha,
    adicionaisVendaveisDoPlano,
    rascunhoExtras,
    semPlano,
    empresa,
    modulos,
    modulosSemPlanoPendentes,
  ]);

  const podeEditarComPlano = Boolean(
    timeMacuxi &&
      ficha &&
      ficha.licencas.some(
        (l) => ehAdicional(l.item) && adicionaisVendaveisDoPlano.has(l.item) && baseInclusaDoAdicional(ficha, l.item) !== null,
      ),
  );
  const podeEditarSemPlano = Boolean(
    timeMacuxi &&
      semPlano &&
      empresa &&
      (MODULOS_PORTAL.some((m) => !modulos.some((x) => x.modulo === m.id)) || modulosSemPlanoPendentes.length > 0),
  );
  const podeEditarNaTabela = podeEditarComPlano || podeEditarSemPlano;

  const salvar = async () => {
    if (salvando || qtdAlteracoes === 0 || problemasValidacao.length > 0) return;
    setSalvando(true);
    setErrosSalvar(null);
    setMensagemSucesso(null);
    try {
      if (ficha) {
        const nova = await chamarPortal(ROTAS_PORTAL.assinatura(tenant), {
          metodo: 'PUT',
          corpo: {
            plano: ficha.plano.codigo,
            ciclo: ficha.ciclo,
            adicionais: adicionaisEditados,
            pedido_id: crypto.randomUUID(),
          },
          schema: FichaAssinaturaSchema,
        });
        qc.setQueryData(chaveDaFicha(tenant), nova);
        void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS });
        setRascunhoExtras({});
        setMensagemSucesso('Licenças salvas.');
      } else if (semPlano && empresa && modulosSemPlanoPendentes.length > 0) {
        const jaAtivos = new Map(modulos.map((m) => [m.modulo, m.licencas]));
        const listaModulos = MODULOS.filter(
          (m) => ehModuloSempre(m) || jaAtivos.has(m) || modulosSemPlanoPendentes.includes(m),
        ).map((m) => ({
          modulo: m,
          licencas: jaAtivos.has(m) ? (jaAtivos.get(m) ?? null) : null,
        }));
        await chamarPortal(ROTAS_PORTAL.empresas, {
          metodo: 'POST',
          corpo: {
            codigo: empresa.codigo,
            razao_social: empresa.razao_social,
            cnpj: empresa.cnpj ?? '',
            fuso: empresa.fuso,
            modulos: listaModulos,
            parametros: {},
            simular: false,
          },
          schema: CriarEmpresaRespostaSchema,
        });
        setModulosSemPlanoPendentes([]);
        void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS });
        aoAtualizarEmpresa?.();
        setMensagemSucesso('Licenças salvas.');
      }
    } catch (erro) {
      setErrosSalvar(
        erro instanceof ErroPortal && erro.status === 422
          ? mensagensDosProblemas(erro.detalhes, erro.message)
          : [mensagemDoErro(erro)],
      );
    } finally {
      setSalvando(false);
    }
  };

  const badgeCabecalho = ficha ? (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge tone="neutral">{TEXTOS_PLANO.planoDe(ficha.plano.nome)}</Badge>
      {emTeste(ficha) && ficha.teste_ate && (
        <span data-testid="empresa-plano.teste-ate">
          <Badge tone="warning">{TEXTOS_PLANO.testeAte(diaCivil(ficha.teste_ate))}</Badge>
        </span>
      )}
    </span>
  ) : undefined;

  const subtituloCabecalho = empresa ? (
    <span data-testid="empresa-licencas.contexto">
      {empresa.razao_social}
      {empresa.codigo ? (
        <>
          {' · '}
          <span className="tabular-nums">{empresa.codigo}</span>
        </>
      ) : null}
    </span>
  ) : undefined;

  const mostrarColunaAcoes = timeMacuxi && (Boolean(ficha) || (semPlano && (podeEscolher || Boolean(empresa))));
  const mostrarRodapeTime = timeMacuxi && (Boolean(ficha) || (semPlano && (podeEscolher || podeEditarSemPlano)));
  const errosExibidos = errosSalvar ?? (problemasValidacao.length > 0 ? problemasValidacao : null);

  return (
    <div
      data-testid="empresa-pagina.licencas"
      data-sem-plano={semPlano ? 'sim' : undefined}
      className="flex min-w-0 flex-1 flex-col gap-4"
    >
      <PageHeader title="Licenças" badge={badgeCabecalho} subtitle={subtituloCabecalho} />

      {mensagemSucesso && (
        <div data-testid="empresa-licencas.sucesso" aria-live="polite">
          <Notice tone="success" onClose={() => setMensagemSucesso(null)}>
            {mensagemSucesso}
          </Notice>
        </div>
      )}

      {errosExibidos && (
        <div data-testid="empresa-licencas.erro" role="alert">
          <Notice tone="danger">
            {errosExibidos.length === 1 ? (
              errosExibidos[0]
            ) : (
              <ul className="m-0 list-disc pl-4">
                {errosExibidos.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            )}
          </Notice>
        </div>
      )}

      {fichaQ.isPending && <LoadingBlock label={TEXTOS_PLANO.buscandoPlano} />}

      {fichaQ.isError && !semPlano && (
        <ErrorBlock message={mensagemDoErro(fichaQ.error)} onRetry={() => void fichaQ.refetch()} />
      )}

      {ficha && (
        <div className={CLASSE_MOLDURA_TABELA} data-testid="empresa-licencas.tabela">
          <TableScroll minWidth={640}>
            <table className="w-full table-auto border-collapse">
              <thead>
                <tr>
                  <th className={th}>Módulo</th>
                  <th className={`${th} w-[1%] whitespace-nowrap`}>Usuários</th>
                  <th className={`${th} w-[1%] whitespace-nowrap`}>Contratadas</th>
                  <th className={`${th} w-[1%] whitespace-nowrap`}>Situação</th>
                  {mostrarColunaAcoes && (
                    <th className={`${th} w-[1%] text-right whitespace-nowrap`}>
                      <span className="sr-only">Ações</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {ficha.licencas.map((l) => {
                  const rotulo = rotuloDoItem(l.item);
                  const adicionalId = ehAdicional(l.item) ? l.item : null;
                  const vendavel = adicionalId !== null && adicionaisVendaveisDoPlano.has(adicionalId);
                  const baseInclusa = adicionalId !== null ? baseInclusaDoAdicional(ficha, adicionalId) : null;
                  const editavel = timeMacuxi && vendavel && baseInclusa !== null;
                  const extraSalva = adicionalId !== null ? quantidadeExtraSalva(ficha, adicionalId) : 0;
                  const extraAtual = adicionalId !== null ? (rascunhoExtras[adicionalId] ?? extraSalva) : 0;
                  const contratadasAtual = editavel && baseInclusa !== null ? baseInclusa + extraAtual : l.contratadas;
                  const pendente = editavel && extraAtual !== extraSalva;
                  const ativo = contratadasAtual === null || contratadasAtual > 0;

                  const acoes: AcaoDoMenu[] = [];
                  if (timeMacuxi) {
                    if (editavel && adicionalId) {
                      if (contratadasAtual === 0) {
                        acoes.push({
                          id: 'ativar',
                          rotulo: 'Ativar módulo',
                          desligada: salvando,
                          testId: `empresa-licencas.ativar.${l.item}`,
                          aoEscolher: () => alterarExtra(adicionalId, Math.max(1, l.em_uso)),
                        });
                      } else if (extraAtual > 0) {
                        acoes.push({
                          id: 'inativar',
                          rotulo: 'Inativar módulo',
                          perigo: true,
                          desligada: salvando,
                          testId: `empresa-licencas.inativar.${l.item}`,
                          aoEscolher: () => alterarExtra(adicionalId, 0),
                        });
                      }
                    }
                    acoes.push({
                      id: 'trocar-plano',
                      rotulo: 'Trocar plano',
                      desligada: salvando,
                      testId: `empresa-licencas.trocar-plano.${l.item}`,
                      aoEscolher: () => setModalTrocarAberto(true),
                    });
                  }

                  return (
                    <tr key={l.item} data-testid={`empresa-licencas.linha-${l.item}`}>
                      <th scope="row" className={`${td} text-left font-semibold text-ink`}>
                        <span>{rotulo}</span>
                        {pendente && <span className="font-normal text-ink-2"> · Não salvo</span>}
                      </th>
                      <td className={`${td} w-[1%] whitespace-nowrap text-ink-2 tabular-nums`}>
                        {textoUsuarios(l.em_uso)}
                      </td>
                      <td className={`${td} w-[1%] whitespace-nowrap`}>
                        {editavel && adicionalId ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Diminuir licenças de ${rotulo}`}
                              data-testid={`empresa-licencas.menos-${l.item}`}
                              disabled={salvando || extraAtual <= 0}
                              onClick={() => alterarExtra(adicionalId, Math.max(0, extraAtual - 1))}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-field bg-surface text-[15px] font-semibold text-ink transition-colors hover:bg-neutral-soft disabled:cursor-not-allowed disabled:border-line disabled:bg-neutral-soft disabled:text-ink-3"
                            >
                              −
                            </button>
                            <span
                              data-testid={`empresa-licencas.contratadas-${l.item}`}
                              className="min-w-[2.5rem] text-center text-[13px] font-medium text-ink tabular-nums"
                            >
                              {contratadasAtual}
                            </span>
                            <button
                              type="button"
                              aria-label={`Aumentar licenças de ${rotulo}`}
                              data-testid={`empresa-licencas.mais-${l.item}`}
                              disabled={salvando || extraAtual >= QUANTIDADE_MAXIMA}
                              onClick={() => alterarExtra(adicionalId, Math.min(QUANTIDADE_MAXIMA, extraAtual + 1))}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-field bg-surface text-[15px] font-semibold text-ink transition-colors hover:bg-neutral-soft disabled:cursor-not-allowed disabled:border-line disabled:bg-neutral-soft disabled:text-ink-3"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <span
                            data-testid={`empresa-licencas.contratadas-${l.item}`}
                            className="text-ink tabular-nums"
                          >
                            {contratadasAtual === null ? 'Ilimitado' : contratadasAtual}
                          </span>
                        )}
                      </td>
                      <td
                        className={`${td} w-[1%] whitespace-nowrap`}
                        data-testid={`empresa-licencas.situacao-${l.item}`}
                      >
                        {renderSituacao(l.em_uso, contratadasAtual, ativo)}
                      </td>
                      {mostrarColunaAcoes && (
                        <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                          <MenuAcoes
                            variante="acoes"
                            rotulo={`Ações de ${rotulo}`}
                            testId={`empresa-licencas.acoes.${l.item}`}
                            acoes={acoes}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}

      {semPlano && (
        <div className={CLASSE_MOLDURA_TABELA} data-testid="empresa-licencas.tabela">
          <TableScroll minWidth={640}>
            <table className="w-full table-auto border-collapse">
              <thead>
                <tr>
                  <th className={th}>Módulo</th>
                  <th className={`${th} w-[1%] whitespace-nowrap`}>Usuários</th>
                  <th className={`${th} w-[1%] whitespace-nowrap`}>Contratadas</th>
                  <th className={`${th} w-[1%] whitespace-nowrap`}>Situação</th>
                  {mostrarColunaAcoes && (
                    <th className={`${th} w-[1%] text-right whitespace-nowrap`}>
                      <span className="sr-only">Ações</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {MODULOS_PORTAL.map((m) => {
                  const salvo = modulos.find((x) => x.modulo === m.id) ?? null;
                  const pendente = modulosSemPlanoPendentes.includes(m.id);
                  const ativo = Boolean(salvo) || pendente;
                  const contratadasTexto = salvo
                    ? salvo.licencas === null
                      ? 'Ilimitado'
                      : String(salvo.licencas)
                    : pendente
                      ? 'Ilimitado'
                      : '0';

                  const acoes: AcaoDoMenu[] = [];
                  if (timeMacuxi) {
                    if (!salvo && !pendente && empresa) {
                      acoes.push({
                        id: 'ativar',
                        rotulo: 'Ativar módulo',
                        desligada: salvando,
                        testId: `empresa-licencas.ativar.${m.id}`,
                        aoEscolher: () => adicionarModuloSemPlano(m.id),
                      });
                    }
                    if (pendente) {
                      acoes.push({
                        id: 'cancelar-ativacao',
                        rotulo: 'Cancelar ativação',
                        perigo: true,
                        desligada: salvando,
                        testId: `empresa-licencas.cancelar-ativacao.${m.id}`,
                        aoEscolher: () => removerModuloSemPlano(m.id),
                      });
                    }
                    if (podeEscolher) {
                      acoes.push({
                        id: 'escolher-plano',
                        rotulo: TEXTOS_PLANO.escolher,
                        desligada: salvando,
                        testId: `empresa-licencas.escolher-plano.${m.id}`,
                        aoEscolher: () => setModalEscolherAberto(true),
                      });
                    }
                  }

                  return (
                    <tr key={m.id} data-testid={`empresa-licencas.linha-${m.id}`}>
                      <th scope="row" className={`${td} text-left font-semibold text-ink`}>
                        <span>{m.nome}</span>
                        {pendente && <span className="font-normal text-ink-2"> · Não salvo</span>}
                      </th>
                      <td className={`${td} w-[1%] whitespace-nowrap text-ink-2 tabular-nums`}>—</td>
                      <td
                        className={`${td} w-[1%] whitespace-nowrap text-ink tabular-nums`}
                        data-testid={`empresa-licencas.contratadas-${m.id}`}
                      >
                        {contratadasTexto}
                      </td>
                      <td
                        className={`${td} w-[1%] whitespace-nowrap`}
                        data-testid={`empresa-licencas.situacao-${m.id}`}
                      >
                        {renderSituacao(null, ativo ? null : 0, ativo)}
                      </td>
                      {mostrarColunaAcoes && (
                        <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                          {acoes.length > 0 && (
                            <MenuAcoes
                              variante="acoes"
                              rotulo={`Ações de ${m.nome}`}
                              testId={`empresa-licencas.acoes.${m.id}`}
                              acoes={acoes}
                            />
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}

      {mostrarRodapeTime && (
        <RodapeFixo
          testId="empresa-licencas.rodape"
          inicio={
            qtdAlteracoes > 0 ? (
              <span className="text-warning">
                {qtdAlteracoes === 1 ? '1 alteração não salva' : `${qtdAlteracoes} alterações não salvas`}
              </span>
            ) : undefined
          }
        >
          {podeEditarNaTabela && (
            <Button
              variant="primary"
              data-testid="empresa-licencas.salvar"
              disabled={qtdAlteracoes === 0 || salvando || problemasValidacao.length > 0}
              onClick={() => void salvar()}
            >
              {salvando ? 'Salvando…' : 'Salvar'}
            </Button>
          )}
          {ficha && (
            <Button
              variant={podeEditarNaTabela ? 'secondary' : 'primary'}
              data-testid="empresa-plano.trocar"
              disabled={salvando}
              onClick={() => setModalTrocarAberto(true)}
            >
              Trocar plano
            </Button>
          )}
          {podeEscolher && (
            <Button
              variant={podeEditarNaTabela ? 'secondary' : 'primary'}
              data-testid="empresa-plano.escolher"
              disabled={salvando}
              onClick={() => setModalEscolherAberto(true)}
            >
              {TEXTOS_PLANO.escolher}
            </Button>
          )}
          {disponiveisParaAdicionar.length > 0 && (
            <Button
              variant="secondary"
              data-testid="empresa-licencas.adicionar-modulo"
              disabled={salvando}
              onClick={() => setModalAdicionarAberto(true)}
            >
              + Adicionar módulo
            </Button>
          )}
        </RodapeFixo>
      )}

      {!timeMacuxi && (
        <RodapeFixo testId="empresa-licencas.rodape">
          <a
            data-testid="empresa-pagina.apps"
            href={CAMINHO_APPS}
            className={cx(classesDoBotao('secondary'), 'min-h-11 no-underline')}
          >
            <IconDownload size={16} /> Baixar os apps
          </a>
        </RodapeFixo>
      )}

      {timeMacuxi && ficha && modalTrocarAberto && (
        <DialogoTrocarPlano
          tenant={tenant}
          ficha={ficha}
          aoFechar={() => setModalTrocarAberto(false)}
          aoTrocar={(nome) => {
            setModalTrocarAberto(false);
            setRascunhoExtras({});
            setErrosSalvar(null);
            setMensagemSucesso(TEXTOS_PLANO.trocado(nome));
          }}
        />
      )}

      {podeEscolher && modalEscolherAberto && (
        <DialogoEscolherPlano
          tenant={tenant}
          aoFechar={() => {
            setModalEscolherAberto(false);
            setModulosSemPlanoPendentes([]);
          }}
        />
      )}

      {timeMacuxi && modalAdicionarAberto && (
        <ModalAdicionarModulo
          itens={disponiveisParaAdicionar}
          onFechar={() => setModalAdicionarAberto(false)}
        />
      )}
    </div>
  );
}
