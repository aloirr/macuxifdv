'use client';

/**
 * Assistente "Nova empresa" em popup amplo (960 px) sobre `ListaEmpresas` (T-0252, Paridade 1:1 com Macuxi ERP T-0240):
 * - 3 etapas (Dados e Endereço · Plano e Licenças · Administrador), sem campo manual de código da empresa.
 * - Etapa 1: CNPJ + Consultar Receita, Razão social, Nome fantasia, Regime tributário, Porte, CNAE principal, IE + Isento,
 *   IM, E-mail fiscal / NF-e, Telefone, Subdomínio (`<slug>.macuxifdv.com.br`), CEP + Buscar CEP (`/api-proxy/portal/cep`),
 *   Logradouro, Número, Complemento, Bairro, Município, UF, Código IBGE e Fuso horário.
 * - Etapa 2: Catálogo oficial de planos (4 cartões iguais, sem jargão BKO), Ciclo, Modo de início (`Assinatura ativa`,
 *   `14 dias de teste`, `Piloto interno — sem cobrança` restrito a super-admin) e adicionais.
 * - Etapa 3: Administrador inicial (`<usuario>@<subdominio>.macuxifdv.com.br`, senha regra global 8+ com letra e especial,
 *   troca no 1º acesso e ativação de caixa postal em `Plataforma › E-mail`).
 * - Barra única no rodapé: principal (`Continuar` / `Criar empresa`) à esquerda; `Etapa anterior` e `Cancelar` à direita.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent, type SelectHTMLAttributes } from 'react';
import { formatarCep, normalizarCep, UFS_BRASIL, ehUf } from '@macuxi/comum/endereco';
import { CepEncontradoSchema, cepTemOitoDigitos, faltasNaSenha } from '@macuxi/core/contracts';
import {
  ConsultaCnpjRespostaSchema,
  DOMINIO_BASE_MACUXI,
  rotuloPorteEmpresa,
  type RegimeTributario,
} from '@macuxi/platform-sdk';
import { AsteriscoObrigatorio, Button, CLASSE_CAMPO_ACESSO, cx, IconCheck, IconChevronDown, LoadingBlock, Notice, Panel } from '@macuxi/ui/web';

import { Campo } from '@/components/campo-acesso';
import { chamarPortal, ehRotaAusente, ErroPortal, mensagemDoErro, TEXTO_INDISPONIVEL } from '@/lib/portal-api';
import {
  camposDaConsulta,
  cnaeDaConsulta,
  cnpjLiberaCriar,
  estadoDaConsulta,
  estadoDoErroCnpj,
  estadoLocalDoCnpj,
  preencherCampos,
  TEXTOS_CNPJ,
  textoDoEstadoCnpj,
  type CamposDaReceita,
} from '@/lib/portal-cnpj';
import { FUSO_DA_UF, FUSOS_BRASIL, mascararCnpj, rotuloCurtoDoFuso } from '@/lib/portal-formato';
import {
  assistenteAlterado,
  avancarEtapaAssistente,
  criarEstadoInicialAssistente,
  criarTravaDeEnvio,
  erroDoAdminNaApi,
  errosDaNovaEmpresa,
  executarCriacaoEmpresaComPlano,
  guardarEmpresaCriada,
  montarFichaDoAssistente,
  normalizarSubdominio,
  OPCOES_REGIME_TRIBUTARIO_PORTAL,
  porteDaConsulta,
  problemasDoPlano,
  semChaves,
  sugerirSubdominio,
  TEXTOS_ADMIN,
  TEXTOS_ASSISTENTE_EMPRESA,
  TEXTOS_NOVA_EMPRESA,
  voltarEtapaAssistente,
  type EmpresaCriadaNoPortal,
  type EstadoAssistenteNovaEmpresa,
  type EtapaNovaEmpresa,
  type FormNovaEmpresa,
} from '@/lib/portal-nova-empresa';
import { semCatalogoDePlanos, totalDaEscolha, type EscolhaDaTela } from '@/lib/portal-planos';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { caminhoDaEmpresa } from '@/lib/portal-sessao';

import { AdminInicial } from './admin-inicial';
import { IndicadorEtapasNovaEmpresa, MolduraPopupNovaEmpresa } from './janela-nova-empresa';
import { PassoEmpresa as PassoEmpresaLegado } from './passo-empresa-legado';
import { SeletorPlano, usePlanos } from './seletor-plano';

function CampoSelecao({
  rotulo,
  erro,
  testId,
  children,
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { rotulo: string; erro?: string; testId: string }) {
  const idErro = `${testId}-erro`;
  const obrigatorio = Boolean(rest.required) || rest['aria-required'] === true || rest['aria-required'] === 'true';
  return (
    <label className={cx('flex flex-col gap-1', className)}>
      <span className="text-[13px] font-semibold text-ink">
        {rotulo}
        {obrigatorio ? <AsteriscoObrigatorio /> : null}
      </span>
      <span className="relative">
        <select
          data-testid={testId}
          aria-required={obrigatorio || undefined}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? idErro : undefined}
          className={cx(CLASSE_CAMPO_ACESSO, 'appearance-none pr-9')}
          {...rest}
        >
          {children}
        </select>
        <IconChevronDown size={18} aria-hidden="true" className="pointer-events-none absolute top-[13px] right-3 text-ink-2" />
      </span>
      {erro && (
        <span id={idErro} className="text-[12px] text-danger">
          {erro}
        </span>
      )}
    </label>
  );
}

const sortearNumero = (): number => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % 10_000;

export interface PropsJanelaNovaEmpresa {
  open: boolean;
  onClose: () => void;
  aoCriar: (criada: EmpresaCriadaNoPortal) => void;
  podeUsarPiloto?: boolean;
  estadoInicial?: Partial<EstadoAssistenteNovaEmpresa>;
  confirmandoDescarteInicial?: boolean;
  enviandoInicial?: boolean;
}

export function JanelaNovaEmpresa({
  open,
  onClose,
  aoCriar,
  podeUsarPiloto = false,
  estadoInicial,
  confirmandoDescarteInicial = false,
  enviandoInicial = false,
}: PropsJanelaNovaEmpresa) {
  const planos = usePlanos();
  if (!open) return null;

  if (planos.isPending) {
    return (
      <MolduraPopupNovaEmpresa
        open={open}
        titulo={TEXTOS_NOVA_EMPRESA.titulo}
        alterado={false}
        onClose={onClose}
        rodape={(pedirFechar) => (
          <div data-botoes-rodape className="flex shrink-0 flex-wrap items-center justify-start gap-2">
            <Button type="button" data-salvar="false" data-testid="empresas.nova-janela.cancelar" onClick={pedirFechar} className="max-[641px]:h-11">
              {TEXTOS_ASSISTENTE_EMPRESA.cancelar}
            </Button>
          </div>
        )}
      >
        <LoadingBlock label="Buscando os planos…" />
      </MolduraPopupNovaEmpresa>
    );
  }

  if (semCatalogoDePlanos({ erro: planos.error, planos: planos.data })) {
    return (
      <PassoEmpresaLegado
        emPopup
        open={open}
        onClose={onClose}
        aoCriar={aoCriar}
        etapaInicial={estadoInicial?.etapa}
        confirmandoDescarteInicial={confirmandoDescarteInicial}
      />
    );
  }

  return (
    <NovaEmpresaComPlano
      emPopup
      open={open}
      onClose={onClose}
      aoCriar={aoCriar}
      podeUsarPiloto={podeUsarPiloto}
      estadoInicial={estadoInicial}
      confirmandoDescarteInicial={confirmandoDescarteInicial}
      enviandoInicial={enviandoInicial}
    />
  );
}

export function NovaEmpresa({
  aoGravar,
  aoCriar,
  podeUsarPiloto = false,
  estadoInicial,
}: {
  aoGravar?: () => void;
  aoCriar?: (criada: EmpresaCriadaNoPortal) => void;
  podeUsarPiloto?: boolean;
  estadoInicial?: Partial<EstadoAssistenteNovaEmpresa>;
}) {
  const planos = usePlanos();
  if (planos.isPending) return <LoadingBlock label="Buscando os planos…" />;
  if (semCatalogoDePlanos({ erro: planos.error, planos: planos.data })) {
    return <PassoEmpresaLegado aoGravar={aoGravar ? () => aoGravar() : undefined} aoCriar={aoCriar} etapaInicial={estadoInicial?.etapa} />;
  }
  return <NovaEmpresaComPlano aoGravar={aoGravar} aoCriar={aoCriar} podeUsarPiloto={podeUsarPiloto} estadoInicial={estadoInicial} />;
}

function NovaEmpresaComPlano({
  aoGravar,
  aoCriar,
  podeUsarPiloto = false,
  emPopup = false,
  open = true,
  onClose,
  estadoInicial,
  confirmandoDescarteInicial = false,
  enviandoInicial = false,
}: {
  aoGravar?: () => void;
  aoCriar?: (criada: EmpresaCriadaNoPortal) => void;
  podeUsarPiloto?: boolean;
  emPopup?: boolean;
  open?: boolean;
  onClose?: () => void;
  estadoInicial?: Partial<EstadoAssistenteNovaEmpresa>;
  confirmandoDescarteInicial?: boolean;
  enviandoInicial?: boolean;
}) {
  const router = useRouter();
  const idForm = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const planos = usePlanos();
  const [s, setS] = useState<EstadoAssistenteNovaEmpresa>(() =>
    criarEstadoInicialAssistente(estadoInicial?.pedidoId ?? crypto.randomUUID(), estadoInicial),
  );
  const [editados, setEditados] = useState<ReadonlySet<keyof CamposDaReceita>>(new Set());
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [erroCep, setErroCep] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(enviandoInicial);
  const travaEnvioRef = useRef(criarTravaDeEnvio());
  const busca = useRef(0);
  const etapaAnteriorRef = useRef<EtapaNovaEmpresa>(s.etapa);
  const faltasDaSenha = faltasNaSenha(s.admin.senha);

  // Guardião defensivo: se a sessão não for Master, garante que `piloto` nunca permanece selecionado
  useEffect(() => {
    if (!podeUsarPiloto && s.escolha.modo_inicio === 'piloto') {
      setS((atual) => ({ ...atual, escolha: { ...atual.escolha, modo_inicio: 'ativa', teste: false } }));
    }
  }, [podeUsarPiloto, s.escolha.modo_inicio]);

  // Ao trocar de etapa, rola o corpo do popup ao topo e foca o primeiro controle habilitado da nova etapa
  useEffect(() => {
    if (etapaAnteriorRef.current === s.etapa) return;
    etapaAnteriorRef.current = s.etapa;
    const corpo = formRef.current?.closest('[data-corpo]') as HTMLElement | null;
    if (corpo) corpo.scrollTop = 0;
    const primeiro = formRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
    );
    primeiro?.focus?.({ preventScroll: true });
  }, [s.etapa]);

  const buscar = async (texto: string) => {
    const local = estadoLocalDoCnpj(texto);
    if (local !== 'pronto') {
      setS((atual) => ({ ...atual, estadoCnpj: local }));
      return;
    }
    const n = ++busca.current;
    setS((atual) => ({ ...atual, estadoCnpj: 'buscando', erros: semChaves(atual.erros, 'cnpj') }));
    try {
      const r = await chamarPortal(ROTAS_PORTAL.cnpj, { metodo: 'POST', corpo: { cnpj: texto }, schema: ConsultaCnpjRespostaSchema });
      if (n !== busca.current) return;
      setS((atual) => {
        const novosCampos = preencherCampos(atual.campos, camposDaConsulta(r), editados);
        const subSugerido =
          !atual.subdominioEditado && !atual.slug_subdominio
            ? sugerirSubdominio(novosCampos.nome_fantasia || novosCampos.razao_social)
            : atual.slug_subdominio;
        return {
          ...atual,
          campos: novosCampos,
          slug_subdominio: subSugerido,
          cnae: cnaeDaConsulta(r),
          cnaeCodigo: r.cnae_principal?.codigo ?? atual.cnaeCodigo,
          cnaeDescricao: r.cnae_principal?.descricao ?? atual.cnaeDescricao,
          porte: porteDaConsulta(r),
          regime_tributario: r.regime_tributario ?? atual.regime_tributario,
          cep: r.cep ? formatarCep(r.cep) : atual.cep,
          logradouro: r.endereco.logradouro ?? atual.logradouro,
          numero: r.endereco.numero ?? atual.numero,
          complemento: r.endereco.complemento ?? atual.complemento,
          bairro: r.endereco.bairro ?? atual.bairro,
          municipio_ibge: r.municipio_ibge ?? atual.municipio_ibge,
          situacao: r.situacao_cadastral,
          fuso: r.uf && !editados.has('uf') ? FUSO_DA_UF[r.uf] : atual.fuso,
          erros: semChaves(atual.erros, 'cnpj', 'razao_social', 'uf', 'slug_subdominio'),
          estadoCnpj: estadoDaConsulta(r),
        };
      });
    } catch (x) {
      if (n !== busca.current) return;
      setS((atual) => ({ ...atual, estadoCnpj: estadoDoErroCnpj(x) ?? 'receita-fora' }));
    }
  };

  const buscarCep = async (cepBruto: string) => {
    if (!cepTemOitoDigitos(cepBruto)) {
      setErroCep('Informe um CEP com 8 dígitos.');
      return;
    }
    setBuscandoCep(true);
    setErroCep(null);
    try {
      const corpo = await chamarPortal(ROTAS_PORTAL.cep, {
        query: { cep: normalizarCep(cepBruto) },
        schema: CepEncontradoSchema,
      });
      setS((atual) => ({
        ...atual,
        logradouro: corpo.logradouro || atual.logradouro,
        bairro: corpo.bairro || atual.bairro,
        campos: {
          ...atual.campos,
          municipio: corpo.cidade || atual.campos.municipio,
          uf: corpo.uf && ehUf(corpo.uf) ? corpo.uf : atual.campos.uf,
        },
        fuso: corpo.uf && ehUf(corpo.uf) ? FUSO_DA_UF[corpo.uf] : atual.fuso,
        erros: semChaves(atual.erros, 'cep', 'uf', 'municipio_ibge'),
      }));
    } catch (x) {
      setErroCep(mensagemDoErro(x));
    } finally {
      setBuscandoCep(false);
    }
  };

  const mudarCnpj = (v: string) => {
    busca.current++;
    setS((atual) => ({
      ...atual,
      cnpj: mascararCnpj(v),
      estadoCnpj: 'vazio',
      situacao: null,
      cnae: '',
      cnaeCodigo: '',
      cnaeDescricao: '',
      porte: null,
      erros: semChaves(atual.erros, 'cnpj'),
    }));
  };

  const setCampo = (k: keyof CamposDaReceita, v: string) => {
    setEditados((prev) => new Set([...prev, k]));
    setS((atual) => ({
      ...atual,
      campos: { ...atual.campos, [k]: v },
      slug_subdominio:
        !atual.subdominioEditado && (k === 'nome_fantasia' || (k === 'razao_social' && !atual.campos.nome_fantasia.trim()))
          ? sugerirSubdominio(v)
          : atual.slug_subdominio,
      erros: semChaves(atual.erros, k),
      fuso: k === 'uf' && ehUf(v) ? FUSO_DA_UF[v] : atual.fuso,
    }));
  };

  const setSubdominio = (v: string) => {
    setS((atual) => ({
      ...atual,
      slug_subdominio: normalizarSubdominio(v),
      subdominioEditado: true,
      erros: semChaves(atual.erros, 'slug_subdominio'),
    }));
  };

  const setFuso = (v: string) => {
    setS((atual) => ({ ...atual, fuso: v, erros: semChaves(atual.erros, 'fuso') }));
  };

  const setAdmin = (k: 'nome' | 'email' | 'senha', v: string) => {
    setS((atual) => ({
      ...atual,
      admin: { ...atual.admin, [k]: v },
      erros: semChaves(atual.erros, `admin.${k}`),
    }));
  };

  const setAdminOpcao = (k: 'deve_trocar_senha' | 'ativar_email_corporativo', v: boolean) => {
    setS((atual) => ({
      ...atual,
      admin: { ...atual.admin, [k]: v },
    }));
  };

  const mudarEscolha = (escolha: EscolhaDaTela) => {
    setS((atual) => ({
      ...atual,
      escolha,
      problemasPlano: null,
      erros: semChaves(atual.erros, 'plano', 'adicional-promotor', 'adicional-pesquisa', 'adicional-treinamento'),
    }));
  };

  const avancar = () => {
    setS((atual) => avancarEtapaAssistente(atual));
  };

  const voltar = (destino?: EtapaNovaEmpresa) => {
    setS((atual) => voltarEtapaAssistente(atual, destino));
  };

  const listaPlanos = planos.data ?? [];
  const total = totalDaEscolha(listaPlanos, s.escolha);
  const podeCriar = cnpjLiberaCriar(s.estadoCnpj) && planos.isSuccess && !enviando;

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (s.etapa < 3) {
      avancar();
      return;
    }
    if (!podeCriar) return;
    const form: FormNovaEmpresa = {
      cnpj: s.cnpj,
      razao_social: s.campos.razao_social,
      uf: s.campos.uf,
      fuso: s.fuso,
      escolha: s.escolha,
      admin: s.admin,
      pedido_id: s.pedidoId,
      slug_subdominio: s.slug_subdominio || undefined,
      ficha: montarFichaDoAssistente(s),
    };
    const e = errosDaNovaEmpresa(form, { podeUsarPiloto });
    const destacar = s.admin.senha !== '' && faltasDaSenha.length > 0;
    if (Object.keys(e).length > 0) {
      const chaves = Object.keys(e);
      const temErroEtapa1 = chaves.some((k) => !k.startsWith('admin.') && k !== 'plano' && !k.startsWith('adicional-'));
      const temErroEtapa2 = chaves.some((k) => k === 'plano' || k.startsWith('adicional-'));
      const etapaDestino: EtapaNovaEmpresa = temErroEtapa1 ? 1 : temErroEtapa2 ? 2 : 3;
      setS((atual) => ({
        ...atual,
        etapa: etapaDestino,
        erros: e,
        erro: TEXTOS_NOVA_EMPRESA.confira,
        erroAdmin: null,
        problemasPlano: null,
        destacarSenha: destacar,
      }));
      return;
    }
    await travaEnvioRef.current(async () => {
      setEnviando(true);
      setS((atual) => ({ ...atual, erro: null, erroAdmin: null, problemasPlano: null }));
      try {
        const criada = await executarCriacaoEmpresaComPlano(form, { chamar: chamarPortal, sortearNumero, podeUsarPiloto });
        setS((atual) => ({ ...atual, admin: { ...atual.admin, senha: '' } }));
        aoGravar?.();
        if (aoCriar) {
          aoCriar(criada);
        } else {
          guardarEmpresaCriada(criada.tenant_id, criada.codigo);
          router.push(caminhoDaEmpresa(criada.tenant_id));
        }
      } catch (x) {
        const renovarPedidoId = x instanceof ErroPortal && x.status >= 400 && x.status < 500;
        const proximoPedidoId = renovarPedidoId ? crypto.randomUUID() : s.pedidoId;
        if (x instanceof ErroPortal && x.codigo === 'SUBDOMINIO_EM_USO') {
          setS((atual) => ({
            ...atual,
            etapa: 1,
            pedidoId: proximoPedidoId,
            erros: { ...atual.erros, slug_subdominio: TEXTOS_ASSISTENTE_EMPRESA.subdominioEmUso },
            erro: TEXTOS_NOVA_EMPRESA.confira,
          }));
          return;
        }
        if (x instanceof ErroPortal && x.codigo === 'EMAIL_EM_OUTRA_EMPRESA') {
          setS((atual) => ({
            ...atual,
            etapa: 3,
            pedidoId: proximoPedidoId,
            erros: { ...atual.erros, 'admin.email': TEXTOS_ADMIN.emailEmOutraEmpresa },
            erro: TEXTOS_NOVA_EMPRESA.confira,
          }));
          return;
        }
        const doCnpj = estadoDoErroCnpj(x);
        const doAdmin = erroDoAdminNaApi(x, s.admin.senha);
        const doPlano = problemasDoPlano(x);
        setS((atual) => {
          let etapa: EtapaNovaEmpresa = atual.etapa;
          let estadoCnpj = atual.estadoCnpj;
          let problemasPlano = atual.problemasPlano;
          let erroAdmin = atual.erroAdmin;
          let erros = atual.erros;
          let destacarSenha = atual.destacarSenha;
          if (doCnpj) {
            estadoCnpj = doCnpj;
            etapa = 1;
          } else if (doPlano) {
            problemasPlano = doPlano;
            etapa = 2;
          } else if (doAdmin && 'bloco' in doAdmin) {
            erroAdmin = doAdmin.bloco;
            etapa = 3;
          } else if (doAdmin) {
            erros = { ...atual.erros, 'admin.senha': doAdmin.senha };
            destacarSenha = true;
            etapa = 3;
          }
          return {
            ...atual,
            etapa,
            pedidoId: proximoPedidoId,
            estadoCnpj,
            problemasPlano,
            erroAdmin,
            erros,
            destacarSenha,
            erro: doCnpj || doPlano || doAdmin ? TEXTOS_NOVA_EMPRESA.confira : mensagemDoErro(x),
          };
        });
      } finally {
        setEnviando(false);
      }
    });
  };

  const textoCnpj = textoDoEstadoCnpj(s.estadoCnpj, s.situacao) ?? s.erros.cnpj ?? null;
  const cnpjComErro = s.estadoCnpj === 'invalido' || s.estadoCnpj === 'nao-encontrado' || s.estadoCnpj === 'nao-ativa' || Boolean(s.erros.cnpj);

  const corpoFormulario = (
    <form ref={formRef} id={idForm} method="post" data-testid="empresa.form" onSubmit={(e) => void submeter(e)} noValidate className="flex flex-col gap-4">
      <IndicadorEtapasNovaEmpresa etapaAtual={s.etapa} aoIrParaEtapa={voltar} desabilitado={enviando} />

      {s.etapa === 1 && (
        <div className="grid grid-cols-12 items-start gap-4">
          {/* As 12 colunas completas exigem espaço para IE, Isento e inscrição municipal sem sobrepor rótulos. */}
          {/* Linha 1: CNPJ (5) + Razão social (4) + Nome fantasia (3) */}
          <div className="col-span-12 flex flex-col gap-1 lg:col-span-5">
            <label htmlFor="empresa-cnpj" className="text-[13px] font-semibold text-ink">
              CNPJ<AsteriscoObrigatorio />
            </label>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
              <div className="relative min-w-0 flex-1">
                <input
                  id="empresa-cnpj"
                  data-testid="empresa.cnpj"
                  data-estado={s.estadoCnpj}
                  inputMode="numeric"
                  required
                  aria-required="true"
                  placeholder="00.000.000/0000-00"
                  value={s.cnpj}
                  readOnly={s.estadoCnpj === 'buscando'}
                  aria-invalid={cnpjComErro ? true : undefined}
                  aria-describedby={textoCnpj ? 'empresa-cnpj-estado' : undefined}
                  className={cx(CLASSE_CAMPO_ACESSO, 'pr-8', s.estadoCnpj === 'receita-fora' && 'border-warning')}
                  onChange={(e) => mudarCnpj(e.target.value)}
                  onBlur={(e) => void buscar(e.target.value)}
                />
                <span className="pointer-events-none absolute top-0 right-2.5 flex h-11 items-center">
                  {s.estadoCnpj === 'buscando' && <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-field border-t-accent" />}
                  {s.estadoCnpj === 'encontrado' && <IconCheck size={16} role="img" aria-label={TEXTOS_CNPJ.encontrado} data-testid="empresa.cnpj-encontrado" className="text-success" />}
                </span>
              </div>
              <Button
                type="button"
                data-testid="empresa.cnpj-consultar"
                disabled={s.estadoCnpj === 'buscando' || enviando}
                onClick={() => void buscar(s.cnpj)}
                className="min-h-11 shrink-0 rounded-xl whitespace-nowrap"
              >
                {s.estadoCnpj === 'buscando' ? 'Consultando…' : 'Consultar Receita'}
              </Button>
            </div>
            {textoCnpj && (
              <span
                id="empresa-cnpj-estado"
                aria-live="polite"
                className={cx('text-[12px]', cnpjComErro ? 'font-semibold text-danger' : s.estadoCnpj === 'receita-fora' ? 'font-semibold text-warning' : 'text-ink-2')}
              >
                {textoCnpj}
              </span>
            )}
          </div>

          <div className="col-span-12 lg:col-span-4">
            <Campo
              rotulo="Razão social"
              testId="empresa.razao-social"
              maxLength={200}
              required
              value={s.campos.razao_social}
              erro={s.erros.razao_social}
              onChange={(e) => setCampo('razao_social', e.target.value)}
            />
          </div>

          <div className="col-span-12 lg:col-span-3">
            <Campo
              rotulo="Nome fantasia"
              testId="empresa.nome-fantasia"
              maxLength={150}
              value={s.campos.nome_fantasia}
              onChange={(e) => setCampo('nome_fantasia', e.target.value)}
            />
          </div>

          {/* Linha 2: Regime tributário (3) + Porte (2) + CNAE (2) + IE+Isento (3) + IM (2) */}
          <div className="col-span-12 lg:col-span-3">
            <CampoSelecao
              rotulo="Regime tributário"
              testId="empresa.regime"
              value={s.regime_tributario}
              onChange={(e) => setS((atual) => ({ ...atual, regime_tributario: e.target.value as RegimeTributario | '' }))}
            >
              <option value="">Selecionar</option>
              {OPCOES_REGIME_TRIBUTARIO_PORTAL.map((op) => (
                <option key={op.valor} value={op.valor}>
                  {op.rotulo}
                </option>
              ))}
            </CampoSelecao>
          </div>

          <div className="col-span-6 flex flex-col gap-1 lg:col-span-2">
            <span className="text-[13px] font-semibold text-ink">Porte</span>
            <div
              data-testid="empresa.porte"
              title={s.porte ? rotuloPorteEmpresa(s.porte) : undefined}
              className="flex min-h-11 items-center rounded-xl border border-line-2 bg-ground px-3 text-[13px] font-medium text-ink"
            >
              <span className="min-w-0 truncate">{s.porte ?? '—'}</span>
            </div>
          </div>

          <div className="col-span-6 flex flex-col gap-1 lg:col-span-2">
            <span className="text-[13px] font-semibold text-ink">CNAE principal</span>
            <div
              data-testid="empresa.cnae"
              title={s.cnae || undefined}
              className="flex min-h-11 items-center rounded-xl border border-line-2 bg-ground px-3 text-[13px] font-medium text-ink"
            >
              <span className="min-w-0 truncate">{s.cnaeCodigo || s.cnae || '—'}</span>
            </div>
          </div>

          <div className="col-span-12 flex flex-col gap-1 lg:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="empresa-ie" className="text-[13px] font-semibold whitespace-nowrap text-ink">
                Inscrição estadual
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-ink max-[641px]:min-h-11">
                <input
                  type="checkbox"
                  data-testid="empresa.ie-isento"
                  className="h-4 w-4 accent-accent"
                  checked={s.ie_isento}
                  onChange={(e) =>
                    setS((atual) => ({
                      ...atual,
                      ie_isento: e.target.checked,
                      inscricao_estadual: e.target.checked ? 'ISENTO' : '',
                      erros: semChaves(atual.erros, 'inscricao_estadual'),
                    }))
                  }
                />
                <span>Isento</span>
              </label>
            </div>
            <input
              id="empresa-ie"
              data-testid="empresa.ie"
              disabled={s.ie_isento}
              maxLength={20}
              aria-invalid={s.erros.inscricao_estadual ? true : undefined}
              aria-describedby={s.erros.inscricao_estadual ? 'empresa-ie-erro' : undefined}
              value={s.ie_isento ? 'ISENTO' : s.inscricao_estadual}
              onChange={(e) =>
                setS((atual) => ({
                  ...atual,
                  inscricao_estadual: e.target.value,
                  erros: semChaves(atual.erros, 'inscricao_estadual'),
                }))
              }
              className={cx(CLASSE_CAMPO_ACESSO, s.ie_isento && 'bg-ground text-ink-2')}
            />
            {s.erros.inscricao_estadual && (
              <span id="empresa-ie-erro" className="text-[12px] text-danger">
                {s.erros.inscricao_estadual}
              </span>
            )}
          </div>

          <div className="col-span-12 flex flex-col gap-1 lg:col-span-2">
            <label htmlFor="empresa-im" className="text-[13px] font-semibold whitespace-nowrap text-ink">
              Inscrição municipal
            </label>
            <input
              id="empresa-im"
              data-testid="empresa.im"
              maxLength={20}
              value={s.inscricao_municipal}
              onChange={(e) => setS((atual) => ({ ...atual, inscricao_municipal: e.target.value }))}
              className={CLASSE_CAMPO_ACESSO}
            />
          </div>

          {/* Linha 3: E-mail fiscal (4) + Telefone (3) + Subdomínio (5) */}
          <div className="col-span-12 lg:col-span-4">
            <Campo
              rotulo="E-mail fiscal / NF-e"
              testId="empresa.email"
              type="email"
              maxLength={254}
              value={s.campos.email}
              erro={s.erros.email}
              onChange={(e) => setCampo('email', e.target.value)}
            />
          </div>

          <div className="col-span-12 lg:col-span-3">
            <Campo
              rotulo="Telefone"
              testId="empresa.telefone"
              inputMode="tel"
              maxLength={30}
              value={s.campos.telefone}
              erro={s.erros.telefone}
              onChange={(e) => setCampo('telefone', e.target.value)}
            />
          </div>

          <div className="col-span-12 flex flex-col gap-1 lg:col-span-5">
            <label htmlFor="empresa-subdominio" className="text-[13px] font-semibold text-ink">
              Subdomínio da empresa<AsteriscoObrigatorio />
            </label>
            <div
              className={cx(
                'flex min-h-11 flex-col overflow-hidden rounded-xl border bg-surface focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent lg:flex-row lg:items-stretch',
                s.erros.slug_subdominio ? 'border-danger' : 'border-campo-obrigatorio-borda',
              )}
            >
              <input
                id="empresa-subdominio"
                data-testid="empresa.subdominio"
                maxLength={32}
                required
                aria-required="true"
                spellCheck={false}
                placeholder="minha-empresa"
                aria-invalid={s.erros.slug_subdominio ? true : undefined}
                aria-describedby={s.erros.slug_subdominio ? 'empresa-subdominio-erro' : undefined}
                value={s.slug_subdominio}
                onChange={(e) => setSubdominio(e.target.value)}
                className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] text-ink"
              />
              <span className="flex items-center border-t border-line bg-ground px-3 py-1.5 text-[13px] font-medium text-ink-2 lg:border-t-0 lg:border-l lg:py-0 lg:whitespace-nowrap">
                .{DOMINIO_BASE_MACUXI}
              </span>
            </div>
            {s.erros.slug_subdominio && (
              <span id="empresa-subdominio-erro" className="text-[12px] text-danger">
                {s.erros.slug_subdominio}
              </span>
            )}
          </div>

          {/* Linha 4: CEP + Buscar CEP (4) + Logradouro (4) + Número (2) + Complemento (2) */}
          <div className="col-span-12 flex flex-col gap-1 lg:col-span-4">
            <label htmlFor="empresa-cep" className="text-[13px] font-semibold text-ink">
              CEP
            </label>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
              <input
                id="empresa-cep"
                data-testid="empresa.cep"
                inputMode="numeric"
                placeholder="00000-000"
                maxLength={9}
                aria-invalid={s.erros.cep || erroCep ? true : undefined}
                aria-describedby={s.erros.cep || erroCep ? 'empresa-cep-erro' : undefined}
                value={s.cep}
                onChange={(e) => {
                  const dig = e.target.value.replace(/\D/g, '').slice(0, 8);
                  const masc = dig.length > 5 ? `${dig.slice(0, 5)}-${dig.slice(5)}` : dig;
                  setS((atual) => ({ ...atual, cep: masc, erros: semChaves(atual.erros, 'cep') }));
                  setErroCep(null);
                }}
                onBlur={(e) => {
                  if (cepTemOitoDigitos(e.target.value) && !s.logradouro.trim()) void buscarCep(e.target.value);
                }}
                className={cx(CLASSE_CAMPO_ACESSO, 'min-w-0 flex-1')}
              />
              <Button
                type="button"
                data-testid="empresa.cep-buscar"
                disabled={buscandoCep || enviando}
                onClick={() => void buscarCep(s.cep)}
                className="min-h-11 shrink-0 rounded-xl whitespace-nowrap"
              >
                {buscandoCep ? 'Buscando…' : 'Buscar CEP'}
              </Button>
            </div>
            {(s.erros.cep || erroCep) && (
              <span id="empresa-cep-erro" className="text-[12px] text-danger">
                {s.erros.cep ?? erroCep}
              </span>
            )}
          </div>

          <div className="col-span-12 lg:col-span-4">
            <Campo
              rotulo="Logradouro"
              testId="empresa.endereco"
              maxLength={200}
              value={s.logradouro}
              onChange={(e) => setS((atual) => ({ ...atual, logradouro: e.target.value }))}
            />
          </div>

          <div className="col-span-6 lg:col-span-2">
            <Campo
              rotulo="Número"
              testId="empresa.numero"
              maxLength={20}
              value={s.numero}
              onChange={(e) => setS((atual) => ({ ...atual, numero: e.target.value }))}
            />
          </div>

          <div className="col-span-6 lg:col-span-2">
            <Campo
              rotulo="Complemento"
              testId="empresa.complemento"
              maxLength={100}
              value={s.complemento}
              onChange={(e) => setS((atual) => ({ ...atual, complemento: e.target.value }))}
            />
          </div>

          {/* Linha 5: Bairro (2) + Município (3) + UF (2) + Código IBGE (2) + Fuso horário (3) */}
          <div className="col-span-12 lg:col-span-2">
            <Campo
              rotulo="Bairro"
              testId="empresa.bairro"
              maxLength={100}
              value={s.bairro}
              onChange={(e) => setS((atual) => ({ ...atual, bairro: e.target.value }))}
            />
          </div>

          <div className="col-span-12 lg:col-span-3">
            <Campo rotulo="Município" testId="empresa.municipio" value={s.campos.municipio} onChange={(e) => setCampo('municipio', e.target.value)} />
          </div>

          <div className="col-span-4 lg:col-span-2">
            <CampoSelecao rotulo="UF" testId="empresa.uf" required value={s.campos.uf} erro={s.erros.uf} onChange={(e) => setCampo('uf', e.target.value)}>
              <option value="" disabled />
              {UFS_BRASIL.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </CampoSelecao>
          </div>

          <div className="col-span-8 lg:col-span-2">
            <Campo
              rotulo="Código IBGE"
              testId="empresa.ibge"
              inputMode="numeric"
              maxLength={7}
              value={s.municipio_ibge}
              erro={s.erros.municipio_ibge}
              onChange={(e) =>
                setS((atual) => ({
                  ...atual,
                  municipio_ibge: e.target.value.replace(/\D/g, '').slice(0, 7),
                  erros: semChaves(atual.erros, 'municipio_ibge'),
                }))
              }
            />
          </div>

          <div className="col-span-12 lg:col-span-3">
            <CampoSelecao rotulo="Fuso horário" testId="empresa.fuso" required value={s.fuso} erro={s.erros.fuso} onChange={(e) => setFuso(e.target.value)}>
              {FUSOS_BRASIL.map(([v]) => (
                <option key={v} value={v}>
                  {rotuloCurtoDoFuso(v)}
                </option>
              ))}
            </CampoSelecao>
          </div>
        </div>
      )}

      {s.etapa === 2 && (
        <>
          {planos.isPending && <LoadingBlock label="Buscando os planos…" />}
          {planos.isError && (
            <Panel title="Plano">
              <span data-testid="empresa.planos-erro" className="text-[13px] text-ink-2">
                {ehRotaAusente(planos.error) ? TEXTO_INDISPONIVEL : mensagemDoErro(planos.error)}
              </span>
            </Panel>
          )}
          {planos.isSuccess && (
            <SeletorPlano
              planos={listaPlanos}
              escolha={s.escolha}
              aoMudar={mudarEscolha}
              podeUsarPiloto={podeUsarPiloto}
              erros={{ ...s.erros, plano: s.erros.plano ?? s.problemasPlano?.join(' ') }}
            />
          )}
        </>
      )}

      {s.etapa === 3 && (
        <AdminInicial
          semPainel
          admin={s.admin}
          subdominio={s.slug_subdominio}
          erros={s.erros}
          erroAdmin={s.erroAdmin}
          destacarSenha={s.destacarSenha}
          aoMudar={setAdmin}
          aoMudarOpcao={setAdminOpcao}
        />
      )}

      {s.erro && (
        <div data-testid="empresa.erro">
          <Notice tone="danger">{s.erro}</Notice>
        </div>
      )}
    </form>
  );

  const renderBarraBotoes = (pedirFechar?: () => void) => (
    <div data-botoes-rodape className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 max-[641px]:w-full max-[641px]:flex-col-reverse max-[641px]:items-stretch">
        {s.etapa < 3 ? (
          <Button
            key="btn-continuar"
            type="button"
            variant="primary"
            data-testid="empresa.continuar"
            onClick={avancar}
            disabled={s.etapa === 1 && s.estadoCnpj === 'buscando'}
            className="min-w-[120px] max-[641px]:h-11 max-[641px]:w-full"
          >
            {TEXTOS_ASSISTENTE_EMPRESA.continuar}
          </Button>
        ) : (
          <Button
            key="btn-gravar"
            type="submit"
            form={idForm}
            variant="primary"
            data-testid="empresa.gravar"
            disabled={!podeCriar}
            className="min-w-[132px] max-[641px]:h-11 max-[641px]:w-full"
          >
            {enviando ? TEXTOS_NOVA_EMPRESA.criando : TEXTOS_NOVA_EMPRESA.criar}
          </Button>
        )}
        {total && s.etapa >= 2 && (
          <span data-testid="empresa.total" className="text-[15px] font-semibold tabular-nums text-ink max-[641px]:w-full max-[641px]:text-left">
            {total}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-start gap-2 max-[641px]:w-full">
        {s.etapa > 1 && (
          <Button type="button" data-testid="empresa.voltar" onClick={() => voltar()} disabled={enviando} className="max-[641px]:h-11">
            {TEXTOS_ASSISTENTE_EMPRESA.voltarEtapa}
          </Button>
        )}
        {pedirFechar && (
          <Button
            type="button"
            data-salvar="false"
            data-testid="empresas.nova-janela.cancelar"
            onClick={pedirFechar}
            disabled={enviando}
            className="max-[641px]:h-11"
          >
            {TEXTOS_ASSISTENTE_EMPRESA.cancelar}
          </Button>
        )}
      </div>
    </div>
  );

  if (emPopup && onClose) {
    return (
      <MolduraPopupNovaEmpresa
        open={open}
        titulo={TEXTOS_NOVA_EMPRESA.titulo}
        alterado={assistenteAlterado(s)}
        onClose={onClose}
        confirmandoDescarteInicial={confirmandoDescarteInicial}
        rodape={(pedirFechar) => renderBarraBotoes(pedirFechar)}
      >
        {corpoFormulario}
      </MolduraPopupNovaEmpresa>
    );
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-4 pb-[calc(var(--mx-altura-rodape-legal,var(--faixa-rodape-altura,44px))+24px)]">
      {corpoFormulario}
      <div data-rodape className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        {renderBarraBotoes()}
      </div>
    </div>
  );
}
