'use client';

import { useId, useState, type ReactNode } from 'react';
import type { EscopoApiRestFdv } from '@macuxi/platform-sdk';
import { Dialog, Notice } from '@macuxi/ui/web';
import type { ConectorCriado, ConectorResumo, Entidade } from '../../contracts';
import {
  CAMINHO_GUIA_PDF_FDV,
  PLACEHOLDER_CODIGO_CONECTOR_FDV,
  PLACEHOLDER_NOME_SOFTWARE_FDV,
  URL_BASE_API_REST_FDV,
  aplicarPresetEscoposFdv,
  copiarTextoParaAreaTransferencia,
  escoposEfetivosDaCredencial,
  gerarSlugConectorFdv,
  mapearEscoposParaTopologiaHub,
  mascararChaveFdv,
  montarPayloadEdicaoChaveFdv,
  nomeSoftwareDaCredencial,
  situacaoChaveFdv,
  validarNovaChaveFdv,
} from '../lib/api-rest-fdv';
import { MatrizEscoposFdv } from './matriz-escopos-fdv';

export type ModoModalChaveApiFdv = 'criar' | 'editar' | 'endpoints';

/**
 * Modal "Nova integração", "Editar integração" e "Endpoints" (960 px, `largura="janela-grande"`):
 * - Zero campo "Sentido" e zero checkbox de envio de pedidos (envio automático);
 * - No modo `endpoints`: faixa superior com Código, Chave e `URL base` + `Copiar`, matriz dos 17 recursos,
 *   seção "Entidades e cargas" (`conteudoEntidades`) e rodapé com `Salvar permissões`, `Baixar Guia da API (PDF)`,
 *   `Copiar chave` (quando permitido) à esquerda e `Fechar` à direita.
 */
export function ModalChaveApiFdv({
  modo,
  conectorInicial,
  entidadesLivres,
  conteudoEntidades,
  aoCriar,
  aoEditar,
  aoCopiarChave,
  aoBaixarGuiaApi,
  aoFechar,
  mensagemDoErro,
}: {
  modo: ModoModalChaveApiFdv;
  conectorInicial?: ConectorResumo | null;
  entidadesLivres: readonly Entidade[];
  /** T-0236: seção "Entidades e cargas" exibida dentro do modal Endpoints (em vez de solta na página). */
  conteudoEntidades?: ReactNode;
  aoCriar?: (entrada: {
    conector_id: string;
    nome: string;
    nome_credencial: string;
    tipo: 'conector' | 'nuvem';
    recebe_pedidos: boolean;
    entidades: Entidade[];
    escopos: EscopoApiRestFdv[];
  }) => Promise<ConectorCriado>;
  aoEditar?: (
    id: string,
    entrada: {
      nome: string;
      nome_credencial: string;
      escopos: EscopoApiRestFdv[];
      entidades: Entidade[];
      recebe_pedidos: boolean;
    },
  ) => Promise<ConectorResumo>;
  aoCopiarChave?: (() => void) | null;
  aoBaixarGuiaApi?: () => void;
  aoFechar: () => void;
  mensagemDoErro: (erro: unknown) => string;
}) {
  const editando = modo !== 'criar' && Boolean(conectorInicial);
  const somenteLeitura = Boolean(conectorInicial && !conectorInicial.ativo);
  const idForm = useId();

  const [nome, setNome] = useState(conectorInicial ? nomeSoftwareDaCredencial(conectorInicial) : '');
  const [codigo, setCodigo] = useState(conectorInicial?.conector_id ?? '');
  const [codigoEditado, setCodigoEditado] = useState(editando);
  const [escopos, setEscopos] = useState<EscopoApiRestFdv[]>(
    conectorInicial ? escoposEfetivosDaCredencial(conectorInicial) : aplicarPresetEscoposFdv('conector_erp_local'),
  );
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [urlCopiada, setUrlCopiada] = useState(false);

  const copiarUrlBase = async () => {
    const ok = await copiarTextoParaAreaTransferencia(URL_BASE_API_REST_FDV);
    if (ok) {
      setUrlCopiada(true);
    } else {
      setErroGeral('Não foi possível copiar automaticamente. Selecione a URL base manualmente.');
    }
  };

  const alterarNome = (valor: string) => {
    setNome(valor);
    if (!editando && !codigoEditado) {
      setCodigo(gerarSlugConectorFdv(valor));
    }
  };

  const alterarCodigo = (valor: string) => {
    const limpo = valor.replace(/[^A-Za-z0-9._-]/g, '');
    setCodigo(limpo);
    setCodigoEditado(limpo.trim() !== '');
  };

  const enviar = async () => {
    if (enviando || somenteLeitura) return;
    setCampos({});
    setErroGeral(null);

    if (editando && conectorInicial && aoEditar) {
      const v = montarPayloadEdicaoChaveFdv({ nome, escopos }, entidadesLivres);
      if (!v.ok) {
        setCampos(v.campos);
        return;
      }
      setEnviando(true);
      try {
        await aoEditar(conectorInicial.id, v.dados);
      } catch (erro) {
        setErroGeral(mensagemDoErro(erro));
      } finally {
        setEnviando(false);
      }
      return;
    }

    if (!aoCriar) return;
    const v = validarNovaChaveFdv({ nome, conector_id: codigo, escopos });
    if (!v.ok) {
      setCampos(v.campos);
      return;
    }

    const topologia = mapearEscoposParaTopologiaHub(v.dados.escopos, entidadesLivres);
    const temWebhook = v.dados.escopos.some((e) => e.endsWith(':webhook'));
    const tipoInferido: 'conector' | 'nuvem' = temWebhook ? 'nuvem' : 'conector';

    setEnviando(true);
    try {
      await aoCriar({
        conector_id: v.dados.conector_id,
        nome: v.dados.nome,
        nome_credencial: v.dados.nome,
        tipo: tipoInferido,
        recebe_pedidos: topologia.recebe_pedidos,
        entidades: topologia.entidades,
        escopos: v.dados.escopos,
      });
    } catch (erro) {
      setErroGeral(mensagemDoErro(erro));
    } finally {
      setEnviando(false);
    }
  };

  const titulo =
    modo === 'endpoints' && conectorInicial
      ? `Endpoints e permissões · ${nomeSoftwareDaCredencial(conectorInicial)}`
      : editando && conectorInicial
        ? `Editar integração · ${nomeSoftwareDaCredencial(conectorInicial)}`
        : 'Nova integração';

  const rotuloBotao = editando
    ? enviando
      ? 'Salvando…'
      : modo === 'endpoints'
        ? 'Salvar permissões'
        : 'Salvar'
    : enviando
      ? 'Gerando chave…'
      : 'Gerar chave';

  const situacao = conectorInicial ? situacaoChaveFdv(conectorInicial) : null;

  return (
    <Dialog
      open
      title={titulo}
      largura="janela-grande"
      onClose={() => !enviando && aoFechar()}
      footer={
        <div className="mx-rest-rodape">
          {!somenteLeitura && (
            <button
              type="submit"
              form={idForm}
              className="mx-botao"
              data-testid="integracao.modal-chave-salvar"
              disabled={enviando}
            >
              {rotuloBotao}
            </button>
          )}
          {modo === 'endpoints' && (
            aoBaixarGuiaApi ? (
              <button
                type="button"
                className="mx-botao-secundario"
                data-testid="integracao.guia"
                disabled={enviando}
                onClick={aoBaixarGuiaApi}
              >
                Baixar Guia da API (PDF)
              </button>
            ) : (
              <a
                href={CAMINHO_GUIA_PDF_FDV}
                target="_blank"
                rel="noopener noreferrer"
                className="mx-botao-secundario"
                data-testid="integracao.guia"
              >
                Baixar Guia da API (PDF)
              </a>
            )
          )}
          {modo === 'endpoints' && conectorInicial && aoCopiarChave && !somenteLeitura && (
            <button
              type="button"
              className="mx-botao-secundario"
              data-testid={`integracao.copiar-chave.${conectorInicial.conector_id}`}
              disabled={enviando}
              onClick={aoCopiarChave}
            >
              Copiar chave
            </button>
          )}
          <button
            type="button"
            className="mx-botao-secundario botao-direita"
            data-testid="integracao.modal-chave-cancelar"
            disabled={enviando}
            onClick={aoFechar}
          >
            {modo === 'endpoints' || somenteLeitura ? 'Fechar' : 'Cancelar'}
          </button>
        </div>
      }
    >
      <div className="mx-rest-modal" data-testid="integracao.modal-chave-api">
        {modo === 'endpoints' && conectorInicial && (
          <dl className="faixa-resumo-modal-rest" data-testid="integracao.endpoints-resumo">
            <div>
              <dt>Código</dt>
              <dd className="mono-rest">{conectorInicial.conector_id}</dd>
            </div>
            <div>
              <dt>Chave</dt>
              <dd className="mono-rest">
                {mascararChaveFdv(conectorInicial.chave?.prefixo)}{' '}
                {situacao?.mostrarSelo && situacao.classeSelo && (
                  <span className={`selo-rest ${situacao.classeSelo}`}>{situacao.rotulo}</span>
                )}
              </dd>
            </div>
            <div>
              <dt>URL base</dt>
              <dd className="base-rest-linha">
                <code className="mono-rest" data-testid="integracao.endpoints-url-base">{URL_BASE_API_REST_FDV}</code>
                <button
                  type="button"
                  className="link-atalho"
                  data-testid="integracao.endpoints-copiar-url"
                  onClick={() => void copiarUrlBase()}
                >
                  {urlCopiada ? 'Copiada' : 'Copiar'}
                </button>
              </dd>
            </div>
          </dl>
        )}

        <form
          id={idForm}
          noValidate
          className="formulario-rest"
          onSubmit={(ev) => {
            ev.preventDefault();
            void enviar();
          }}
        >
          {modo !== 'endpoints' && (
            <>
              <label className="campo-rest col-rest-7">
                <span className="rotulo-rest">Nome do software *</span>
                <input
                  name="nome"
                  type="text"
                  data-testid="integracao.modal-chave-nome"
                  value={nome}
                  disabled={somenteLeitura || enviando}
                  placeholder={PLACEHOLDER_NOME_SOFTWARE_FDV}
                  maxLength={120}
                  autoComplete="off"
                  aria-invalid={campos.nome ? true : undefined}
                  onChange={(ev) => alterarNome(ev.target.value)}
                />
                {campos.nome && (
                  <p className="erro-campo-rest" role="alert">
                    {campos.nome}
                  </p>
                )}
              </label>

              {editando ? (
                <div className="campo-rest col-rest-5">
                  <span className="rotulo-rest">Código identificador</span>
                  <p className="valor-leitura-rest mono-rest">{codigo}</p>
                </div>
              ) : (
                <label className="campo-rest col-rest-5">
                  <span className="rotulo-rest">Código identificador *</span>
                  <input
                    name="conector_id"
                    type="text"
                    className="mono-rest"
                    data-testid="integracao.modal-chave-codigo"
                    value={codigo}
                    disabled={enviando}
                    placeholder={PLACEHOLDER_CODIGO_CONECTOR_FDV}
                    maxLength={100}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={campos.conector_id ? true : undefined}
                    onChange={(ev) => alterarCodigo(ev.target.value)}
                  />
                  {campos.conector_id && (
                    <p className="erro-campo-rest" role="alert">
                      {campos.conector_id}
                    </p>
                  )}
                </label>
              )}
            </>
          )}
        </form>

        <div className={modo === 'endpoints' ? undefined : 'secao-divisoria-rest'}>
          <MatrizEscoposFdv
            prefixo={editando ? 'editar-fdv' : 'nova-fdv'}
            escopos={escopos}
            aoAlterar={setEscopos}
            desabilitado={somenteLeitura || enviando}
            erro={campos.escopos}
          />
        </div>

        {modo === 'endpoints' && conteudoEntidades && (
          <section
            className="secao-divisoria-rest flex min-w-0 flex-col gap-3"
            aria-labelledby={`${idForm}-entidades`}
            data-testid="integracao.modal-chave-entidades"
          >
            <h3 id={`${idForm}-entidades`} className="matriz-titulo">
              Entidades e cargas
            </h3>
            {conteudoEntidades}
          </section>
        )}

        {erroGeral && (
          <div data-testid="integracao.modal-chave-erro">
            <Notice tone="danger">{erroGeral}</Notice>
          </div>
        )}
      </div>
    </Dialog>
  );
}
