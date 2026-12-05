'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ehInscricaoEstadualIsenta, OPCOES_PORTE_EMPRESA } from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { somenteDigitos } from '@macuxi/comum';
import { aplicarMascara, CampoFormulario, CLASSE_CAMPO, JanelaCadastro, Notice, PainelAba, propsDoInputComMascara, useToast } from '@macuxi/ui/web';
import type { PreCadastroAtual } from '../../../contracts';
import {
  copiarEnderecoPrincipal,
  ENDERECO_IBGE_VAZIO,
  enderecosIguais,
  FALTA_OBRIGATORIO_PRE_CADASTRO,
  formularioDoEnderecoIbge,
  obrigatoriosDoPreCadastro,
  payloadDoEnderecoIbge,
  ROTULO_TIPO_ENDERECO,
  validarPreCadastro,
  type EnderecoFormularioIbge,
} from '../../../domain';
import {
  CAMPO_VENDEDOR,
  colunaExigida,
  erroDoVendedor,
  errosDaRecusaPorColuna,
  primeiraColunaMarcada,
  rotuloDoCampo,
  valoresDosDados,
  type ColunaFormulario,
  type ValoresPreCadastro,
} from '../../../app/lib/pre-cadastro-formulario';
import { alternarIsentoInscricaoEstadual } from '../../lib/empresa-bko';
import { corpoDaCorrecao, erroDoReenvio, GRADE_DA_CORRECAO, ORDEM_DA_GRADE, textoDeQuemCorrigiuAntes } from '../../lib/pre-cadastro';
import {
  ABAS_DA_JANELA,
  abaDaColuna,
  abaDoPrimeiroErro,
  corpoDoNovoPreCadastro,
  podeEditarOPreCadastro,
  TEXTO_PRE_CADASTRO_SALVO,
  type AbaPreCadastro,
  type JanelaDaUrl,
} from '../../lib/pre-cadastro-janela';
import { CodigosDoCliente } from '../codigos-cliente';
import { BlocoEnderecoIbge } from '../endereco/bloco-endereco-ibge';
import { CHAVE_CAMPOS_OBRIGATORIOS, CHAVE_RECUSADOS, criarApiCamposObrigatorios, type ApiRecusados } from './api';

const P = 'core.pre_cadastros';
const ID_BASE = 'pre-cadastro-janela';
const COLUNAS_VAZIAS: ValoresPreCadastro = {};

export interface PropsJanelaPreCadastro {
  modo: JanelaDaUrl;
  api: ApiRecusados;
  fuso: string;
  /** Fecha a janela e limpa a URL (`?novo` e `?editar`). */
  aoFechar: () => void;
}

/**
 * Janela do pré-cadastro do BKO (T-0213; T-0237; Frente B 0127; RN-CORE-78, RN-CORE-79 e RN-CORE-97; ADR 0069):
 * "+ Novo" (`POST`, origem `bko`) e "Editar" do recusado (`PUT`), com as abas Dados e Endereço em grade de 12 colunas.
 * Aba Endereço traz os 3 blocos oficiais (Principal Receita Federal, Cobrança e Entrega) com cascata UF → Cidade → Bairro (IBGE),
 * códigos UF e Município IBGE, opção `Mesmo endereço principal` e botão `Copiar do endereço principal`.
 */
export function JanelaPreCadastro({ modo, api, fuso, aoFechar }: PropsJanelaPreCadastro) {
  const apiCampos = useMemo(() => criarApiCamposObrigatorios(), []);
  const campos = useQuery({ queryKey: CHAVE_CAMPOS_OBRIGATORIOS, queryFn: apiCampos.ler, retry: false });
  const id = modo.tipo === 'editar' ? modo.id : null;
  const atual = useQuery({ queryKey: [...CHAVE_RECUSADOS, 'atual', id], queryFn: () => api.atual(id!), gcTime: 0, retry: false, enabled: id !== null });
  const toast = useToast();
  const recusado = atual.data ? podeEditarOPreCadastro(atual.data.status_cadastro) : false;

  // link direto que não abre: o aviso curto com a ação seguinte e a URL limpa
  useEffect(() => {
    if (atual.isError) toast('danger', errorMessage(atual.error));
    else if (atual.data && !recusado) toast('warning', 'Este pré-cadastro não está mais recusado.');
    else return;
    aoFechar();
  }, [atual.isError, atual.data, recusado]);

  if (id !== null && !(atual.data && recusado)) return null;
  if (campos.isPending) return null;
  return (
    <Formulario
      api={api}
      fuso={fuso}
      atual={atual.data ?? null}
      exigidos={campos.data ? obrigatoriosDoPreCadastro(campos.data.obrigatorios) : null}
      aoFechar={aoFechar}
    />
  );
}

interface PropsFormulario {
  api: ApiRecusados;
  fuso: string;
  /** Nulo = pré-cadastro novo. */
  atual: PreCadastroAtual | null;
  exigidos: ReturnType<typeof obrigatoriosDoPreCadastro> | null;
  aoFechar: () => void;
}

function principalInicial(atual: PreCadastroAtual | null): EnderecoFormularioIbge {
  if (!atual) return { ...ENDERECO_IBGE_VAZIO };
  if (atual.endereco_principal) return formularioDoEnderecoIbge(atual.endereco_principal);
  return formularioDoEnderecoIbge({
    codigo_uf: atual.codigo_uf ?? null,
    uf: atual.uf ?? null,
    codigo_municipio: atual.codigo_municipio ?? null,
    municipio: atual.cidade ?? null,
    cidade: atual.cidade ?? null,
    bairro: atual.bairro ?? null,
    cep: atual.cep ?? null,
    logradouro: atual.logradouro ?? null,
    numero: atual.numero ?? null,
    complemento: null,
  });
}

function Formulario({ api, fuso, atual, exigidos, aoFechar }: PropsFormulario) {
  const qc = useQueryClient();
  const toast = useToast();
  // o id do cliente novo nasce na tela: repetir o envio devolve o mesmo cadastro (idempotente)
  const idDoNovo = useMemo(() => crypto.randomUUID(), []);
  const [valores, setValores] = useState<ValoresPreCadastro>(() => (atual ? valoresDosDados(atual) : COLUNAS_VAZIAS));
  const [endPrincipal, setEndPrincipal] = useState<EnderecoFormularioIbge>(() => principalInicial(atual));
  const [endCobranca, setEndCobranca] = useState<EnderecoFormularioIbge>(() =>
    atual?.endereco_cobranca ? formularioDoEnderecoIbge(atual.endereco_cobranca) : principalInicial(atual),
  );
  const [endEntrega, setEndEntrega] = useState<EnderecoFormularioIbge>(() =>
    atual?.endereco_entrega ? formularioDoEnderecoIbge(atual.endereco_entrega) : principalInicial(atual),
  );
  const [cobrancaIgualPrincipal, setCobrancaIgualPrincipal] = useState<boolean>(() =>
    atual?.endereco_cobranca ? enderecosIguais(formularioDoEnderecoIbge(atual.endereco_cobranca), principalInicial(atual)) : true,
  );
  const [entregaIgualPrincipal, setEntregaIgualPrincipal] = useState<boolean>(() =>
    atual?.endereco_entrega ? enderecosIguais(formularioDoEnderecoIbge(atual.endereco_entrega), principalInicial(atual)) : true,
  );

  // erros por campo da última recusa: abrem marcados; a marca sai quando o valor do campo muda (spec §4)
  const [marcas, setMarcas] = useState(() => errosDaRecusaPorColuna(atual?.erros));
  const [tentou, setTentou] = useState(false);
  const [saiu, setSaiu] = useState<ReadonlySet<ColunaFormulario>>(new Set());
  const [aviso, setAviso] = useState<ReactNode>(atual?.motivo ?? null);
  const [alterado, setAlterado] = useState(false);
  const [aba, setAba] = useState<AbaPreCadastro>(() => abaDoPrimeiroErro(errosDaRecusaPorColuna(atual?.erros)) ?? 'dados');
  const raiz = useRef<HTMLDivElement>(null);
  const ieAnteriorRef = useRef(ehInscricaoEstadualIsenta(atual?.inscricao_estadual) ? '' : (atual?.inscricao_estadual ?? ''));
  const erroVendedor = erroDoVendedor(atual?.erros);

  const irAoCampo = (c: ColunaFormulario) => {
    setAba(abaDaColuna(c));
    // a aba nova ainda está escondida neste ciclo: rola depois de ela aparecer
    setTimeout(() => raiz.current?.querySelector<HTMLElement>(`[data-testid="${P}.form.campo.${c}"]`)?.scrollIntoView({ block: 'center' }), 0);
  };

  // sem a lista do parâmetro (sem permissão de ler), só os sempre obrigatórios; a API revalida
  const lista = exigidos ?? obrigatoriosDoPreCadastro([]);
  const validacao = validarPreCadastro(valores, lista).erros as Partial<Record<ColunaFormulario, string>>;
  // só o rótulo: até 11 dígitos é pessoa física ("Nome"); a exigência da IE é a do domain (`colunaExigida`)
  const pessoaFisica = somenteDigitos(valores.documento).length <= 11;
  const isentoIe = ehInscricaoEstadualIsenta(valores.inscricao_estadual);
  const erroDe = (c: ColunaFormulario): string | undefined => {
    const v = validacao[c];
    const visivel = v && (v === FALTA_OBRIGATORIO_PRE_CADASTRO ? tentou : tentou || saiu.has(c));
    return (visivel ? v : undefined) ?? marcas[c];
  };

  const montarExtrasEnderecos = () => {
    const principalPayload = payloadDoEnderecoIbge(endPrincipal);
    const cobrancaEfetivo = cobrancaIgualPrincipal ? copiarEnderecoPrincipal(endPrincipal) : endCobranca;
    const entregaEfetivo = entregaIgualPrincipal ? copiarEnderecoPrincipal(endPrincipal) : endEntrega;
    return {
      codigo_uf: principalPayload.codigo_uf ?? null,
      codigo_municipio: principalPayload.codigo_municipio ?? null,
      endereco_principal: principalPayload,
      endereco_cobranca: payloadDoEnderecoIbge(cobrancaEfetivo, cobrancaIgualPrincipal),
      endereco_entrega: payloadDoEnderecoIbge(entregaEfetivo, entregaIgualPrincipal),
    };
  };

  const salvar = useMutation({
    mutationFn: () => {
      const extras = montarExtrasEnderecos();
      return atual ? api.reenviar(atual.id, corpoDaCorrecao(atual, valores, extras)) : api.criar(corpoDoNovoPreCadastro(idDoNovo, valores, extras));
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: CHAVE_RECUSADOS });
      toast('success', TEXTO_PRE_CADASTRO_SALVO);
      aoFechar();
    },
    onError: async (e) => {
      const r = erroDoReenvio(e);
      if (r.revisaoDesatualizada && atual) {
        const h = await api.historico(atual.id).catch(() => undefined);
        setAviso(textoDeQuemCorrigiuAntes(h, fuso));
        return;
      }
      // campos marcados no formulário dizem o que fazer; o texto do 422 repetiria a marca
      const primeira = abaDoPrimeiroErro(r.erros);
      if (primeira) {
        setMarcas(r.erros);
        setAba(primeira);
        // a lista da empresa mudou: relê para a validação local seguir a nova
        void qc.invalidateQueries({ queryKey: CHAVE_CAMPOS_OBRIGATORIOS });
        return;
      }
      setAviso(errorMessage(e));
    },
  });

  const mudar = (c: ColunaFormulario, texto: string) => {
    setAlterado(true);
    setMarcas((m) => (m[c] ? { ...m, [c]: undefined } : m));
    setValores((v) => ({ ...v, [c]: texto }));
  };

  const atualizarPrincipal = (proximo: EnderecoFormularioIbge) => {
    setAlterado(true);
    setEndPrincipal(proximo);
    setMarcas((m) => ({
      ...m,
      ...(proximo.cep !== endPrincipal.cep ? { cep: undefined } : {}),
      ...(proximo.logradouro !== endPrincipal.logradouro ? { logradouro: undefined } : {}),
      ...(proximo.numero !== endPrincipal.numero ? { numero: undefined } : {}),
      ...(proximo.bairro !== endPrincipal.bairro ? { bairro: undefined } : {}),
      ...(proximo.municipio !== endPrincipal.municipio ? { cidade: undefined } : {}),
      ...(proximo.uf !== endPrincipal.uf ? { uf: undefined } : {}),
    }));
    setValores((v) => ({
      ...v,
      cep: proximo.cep,
      logradouro: proximo.logradouro,
      numero: proximo.numero,
      bairro: proximo.bairro,
      cidade: proximo.municipio,
      uf: proximo.uf,
    }));
    if (cobrancaIgualPrincipal) setEndCobranca(copiarEnderecoPrincipal(proximo));
    if (entregaIgualPrincipal) setEndEntrega(copiarEnderecoPrincipal(proximo));
  };

  const alternarIsentoIe = (marcar: boolean) => {
    const r = alternarIsentoInscricaoEstadual(valores.inscricao_estadual ?? '', ieAnteriorRef.current, marcar);
    ieAnteriorRef.current = r.ultimoNumerico;
    mudar('inscricao_estadual', r.inscricao_estadual);
  };

  const aoSalvar = () => {
    setTentou(true);
    const primeira = primeiraColunaMarcada(validacao, ORDEM_DA_GRADE);
    if (primeira) return irAoCampo(primeira);
    salvar.mutate();
  };

  const enderecoObrigatorio = colunaExigida(valores, lista, 'logradouro');

  return (
    <JanelaCadastro<AbaPreCadastro>
      open
      tamanho="grande"
      testId={`${P}.janela`}
      titulo={atual ? 'Editar pré-cadastro' : 'Novo pré-cadastro'}
      subtitulo={atual ? <CodigosDoCliente cliente={{ codigo_fdv: atual.codigo_fdv ?? null }} forma="linha" /> : undefined}
      abas={{ itens: ABAS_DA_JANELA.map((a) => ({ id: a.id, rotulo: a.rotulo, testid: `${P}.aba.${a.id}` })), valor: aba, onChange: setAba, rotulo: 'Partes do pré-cadastro', idBase: ID_BASE }}
      alterado={alterado}
      salvando={salvar.isPending}
      aoSalvar={aoSalvar}
      onClose={aoFechar}
    >
      <div ref={raiz} className="flex flex-col gap-4">
        {aviso && (
          <Notice tone="danger">
            <span data-testid={`${P}.form.aviso`}>{aviso}</span>
          </Notice>
        )}
        {erroVendedor && (
          <Notice tone="danger">
            <span data-testid={`${P}.form.campo.vendedor`}>{`${rotuloDoCampo(CAMPO_VENDEDOR)}: ${erroVendedor}`}</span>
          </Notice>
        )}

        {/* Aba Dados (grade de 12 colunas) */}
        <PainelAba idBase={ID_BASE} id="dados" ativo={aba === 'dados'} className="grid grid-cols-12 gap-x-4 gap-y-3 max-sm:grid-cols-1">
          {GRADE_DA_CORRECAO.filter((g) => ABAS_DA_JANELA[0]!.colunas.includes(g.coluna)).map(({ coluna, largura, mascara }) => (
            <div key={coluna} className={`${largura} max-sm:col-span-1`}>
              {coluna === 'inscricao_estadual' ? (
                <div className="flex min-w-0 items-start gap-3">
                  <CampoFormulario
                    rotulo={rotuloDoCampo(coluna)}
                    opcional={!colunaExigida(valores, lista, coluna)}
                    erro={erroDe(coluna)}
                    className="min-w-0 flex-1"
                  >
                    <input
                      className={CLASSE_CAMPO}
                      maxLength={20}
                      disabled={isentoIe}
                      value={isentoIe ? '—' : (valores.inscricao_estadual ?? '')}
                      aria-invalid={Boolean(erroDe(coluna))}
                      onChange={(e) => {
                        ieAnteriorRef.current = e.target.value;
                        mudar(coluna, e.target.value);
                      }}
                      onBlur={() => setSaiu((s) => new Set(s).add(coluna))}
                      data-testid={`${P}.form.campo.${coluna}`}
                    />
                  </CampoFormulario>
                  <label className="mt-[23px] inline-flex h-[42px] shrink-0 cursor-pointer items-center gap-2 text-[13px] font-medium text-ink select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      data-testid={`${P}.form.campo.inscricao_estadual_isento`}
                      checked={isentoIe}
                      onChange={(e) => alternarIsentoIe(e.target.checked)}
                      className="h-4 w-4 cursor-pointer rounded border-field accent-accent"
                    />
                    Isento
                  </label>
                </div>
              ) : (
                <CampoFormulario rotulo={coluna === 'razao_social' && pessoaFisica ? 'Nome' : rotuloDoCampo(coluna)} opcional={!colunaExigida(valores, lista, coluna)} erro={erroDe(coluna)}>
                  {coluna === 'porte' ? (
                    <select
                      className={CLASSE_CAMPO}
                      value={valores.porte ?? ''}
                      aria-invalid={Boolean(erroDe(coluna))}
                      onChange={(e) => mudar(coluna, e.target.value)}
                      onBlur={() => setSaiu((s) => new Set(s).add(coluna))}
                      data-testid={`${P}.form.campo.${coluna}`}
                    >
                      {OPCOES_PORTE_EMPRESA.map((op) => (
                        <option key={op.valor} value={op.valor}>
                          {op.rotulo}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className={CLASSE_CAMPO}
                      {...(mascara ? propsDoInputComMascara(mascara) : { maxLength: 200, inputMode: coluna === 'email' ? ('email' as const) : undefined })}
                      value={mascara ? aplicarMascara(mascara, valores[coluna]) : (valores[coluna] ?? '')}
                      aria-invalid={Boolean(erroDe(coluna))}
                      // com máscara, o valor guardado é só de dígitos (o envio vai sem pontuação)
                      onChange={(e) => mudar(coluna, mascara ? somenteDigitos(aplicarMascara(mascara, e.target.value)) : e.target.value)}
                      onBlur={() => setSaiu((s) => new Set(s).add(coluna))}
                      data-testid={`${P}.form.campo.${coluna}`}
                    />
                  )}
                </CampoFormulario>
              )}
            </div>
          ))}
        </PainelAba>

        {/* Aba Endereço: 3 blocos (Principal Receita Federal, Cobrança e Entrega) com cascata IBGE */}
        <PainelAba idBase={ID_BASE} id="endereco" ativo={aba === 'endereco'} className="flex flex-col gap-4">
          <BlocoEnderecoIbge
            tipo="principal"
            titulo={ROTULO_TIPO_ENDERECO.principal}
            valor={endPrincipal}
            aoMudar={atualizarPrincipal}
            testIdPrefixo={`${P}.endereco.principal`}
            testIdCampo={(c) => `${P}.form.campo.${c}`}
            erros={{
              cep: erroDe('cep'),
              logradouro: erroDe('logradouro'),
              numero: erroDe('numero'),
              bairro: erroDe('bairro'),
              cidade: erroDe('cidade'),
              uf: erroDe('uf'),
            }}
            aoSairCampo={(c) => setSaiu((s) => new Set(s).add(c))}
            opcional={!enderecoObrigatorio}
          />

          <BlocoEnderecoIbge
            tipo="cobranca"
            titulo={ROTULO_TIPO_ENDERECO.cobranca}
            valor={cobrancaIgualPrincipal ? endPrincipal : endCobranca}
            aoMudar={(p) => {
              setAlterado(true);
              setEndCobranca(p);
            }}
            testIdPrefixo={`${P}.endereco.cobranca`}
            opcional
            mesmoQuePrincipal={cobrancaIgualPrincipal}
            aoAlternarMesmoQuePrincipal={(marcado) => {
              setAlterado(true);
              setCobrancaIgualPrincipal(marcado);
              if (marcado) setEndCobranca(copiarEnderecoPrincipal(endPrincipal));
            }}
            aoCopiarDoPrincipal={() => {
              setAlterado(true);
              setEndCobranca(copiarEnderecoPrincipal(endPrincipal));
            }}
          />

          <BlocoEnderecoIbge
            tipo="entrega"
            titulo={ROTULO_TIPO_ENDERECO.entrega}
            valor={entregaIgualPrincipal ? endPrincipal : endEntrega}
            aoMudar={(p) => {
              setAlterado(true);
              setEndEntrega(p);
            }}
            testIdPrefixo={`${P}.endereco.entrega`}
            opcional
            mesmoQuePrincipal={entregaIgualPrincipal}
            aoAlternarMesmoQuePrincipal={(marcado) => {
              setAlterado(true);
              setEntregaIgualPrincipal(marcado);
              if (marcado) setEndEntrega(copiarEnderecoPrincipal(endPrincipal));
            }}
            aoCopiarDoPrincipal={() => {
              setAlterado(true);
              setEndEntrega(copiarEnderecoPrincipal(endPrincipal));
            }}
          />
        </PainelAba>
      </div>
    </JanelaCadastro>
  );
}
