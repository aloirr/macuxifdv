'use client';

import { useId, useState } from 'react';
import { CADENCIA_DELTA_MIN_MINUTOS } from '@macuxi/platform-sdk';
import { Dialog, Notice } from '@macuxi/ui/web';
import type { ConexaoErpRestEntrada, ConexaoErpRestResumo } from '../../contracts';
import {
  URL_ERP_HOMOLOGACAO,
  URL_ERP_PRODUCAO,
  copiarTextoParaAreaTransferencia,
  montarUrlCompletaWebhookFdv,
  opcoesCadenciaDeltaFdv,
  validarConexaoErpRest,
} from '../lib/api-rest-fdv';

/**
 * Modal "Configurar conexão com o Macuxi ERP" (960 px, `largura="janela-grande"`):
 * - URL base HTTPS do Macuxi ERP (com atalho Produção / Homologação), Código identificador (`conector_id`);
 * - Chave de API gerada no Macuxi ERP (campo senha — nunca exibida em texto plano após salvar);
 * - Cadência delta (piso 15 min — RN-INT-32), toggle Webhook HMAC + segredo HMAC opcional;
 * - URL de Webhook do FDV copiável (`/integracao/v1/webhooks/macuxi-erp/<tenant_codigo>`);
 * - Barra única de botões no rodapé (`Salvar e testar`, `Salvar`, `Cancelar`).
 */
export function ModalConexaoErpFdv({
  conexaoInicial,
  webhookUrlCaminho,
  aoSalvar,
  aoFechar,
  mensagemDoErro,
}: {
  conexaoInicial: ConexaoErpRestResumo | null;
  webhookUrlCaminho: string | null;
  aoSalvar: (entrada: ConexaoErpRestEntrada, opcoes: { testarAposSalvar: boolean }) => Promise<void>;
  aoFechar: () => void;
  mensagemDoErro: (erro: unknown) => string;
}) {
  const edicao = Boolean(conexaoInicial);
  const idForm = useId();

  const urlInicial = conexaoInicial?.url_base ?? URL_ERP_PRODUCAO;
  const ambienteInicial = urlInicial.includes('homolog') ? 'homologacao' : 'producao';
  const opcoesCadencia = opcoesCadenciaDeltaFdv(conexaoInicial?.cadencia_delta_min);

  const [ambiente, setAmbiente] = useState<'producao' | 'homologacao'>(ambienteInicial);
  const [urlBase, setUrlBase] = useState(urlInicial);
  const [conectorId, setConectorId] = useState(conexaoInicial?.conector_id ?? '');
  const [chaveApi, setChaveApi] = useState('');
  const [webhookAtivo, setWebhookAtivo] = useState(conexaoInicial?.webhook_ativo ?? true);
  const [webhookSegredo, setWebhookSegredo] = useState('');
  const [cadenciaMin, setCadenciaMin] = useState<number>(
    conexaoInicial?.cadencia_delta_min ?? CADENCIA_DELTA_MIN_MINUTOS,
  );
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [statusCopiaUrl, setStatusCopiaUrl] = useState('');

  const webhookUrlCompleta = montarUrlCompletaWebhookFdv(conexaoInicial?.webhook_url ?? webhookUrlCaminho);

  const alterarAmbiente = (novo: 'producao' | 'homologacao') => {
    setAmbiente(novo);
    setUrlBase(novo === 'homologacao' ? URL_ERP_HOMOLOGACAO : URL_ERP_PRODUCAO);
  };

  const copiarUrlWebhook = async () => {
    if (!webhookUrlCompleta) return;
    const copiado = await copiarTextoParaAreaTransferencia(webhookUrlCompleta);
    setStatusCopiaUrl(copiado ? 'URL copiada!' : 'Selecione e copie a URL abaixo.');
  };

  const submeter = async (testarAposSalvar: boolean) => {
    if (enviando) return;
    setCampos({});
    setErroGeral(null);

    const v = validarConexaoErpRest({
      url_base: urlBase,
      conector_id: conectorId,
      chave_api: chaveApi,
      webhook_segredo: webhookSegredo,
      cadencia_delta_min: cadenciaMin,
      webhook_ativo: webhookAtivo,
      edicao,
    });
    if (!v.ok) {
      setCampos(v.campos);
      return;
    }

    setEnviando(true);
    try {
      await aoSalvar(v.dados, { testarAposSalvar });
    } catch (erro) {
      setErroGeral(mensagemDoErro(erro));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog
      open
      title={edicao ? 'Editar conexão com o Macuxi ERP' : 'Configurar conexão com o Macuxi ERP'}
      largura="janela-grande"
      onClose={() => !enviando && aoFechar()}
      footer={
        <div className="mx-rest-rodape">
          <button
            type="button"
            className="mx-botao"
            data-testid="integracao.erp-modal-salvar-testar"
            disabled={enviando}
            onClick={() => void submeter(true)}
          >
            {enviando ? 'Salvando e testando…' : 'Salvar e testar'}
          </button>
          <button
            type="submit"
            form={idForm}
            className="mx-botao-secundario"
            data-testid="integracao.erp-modal-salvar"
            disabled={enviando}
          >
            {enviando ? 'Salvando…' : 'Salvar'}
          </button>
          <button
            type="button"
            className="mx-botao-secundario"
            data-testid="integracao.erp-modal-cancelar"
            disabled={enviando}
            onClick={aoFechar}
          >
            Cancelar
          </button>
        </div>
      }
    >
      <div className="mx-rest-modal" data-testid="integracao.modal-conexao-erp">
        <form
          id={idForm}
          noValidate
          className="formulario-rest"
          onSubmit={(ev) => {
            ev.preventDefault();
            void submeter(false);
          }}
        >
          <label className="campo-rest col-rest-3">
            <span className="rotulo-rest">Ambiente</span>
            <select
              name="ambiente"
              data-testid="integracao.erp-ambiente"
              value={ambiente}
              disabled={enviando}
              onChange={(ev) => alterarAmbiente(ev.target.value as 'producao' | 'homologacao')}
            >
              <option value="producao">Produção</option>
              <option value="homologacao">Homologação</option>
            </select>
          </label>

          <label className="campo-rest col-rest-5">
            <span className="rotulo-rest">URL base do Macuxi ERP *</span>
            <input
              name="url_base"
              type="url"
              className="mono-rest"
              data-testid="integracao.erp-url-base"
              value={urlBase}
              disabled={enviando}
              placeholder={URL_ERP_PRODUCAO}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={campos.url_base ? true : undefined}
              onChange={(ev) => setUrlBase(ev.target.value)}
            />
            {campos.url_base && (
              <p className="erro-campo-rest" role="alert">
                {campos.url_base}
              </p>
            )}
          </label>

          <label className="campo-rest col-rest-4">
            <span className="rotulo-rest">Código identificador *</span>
            <input
              name="conector_id"
              type="text"
              className="mono-rest"
              data-testid="integracao.erp-conector-id"
              value={conectorId}
              disabled={enviando}
              placeholder="Ex.: macuxi-fdv-prod"
              maxLength={100}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={campos.conector_id ? true : undefined}
              onChange={(ev) => setConectorId(ev.target.value.replace(/[^A-Za-z0-9._-]/g, ''))}
            />
            {campos.conector_id && (
              <p className="erro-campo-rest" role="alert">
                {campos.conector_id}
              </p>
            )}
          </label>

          <label className="campo-rest col-rest-6">
            <span className="rotulo-rest">
              Chave de API gerada no Macuxi ERP {edicao ? '(deixe em branco para manter)' : '*'}
            </span>
            <input
              name="chave_api"
              type="password"
              className="mono-rest"
              data-testid="integracao.erp-chave-api"
              value={chaveApi}
              disabled={enviando}
              placeholder={
                edicao && conexaoInicial
                  ? `Atual: ${conexaoInicial.chave_api_mascarada}`
                  : 'Cole a chave mk_live_... gerada no Macuxi ERP'
              }
              autoComplete="new-password"
              aria-invalid={campos.chave_api ? true : undefined}
              onChange={(ev) => setChaveApi(ev.target.value)}
            />
            {campos.chave_api && (
              <p className="erro-campo-rest" role="alert">
                {campos.chave_api}
              </p>
            )}
          </label>

          <label className="campo-rest col-rest-6">
            <span className="rotulo-rest">Segredo de assinatura HMAC (opcional)</span>
            <input
              name="webhook_segredo"
              type="password"
              className="mono-rest"
              data-testid="integracao.erp-webhook-segredo"
              value={webhookSegredo}
              disabled={enviando}
              placeholder={
                conexaoInicial?.webhook_segredo_mascarado
                  ? `Atual: ${conexaoInicial.webhook_segredo_mascarado}`
                  : 'Deixe em branco para gerar automaticamente (whsec_...)'
              }
              autoComplete="new-password"
              aria-invalid={campos.webhook_segredo ? true : undefined}
              onChange={(ev) => setWebhookSegredo(ev.target.value)}
            />
            {campos.webhook_segredo && (
              <p className="erro-campo-rest" role="alert">
                {campos.webhook_segredo}
              </p>
            )}
          </label>

          <label className="campo-rest col-rest-6">
            <span className="rotulo-rest">Cadência delta (mínimo 15 min) *</span>
            <select
              name="cadencia_delta_min"
              data-testid="integracao.erp-cadencia"
              value={String(cadenciaMin)}
              disabled={enviando}
              aria-invalid={campos.cadencia_delta_min ? true : undefined}
              onChange={(ev) => setCadenciaMin(Number(ev.target.value))}
            >
              {opcoesCadencia.map((m) => (
                <option key={m} value={String(m)}>
                  {m === 15 ? 'A cada 15 min (padrão)' : `A cada ${m} min`}
                </option>
              ))}
            </select>
            {campos.cadencia_delta_min && (
              <p className="erro-campo-rest" role="alert">
                {campos.cadencia_delta_min}
              </p>
            )}
          </label>

          <div className="campo-rest col-rest-6">
            <span className="rotulo-rest">Webhook HMAC-SHA256</span>
            <label className="check-toggle-erp">
              <input
                type="checkbox"
                className="mx-checkbox"
                data-testid="integracao.erp-webhook-ativo"
                checked={webhookAtivo}
                disabled={enviando}
                onChange={(ev) => setWebhookAtivo(ev.target.checked)}
              />
              <span>Receber notificações em tempo real do Macuxi ERP via Webhook HMAC</span>
            </label>
          </div>

          {webhookUrlCompleta && (
            <div className="campo-rest col-rest-12">
              <div className="campo-rotulo-linha-rest">
                <span className="rotulo-rest">URL de Webhook do FDV</span>
                <span className="campo-rotulo-acoes-rest">
                  {statusCopiaUrl && (
                    <span className="status-copia-inline-fdv" role="status" aria-live="polite">
                      {statusCopiaUrl}
                    </span>
                  )}
                  <button
                    type="button"
                    className="link-atalho"
                    data-testid="integracao.erp-modal-copiar-webhook"
                    onClick={() => void copiarUrlWebhook()}
                  >
                    Copiar
                  </button>
                </span>
              </div>
              <input
                type="url"
                className="mono-rest"
                value={webhookUrlCompleta}
                readOnly
                aria-label="URL de Webhook do FDV"
              />
            </div>
          )}
        </form>

        <div className="secao-divisoria-rest">
          <dl className="resumo-fluxo-erp">
            <div>
              <dt>Recebe do Macuxi ERP</dt>
              <dd>10 cadastros, títulos e notas fiscais (cursor delta + webhook HMAC-SHA256)</dd>
            </div>
            <div>
              <dt>Envia ao Macuxi ERP</dt>
              <dd>
                Pedidos e pré-cadastros de clientes (REST idempotente com{' '}
                <span className="mono-rest">Idempotency-Key</span>)
              </dd>
            </div>
          </dl>
        </div>

        <div className="faixa-protecao-fdv" role="status">
          <span>
            A Chave de API e o segredo HMAC são cifrados no cofre do servidor (RN-INT-28) e nunca são exibidos em texto
            plano após salvar.
          </span>
        </div>

        {erroGeral && (
          <div data-testid="integracao.erp-modal-erro">
            <Notice tone="danger">{erroGeral}</Notice>
          </div>
        )}
      </div>
    </Dialog>
  );
}
