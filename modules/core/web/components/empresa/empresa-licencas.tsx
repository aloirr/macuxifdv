'use client';

/**
 * Empresa › Licenças do BKO (`/empresa/licencas`):
 * - Cabeçalho: `<PageHeader>` com `<h1>Licenças</h1>`, pílula discreta `Plano <Nome> · R$ X,XX/mês` e ciclo.
 * - Bloco de exceção acima da tabela (exibido somente quando há licença excedida `emUso > contratadas`).
 * - Tabela Padrão Modelo 1 única (desktop e mobile com rolagem horizontal limpa, cabeçalho Azul Noite `#1E3350`, `th 12 px`,
 *   sem tabela aninhada): Stepper `− [qtd] +` em TODAS as linhas (Vendedor, Gestor, BKO, Promotor Avulso, Pesquisa, Treinamento),
 *   colunas MÓDULO / LICENÇA | EM USO | CONTRATADAS | ADICIONAIS | UNIT. ADICIONAL | SUBTOTAL | SITUAÇÃO | AÇÕES.
 * - Selo só na exceção: `Regular` em texto limpo (zero badge verde); selos apenas em `No limite`, `Excedida` e `Inativa`.
 * - Bloco de Totais: 4 cartões KPI ocupando 100% horizontalmente (Plano atual, Licenças adicionais +15%, Módulos avulsos, Total mensal).
 * - Barra única no rodapé (`<RodapeFixo>`): Salvar alterações · Trocar plano · + Adicionar módulo · contador · Descartar.
 * - Aumentar licenças acima da franquia NUNCA troca o plano; o plano só muda pelo botão explícito `Trocar plano`.
 * - Empresas legadas sem assinatura continuam funcionando em modo compatível.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatBRL } from '@macuxi/comum/money';
import {
  ADICIONAIS,
  compactarLicencasAdicionais,
  conferirTrocaDePlano,
  FichaAssinaturaSchema,
  licencasAdicionaisDaFicha,
  ListaPlanosSchema,
  resumoFinanceiroAssinatura,
  tipoDeLicencaDoUsuario,
  TIPOS_LICENCA_PACOTE,
  usoPorItem,
  valorDaAssinatura,
  type Adicional,
  type AdicionalContratado,
  type Ciclo,
  type FichaAssinatura,
  type ItemContado,
  type LicencasAdicionais,
  type ModuloId,
  type Plano,
  type TipoLicencaPacote,
} from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  CLASSE_MOLDURA_TABELA,
  cx,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  RodapeFixo,
  rotuloDoPerfil,
  TableScroll,
  td,
  th,
  type AcaoDoMenu,
} from '@macuxi/ui/web';
import { LicencasDaEmpresaSchema, LicencasEstadoSchema, type LicencasEstado } from '../../../contracts';
import { efetivosDoUsuario, linhasListaveisDoNivel } from '../../lib/licencas';
import { rotuloDoModulo } from '../../lib/perfis';

export interface PayloadSalvarAssinaturaEmpresa {
  plano: string;
  ciclo: Ciclo;
  adicionais: AdicionalContratado[];
  licencas_adicionais: LicencasAdicionais;
  pedido_id: string;
}

export interface EmpresaLicencasPageProps {
  moduloModalInicial?: ModuloId | null;
  /** Verdadeiro quando composta pela casca unificada para `super_admin` (habilita gestão, edição de módulos sem plano e dispensa `useSession` do BKO comum). */
  ehSuperAdmin?: boolean;
  /** Identificador da empresa/sessão ativa (renova a `queryKey` e o estado ao trocar de empresa no seletor). */
  chaveEmpresa?: string;
  /** Bloco opcional exibido na empresa legada sem assinatura (ex.: fluxo/diálogo de escolha de plano da plataforma). */
  slotPlanoLegado?: ReactNode;
  /** Ação opcional para o botão "Escolher plano" na empresa legada sem assinatura (fluxo exclusivo de super_admin). */
  aoEscolherPlano?: () => void;
  /** Substitui o `PUT /core/empresa/licencas/assinatura` (ex.: permite à casca do portal chamar `PUT /v1/plataforma/empresas/:tenant/assinatura`). */
  aoSalvarAssinatura?: (payload: PayloadSalvarAssinaturaEmpresa) => Promise<FichaAssinatura>;
  /** Substitui a gravação de módulos no modo legado sem assinatura (padrão: `PUT /core/licencas/tenant/:modulo`). */
  aoSalvarModulosSemPlano?: (alteracoes: ReadonlyArray<{ modulo: ModuloId; ativo: boolean }>) => Promise<void>;
  /** Chamado após salvar assinatura, trocar plano ou alterar módulos sem plano (ex.: para invalidar cache da lista de empresas). */
  aoAtualizarEmpresa?: () => void;
}

interface Alteracao {
  usuario: string;
  modulo: ModuloId;
  ativo: boolean;
}

const QUANTIDADE_MAXIMA = 100_000;

interface MetaItem {
  nome: string;
  singular: string;
  plural: string;
  subAvulso?: string;
  moduloUsuarios: ModuloId;
}

const META_ITEM: Readonly<Record<ItemContado, MetaItem>> = Object.freeze({
  vendedor: { nome: 'Vendedor', singular: 'Vendedor', plural: 'Vendedores', moduloUsuarios: 'vendedor' },
  gestor: { nome: 'Gestor', singular: 'Gestor', plural: 'Gestores', moduloUsuarios: 'gestor' },
  bko: { nome: 'BKO', singular: 'BKO', plural: 'BKO', moduloUsuarios: 'core' },
  promotor: {
    nome: 'Promotor Avulso',
    singular: 'Promotor',
    plural: 'Promotores',
    subAvulso: 'Módulo avulso · por licença',
    moduloUsuarios: 'promotor',
  },
  pesquisa: {
    nome: 'Pesquisa',
    singular: 'Pesquisa',
    plural: 'Pesquisa',
    subAvulso: 'Módulo avulso · por usuário',
    moduloUsuarios: 'pesquisa',
  },
  treinamento: {
    nome: 'Treinamento',
    singular: 'Treinamento',
    plural: 'Treinamento',
    subAvulso: 'Módulo avulso · por usuário',
    moduloUsuarios: 'treinamento',
  },
});

const ehPacote = (item: ItemContado): item is TipoLicencaPacote =>
  (TIPOS_LICENCA_PACOTE as readonly string[]).includes(item);

const ehAdicional = (item: ItemContado): item is Adicional =>
  (ADICIONAIS as readonly string[]).includes(item);

function textoUsuarios(n: number): string {
  return n === 1 ? '1 usuário' : `${n} usuários`;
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
  const lista = plano.modulos.filter((m) => m !== 'core');
  return lista.map((m) => rotuloDoModulo(m)).join(', ');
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

/** Calcula os módulos efetivos de cada usuário considerando as alterações pendentes, uma única vez por render. */
function calcularEfetivosPorUsuario(
  estado: LicencasEstado,
  pendentes: readonly Alteracao[],
): Map<string, readonly ModuloId[]> {
  const porUsuario = new Map<string, readonly ModuloId[]>();
  const pendentesPorUsuario = new Map<string, Alteracao[]>();
  for (const a of pendentes) {
    const lista = pendentesPorUsuario.get(a.usuario);
    if (lista) lista.push(a);
    else pendentesPorUsuario.set(a.usuario, [a]);
  }
  const usuariosAjustados = estado.usuarios.map((u) => {
    const trocas = pendentesPorUsuario.get(u.id);
    if (!trocas || trocas.length === 0) return u;
    const removidos = new Set(u.removidos);
    for (const a of trocas) {
      if (a.ativo) removidos.delete(a.modulo);
      else removidos.add(a.modulo);
    }
    return { ...u, removidos: [...removidos] };
  });
  const estadoAjustado: LicencasEstado = { ...estado, usuarios: usuariosAjustados };
  for (const u of usuariosAjustados) {
    porUsuario.set(u.id, efetivosDoUsuario(estadoAjustado, u.id));
  }
  return porUsuario;
}

function ModalUsuariosModulo({
  modulo,
  estado,
  efetivosPorUsuario,
  pendentesDoModulo,
  gravando,
  erro,
  onAlternar,
  onSalvar,
  onFechar,
}: {
  modulo: ModuloId;
  estado: LicencasEstado;
  efetivosPorUsuario: ReadonlyMap<string, readonly ModuloId[]>;
  pendentesDoModulo: readonly Alteracao[];
  gravando: boolean;
  erro: string | null;
  onAlternar: (usuarioId: string, ativo: boolean, original: boolean) => void;
  onSalvar: () => void;
  onFechar: () => void;
}) {
  const titulo = modulo === 'core' ? 'Usuários · BKO' : `Usuários · ${rotuloDoModulo(modulo)}`;
  const usuariosElegiveis =
    modulo === 'core'
      ? estado.usuarios.filter((u) => tipoDeLicencaDoUsuario([u.perfil]) === 'bko')
      : estado.usuarios.filter((u) => (estado.perfis[u.perfil_codigo] ?? []).includes(modulo));

  return (
    <Dialog
      open
      title={titulo}
      largura="larga"
      onClose={onFechar}
      footer={
        <div className="flex w-full items-center gap-2">
          {modulo !== 'core' && pendentesDoModulo.length > 0 && (
            <Button variant="primary" disabled={gravando} onClick={onSalvar}>
              {gravando ? 'Salvando…' : 'Salvar'}
            </Button>
          )}
          <Button type="button" disabled={gravando} onClick={onFechar}>
            Fechar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && <Notice tone="danger">{erro}</Notice>}
        {usuariosElegiveis.length === 0 ? (
          <p className="m-0 text-[14px] text-ink-2">Nenhum usuário com perfil elegível para este módulo.</p>
        ) : (
          <div className={CLASSE_MOLDURA_TABELA}>
            <TableScroll minWidth={520}>
              <table className="w-full table-auto border-collapse">
                <thead>
                  <tr>
                    <th className={th}>Nome</th>
                    <th className={th}>E-mail</th>
                    <th className={th}>Perfil</th>
                    {modulo !== 'core' && <th className={th}>Acesso</th>}
                  </tr>
                </thead>
                <tbody>
                  {usuariosElegiveis.map((u) => {
                    const efetivos = efetivosPorUsuario.get(u.id) ?? [];
                    const dependeOk = (estado.dependencias[modulo] ?? []).every((d) => d === modulo || efetivos.includes(d));
                    const original = !u.removidos.includes(modulo);
                    const ativo = efetivos.includes(modulo);
                    return (
                      <tr key={u.id}>
                        <th scope="row" className={`${td} text-left font-semibold`}>{u.nome}</th>
                        <td className={`${td} break-all text-ink-2`}>{u.email || '—'}</td>
                        <td className={td}>{rotuloDoPerfil(u.perfil_codigo)}</td>
                        {modulo !== 'core' && (
                          <td className={td}>
                            <input
                              type="checkbox"
                              aria-label={`${rotuloDoModulo(modulo)} — ${u.nome}`}
                              checked={ativo}
                              disabled={!dependeOk || gravando}
                              onChange={(e) => onAlternar(u.id, e.target.checked, original)}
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
      </div>
    </Dialog>
  );
}

function ModalAdicionarModuloBko({
  itens,
  onFechar,
}: {
  itens: ReadonlyArray<{ id: string; nome: string; precoCentavos?: number; aoAdicionar: () => void }>;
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

function ModalTrocarPlanoBko({
  ficha,
  usuario,
  aoSalvarAssinatura,
  onSucesso,
  onFechar,
}: {
  ficha: FichaAssinatura;
  usuario: string;
  aoSalvarAssinatura?: (payload: PayloadSalvarAssinaturaEmpresa) => Promise<FichaAssinatura>;
  onSucesso: (nova: FichaAssinatura) => void;
  onFechar: () => void;
}) {
  const planosQ = useQuery({
    queryKey: ['core', 'empresa-licencas-planos', usuario],
    queryFn: async () => ListaPlanosSchema.parse(await api('/core/empresa/licencas/planos')).itens,
  });
  const [planoCodigo, setPlanoCodigo] = useState(ficha.plano.codigo);
  const [ciclo, setCiclo] = useState<Ciclo>(ficha.ciclo);
  const [erroApi, setErroApi] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const lista = useMemo(() => (planosQ.data ?? []).filter((p) => p.ativo || p.codigo === ficha.plano.codigo), [planosQ.data, ficha.plano.codigo]);
  const selecionado = lista.find((p) => p.codigo === planoCodigo) ?? null;
  const mudou = planoCodigo !== ficha.plano.codigo || ciclo !== ficha.ciclo;
  const problemas = useMemo(() => {
    if (!selecionado) return [];
    const avulsosCompativeis = ficha.adicionais.filter((a) => selecionado.adicionais.some((x) => x.adicional === a.adicional));
    return conferirTrocaDePlano(selecionado, avulsosCompativeis, usoPorItem(ficha.licencas).emUso, {})
      .filter((p) => !(p.codigo === 'PLANO_INATIVO' && selecionado.id === ficha.plano.id))
      .map((p) => p.mensagem);
  }, [selecionado, ficha]);

  const confirmar = async () => {
    if (!selecionado || !mudou || problemas.length > 0 || salvando) return;
    setSalvando(true);
    setErroApi(null);
    try {
      const avulsosCompativeis = ficha.adicionais.filter((a) => selecionado.adicionais.some((x) => x.adicional === a.adicional));
      const payload: PayloadSalvarAssinaturaEmpresa = {
        plano: selecionado.codigo,
        ciclo,
        adicionais: avulsosCompativeis,
        licencas_adicionais: {},
        pedido_id: crypto.randomUUID(),
      };
      const nova = aoSalvarAssinatura
        ? await aoSalvarAssinatura(payload)
        : FichaAssinaturaSchema.parse(
            await api('/core/empresa/licencas/assinatura', {
              method: 'PUT',
              body: payload,
            }),
          );
      onSucesso(nova);
    } catch (err) {
      setErroApi(errorMessage(err));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog
      open
      title="Trocar plano"
      largura="extra-larga"
      onClose={() => {
        if (!salvando) onFechar();
      }}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Button
            variant="primary"
            data-testid="empresa-licencas.confirmar-troca"
            disabled={!selecionado || !mudou || problemas.length > 0 || salvando}
            onClick={() => void confirmar()}
          >
            {salvando ? 'Salvando…' : selecionado && mudou ? `Trocar para ${selecionado.nome}` : 'Trocar plano'}
          </Button>
          <Button type="button" disabled={salvando} onClick={onFechar}>
            Cancelar
          </Button>
        </div>
      }
    >
      <div data-testid="empresa-licencas.modal-trocar-plano" className="flex flex-col gap-4">
        {planosQ.isPending && <LoadingBlock label="Buscando os planos…" />}
        {planosQ.isError && <ErrorBlock message={errorMessage(planosQ.error)} onRetry={() => void planosQ.refetch()} />}
        {planosQ.isSuccess && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {lista.map((p) => {
                const ativo = p.codigo === planoCodigo;
                const atual = p.codigo === ficha.plano.codigo;
                const valor = valorDaAssinatura(p, [], ciclo);
                return (
                  <button
                    key={p.codigo}
                    type="button"
                    onClick={() => {
                      setErroApi(null);
                      setPlanoCodigo(p.codigo);
                    }}
                    className={cx(
                      'flex flex-col gap-2 rounded-xl border p-3.5 text-left transition-colors',
                      ativo ? 'border-accent bg-accent-soft/40 ring-1 ring-accent' : 'border-line bg-surface hover:bg-ground',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-bold text-ink">{p.nome}</span>
                      {atual && <Badge tone="neutral">Atual</Badge>}
                    </div>
                    <span className="text-[17px] font-bold text-accent-ink tabular-nums">
                      {`${formatBRL(valor.por_ciclo_centavos)}${ciclo === 'anual' ? '/ano' : '/mês'}`}
                    </span>
                    <span className="text-[12px] text-ink-2">{resumoFranquiaDoPlano(p)}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['mensal', 'anual'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCiclo(c)}
                  className={cx(
                    'rounded-md border px-3 py-1.5 text-[13px] font-semibold transition-colors',
                    ciclo === c ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-ink hover:bg-ground',
                  )}
                >
                  {c === 'mensal' ? 'Mensal' : `Anual${selecionado?.meses_gratis_anual ? ` (${selecionado.meses_gratis_anual} meses grátis)` : ''}`}
                </button>
              ))}
            </div>
            {problemas.length > 0 && (
              <Notice tone="danger">
                <ul className="m-0 list-disc pl-4">
                  {problemas.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {erroApi && <Notice tone="danger">{erroApi}</Notice>}
          </>
        )}
      </div>
    </Dialog>
  );
}

function LicencasComAssinatura({
  ficha,
  usuario,
  gerir,
  estado,
  efetivosPorUsuario,
  pendentesUsuarios,
  moduloModal,
  gravandoUsuarios,
  erroUsuarios,
  onAbrirModalUsuarios,
  onFecharModalUsuarios,
  onAlternarUsuario,
  onSalvarUsuarios,
  aoSalvarAssinatura,
  aoAtualizarEmpresa,
}: {
  ficha: FichaAssinatura;
  usuario: string;
  gerir: boolean;
  estado: LicencasEstado | undefined;
  efetivosPorUsuario: ReadonlyMap<string, readonly ModuloId[]>;
  pendentesUsuarios: readonly Alteracao[];
  moduloModal: ModuloId | null;
  gravandoUsuarios: boolean;
  erroUsuarios: string | null;
  onAbrirModalUsuarios: (m: ModuloId) => void;
  onFecharModalUsuarios: () => void;
  onAlternarUsuario: (usuarioId: string, ativo: boolean, original: boolean) => void;
  onSalvarUsuarios: () => void;
  aoSalvarAssinatura?: (payload: PayloadSalvarAssinaturaEmpresa) => Promise<FichaAssinatura>;
  aoAtualizarEmpresa?: () => void;
}) {
  const qc = useQueryClient();
  const [rascunhoContratadas, setRascunhoContratadas] = useState<Partial<Record<ItemContado, number>>>({});
  const [salvando, setSalvando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [modalTrocarAberto, setModalTrocarAberto] = useState(false);
  const [modalAdicionarAberto, setModalAdicionarAberto] = useState(false);

  const salvoExtrasPacote = useMemo(() => licencasAdicionaisDaFicha(ficha.plano, ficha.licencas), [ficha]);

  const contratadasSalvaDe = (item: ItemContado): number | null => {
    const linha = ficha.licencas.find((l) => l.item === item);
    return linha ? linha.contratadas : null;
  };

  const pisoDe = (item: ItemContado): number => {
    if (ehPacote(item)) return ficha.plano.licencas[item] ?? 0;
    return 0;
  };

  const contratadasAtualDe = (item: ItemContado): number | null => {
    const salva = contratadasSalvaDe(item);
    if (salva === null) return null;
    return rascunhoContratadas[item] ?? salva;
  };

  const alterarContratadas = (item: ItemContado, novoValor: number) => {
    const salva = contratadasSalvaDe(item);
    if (salva === null) return;
    const piso = pisoDe(item);
    const limitado = Math.max(piso, Math.min(QUANTIDADE_MAXIMA, novoValor));
    setErroSalvar(null);
    setSucesso(null);
    setRascunhoContratadas((atual) => {
      const proximo = { ...atual };
      if (limitado === salva) delete proximo[item];
      else proximo[item] = limitado;
      return proximo;
    });
  };

  const descartar = () => {
    setRascunhoContratadas({});
    setErroSalvar(null);
    setSucesso(null);
  };

  const licencasAdicionaisAtuais = useMemo<LicencasAdicionais>(() => {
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

  const adicionaisAvulsosAtuais = useMemo<AdicionalContratado[]>(() => {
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
    () => resumoFinanceiroAssinatura(ficha.plano, adicionaisAvulsosAtuais, ficha.ciclo, licencasAdicionaisAtuais),
    [ficha.plano, adicionaisAvulsosAtuais, ficha.ciclo, licencasAdicionaisAtuais],
  );

  const alteracoesPendentes = Object.keys(rascunhoContratadas).length;

  const excedidas = useMemo(() => {
    return ficha.licencas
      .map((l) => {
        const atual = contratadasAtualDe(l.item);
        return { item: l.item, emUso: l.em_uso, contratadas: atual };
      })
      .filter((x) => x.contratadas !== null && x.emUso > x.contratadas);
  }, [ficha, rascunhoContratadas]);

  const disponiveisParaAdicionar = useMemo(() => {
    if (!gerir) return [];
    return ADICIONAIS.flatMap((ad) => {
      const doPlano = ficha.plano.adicionais.find((x) => x.adicional === ad);
      if (!doPlano) return [];
      const atual = contratadasAtualDe(ad);
      if (atual === null || atual > 0) return [];
      const uso = ficha.licencas.find((l) => l.item === ad)?.em_uso ?? 0;
      return [
        {
          id: ad,
          nome: META_ITEM[ad].nome,
          precoCentavos: doPlano.preco_unitario_centavos,
          aoAdicionar: () => alterarContratadas(ad, Math.max(1, uso)),
        },
      ];
    });
  }, [gerir, ficha, rascunhoContratadas]);

  const detalhesAdicionaisPacote = useMemo(() => {
    return resumo.linhas
      .filter((l) => l.tipo === 'plano' && l.adicionais > 0)
      .map((l) => {
        const meta = META_ITEM[l.item];
        return `+${l.adicionais} ${l.adicionais === 1 ? meta.singular : meta.plural}`;
      });
  }, [resumo]);

  const detalhesModulosAvulsos = useMemo(() => {
    return resumo.linhas
      .filter((l) => l.tipo === 'avulso' && l.adicionais > 0)
      .map((l) => {
        const meta = META_ITEM[l.item];
        return `${l.adicionais} ${l.adicionais === 1 ? meta.singular : meta.plural}`;
      });
  }, [resumo]);

  const salvarAlteracoes = async () => {
    if (!gerir || salvando || alteracoesPendentes === 0 || excedidas.length > 0) return;
    setSalvando(true);
    setErroSalvar(null);
    setSucesso(null);
    try {
      const payload: PayloadSalvarAssinaturaEmpresa = {
        plano: ficha.plano.codigo,
        ciclo: ficha.ciclo,
        adicionais: adicionaisAvulsosAtuais,
        licencas_adicionais: licencasAdicionaisAtuais,
        pedido_id: crypto.randomUUID(),
      };
      if (aoSalvarAssinatura) {
        await aoSalvarAssinatura(payload);
      } else {
        await api('/core/empresa/licencas/assinatura', {
          method: 'PUT',
          body: payload,
        });
      }
      setRascunhoContratadas({});
      setSucesso('Alterações salvas.');
      await qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
      await qc.invalidateQueries({ queryKey: ['core', 'licencas', usuario] });
      aoAtualizarEmpresa?.();
    } catch (err) {
      setErroSalvar(errorMessage(err));
    } finally {
      setSalvando(false);
    }
  };

  const cicloSubtitulo =
    ficha.ciclo === 'anual'
      ? `Ciclo anual${ficha.plano.meses_gratis_anual > 0 ? ` · ${ficha.plano.meses_gratis_anual} meses grátis` : ''}`
      : `Ciclo mensal${ficha.plano.meses_gratis_anual > 0 ? ` · Anual com ${ficha.plano.meses_gratis_anual} meses grátis` : ''}`;

  const pendentesDoModal = moduloModal ? pendentesUsuarios.filter((a) => a.modulo === moduloModal) : [];
  const franquiaResumo = resumoFranquiaDoPlano(ficha.plano);

  // Referência de salvamento para evitar alerta de variável não usada quando não houver extras
  void salvoExtrasPacote;

  return (
    <div data-testid="empresa-licencas.com-assinatura" className="flex min-w-0 flex-1 flex-col gap-4">
      <PageHeader
        title="Licenças"
        badge={
          <span
            data-testid="empresa-licencas.tag-plano"
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-neutral-soft px-2.5 py-0.5 text-[12px] font-bold text-accent-ink whitespace-nowrap tabular-nums"
          >
            {`Plano ${ficha.plano.nome} · ${formatBRL(ficha.plano.preco_mensal_centavos)}/mês`}
          </span>
        }
        subtitle={cicloSubtitulo}
      />

      {sucesso && (
        <div data-testid="empresa-licencas.sucesso" aria-live="polite">
          <Notice tone="success" onClose={() => setSucesso(null)}>
            {sucesso}
          </Notice>
        </div>
      )}

      {erroSalvar && (
        <div data-testid="empresa-licencas.erro" role="alert">
          <Notice tone="danger" onClose={() => setErroSalvar(null)}>
            {erroSalvar}
          </Notice>
        </div>
      )}

      {/* Bloco de exceção (exibido SOMENTE quando há licença excedida) */}
      {excedidas.length > 0 && (
        <section
          data-testid="empresa-licencas.excecoes"
          role="alert"
          aria-labelledby="empresa-licencas-excecoes-titulo"
          className="flex flex-col gap-2 rounded-lg border border-danger/30 bg-danger-soft/50 p-3.5"
        >
          <h2 id="empresa-licencas-excecoes-titulo" className="m-0 text-[13px] font-bold text-danger">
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

      {/* Tabela Modelo 1 — Licenças e módulos contratados */}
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
                <th className={`${th} w-[1%] text-right whitespace-nowrap`}>Ações</th>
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
                const vendavelAvulso =
                  linha.tipo === 'avulso' && ficha.plano.adicionais.some((a) => a.adicional === linha.item);
                const editavel = gerir && contratadasAtual !== null && (linha.tipo === 'plano' || vendavelAvulso);
                const desabMenos = salvando || contratadasAtual === null || contratadasAtual <= piso;
                const dicaMenos =
                  desabMenos && linha.tipo === 'plano'
                    ? `Franquia mínima do Plano ${ficha.plano.nome} (${piso} un). Para reduzir, use Trocar plano.`
                    : `Diminuir ${meta.nome}`;

                const subTitulo =
                  linha.tipo === 'plano'
                    ? linha.franquiaPlano !== null && linha.unitPlanoCentavos !== null
                      ? `No plano: ${linha.franquiaPlano} un · ${formatBRL(linha.unitPlanoCentavos)}/un`
                      : 'No plano: Ilimitado'
                    : (meta.subAvulso ?? 'Módulo avulso');

                const acoes: AcaoDoMenu[] = [];
                if (gerir && estado) {
                  acoes.push({
                    id: 'gerenciar',
                    rotulo: 'Gerenciar usuários',
                    desligada: salvando,
                    testId: `empresa-licencas.usuarios.${linha.item}`,
                    aoEscolher: () => onAbrirModalUsuarios(meta.moduloUsuarios),
                  });
                }
                if (editavel) {
                  if (linha.tipo === 'plano') {
                    acoes.push({
                      id: 'repor',
                      rotulo: `Voltar à franquia (${piso})`,
                      desligada: salvando || contratadasAtual === piso,
                      testId: `empresa-licencas.repor.${linha.item}`,
                      aoEscolher: () => alterarContratadas(linha.item, piso),
                    });
                  } else if (ehAdicional(linha.item)) {
                    acoes.push({
                      id: 'zerar',
                      rotulo: 'Zerar módulo',
                      perigo: true,
                      desligada: salvando || contratadasAtual === 0,
                      testId: `empresa-licencas.zerar.${linha.item}`,
                      aoEscolher: () => alterarContratadas(linha.item, 0),
                    });
                  }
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
                    <td className={`${td} w-[1%] whitespace-nowrap`} data-testid={`empresa-licencas.situacao-${linha.item}`}>
                      {renderSituacao(emUso, contratadasAtual, ativo)}
                    </td>
                    <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                      {acoes.length > 0 ? (
                        <MenuAcoes
                          variante="acoes"
                          rotulo={`Ações de ${meta.nome}`}
                          testId={`empresa-licencas.acoes.${linha.item}`}
                          acoes={acoes}
                        />
                      ) : (
                        <span className="text-ink-2">—</span>
                      )}
                    </td>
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
          <span className="text-[12px] text-ink-2">{`Plano ${ficha.plano.nome} · ${franquiaResumo}`}</span>
        </div>

        <div
          data-testid="empresa-licencas.kpi-adicionais"
          className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-3.5"
        >
          <span className="text-[11px] font-bold tracking-wide text-ink-2 uppercase">Licenças adicionais (+15%)</span>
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
          <span className="text-[12px] text-white/80">{`Plano ${ficha.plano.nome} + adicionais + módulos`}</span>
        </div>
      </section>

      {/* Barra única de ações no rodapé */}
      {gerir && (
        <RodapeFixo testId="empresa-licencas.rodape">
          <Button
            variant="primary"
            data-testid="empresa-licencas.salvar"
            disabled={alteracoesPendentes === 0 || excedidas.length > 0 || salvando}
            onClick={() => void salvarAlteracoes()}
          >
            {salvando ? 'Salvando…' : 'Salvar alterações'}
          </Button>
          <Button
            variant="secondary"
            data-testid="empresa-licencas.trocar-plano"
            disabled={salvando}
            onClick={() => setModalTrocarAberto(true)}
          >
            Trocar plano
          </Button>
          <Button
            variant="secondary"
            data-testid="empresa-licencas.adicionar-modulo"
            disabled={salvando || disponiveisParaAdicionar.length === 0}
            onClick={() => setModalAdicionarAberto(true)}
          >
            + Adicionar módulo
          </Button>
          <span
            data-testid="empresa-licencas.pendentes"
            aria-live="polite"
            className="text-[12.5px] font-semibold text-ink-2 tabular-nums"
          >
            {alteracoesPendentes > 0
              ? `${alteracoesPendentes} ${alteracoesPendentes === 1 ? 'alteração pendente' : 'alterações pendentes'}`
              : 'Sem alterações pendentes'}
          </span>
          {alteracoesPendentes > 0 && (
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

      {moduloModal && estado && (
        <ModalUsuariosModulo
          modulo={moduloModal}
          estado={estado}
          efetivosPorUsuario={efetivosPorUsuario}
          pendentesDoModulo={pendentesDoModal}
          gravando={gravandoUsuarios}
          erro={erroUsuarios}
          onAlternar={onAlternarUsuario}
          onSalvar={onSalvarUsuarios}
          onFechar={onFecharModalUsuarios}
        />
      )}

      {gerir && modalTrocarAberto && (
        <ModalTrocarPlanoBko
          ficha={ficha}
          usuario={usuario}
          aoSalvarAssinatura={aoSalvarAssinatura}
          onFechar={() => setModalTrocarAberto(false)}
          onSucesso={(nova) => {
            setModalTrocarAberto(false);
            setRascunhoContratadas({});
            setErroSalvar(null);
            setSucesso(`Plano atualizado: ${nova.plano.nome}.`);
            void qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
            void qc.invalidateQueries({ queryKey: ['core', 'licencas', usuario] });
            aoAtualizarEmpresa?.();
          }}
        />
      )}

      {gerir && modalAdicionarAberto && (
        <ModalAdicionarModuloBko itens={disponiveisParaAdicionar} onFechar={() => setModalAdicionarAberto(false)} />
      )}
    </div>
  );
}

function LicencasDaSessao({
  usuario,
  moduloModalInicial = null,
  ehSuperAdmin = false,
  slotPlanoLegado,
  aoEscolherPlano,
  aoSalvarAssinatura,
  aoSalvarModulosSemPlano,
  aoAtualizarEmpresa,
}: {
  usuario: string;
  moduloModalInicial?: ModuloId | null;
  ehSuperAdmin?: boolean;
  slotPlanoLegado?: ReactNode;
  aoEscolherPlano?: () => void;
  aoSalvarAssinatura?: (payload: PayloadSalvarAssinaturaEmpresa) => Promise<FichaAssinatura>;
  aoSalvarModulosSemPlano?: (alteracoes: ReadonlyArray<{ modulo: ModuloId; ativo: boolean }>) => Promise<void>;
  aoAtualizarEmpresa?: () => void;
}) {
  const qc = useQueryClient();
  const podeGerir = usePode('modulo.gerir_licencas');
  const gerir = ehSuperAdmin || podeGerir;
  const [pendentes, setPendentes] = useState<Alteracao[]>([]);
  const [moduloModal, setModuloModal] = useState<ModuloId | null>(moduloModalInicial);
  const [rascunhoModulosTenant, setRascunhoModulosTenant] = useState<Partial<Record<ModuloId, boolean>>>({});
  const [salvandoModulos, setSalvandoModulos] = useState(false);
  const [erroModulos, setErroModulos] = useState<string | null>(null);
  const [sucessoModulos, setSucessoModulos] = useState<string | null>(null);
  const [modalAdicionarLegadoAberto, setModalAdicionarLegadoAberto] = useState(false);

  const plano = useQuery({
    queryKey: ['core', 'empresa-licencas', usuario],
    queryFn: async () => LicencasDaEmpresaSchema.parse(await api('/core/empresa/licencas')),
  });
  const usuariosQ = useQuery({
    queryKey: ['core', 'licencas', usuario],
    queryFn: async () => LicencasEstadoSchema.parse(await api('/core/empresa/licencas/usuarios')),
    enabled: gerir,
  });

  const gravar = useMutation({
    mutationFn: async (trocas: readonly Alteracao[]) => {
      const concluidas: Alteracao[] = [];
      try {
        for (const troca of trocas) {
          await api(`/core/licencas/usuarios/${troca.usuario}/${troca.modulo}`, {
            method: 'PUT',
            body: { ativo: troca.ativo },
          });
          concluidas.push(troca);
        }
        return concluidas;
      } catch (err) {
        if (concluidas.length > 0) {
          setPendentes((atual) =>
            atual.filter((a) => !concluidas.some((c) => c.usuario === a.usuario && c.modulo === a.modulo)),
          );
          void qc.invalidateQueries({ queryKey: ['core', 'licencas'] });
          void qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
        }
        throw err;
      }
    },
    onSuccess: async (concluidas) => {
      setPendentes((atual) =>
        atual.filter((a) => !concluidas.some((c) => c.usuario === a.usuario && c.modulo === a.modulo)),
      );
      await qc.invalidateQueries({ queryKey: ['core', 'licencas'] });
      await qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
    },
  });

  const estado = usuariosQ.data;
  const efetivosPorUsuario = useMemo(
    () => (estado ? calcularEfetivosPorUsuario(estado, pendentes) : new Map<string, readonly ModuloId[]>()),
    [estado, pendentes],
  );
  const contagemPorModulo = useMemo(() => {
    const mapa = new Map<ModuloId, number>();
    if (!estado) return mapa;
    for (const efetivos of efetivosPorUsuario.values()) {
      for (const m of efetivos) {
        mapa.set(m, (mapa.get(m) ?? 0) + 1);
      }
    }
    return mapa;
  }, [estado, efetivosPorUsuario]);

  if (plano.isError) return <ErrorBlock message={errorMessage(plano.error)} onRetry={() => void plano.refetch()} />;
  if (!plano.data) return <LoadingBlock label="Carregando as licenças…" />;

  const p = plano.data;

  const alternar = (usuarioId: string, modulo: ModuloId, ativo: boolean, original: boolean) => {
    setPendentes((atual) => {
      const outras = atual.filter((a) => a.usuario !== usuarioId || a.modulo !== modulo);
      return ativo === original ? outras : [...outras, { usuario: usuarioId, modulo, ativo }];
    });
  };

  const abrirModal = (m: ModuloId) => {
    gravar.reset();
    setModuloModal(m);
  };
  const fecharModal = () => {
    gravar.reset();
    setModuloModal(null);
  };
  const cancelarPendentes = () => {
    gravar.reset();
    setPendentes([]);
    setRascunhoModulosTenant({});
    setErroModulos(null);
    setSucessoModulos(null);
  };

  if (p.assinatura) {
    return (
      <LicencasComAssinatura
        ficha={p.assinatura}
        usuario={usuario}
        gerir={gerir}
        estado={estado}
        efetivosPorUsuario={efetivosPorUsuario}
        pendentesUsuarios={pendentes}
        moduloModal={moduloModal}
        gravandoUsuarios={gravar.isPending}
        erroUsuarios={gravar.isError ? errorMessage(gravar.error) : null}
        onAbrirModalUsuarios={abrirModal}
        onFecharModalUsuarios={fecharModal}
        onAlternarUsuario={(uId, ativo, original) => moduloModal && alternar(uId, moduloModal, ativo, original)}
        onSalvarUsuarios={() => {
          const lista = moduloModal ? pendentes.filter((a) => a.modulo === moduloModal) : [];
          if (lista.length > 0) gravar.mutate([...lista]);
        }}
        aoSalvarAssinatura={aoSalvarAssinatura}
        aoAtualizarEmpresa={aoAtualizarEmpresa}
      />
    );
  }

  // Modo legado (empresa sem assinatura registrada)
  const modulosDaTabela: readonly ModuloId[] = estado
    ? linhasListaveisDoNivel(estado, 'tenant').map((l) => l.modulo)
    : p.modulos;
  const pendentesDoModal = moduloModal ? pendentes.filter((a) => a.modulo === moduloModal) : [];

  const ativoSalvoNoTenant = (m: ModuloId): boolean =>
    estado ? Boolean(estado.tenant[m]) : p.modulos.includes(m);

  const marcarModuloTenant = (m: ModuloId, novoAtivo: boolean) => {
    if (m === 'core') return;
    const salvo = ativoSalvoNoTenant(m);
    setErroModulos(null);
    setSucessoModulos(null);
    setRascunhoModulosTenant((atual) => {
      const proximo = { ...atual };
      if (novoAtivo === salvo) delete proximo[m];
      else proximo[m] = novoAtivo;
      return proximo;
    });
  };

  const alteracoesModulosTenant = Object.entries(rascunhoModulosTenant).map(([modulo, ativo]) => ({
    modulo: modulo as ModuloId,
    ativo: Boolean(ativo),
  }));
  const totalPendenciasLegado = alteracoesModulosTenant.length + pendentes.length;
  const disponiveisLegado = ehSuperAdmin
    ? modulosDaTabela
        .filter((m) => m !== 'core' && !(rascunhoModulosTenant[m] ?? ativoSalvoNoTenant(m)))
        .map((m) => ({
          id: m,
          nome: rotuloDoModulo(m),
          aoAdicionar: () => marcarModuloTenant(m, true),
        }))
    : [];

  const salvarAlteracoesLegado = async () => {
    if (salvandoModulos || gravar.isPending || totalPendenciasLegado === 0) return;
    setSalvandoModulos(true);
    setErroModulos(null);
    setSucessoModulos(null);
    try {
      if (alteracoesModulosTenant.length > 0) {
        if (aoSalvarModulosSemPlano) {
          await aoSalvarModulosSemPlano(alteracoesModulosTenant);
        } else {
          for (const item of alteracoesModulosTenant) {
            await api(`/core/licencas/tenant/${item.modulo}`, {
              method: 'PUT',
              body: { ativo: item.ativo },
            });
          }
        }
        setRascunhoModulosTenant({});
      }
      if (pendentes.length > 0) {
        await gravar.mutateAsync([...pendentes]);
      }
      await qc.invalidateQueries({ queryKey: ['core', 'licencas', usuario] });
      await qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
      aoAtualizarEmpresa?.();
      setSucessoModulos('Alterações salvas.');
    } catch (err) {
      setErroModulos(errorMessage(err));
    } finally {
      setSalvandoModulos(false);
    }
  };

  const bloqueadoLegado = salvandoModulos || gravar.isPending;

  return (
    <div data-testid="empresa-licencas.sem-assinatura" className="flex min-w-0 flex-1 flex-col gap-4">
      <PageHeader
        title="Licenças"
        badge={p.plano ? <Badge tone="neutral">{`Plano ${p.plano}`}</Badge> : undefined}
        subtitle={
          p.em_uso !== null
            ? `Licenças em uso: ${p.em_uso}${p.contratadas === null ? ' (sem limite)' : ` de ${p.contratadas}`}`
            : undefined
        }
      />

      {slotPlanoLegado && (
        <div data-testid="empresa-licencas.slot-plano-legado" className="flex min-w-0 flex-col gap-3">
          {slotPlanoLegado}
        </div>
      )}

      {sucessoModulos && (
        <div data-testid="empresa-licencas.sucesso" aria-live="polite">
          <Notice tone="success" onClose={() => setSucessoModulos(null)}>
            {sucessoModulos}
          </Notice>
        </div>
      )}

      {erroModulos && (
        <div data-testid="empresa-licencas.erro" role="alert">
          <Notice tone="danger" onClose={() => setErroModulos(null)}>
            {erroModulos}
          </Notice>
        </div>
      )}

      {!moduloModal && gravar.isError && <Notice tone="danger">{errorMessage(gravar.error)}</Notice>}
      {gerir && usuariosQ.isError && (
        <ErrorBlock message={errorMessage(usuariosQ.error)} onRetry={() => void usuariosQ.refetch()} />
      )}

      <div className={CLASSE_MOLDURA_TABELA} data-testid="empresa-licencas.tabela">
        <TableScroll minWidth={520}>
          <table className="w-full table-auto border-collapse">
            <thead>
              <tr>
                <th className={th}>Módulo</th>
                {gerir && <th className={`${th} w-[1%] whitespace-nowrap`}>Usuários</th>}
                <th className={`${th} w-[1%] whitespace-nowrap`}>Situação</th>
                {gerir && <th className={`${th} w-[1%] text-right whitespace-nowrap`}><span className="sr-only">Ações</span></th>}
              </tr>
            </thead>
            <tbody>
              {modulosDaTabela.map((m) => {
                const ativoNoTenant = ativoSalvoNoTenant(m);
                const alteradoNoTenant = rascunhoModulosTenant[m] !== undefined;
                const ativoEfetivo = rascunhoModulosTenant[m] ?? ativoNoTenant;
                const qtd = estado ? (contagemPorModulo.get(m) ?? 0) : null;

                const acoes: AcaoDoMenu[] = [];
                if (estado && ativoNoTenant) {
                  acoes.push({
                    id: 'usuarios',
                    rotulo: 'Ver usuários',
                    desligada: bloqueadoLegado,
                    aoEscolher: () => abrirModal(m),
                    testId: `empresa-licencas.usuarios.${m}`,
                  });
                }
                if (ehSuperAdmin && m !== 'core') {
                  if (!ativoEfetivo) {
                    acoes.push({
                      id: 'ativar',
                      rotulo: 'Ativar módulo',
                      desligada: bloqueadoLegado,
                      aoEscolher: () => marcarModuloTenant(m, true),
                      testId: `empresa-licencas.ativar.${m}`,
                    });
                  } else {
                    acoes.push({
                      id: 'desativar',
                      rotulo: alteradoNoTenant ? 'Cancelar ativação' : 'Desativar módulo',
                      perigo: true,
                      desligada: bloqueadoLegado,
                      aoEscolher: () => marcarModuloTenant(m, false),
                      testId: `empresa-licencas.desativar.${m}`,
                    });
                  }
                }
                if (ehSuperAdmin && aoEscolherPlano) {
                  acoes.push({
                    id: 'escolher-plano',
                    rotulo: 'Escolher plano',
                    desligada: bloqueadoLegado,
                    aoEscolher: aoEscolherPlano,
                    testId: `empresa-licencas.escolher-plano.${m}`,
                  });
                }

                return (
                  <tr key={m} data-testid={`empresa-licencas.linha-${m}`} className={cx(alteradoNoTenant && 'bg-accent-soft/35')}>
                    <th scope="row" className={`${td} text-left font-semibold`}>
                      <span>{rotuloDoModulo(m)}</span>
                      {alteradoNoTenant && <span className="font-normal text-ink-2"> · Não salvo</span>}
                    </th>
                    {gerir && (
                      <td className={`${td} w-[1%] whitespace-nowrap tabular-nums`}>
                        {qtd === null ? '—' : textoUsuarios(qtd)}
                      </td>
                    )}
                    <td className={`${td} w-[1%] whitespace-nowrap`} data-testid={`empresa-licencas.situacao-${m}`}>
                      {ativoEfetivo ? (
                        <span className="text-ink-2">Regular</span>
                      ) : (
                        <Badge tone="neutral">Inativa</Badge>
                      )}
                    </td>
                    {gerir && (
                      <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                        {acoes.length > 0 && (
                          <MenuAcoes
                            variante="acoes"
                            rotulo={`Ações de ${rotuloDoModulo(m)}`}
                            testId={`empresa-licencas.acoes.${m}`}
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

      {moduloModal && estado && (
        <ModalUsuariosModulo
          modulo={moduloModal}
          estado={estado}
          efetivosPorUsuario={efetivosPorUsuario}
          pendentesDoModulo={pendentesDoModal}
          gravando={gravar.isPending}
          erro={gravar.isError ? errorMessage(gravar.error) : null}
          onAlternar={(uId, ativo, original) => alternar(uId, moduloModal, ativo, original)}
          onSalvar={() => gravar.mutate([...pendentesDoModal])}
          onFechar={fecharModal}
        />
      )}

      {ehSuperAdmin && modalAdicionarLegadoAberto && (
        <ModalAdicionarModuloBko
          itens={disponiveisLegado}
          onFechar={() => setModalAdicionarLegadoAberto(false)}
        />
      )}

      {ehSuperAdmin ? (
        <RodapeFixo testId="empresa-licencas.rodape">
          <Button
            variant="primary"
            data-testid="empresa-licencas.salvar"
            disabled={totalPendenciasLegado === 0 || bloqueadoLegado}
            onClick={() => void salvarAlteracoesLegado()}
          >
            {bloqueadoLegado ? 'Salvando…' : 'Salvar alterações'}
          </Button>
          {aoEscolherPlano && (
            <Button
              variant="secondary"
              data-testid="empresa-licencas.escolher-plano"
              disabled={bloqueadoLegado}
              onClick={aoEscolherPlano}
            >
              Escolher plano
            </Button>
          )}
          <Button
            variant="secondary"
            data-testid="empresa-licencas.adicionar-modulo"
            disabled={bloqueadoLegado || disponiveisLegado.length === 0}
            onClick={() => setModalAdicionarLegadoAberto(true)}
          >
            + Adicionar módulo
          </Button>
          <span
            data-testid="empresa-licencas.pendentes"
            aria-live="polite"
            className="text-[12.5px] font-semibold text-ink-2 tabular-nums"
          >
            {totalPendenciasLegado > 0
              ? `${totalPendenciasLegado} ${totalPendenciasLegado === 1 ? 'alteração pendente' : 'alterações pendentes'}`
              : 'Sem alterações pendentes'}
          </span>
          {totalPendenciasLegado > 0 && (
            <Button
              variant="danger"
              data-testid="empresa-licencas.descartar"
              disabled={bloqueadoLegado}
              onClick={cancelarPendentes}
              className="sm:ml-auto"
            >
              Descartar
            </Button>
          )}
        </RodapeFixo>
      ) : (
        pendentes.length > 0 && (
          <RodapeFixo
            testId="empresa-licencas.rodape"
            inicio={
              <span className="text-warning">
                {pendentes.length === 1 ? '1 alteração não salva' : `${pendentes.length} alterações não salvas`}
              </span>
            }
          >
            <Button variant="primary" onClick={() => gravar.mutate([...pendentes])} disabled={gravar.isPending}>
              {gravar.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
            <Button onClick={cancelarPendentes} disabled={gravar.isPending}>
              Cancelar
            </Button>
          </RodapeFixo>
        )
      )}
    </div>
  );
}

export function EmpresaLicencasPage({
  moduloModalInicial = null,
  ehSuperAdmin = false,
  chaveEmpresa,
  slotPlanoLegado,
  aoEscolherPlano,
  aoSalvarAssinatura,
  aoSalvarModulosSemPlano,
  aoAtualizarEmpresa,
}: EmpresaLicencasPageProps = {}) {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  const chave = chaveEmpresa ?? user?.id ?? (ehSuperAdmin ? 'super-admin' : null);
  const autorizado = ehSuperAdmin || Boolean(user && pode);
  return autorizado && chave ? (
    <LicencasDaSessao
      key={chave}
      usuario={chave}
      moduloModalInicial={moduloModalInicial}
      ehSuperAdmin={ehSuperAdmin}
      slotPlanoLegado={slotPlanoLegado}
      aoEscolherPlano={aoEscolherPlano}
      aoSalvarAssinatura={aoSalvarAssinatura}
      aoSalvarModulosSemPlano={aoSalvarModulosSemPlano}
      aoAtualizarEmpresa={aoAtualizarEmpresa}
    />
  ) : null;
}
