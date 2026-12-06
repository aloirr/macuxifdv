'use client';

/**
 * Nova Tela de Licenças do portal Plataforma (`/config/empresa/licencas`):
 * - Cabeçalho: `<PageHeader>` com `<h1>Licenças</h1>`, pílula discreta `Plano <Nome> · R$ X,XX/mês`, selo de teste
 *   quando aplicável e linha de contexto `Nome · CÓDIGO · Ciclo`.
 * - Bloco de exceção acima da tabela (exibido somente quando há licença excedida `em_uso > contratadas`).
 * - Tabela Padrão Modelo 1 única (desktop e mobile com rolagem horizontal limpa, cabeçalho Azul Noite `#1E3350`,
 *   `th 12 px`, sem tabela aninhada): Stepper `− [qtd] +` em TODAS as 6 linhas (Vendedor, Gestor, BKO com piso na
 *   franquia do plano; Promotor Avulso, Pesquisa, Treinamento com piso 0).
 * - Selo só na exceção: `Regular` em texto limpo (zero badge verde); selos apenas em `No limite`, `Excedida` e `Inativa`.
 * - Bloco de Totais: 4 cartões KPI ocupando 100% horizontalmente (Plano atual, Licenças adicionais +15%, Módulos avulsos, Total mensal).
 * - Barra única no rodapé (`<RodapeFixo>`): Salvar alterações · Trocar plano · + Adicionar módulo · contador · Descartar.
 * - Aumentar licenças acima da franquia NUNCA altera o tipo do plano; o plano só muda pelo botão explícito `Trocar plano`.
 */
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { formatBRL } from '@macuxi/comum/money';
import { CAMINHO_APPS } from '@macuxi/core/web';
import {
  ADICIONAIS,
  compactarLicencasAdicionais,
  CriarEmpresaRespostaSchema,
  FichaAssinaturaSchema,
  MODULOS,
  resumoFinanceiroAssinatura,
  TIPOS_LICENCA_PACOTE,
  type Adicional,
  type AdicionalContratado,
  type ItemContado,
  type LicencasAdicionais,
  type ModuloId,
  type Plano,
  type TipoLicencaPacote,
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
  nomeDoModulo,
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
  QUANTIDADE_MAXIMA,
  rotuloDoItem,
  TEXTOS_PLANO,
} from '@/lib/portal-planos';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';

import { chaveDaFicha, DialogoEscolherPlano, DialogoTrocarPlano, useFicha } from './cartao-plano';
import { BotaoAtualizar } from './botao-atualizar';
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

interface MetaItemPortal {
  nome: string;
  singular: string;
  plural: string;
  subAvulso?: string;
}

const META_ITEM: Readonly<Record<ItemContado, MetaItemPortal>> = Object.freeze({
  vendedor: { nome: 'Vendedor', singular: 'Vendedor', plural: 'Vendedores' },
  gestor: { nome: 'Gestor', singular: 'Gestor', plural: 'Gestores' },
  bko: { nome: 'BKO', singular: 'BKO', plural: 'BKO' },
  promotor: { nome: 'Promotor Avulso', singular: 'Promotor', plural: 'Promotores', subAvulso: 'Módulo avulso · por licença' },
  pesquisa: { nome: 'Pesquisa', singular: 'Pesquisa', plural: 'Pesquisa', subAvulso: 'Módulo avulso · por usuário' },
  treinamento: { nome: 'Treinamento', singular: 'Treinamento', plural: 'Treinamento', subAvulso: 'Módulo avulso · por usuário' },
});

function ehPacote(item: ItemContado): item is TipoLicencaPacote {
  return (TIPOS_LICENCA_PACOTE as readonly string[]).includes(item);
}

function ehAdicional(item: ItemContado): item is Adicional {
  return (ADICIONAIS as readonly string[]).includes(item);
}

function resumoFranquiaDoPlano(plano: Plano): string {
  const partes: string[] = [];
  for (const tipo of TIPOS_LICENCA_PACOTE) {
    const q = plano.licencas[tipo];
    const meta = META_ITEM[tipo];
    if (q === null) partes.push(`${meta.plural} ilimitados`);
    else if (q > 0) partes.push(`${q} ${q === 1 ? meta.singular : meta.plural}`);
  }
  return partes.join(' · ');
}

function modulosInclusosTexto(plano: Plano): string {
  return plano.modulos
    .filter((m) => m !== 'core')
    .map((m) => nomeDoModulo(m))
    .join(', ');
}

function renderSituacao(emUso: number | null, contratadas: number | null, ativo: boolean) {
  if (!ativo || (contratadas === 0 && (emUso === null || emUso === 0))) {
    return <Badge tone="neutral">Inativa</Badge>;
  }
  if (emUso !== null && contratadas !== null) {
    if (emUso > contratadas) return <Badge tone="danger">Excedida</Badge>;
    if (emUso === contratadas && contratadas > 0) return <Badge tone="warning">No limite</Badge>;
  }
  return <span className="text-ink-2">Regular</span>;
}

interface ItemDisponivelParaAdicionar {
  id: string;
  nome: string;
  precoCentavos?: number;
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
                <div className="flex flex-col">
                  <span className="text-[14px] font-semibold text-ink">{item.nome}</span>
                  {item.precoCentavos !== undefined && (
                    <span className="text-[12px] text-ink-2 tabular-nums">{`${formatBRL(item.precoCentavos)}/mês`}</span>
                  )}
                </div>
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
  const router = useRouter();
  const qc = useQueryClient();
  const fichaQ = useFicha(tenant);
  const ficha = fichaQ.data ?? null;
  const semPlano = fichaQ.isError && fichaSemPlano(fichaQ.error);
  const podeEscolher = semPlano && timeMacuxi && !ehRotaAusente(fichaQ.error);

  const [rascunhoContratadas, setRascunhoContratadas] = useState<Partial<Record<ItemContado, number>>>({});
  const [modulosSemPlanoPendentes, setModulosSemPlanoPendentes] = useState<ModuloId[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [errosSalvar, setErrosSalvar] = useState<string[] | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);
  const [modalTrocarAberto, setModalTrocarAberto] = useState(false);
  const [modalEscolherAberto, setModalEscolherAberto] = useState(false);
  const [modalAdicionarAberto, setModalAdicionarAberto] = useState(false);

  const contratadasSalvaDe = (item: ItemContado): number | null => {
    if (!ficha) return null;
    const linha = ficha.licencas.find((l) => l.item === item);
    return linha ? linha.contratadas : null;
  };

  const pisoDe = (item: ItemContado): number => {
    if (!ficha) return 0;
    if (ehPacote(item)) return ficha.plano.licencas[item] ?? 0;
    return 0;
  };

  const contratadasAtualDe = (item: ItemContado): number | null => {
    const salva = contratadasSalvaDe(item);
    if (salva === null) return null;
    return rascunhoContratadas[item] ?? salva;
  };

  const alterarContratadas = (item: ItemContado, novoValor: number) => {
    if (!ficha) return;
    const salva = contratadasSalvaDe(item);
    if (salva === null) return;
    const piso = pisoDe(item);
    const limitado = Math.max(piso, Math.min(QUANTIDADE_MAXIMA, novoValor));
    setErrosSalvar(null);
    setMensagemSucesso(null);
    setRascunhoContratadas((atual) => {
      const proximo = { ...atual };
      if (limitado === salva) delete proximo[item];
      else proximo[item] = limitado;
      return proximo;
    });
  };

  const descartar = () => {
    setRascunhoContratadas({});
    setModulosSemPlanoPendentes([]);
    setErrosSalvar(null);
    setMensagemSucesso(null);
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

  const licencasAdicionaisAtuais = useMemo<LicencasAdicionais>(() => {
    if (!ficha) return {};
    const mapa: LicencasAdicionais = {};
    for (const tipo of TIPOS_LICENCA_PACOTE) {
      const franquia = ficha.plano.licencas[tipo];
      const atual = contratadasAtualDe(tipo);
      if (franquia !== null && atual !== null && atual > franquia) {
        mapa[tipo] = atual - franquia;
      }
    }
    return compactarLicencasAdicionais(mapa);
  }, [ficha, rascunhoContratadas]);

  const adicionaisEditados = useMemo<AdicionalContratado[]>(() => {
    if (!ficha) return [];
    const lista: AdicionalContratado[] = [];
    for (const ad of ADICIONAIS) {
      const atual = contratadasAtualDe(ad);
      const base =
        ad === 'promotor'
          ? (ficha.plano.licencas.promotor ?? 0)
          : (ficha.plano.adicionais.find((x) => x.adicional === ad)?.incluidos ?? 0);
      const qtd = atual !== null ? Math.max(0, atual - base) : 0;
      if (qtd > 0) lista.push({ adicional: ad, quantidade: qtd });
    }
    return lista;
  }, [ficha, rascunhoContratadas]);

  const resumo = useMemo(
    () => (ficha ? resumoFinanceiroAssinatura(ficha.plano, adicionaisEditados, ficha.ciclo, licencasAdicionaisAtuais) : null),
    [ficha, adicionaisEditados, licencasAdicionaisAtuais],
  );

  const qtdAlteracoesComPlano = Object.keys(rascunhoContratadas).length;
  const qtdAlteracoesSemPlano = modulosSemPlanoPendentes.length;
  const qtdAlteracoes = ficha ? qtdAlteracoesComPlano : qtdAlteracoesSemPlano;

  const excedidas = useMemo(() => {
    if (!ficha) return [];
    return ficha.licencas
      .map((l) => ({ item: l.item, emUso: l.em_uso, contratadas: contratadasAtualDe(l.item) }))
      .filter((x) => x.contratadas !== null && x.emUso > x.contratadas);
  }, [ficha, rascunhoContratadas]);

  const adicionaisVendaveisDoPlano = useMemo(() => {
    if (!ficha) return new Set<Adicional>();
    return new Set(ficha.plano.adicionais.map((a) => a.adicional));
  }, [ficha]);

  const disponiveisParaAdicionar = useMemo<ItemDisponivelParaAdicionar[]>(() => {
    if (!timeMacuxi) return [];
    if (ficha) {
      return ADICIONAIS.flatMap((ad) => {
        const doPlano = ficha.plano.adicionais.find((x) => x.adicional === ad);
        if (!doPlano) return [];
        const atual = contratadasAtualDe(ad);
        if (atual === null || atual > 0) return [];
        const uso = ficha.licencas.find((l) => l.item === ad)?.em_uso ?? 0;
        return [
          {
            id: ad,
            nome: rotuloDoItem(ad),
            precoCentavos: doPlano.preco_unitario_centavos,
            aoAdicionar: () => alterarContratadas(ad, Math.max(1, uso)),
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
  }, [timeMacuxi, ficha, rascunhoContratadas, semPlano, empresa, modulos, modulosSemPlanoPendentes]);

  const detalhesAdicionaisPacote = useMemo(() => {
    if (!resumo) return [];
    return resumo.linhas
      .filter((l) => l.tipo === 'plano' && l.adicionais > 0)
      .map((l) => {
        const meta = META_ITEM[l.item];
        return `+${l.adicionais} ${l.adicionais === 1 ? meta.singular : meta.plural}`;
      });
  }, [resumo]);

  const detalhesModulosAvulsos = useMemo(() => {
    if (!resumo) return [];
    return resumo.linhas
      .filter((l) => l.tipo === 'avulso' && l.adicionais > 0)
      .map((l) => {
        const meta = META_ITEM[l.item];
        return `${l.adicionais} ${l.adicionais === 1 ? meta.singular : meta.plural}`;
      });
  }, [resumo]);

  const podeEditarComPlano = Boolean(timeMacuxi && ficha);
  const podeEditarSemPlano = Boolean(
    timeMacuxi &&
      semPlano &&
      empresa &&
      (MODULOS_PORTAL.some((m) => !modulos.some((x) => x.modulo === m.id)) || modulosSemPlanoPendentes.length > 0),
  );
  const podeEditarNaTabela = podeEditarComPlano || podeEditarSemPlano;

  const salvar = async () => {
    if (salvando || qtdAlteracoes === 0 || excedidas.length > 0) return;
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
            licencas_adicionais: licencasAdicionaisAtuais,
            pedido_id: crypto.randomUUID(),
          },
          schema: FichaAssinaturaSchema,
        });
        qc.setQueryData(chaveDaFicha(tenant), nova);
        void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS });
        setRascunhoContratadas({});
        setMensagemSucesso('Alterações salvas.');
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
        setMensagemSucesso('Alterações salvas.');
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
      <span
        data-testid="empresa-licencas.tag-plano"
        className="inline-flex items-center gap-1.5 rounded-md border border-line bg-neutral-soft px-2.5 py-0.5 text-[12px] font-bold text-accent-ink whitespace-nowrap tabular-nums"
      >
        {`${TEXTOS_PLANO.planoDe(ficha.plano.nome)} · ${formatBRL(ficha.plano.preco_mensal_centavos)}/mês`}
      </span>
      {emTeste(ficha) && ficha.teste_ate && (
        <span data-testid="empresa-plano.teste-ate">
          <Badge tone="warning">{TEXTOS_PLANO.testeAte(diaCivil(ficha.teste_ate))}</Badge>
        </span>
      )}
    </span>
  ) : undefined;

  const cicloTexto = ficha
    ? ficha.ciclo === 'anual'
      ? `Ciclo anual${ficha.plano.meses_gratis_anual > 0 ? ` · ${ficha.plano.meses_gratis_anual} meses grátis` : ''}`
      : `Ciclo mensal${ficha.plano.meses_gratis_anual > 0 ? ` · Anual com ${ficha.plano.meses_gratis_anual} meses grátis` : ''}`
    : null;

  const subtituloCabecalho =
    empresa || cicloTexto ? (
      <span data-testid="empresa-licencas.contexto">
        {empresa ? (
          <>
            {empresa.razao_social}
            {empresa.codigo ? (
              <>
                {' · '}
                <span className="tabular-nums">{empresa.codigo}</span>
              </>
            ) : null}
          </>
        ) : null}
        {empresa && cicloTexto ? ' · ' : null}
        {cicloTexto}
      </span>
    ) : undefined;

  const mostrarColunaAcoes = timeMacuxi && (Boolean(ficha) || (semPlano && (podeEscolher || Boolean(empresa))));
  const mostrarRodapeTime = timeMacuxi && (Boolean(ficha) || (semPlano && (podeEscolher || podeEditarSemPlano)));
  const irParaUsuarios = () => {
    router.push(`/config/empresa/dados?empresa=${encodeURIComponent(tenant)}`);
  };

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

      {errosSalvar && (
        <div data-testid="empresa-licencas.erro" role="alert">
          <Notice tone="danger">
            {errosSalvar.length === 1 ? (
              errosSalvar[0]
            ) : (
              <ul className="m-0 list-disc pl-4">
                {errosSalvar.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            )}
          </Notice>
        </div>
      )}

      {/* Bloco de exceção (exibido SOMENTE quando há licença excedida) */}
      {ficha && excedidas.length > 0 && (
        <section
          data-testid="empresa-licencas.excecoes"
          role="alert"
          aria-labelledby="portal-licencas-excecoes-titulo"
          className="flex flex-col gap-2 rounded-lg border border-danger/30 bg-danger-soft/50 p-3.5"
        >
          <h2 id="portal-licencas-excecoes-titulo" className="m-0 text-[13px] font-bold text-danger">
            {`Ajuste necessário antes de salvar (${excedidas.length})`}
          </h2>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {excedidas.map((ex) => {
              const excesso = ex.emUso - (ex.contratadas ?? 0);
              const rotuloUn = excesso === 1 ? 'usuário' : 'usuários';
              const meta = META_ITEM[ex.item];
              return (
                <li key={ex.item} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-danger/10 px-1.5 py-0.5 text-[11px] font-bold text-danger">
                      LICENCA_EXCEDIDA
                    </span>
                    <span>
                      <strong>{`${meta.nome}:`}</strong>{' '}
                      {`${ex.emUso} em uso para ${ex.contratadas} contratadas. Inative ${excesso} ${rotuloUn} em Ações ▾ → Gerenciar usuários.`}
                    </span>
                  </div>
                  <span className="text-[12px] font-semibold text-danger tabular-nums">
                    {`${excesso} ${rotuloUn} acima`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {fichaQ.isPending && <LoadingBlock label={TEXTOS_PLANO.buscandoPlano} />}

      {fichaQ.isError && !semPlano && (
        <ErrorBlock message={mensagemDoErro(fichaQ.error)} onRetry={() => void fichaQ.refetch()} />
      )}

      {ficha && resumo && (
        <>
          <section className={cx(CLASSE_MOLDURA_TABELA, 'flex flex-col')} data-testid="empresa-licencas.tabela">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-3">
              <h2 className="m-0 text-[14px] font-bold text-ink">Licenças e módulos contratados</h2>
              <span className="text-[12px] text-ink-2">{`Inclusos no plano: ${modulosInclusosTexto(ficha.plano)}`}</span>
            </div>

            <TableScroll minWidth={740}>
              <table className="w-full table-auto border-collapse">
                <thead>
                  <tr>
                    <th className={th}>Módulo / Licença</th>
                    <th className={`${th} w-[1%] text-right whitespace-nowrap`}>Em uso</th>
                    <th className={`${th} w-[1%] text-center whitespace-nowrap`}>Contratadas</th>
                    <th className={`${th} w-[1%] text-center whitespace-nowrap`}>Adicionais</th>
                    <th className={`${th} w-[1%] text-right whitespace-nowrap`}>Unit. adicional</th>
                    <th className={`${th} w-[1%] text-right whitespace-nowrap`}>Subtotal</th>
                    <th className={`${th} w-[1%] whitespace-nowrap`}>Situação</th>
                    {mostrarColunaAcoes && (
                      <th className={`${th} w-[1%] text-right whitespace-nowrap`}>Ações</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {resumo.linhas.map((linha) => {
                    const meta = META_ITEM[linha.item];
                    const emUso = ficha.licencas.find((x) => x.item === linha.item)?.em_uso ?? 0;
                    const contratadasAtual = linha.contratadas;
                    const alterado = rascunhoContratadas[linha.item] !== undefined;
                    const piso = pisoDe(linha.item);
                    const excedida = contratadasAtual !== null && emUso > contratadasAtual;
                    const noLimite = contratadasAtual !== null && contratadasAtual > 0 && emUso === contratadasAtual;
                    const ativo = contratadasAtual === null || contratadasAtual > 0;
                    const adicionalId = ehAdicional(linha.item) ? linha.item : null;
                    const vendavelAvulso = adicionalId !== null && adicionaisVendaveisDoPlano.has(adicionalId);
                    const editavel = timeMacuxi && contratadasAtual !== null && (linha.tipo === 'plano' || vendavelAvulso);
                    const desabMenos = salvando || contratadasAtual === null || contratadasAtual <= piso;
                    const dicaMenos =
                      desabMenos && linha.tipo === 'plano'
                        ? `Franquia mínima do ${TEXTOS_PLANO.planoDe(ficha.plano.nome)} (${piso} un). Para reduzir, use Trocar plano.`
                        : `Diminuir ${meta.nome}`;

                    const subTitulo =
                      linha.tipo === 'plano'
                        ? linha.franquiaPlano !== null && linha.unitPlanoCentavos !== null
                          ? `No plano: ${linha.franquiaPlano} un · ${formatBRL(linha.unitPlanoCentavos)}/un`
                          : 'No plano: Ilimitado'
                        : (meta.subAvulso ?? 'Módulo avulso');

                    const acoes: AcaoDoMenu[] = [];
                    if (timeMacuxi) {
                      acoes.push({
                        id: 'gerenciar',
                        rotulo: 'Gerenciar usuários',
                        desligada: salvando,
                        testId: `empresa-licencas.gerenciar.${linha.item}`,
                        aoEscolher: irParaUsuarios,
                      });
                      if (editavel) {
                        if (linha.tipo === 'plano') {
                          acoes.push({
                            id: 'repor',
                            rotulo: `Voltar à franquia (${piso})`,
                            desligada: salvando || contratadasAtual === piso,
                            testId: `empresa-licencas.repor.${linha.item}`,
                            aoEscolher: () => alterarContratadas(linha.item, piso),
                          });
                        } else if (adicionalId) {
                          acoes.push({
                            id: 'zerar',
                            rotulo: 'Zerar módulo',
                            perigo: true,
                            desligada: salvando || contratadasAtual === 0,
                            testId: `empresa-licencas.zerar.${linha.item}`,
                            aoEscolher: () => alterarContratadas(adicionalId, 0),
                          });
                        }
                      }
                      acoes.push({
                        id: 'trocar-plano',
                        rotulo: 'Trocar plano',
                        desligada: salvando,
                        testId: `empresa-licencas.trocar-plano.${linha.item}`,
                        aoEscolher: () => setModalTrocarAberto(true),
                      });
                    }

                    return (
                      <tr
                        key={linha.item}
                        data-testid={`empresa-licencas.linha-${linha.item}`}
                        className={cx(
                          excedida && 'bg-danger-soft/40',
                          !excedida && noLimite && 'bg-warning-soft/30',
                          !excedida && !noLimite && alterado && 'bg-accent-soft/35',
                        )}
                      >
                        <th scope="row" className={`${td} text-left`}>
                          <div className="flex flex-col gap-0.5 leading-snug">
                            <span className="text-[13px] font-bold text-ink">{meta.nome}</span>
                            <span className="text-[11.5px] font-normal text-ink-2 tabular-nums">{subTitulo}</span>
                          </div>
                        </th>
                        <td className={`${td} w-[1%] text-right whitespace-nowrap text-ink tabular-nums`}>{emUso}</td>
                        <td className={`${td} w-[1%] text-center whitespace-nowrap`}>
                          {editavel ? (
                            <div
                              className={cx(
                                'inline-flex items-center overflow-hidden rounded-md border bg-surface align-middle',
                                alterado ? 'border-accent ring-1 ring-accent/20' : 'border-field',
                              )}
                            >
                              <button
                                type="button"
                                data-testid={`empresa-licencas.menos-${linha.item}`}
                                disabled={desabMenos}
                                title={dicaMenos}
                                aria-label={dicaMenos}
                                onClick={() => alterarContratadas(linha.item, (contratadasAtual ?? 0) - 1)}
                                className="inline-flex h-7 w-7 items-center justify-center bg-neutral-soft text-[15px] font-bold text-accent-ink transition-colors hover:bg-line disabled:cursor-not-allowed disabled:text-ink-3"
                              >
                                −
                              </button>
                              <span
                                data-testid={`empresa-licencas.contratadas-${linha.item}`}
                                className={cx(
                                  'min-w-[36px] border-x border-line px-1.5 text-center text-[13px] font-bold leading-7 tabular-nums',
                                  alterado ? 'bg-accent-soft/40 text-accent-ink' : 'bg-surface text-ink',
                                )}
                              >
                                {contratadasAtual}
                              </span>
                              <button
                                type="button"
                                data-testid={`empresa-licencas.mais-${linha.item}`}
                                disabled={salvando || (contratadasAtual ?? 0) >= QUANTIDADE_MAXIMA}
                                title={`Aumentar ${meta.nome}`}
                                aria-label={`Aumentar ${meta.nome}`}
                                onClick={() => alterarContratadas(linha.item, (contratadasAtual ?? 0) + 1)}
                                className="inline-flex h-7 w-7 items-center justify-center bg-neutral-soft text-[15px] font-bold text-accent-ink transition-colors hover:bg-line disabled:cursor-not-allowed disabled:text-ink-3"
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <span
                              data-testid={`empresa-licencas.contratadas-${linha.item}`}
                              className="font-semibold text-ink tabular-nums"
                            >
                              {contratadasAtual === null ? 'Ilimitado' : contratadasAtual}
                            </span>
                          )}
                        </td>
                        <td className={`${td} w-[1%] text-center whitespace-nowrap tabular-nums`}>
                          {linha.adicionais > 0 ? (
                            <span className="font-bold text-accent-ink">{`+${linha.adicionais}`}</span>
                          ) : (
                            <span className="text-ink-2">—</span>
                          )}
                        </td>
                        <td className={`${td} w-[1%] text-right whitespace-nowrap text-ink tabular-nums`}>
                          {formatBRL(linha.unitAdicionalCentavos)}
                        </td>
                        <td className={`${td} w-[1%] text-right whitespace-nowrap tabular-nums`}>
                          {linha.tipo === 'plano' && linha.adicionais === 0 ? (
                            <span className="text-[12px] text-ink-2">Incluso no plano</span>
                          ) : (
                            <span className="font-bold text-ink">{formatBRL(linha.subtotalMensalCentavos)}</span>
                          )}
                        </td>
                        <td
                          className={`${td} w-[1%] whitespace-nowrap`}
                          data-testid={`empresa-licencas.situacao-${linha.item}`}
                        >
                          {renderSituacao(emUso, contratadasAtual, ativo)}
                        </td>
                        {mostrarColunaAcoes && (
                          <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                            <MenuAcoes
                              variante="acoes"
                              rotulo={`Ações de ${meta.nome}`}
                              testId={`empresa-licencas.acoes.${linha.item}`}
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
          </section>

          {/* Bloco de Totais — 4 cartões KPI 100% horizontal (MENOS É MAIS) */}
          <section
            data-testid="empresa-licencas.kpis"
            aria-label="Resumo financeiro mensal"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div
              data-testid="empresa-licencas.kpi-plano"
              className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-3.5"
            >
              <span className="text-[11px] font-bold tracking-wide text-ink-2 uppercase">Plano atual</span>
              <span className="text-[18px] font-bold text-ink tabular-nums">
                {`${formatBRL(resumo.planoMensalCentavos)}/mês`}
              </span>
              <span className="text-[12px] text-ink-2">
                {`${TEXTOS_PLANO.planoDe(ficha.plano.nome)} · ${resumoFranquiaDoPlano(ficha.plano)}`}
              </span>
            </div>

            <div
              data-testid="empresa-licencas.kpi-adicionais"
              className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-3.5"
            >
              <span className="text-[11px] font-bold tracking-wide text-ink-2 uppercase">
                Licenças adicionais (+15%)
              </span>
              <span className="text-[18px] font-bold text-ink tabular-nums">
                {`${formatBRL(resumo.adicionaisPacoteMensalCentavos)}/mês`}
              </span>
              <span className="text-[12px] text-ink-2">
                {resumo.adicionaisPacoteQtd > 0
                  ? `+${resumo.adicionaisPacoteQtd} ${resumo.adicionaisPacoteQtd === 1 ? 'licença' : 'licenças'} (${detalhesAdicionaisPacote.join(', ')})`
                  : 'Sem licenças acima da franquia'}
              </span>
            </div>

            <div
              data-testid="empresa-licencas.kpi-avulsos"
              className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-3.5"
            >
              <span className="text-[11px] font-bold tracking-wide text-ink-2 uppercase">Módulos avulsos</span>
              <span className="text-[18px] font-bold text-ink tabular-nums">
                {`${formatBRL(resumo.modulosAvulsosMensalCentavos)}/mês`}
              </span>
              <span className="text-[12px] text-ink-2">
                {detalhesModulosAvulsos.length > 0 ? detalhesModulosAvulsos.join(' · ') : 'Nenhum módulo avulso ativo'}
              </span>
            </div>

            <div
              data-testid="empresa-licencas.kpi-total"
              className="flex flex-col gap-1 rounded-xl border border-accent bg-accent p-3.5 text-white"
            >
              <span className="text-[11px] font-bold tracking-wide text-white/80 uppercase">Total mensal</span>
              <span className="text-[18px] font-bold text-white tabular-nums">
                {`${formatBRL(resumo.totalMensalCentavos)}/mês`}
              </span>
              <span className="text-[12px] text-white/80">
                {`${TEXTOS_PLANO.planoDe(ficha.plano.nome)} + adicionais + módulos`}
              </span>
            </div>
          </section>
        </>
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
        <RodapeFixo testId="empresa-licencas.rodape">
          {podeEditarNaTabela && (
            <Button
              variant="primary"
              data-testid="empresa-licencas.salvar"
              disabled={qtdAlteracoes === 0 || salvando || excedidas.length > 0}
              onClick={() => void salvar()}
            >
              {salvando ? 'Salvando…' : 'Salvar alterações'}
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
          <BotaoAtualizar
            testId="empresa-licencas.atualizar"
            atualizando={fichaQ.isFetching}
            disabled={salvando}
            aoAtualizar={async () => {
              await fichaQ.refetch();
              aoAtualizarEmpresa?.();
            }}
          />
          {ficha && (
            <span
              data-testid="empresa-licencas.pendentes"
              aria-live="polite"
              className="text-[12.5px] font-semibold text-ink-2 tabular-nums"
            >
              {qtdAlteracoes > 0
                ? `${qtdAlteracoes} ${qtdAlteracoes === 1 ? 'alteração pendente' : 'alterações pendentes'}`
                : 'Sem alterações pendentes'}
            </span>
          )}
          {qtdAlteracoes > 0 && (
            <Button
              variant="danger"
              data-testid="empresa-licencas.descartar"
              disabled={salvando}
              onClick={descartar}
              className="sm:ml-auto"
            >
              Descartar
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
          <BotaoAtualizar
            testId="empresa-licencas.atualizar"
            atualizando={fichaQ.isFetching}
            aoAtualizar={() => fichaQ.refetch()}
          />
        </RodapeFixo>
      )}

      {timeMacuxi && ficha && modalTrocarAberto && (
        <DialogoTrocarPlano
          tenant={tenant}
          ficha={ficha}
          aoFechar={() => setModalTrocarAberto(false)}
          aoTrocar={(nome) => {
            setModalTrocarAberto(false);
            setRascunhoContratadas({});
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
