'use client';

/**
 * Assistente "Nova empresa" em popup amplo sobre `ListaEmpresas` (FDV-UI-04; spec docs/design/telas/portal-config-enxuto.md
 * §4 e §11; ADR 0047 e ADR 0048):
 * - 4 etapas com indicador visual no topo do corpo, preservando 100% os valores ao avançar e voltar:
 *   1. Empresa e CNPJ (consulta na Receita `POST /v1/plataforma/cnpj`, razão social até 200 chars — inclusive > 60 chars,
 *      nome fantasia, endereço, município, UF, código/slug opcional, fuso, telefone, e-mail, CNAE e porte com suporte a MEI);
 *   2. Plano, módulos e licenças (`SeletorPlano` ou fallback legado `passo-empresa-legado.tsx` sem catálogo de planos);
 *   3. Administrador inicial (`AdminInicial`, RN-CORE-32 / RN-CORE-34);
 *   4. Conferência (resumo enxuto antes de confirmar `POST /v1/plataforma/empresas-com-plano`, com trava de duplo clique).
 * - Rodapé fixo único (Regra F12): ação principal à esquerda (`Continuar` nas etapas 1–3; `Criar empresa` na etapa 4),
 *   `Voltar etapa` (etapas 2–4) e `Cancelar` ao lado; guarda `alterado` pede `"Descartar as alterações?"`.
 * - Pós-criação sem sair da lista: chama `aoCriar(criada)` para fechar o popup, invalidar `CHAVE_EMPRESAS`, exibir aviso
 *   `role="status"` e destacar a empresa recém-criada na tabela.
 * - A senha inicial só vive no estado da tela (nunca em storage, URL ou log) e é limpa depois de gravar. testIDs: empresa.*.
 */
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent, type SelectHTMLAttributes } from 'react';
import { UFS_BRASIL, ehUf } from '@macuxi/comum/endereco';
import { faltasNaSenha } from '@macuxi/core/contracts';
import { ConsultaCnpjRespostaSchema, rotuloPorteEmpresa } from '@macuxi/platform-sdk';
import { Badge, Button, CLASSE_CAMPO_ACESSO, cx, IconCheck, IconChevronDown, LoadingBlock, Notice, Panel } from '@macuxi/ui/web';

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
import { codigoDaLicenca, FUSO_DA_UF, FUSOS_BRASIL, mascararCnpj, rotuloCurtoDoFuso } from '@/lib/portal-formato';
import {
  assistenteAlterado,
  avancarEtapaAssistente,
  criarEstadoInicialAssistente,
  criarTravaDeEnvio,
  erroDoAdminNaApi,
  errosDaNovaEmpresa,
  executarCriacaoEmpresaComPlano,
  guardarEmpresaCriada,
  normalizarCodigoSlug,
  porteDaConsulta,
  problemasDoPlano,
  semChaves,
  TEXTOS_ASSISTENTE_EMPRESA,
  TEXTOS_NOVA_EMPRESA,
  voltarEtapaAssistente,
  type AdminDoForm,
  type EmpresaCriadaNoPortal,
  type EstadoAssistenteNovaEmpresa,
  type EtapaNovaEmpresa,
  type FormNovaEmpresa,
} from '@/lib/portal-nova-empresa';
import {
  adicionaisDaEscolha,
  licencasDoPlano,
  nomeDoAdicionalNoPortal,
  semCatalogoDePlanos,
  TEXTOS_PLANO,
  totalDaEscolha,
  type EscolhaDaTela,
} from '@/lib/portal-planos';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { caminhoDaEmpresa } from '@/lib/portal-sessao';

import { AdminInicial } from './admin-inicial';
import { IndicadorEtapasNovaEmpresa, MolduraPopupNovaEmpresa } from './janela-nova-empresa';
import { PassoEmpresa as PassoEmpresaLegado } from './passo-empresa-legado';
import { SeletorPlano, usePlanos } from './seletor-plano';

/** Lista do portal (UF, Fuso) com a seta do kit (MC-0047) e o erro ligado ao campo. */
function CampoSelecao({ rotulo, erro, testId, children, className, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { rotulo: string; erro?: string; testId: string }) {
  const idErro = `${testId}-erro`;
  return (
    <label className={cx('flex flex-col gap-1', className)}>
      <span className="text-[13px] font-semibold text-ink">{rotulo}</span>
      <span className="relative">
        <select data-testid={testId} aria-invalid={erro ? true : undefined} aria-describedby={erro ? idErro : undefined} className={cx(CLASSE_CAMPO_ACESSO, 'appearance-none pr-9')} {...rest}>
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

/** Sorteio do número da licença (0 a 9999), no navegador. */
const sortearNumero = (): number => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % 10_000;

export interface PropsJanelaNovaEmpresa {
  open: boolean;
  onClose: () => void;
  aoCriar: (criada: EmpresaCriadaNoPortal) => void;
  /** Estado inicial opcional (usado em testes determinísticos das 4 etapas). */
  estadoInicial?: Partial<EstadoAssistenteNovaEmpresa>;
  /** Estado inicial do diálogo de descarte (usado em testes). */
  confirmandoDescarteInicial?: boolean;
  /** Estado inicial de envio (usado em testes para conferir bloqueio visual do botão). */
  enviandoInicial?: boolean;
}

/**
 * Assistente "Nova empresa" em popup amplo (960 px) sobre `ListaEmpresas`.
 * Com catálogo de planos, usa o assistente com `SeletorPlano`; sem planos (`MACUXI_PLANOS` desligado ou vazio),
 * cai no fallback legado em 4 etapas (`PassoEmpresaLegado`).
 */
export function JanelaNovaEmpresa({
  open,
  onClose,
  aoCriar,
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
        subtitulo={TEXTOS_ASSISTENTE_EMPRESA.subtituloEtapa(1)}
        alterado={false}
        onClose={onClose}
        rodape={(pedirFechar) => (
          <div data-botoes-rodape className="flex shrink-0 items-center gap-2 max-sm:w-full">
            <Button type="button" data-salvar="false" data-testid="empresas.nova-janela.cancelar" onClick={pedirFechar} className="max-sm:h-11 max-sm:flex-1">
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
      estadoInicial={estadoInicial}
      confirmandoDescarteInicial={confirmandoDescarteInicial}
      enviandoInicial={enviandoInicial}
    />
  );
}

/**
 * "Nova empresa" (compatibilidade com testes/renderização direta): com catálogo de planos usa o assistente de 4 etapas;
 * sem catálogo (`MACUXI_PLANOS` desligado ou vazio), segue pelo passo legado.
 */
export function NovaEmpresa({
  aoGravar,
  aoCriar,
  estadoInicial,
}: {
  aoGravar?: () => void;
  aoCriar?: (criada: EmpresaCriadaNoPortal) => void;
  estadoInicial?: Partial<EstadoAssistenteNovaEmpresa>;
}) {
  const planos = usePlanos();
  if (planos.isPending) return <LoadingBlock label="Buscando os planos…" />;
  if (semCatalogoDePlanos({ erro: planos.error, planos: planos.data })) {
    return <PassoEmpresaLegado aoGravar={aoGravar ? () => aoGravar() : undefined} aoCriar={aoCriar} etapaInicial={estadoInicial?.etapa} />;
  }
  return <NovaEmpresaComPlano aoGravar={aoGravar} aoCriar={aoCriar} estadoInicial={estadoInicial} />;
}

function NovaEmpresaComPlano({
  aoGravar,
  aoCriar,
  emPopup = false,
  open = true,
  onClose,
  estadoInicial,
  confirmandoDescarteInicial = false,
  enviandoInicial = false,
}: {
  aoGravar?: () => void;
  aoCriar?: (criada: EmpresaCriadaNoPortal) => void;
  emPopup?: boolean;
  open?: boolean;
  onClose?: () => void;
  estadoInicial?: Partial<EstadoAssistenteNovaEmpresa>;
  confirmandoDescarteInicial?: boolean;
  enviandoInicial?: boolean;
}) {
  const router = useRouter();
  const idForm = useId();
  const planos = usePlanos();
  const [s, setS] = useState<EstadoAssistenteNovaEmpresa>(() =>
    criarEstadoInicialAssistente(estadoInicial?.pedidoId ?? crypto.randomUUID(), estadoInicial),
  );
  const [editados, setEditados] = useState<ReadonlySet<keyof CamposDaReceita>>(new Set());
  const [enviando, setEnviando] = useState(enviandoInicial);
  // Trava reentrante síncrona contra duplo clique antes do re-render do React
  const travaEnvioRef = useRef(criarTravaDeEnvio());
  // a última busca vale; uma resposta atrasada de um CNPJ anterior é ignorada
  const busca = useRef(0);
  const faltasDaSenha = faltasNaSenha(s.admin.senha);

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
      setS((atual) => ({
        ...atual,
        campos: preencherCampos(atual.campos, camposDaConsulta(r), editados),
        cnae: cnaeDaConsulta(r),
        porte: porteDaConsulta(r),
        situacao: r.situacao_cadastral,
        fuso: r.uf && !editados.has('uf') ? FUSO_DA_UF[r.uf] : atual.fuso,
        erros: semChaves(atual.erros, 'cnpj', 'razao_social', 'uf'),
        estadoCnpj: estadoDaConsulta(r),
      }));
    } catch (x) {
      if (n !== busca.current) return;
      setS((atual) => ({ ...atual, estadoCnpj: estadoDoErroCnpj(x) ?? 'receita-fora' }));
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
      porte: null,
      erros: semChaves(atual.erros, 'cnpj'),
    }));
  };

  const setCampo = (k: keyof CamposDaReceita, v: string) => {
    setEditados((prev) => new Set([...prev, k]));
    setS((atual) => ({
      ...atual,
      campos: { ...atual.campos, [k]: v },
      erros: semChaves(atual.erros, k),
      fuso: k === 'uf' && ehUf(v) ? FUSO_DA_UF[v] : atual.fuso,
    }));
  };

  const setCodigo = (v: string) => {
    setS((atual) => ({
      ...atual,
      codigo: normalizarCodigoSlug(v),
      erros: semChaves(atual.erros, 'codigo'),
    }));
  };

  const setFuso = (v: string) => {
    setS((atual) => ({ ...atual, fuso: v, erros: semChaves(atual.erros, 'fuso') }));
  };

  const setAdmin = (k: keyof AdminDoForm, v: string) => {
    setS((atual) => ({
      ...atual,
      admin: { ...atual.admin, [k]: v },
      // o erro antigo do campo some ao digitar: a lista das regras segue ao vivo
      erros: semChaves(atual.erros, `admin.${k}`),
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
  const planoEscolhido = listaPlanos.find((p) => p.codigo === s.escolha.plano) ?? null;
  const adicionaisEscolhidos = adicionaisDaEscolha(s.escolha);
  const podeCriar = cnpjLiberaCriar(s.estadoCnpj) && planos.isSuccess && !enviando;

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (s.etapa < 4) {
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
      codigo: s.codigo,
    };
    const e = errosDaNovaEmpresa(form);
    const destacar = s.admin.senha !== '' && faltasDaSenha.length > 0;
    if (Object.keys(e).length > 0) {
      setS((atual) => ({
        ...atual,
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
        const criada = await executarCriacaoEmpresaComPlano(form, { chamar: chamarPortal, sortearNumero });
        setS((atual) => ({ ...atual, admin: { ...atual.admin, senha: '' } }));
        aoGravar?.();
        if (aoCriar) {
          aoCriar(criada);
        } else {
          guardarEmpresaCriada(criada.tenant_id, criada.codigo);
          router.push(caminhoDaEmpresa(criada.tenant_id));
        }
      } catch (x) {
        if (x instanceof ErroPortal && x.codigo === 'CODIGO_EM_USO') {
          setS((atual) => ({
            ...atual,
            etapa: 1,
            erros: { ...atual.erros, codigo: TEXTOS_ASSISTENTE_EMPRESA.codigoEmUso },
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
    <form id={idForm} data-testid="empresa.form" onSubmit={(e) => void submeter(e)} noValidate className="flex flex-col gap-4">
      <IndicadorEtapasNovaEmpresa etapaAtual={s.etapa} aoIrParaEtapa={voltar} desabilitado={enviando} />

      {s.etapa === 1 && (
        <Panel title="Empresa e CNPJ">
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-12 flex flex-col gap-1 sm:col-span-5">
              <label htmlFor="empresa-cnpj" className="text-[13px] font-semibold text-ink">
                CNPJ
              </label>
              <div className="relative">
                <input
                  id="empresa-cnpj"
                  data-testid="empresa.cnpj"
                  data-estado={s.estadoCnpj}
                  inputMode="numeric"
                  placeholder="00.000.000/0000-00"
                  value={s.cnpj}
                  readOnly={s.estadoCnpj === 'buscando'}
                  aria-invalid={cnpjComErro ? true : undefined}
                  aria-describedby="empresa-cnpj-estado"
                  className={cx(CLASSE_CAMPO_ACESSO, 'pr-28', s.estadoCnpj === 'receita-fora' && 'border-warning')}
                  onChange={(e) => mudarCnpj(e.target.value)}
                  onBlur={(e) => void buscar(e.target.value)}
                />
                <span className="absolute top-0 right-3 flex h-11 items-center gap-2 text-[13px]">
                  {s.estadoCnpj === 'buscando' && <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-field border-t-accent" />}
                  {/* ✓ verde sem texto visível; o texto vai no rótulo de acessibilidade (MC-0049 opção A, R-20261114-172200) */}
                  {s.estadoCnpj === 'encontrado' && <IconCheck size={16} role="img" aria-label={TEXTOS_CNPJ.encontrado} data-testid="empresa.cnpj-encontrado" className="text-success" />}
                  {s.estadoCnpj === 'receita-fora' && (
                    <button type="button" data-testid="empresa.cnpj-tentar" className="font-semibold text-accent-ink underline-offset-2 hover:underline" onClick={() => void buscar(s.cnpj)}>
                      {TEXTOS_CNPJ.tentar}
                    </button>
                  )}
                </span>
              </div>
              <span
                id="empresa-cnpj-estado"
                aria-live="polite"
                className={cx('min-h-[18px] text-[12px]', cnpjComErro ? 'font-semibold text-danger' : s.estadoCnpj === 'receita-fora' ? 'font-semibold text-warning' : 'text-ink-2')}
              >
                {textoCnpj}
              </span>
            </div>

            <div className="col-span-12 sm:col-span-4">
              <Campo
                rotulo="Subdomínio da empresa"
                testId="empresa.codigo"
                placeholder="ex.: minha-empresa"
                ajuda="Login e e-mail: usuario@subdominio.macuxifdv.com.br"
                value={s.codigo}
                erro={s.erros.codigo}
                maxLength={32}
                spellCheck={false}
                onChange={(e) => setCodigo(e.target.value)}
              />
            </div>

            <div className="col-span-12 flex flex-col gap-1 sm:col-span-3">
              <span className="text-[13px] font-semibold text-ink">Porte</span>
              <div
                data-testid="empresa.porte"
                className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-line-2 bg-ground px-3 py-2 text-[13px] font-medium text-ink"
              >
                {s.porte === 'MEI' && <Badge tone="neutral">MEI</Badge>}
                <span className="min-w-0 truncate">{s.porte ? rotuloPorteEmpresa(s.porte) : '—'}</span>
              </div>
            </div>

            <div className="col-span-12 sm:col-span-7">
              <Campo
                rotulo="Razão social"
                testId="empresa.razao-social"
                maxLength={200}
                value={s.campos.razao_social}
                erro={s.erros.razao_social}
                onChange={(e) => setCampo('razao_social', e.target.value)}
              />
            </div>
            <div className="col-span-12 sm:col-span-5">
              <Campo
                rotulo="Nome fantasia"
                testId="empresa.nome-fantasia"
                maxLength={200}
                value={s.campos.nome_fantasia}
                onChange={(e) => setCampo('nome_fantasia', e.target.value)}
              />
            </div>

            <div className="col-span-12 sm:col-span-6">
              <Campo rotulo="Endereço" testId="empresa.endereco" value={s.campos.endereco} onChange={(e) => setCampo('endereco', e.target.value)} />
            </div>
            <div className="col-span-12 sm:col-span-4">
              <Campo rotulo="Município" testId="empresa.municipio" value={s.campos.municipio} onChange={(e) => setCampo('municipio', e.target.value)} />
            </div>
            <div className="col-span-12 sm:col-span-2">
              <CampoSelecao rotulo="UF" testId="empresa.uf" value={s.campos.uf} erro={s.erros.uf} onChange={(e) => setCampo('uf', e.target.value)}>
                <option value="" disabled />
                {UFS_BRASIL.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </CampoSelecao>
            </div>

            <div className="col-span-12 sm:col-span-4">
              <CampoSelecao rotulo="Fuso" testId="empresa.fuso" value={s.fuso} erro={s.erros.fuso} onChange={(e) => setFuso(e.target.value)}>
                {FUSOS_BRASIL.map(([v]) => (
                  <option key={v} value={v}>
                    {rotuloCurtoDoFuso(v)}
                  </option>
                ))}
              </CampoSelecao>
            </div>
            <div className="col-span-12 sm:col-span-4">
              <Campo rotulo="Telefone" testId="empresa.telefone" inputMode="tel" value={s.campos.telefone} onChange={(e) => setCampo('telefone', e.target.value)} />
            </div>
            <div className="col-span-12 sm:col-span-4">
              <Campo rotulo="E-mail" testId="empresa.email" type="email" value={s.campos.email} onChange={(e) => setCampo('email', e.target.value)} />
            </div>

            {/* CNAE somente leitura (vem da Receita e não muda no portal) */}
            <dl className="col-span-12 m-0 rounded-lg border border-line-2 bg-ground px-3 py-2">
              <dt className="mb-0.5 text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">CNAE principal</dt>
              <dd data-testid="empresa.cnae" className="m-0 text-[13px] font-medium text-ink">
                {s.cnae || '—'}
              </dd>
            </dl>
          </div>
        </Panel>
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
              erros={{ ...s.erros, plano: s.erros.plano ?? s.problemasPlano?.join(' ') }}
            />
          )}
        </>
      )}

      {s.etapa === 3 && (
        <AdminInicial admin={s.admin} erros={s.erros} erroAdmin={s.erroAdmin} destacarSenha={s.destacarSenha} aoMudar={setAdmin} />
      )}

      {s.etapa === 4 && (
        <div data-testid="empresa.conferencia" className="grid grid-cols-12 gap-4">
          <div className="col-span-12 md:col-span-6">
            <Panel title="Empresa e CNPJ">
              <dl className="m-0 flex flex-col gap-2.5 text-[14px]">
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Razão social</dt>
                  <dd data-testid="empresa.resumo-razao" className="m-0 font-semibold break-words text-ink">
                    {s.campos.razao_social || '—'}
                  </dd>
                </div>
                {s.campos.nome_fantasia.trim() !== '' && (
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Nome fantasia</dt>
                    <dd data-testid="empresa.resumo-fantasia" className="m-0 break-words text-ink">
                      {s.campos.nome_fantasia}
                    </dd>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">CNPJ</dt>
                    <dd data-testid="empresa.resumo-cnpj" className="m-0 tabular-nums text-ink">
                      {s.cnpj || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Código / slug</dt>
                    <dd data-testid="empresa.resumo-codigo" className="m-0 font-mono text-ink">
                      {s.codigo ? codigoDaLicenca(s.codigo) : TEXTOS_ASSISTENTE_EMPRESA.codigoAutomaticoResumo}
                    </dd>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">UF e fuso</dt>
                    <dd data-testid="empresa.resumo-uf" className="m-0 text-ink">
                      {s.campos.uf || '—'} · {rotuloCurtoDoFuso(s.fuso)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Porte</dt>
                    <dd data-testid="empresa.resumo-porte" className="m-0 flex flex-wrap items-center gap-1.5 text-ink">
                      {s.porte === 'MEI' && <Badge tone="neutral">MEI</Badge>}
                      <span>{s.porte ? rotuloPorteEmpresa(s.porte) : '—'}</span>
                    </dd>
                  </div>
                </div>
              </dl>
            </Panel>
          </div>

          <div className="col-span-12 md:col-span-6">
            <Panel title="Plano, módulos e licenças">
              <dl className="m-0 flex flex-col gap-2.5 text-[14px]">
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Plano</dt>
                  <dd data-testid="empresa.resumo-plano" className="m-0 font-semibold text-ink">
                    {planoEscolhido ? `${planoEscolhido.nome} · ${s.escolha.ciclo === 'anual' ? TEXTOS_PLANO.anual : TEXTOS_PLANO.mensal}` : '—'}
                    {s.escolha.teste && planoEscolhido && planoEscolhido.dias_teste > 0 ? ` · ${planoEscolhido.dias_teste} dias de teste` : ''}
                  </dd>
                </div>
                {planoEscolhido && (
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Licenças incluídas</dt>
                    <dd className="m-0 text-ink-2">{licencasDoPlano(planoEscolhido)}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Adicionais</dt>
                  <dd data-testid="empresa.resumo-adicionais" className="m-0 text-ink">
                    {adicionaisEscolhidos.length > 0
                      ? adicionaisEscolhidos.map((a) => `${nomeDoAdicionalNoPortal(a.adicional)} (${a.quantidade})`).join(' · ')
                      : 'Nenhum'}
                  </dd>
                </div>
                {total && (
                  <div>
                    <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Valor</dt>
                    <dd data-testid="empresa.resumo-total" className="m-0 text-[15px] font-bold tabular-nums text-ink">
                      {total}
                    </dd>
                  </div>
                )}
              </dl>
            </Panel>
          </div>

          <div className="col-span-12">
            <Panel title="Administrador inicial">
              <dl className="m-0 grid grid-cols-1 gap-3 text-[14px] sm:grid-cols-3">
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Nome</dt>
                  <dd data-testid="empresa.resumo-admin-nome" className="m-0 font-semibold text-ink">
                    {s.admin.nome || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">E-mail</dt>
                  <dd data-testid="empresa.resumo-admin-email" className="m-0 break-all text-ink">
                    {s.admin.email || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.04em] text-ink-2 uppercase">Senha inicial</dt>
                  <dd className="m-0 text-ink-2">Definida (oculta)</dd>
                </div>
              </dl>
            </Panel>
          </div>
        </div>
      )}

      {s.erro && (
        <div data-testid="empresa.erro">
          <Notice tone="danger">{s.erro}</Notice>
        </div>
      )}
    </form>
  );

  const renderBarraBotoes = (pedirFechar?: () => void) => (
    <>
      <div data-botoes-rodape className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full">
        {s.etapa < 4 ? (
          <Button
            type="button"
            variant="primary"
            data-testid="empresa.continuar"
            onClick={avancar}
            disabled={s.etapa === 1 && s.estadoCnpj === 'buscando'}
            className="min-w-[120px] max-sm:h-11 max-sm:flex-1"
          >
            {TEXTOS_ASSISTENTE_EMPRESA.continuar}
          </Button>
        ) : (
          <Button
            type="submit"
            form={idForm}
            variant="primary"
            data-testid="empresa.gravar"
            disabled={!podeCriar}
            className="min-w-[132px] max-sm:h-11 max-sm:flex-1"
          >
            {enviando ? TEXTOS_NOVA_EMPRESA.criando : TEXTOS_NOVA_EMPRESA.criar}
          </Button>
        )}
        {s.etapa > 1 && (
          <Button type="button" data-testid="empresa.voltar" onClick={() => voltar()} disabled={enviando} className="max-sm:h-11 max-sm:flex-1">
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
            className="max-sm:h-11 max-sm:flex-1"
          >
            {TEXTOS_ASSISTENTE_EMPRESA.cancelar}
          </Button>
        )}
      </div>
      {total && s.etapa >= 2 && (
        <span data-testid="empresa.total" className="text-[15px] font-semibold tabular-nums text-ink sm:ml-auto">
          {total}
        </span>
      )}
    </>
  );

  if (emPopup && onClose) {
    return (
      <MolduraPopupNovaEmpresa
        open={open}
        titulo={TEXTOS_NOVA_EMPRESA.titulo}
        subtitulo={TEXTOS_ASSISTENTE_EMPRESA.subtituloEtapa(s.etapa)}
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
    <div className="flex flex-col gap-4">
      {corpoFormulario}
      <div data-rodape className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
        {renderBarraBotoes()}
      </div>
    </div>
  );
}
