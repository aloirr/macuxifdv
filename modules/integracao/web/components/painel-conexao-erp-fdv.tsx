'use client';

import { useState } from 'react';
import { Dialog, Notice } from '@macuxi/ui/web';
import type {
  ConexaoErpRestResumo,
  ConexaoErpRestTesteResultado,
  EmpresaModoAlterarEntrada,
  EmpresaModoResumo,
} from '../../contracts';
import {
  copiarTextoParaAreaTransferencia,
  formatarInstanteFdv,
  formatarResultadoTesteErp,
  montarUrlCompletaWebhookFdv,
} from '../lib/api-rest-fdv';

function CampoUrlWebhookFdv({
  url,
  statusCopia,
  aoCopiar,
}: {
  url: string;
  statusCopia: string;
  aoCopiar: () => void;
}) {
  return (
    <div className="erp-c12 campo-largo-mob">
      <dt>URL de Webhook do FDV</dt>
      <dd className="valor-com-copia-fdv">
        <code data-testid="integracao.erp-webhook-url">{url}</code>
        <button
          type="button"
          className="link-atalho"
          data-testid="integracao.erp-copiar-webhook"
          onClick={aoCopiar}
        >
          Copiar
        </button>
        {statusCopia && (
          <span className="status-copia-inline-fdv" role="status" aria-live="polite">
            {statusCopia}
          </span>
        )}
      </dd>
    </div>
  );
}

function formatarUltimoStatusSincronismo(ultimoStatus: string | null): string {
  if (!ultimoStatus) return '';
  if (ultimoStatus === 'transporte_ok_com_rejeicoes') return ' · Transporte ok (com rejeições)';
  return ` · ${ultimoStatus}`;
}

function formatarTransporteHttpFdv(conexao: ConexaoErpRestResumo): string {
  const t = conexao.transporte_http;
  if (!t || t.status === 'nunca_sincronizado') return 'Nunca sincronizado';
  if (t.status === 'ok') return 'Ok (0 falhas HTTP)';
  const sufixoErro = t.ultimo_erro_codigo ? ` · ${t.ultimo_erro_codigo}` : '';
  return `${t.recursos_com_falha} recurso(s) com falha HTTP${sufixoErro}`;
}

function formatarAplicacaoDadosFdv(conexao: ConexaoErpRestResumo): string {
  const a = conexao.aplicacao_dados;
  if (!a || a.status === 'sem_lotes') return 'Sem lotes aplicados';
  if (a.status === 'ok') return 'Sem rejeições';
  if (a.status === 'falhou') {
    return `${a.lotes_com_erro} lote(s) com falha · ${a.linhas_rejeitadas} linha(s) rejeitada(s)`;
  }
  return `${a.lotes_com_erro} lote(s) · ${a.linhas_rejeitadas} linha(s) rejeitada(s)`;
}

/**
 * Painel da aba "API do ERP" (modo consumidor REST — 100% agnóstico para qualquer ERP via API REST):
 * - Faixa discreta de proteção anti-duplicidade (`HTTP 409`) e fluxo guiado de virada (`hub_proprio → em_virada_validacao → consumidor_erp_rest`);
 * - Ficha em grade 12 colunas (URL base da API do ERP, Identificador da integração, Chave / Token mascarada, Webhook HMAC + rotação 24 h, Cadência delta, Último sincronismo/teste, Transporte HTTP, Aplicação dos dados e URL Webhook do FDV copiável);
 * - Lista compacta de registros afetados quando há linhas rejeitadas na aplicação;
 * - Diagnóstico explícito de `POST /v1/integracao/conexao-erp/testar`, com alerta claro para `403 ESCOPO_INSUFICIENTE`;
 * - Barra única de botões no rodapé do bloco: `Configurar conexão` / `Testar conexão`, `Editar`, `Rotacionar segredo` e `Desativar conexão` à direita.
 */
export function PainelConexaoErpFdv({
  modoInfo,
  conexao,
  webhookUrlCaminho,
  fuso,
  resultadoTeste,
  agindo,
  aoAbrirConfigurar,
  aoTestar,
  aoRotacionarWebhook,
  aoDesativar,
  aoAlterarModo,
}: {
  modoInfo: EmpresaModoResumo;
  conexao: ConexaoErpRestResumo | null;
  webhookUrlCaminho: string | null;
  fuso: string;
  resultadoTeste: ConexaoErpRestTesteResultado | null;
  agindo: boolean;
  aoAbrirConfigurar: () => void;
  aoTestar: () => Promise<void>;
  aoRotacionarWebhook: () => Promise<void>;
  aoDesativar: () => Promise<void>;
  aoAlterarModo: (entrada: EmpresaModoAlterarEntrada) => Promise<void>;
}) {
  const [statusCopiaWebhook, setStatusCopiaWebhook] = useState('');
  const chaveVirada = `${modoInfo.modo}|${modoInfo.virada_iniciada_em ?? ''}|${modoInfo.reconciliacao_ok ? '1' : '0'}`;
  const [checklistVirada, setChecklistVirada] = useState(() => ({
    chave: chaveVirada,
    reconciliacao: modoInfo.reconciliacao_ok,
    pedidoTeste: false,
  }));
  const reconciliacaoConfirmada =
    checklistVirada.chave === chaveVirada ? checklistVirada.reconciliacao : modoInfo.reconciliacao_ok;
  const pedidoTesteConfirmado =
    checklistVirada.chave === chaveVirada ? checklistVirada.pedidoTeste : false;

  const [confirmarDesativar, setConfirmarDesativar] = useState(false);
  const [confirmarRotacaoWebhook, setConfirmarRotacaoWebhook] = useState(false);
  const [confirmarReverterModo, setConfirmarReverterModo] = useState(false);

  const webhookUrlCompleta = montarUrlCompletaWebhookFdv(conexao?.webhook_url ?? webhookUrlCaminho);
  const diagnostico = resultadoTeste ? formatarResultadoTesteErp(resultadoTeste) : null;
  const emVirada = modoInfo.modo === 'em_virada_validacao';
  const consumidorAtivo = modoInfo.modo === 'consumidor_erp_rest';
  const hubProprioAtivo = modoInfo.modo === 'hub_proprio';

  const copiarWebhookUrl = async () => {
    if (!webhookUrlCompleta) return;
    const copiado = await copiarTextoParaAreaTransferencia(webhookUrlCompleta);
    setStatusCopiaWebhook(copiado ? 'URL copiada!' : 'Selecione e copie a URL acima.');
  };

  return (
    <section className="flex flex-col gap-4" aria-label="Conexão com API do ERP" data-testid="integracao.painel-modo-erp">
      {consumidorAtivo && (
        <div className="faixa-protecao-fdv" role="status" data-testid="integracao.faixa-trava-409">
          <span>
            Proteção ativa (HTTP 409): recebimento pela API do FDV bloqueado enquanto conectado à API do ERP — evita
            duplicidade de cadastros e pedidos.
          </span>
          <button
            type="button"
            className="link-atalho"
            disabled={agindo}
            data-testid="integracao.erp-reverter-hub"
            onClick={() => setConfirmarReverterModo(true)}
          >
            Reverter para API do FDV
          </button>
        </div>
      )}

      {emVirada && (
        <article className="cartao-integracao-rest" data-testid="integracao.bloco-virada">
          <div className="cartao-integracao-cabeca">
            <h2 className="cartao-integracao-titulo">Virada segura para API do ERP (em validação)</h2>
            <span className="selo-rest selo-aviso">Em virada</span>
          </div>

          <div className="faixa-protecao-fdv" role="status" data-testid="integracao.faixa-virada-409">
            <span>
              Trava anti-duplicidade ativa (HTTP 409 EM_VIRADA_VALIDACAO): envios de escrita pela API do FDV estão
              bloqueados até a conclusão ou cancelamento da virada.
            </span>
          </div>

          <div className="checklist-virada-fdv">
            <label className="checklist-virada-item">
              <input
                type="checkbox"
                className="mx-checkbox"
                data-testid="integracao.virada-check-reconciliacao"
                checked={reconciliacaoConfirmada}
                disabled={agindo}
                onChange={(ev) =>
                  setChecklistVirada({
                    chave: chaveVirada,
                    reconciliacao: ev.target.checked,
                    pedidoTeste: pedidoTesteConfirmado,
                  })
                }
              />
              <span>Reconciliação de paridade concluída sem divergências entre a API do ERP e o FDV (RN-INT-33).</span>
            </label>
            <label className="checklist-virada-item">
              <input
                type="checkbox"
                className="mx-checkbox"
                data-testid="integracao.virada-check-pedido-teste"
                checked={pedidoTesteConfirmado}
                disabled={agindo}
                onChange={(ev) =>
                  setChecklistVirada({
                    chave: chaveVirada,
                    reconciliacao: reconciliacaoConfirmada,
                    pedidoTeste: ev.target.checked,
                  })
                }
              />
              <span>Ciclo completo de pedido teste enviado à API do ERP e retorno validado (RN-INT-33).</span>
            </label>
          </div>

          <div className="barra-bloco-rest">
            <button
              type="button"
              className="mx-botao"
              data-testid="integracao.virada-concluir"
              disabled={agindo || !conexao || !reconciliacaoConfirmada || !pedidoTesteConfirmado}
              onClick={() =>
                void aoAlterarModo({
                  modo: 'consumidor_erp_rest',
                  reconciliacao_ok: reconciliacaoConfirmada,
                  pedido_teste_validado: pedidoTesteConfirmado,
                  motivo: 'Virada validada pelo administrador',
                })
              }
            >
              Concluir virada para API do ERP
            </button>
            <button
              type="button"
              className="mx-botao-destrutivo botao-direita"
              data-testid="integracao.virada-cancelar"
              disabled={agindo}
              onClick={() =>
                void aoAlterarModo({
                  modo: 'hub_proprio',
                  motivo: 'Virada cancelada pelo administrador',
                })
              }
            >
              Cancelar virada
            </button>
          </div>
        </article>
      )}

      {hubProprioAtivo && (
        <div className="faixa-protecao-fdv" role="status" data-testid="integracao.faixa-preparacao-virada">
          <span>
            Modo atual da empresa: API do FDV. Configure e teste a conexão com a API do ERP abaixo antes de iniciar a
            virada segura (que ativa a trava anti-duplicidade HTTP 409).
          </span>
        </div>
      )}

      <article className="cartao-integracao-rest" data-testid="integracao.cartao-conexao-erp">
        <div className="cartao-integracao-cabeca">
          <h2 className="cartao-integracao-titulo">Conexão com API do ERP</h2>
          {conexao?.pausado_em && <span className="selo-rest selo-aviso">Pausada</span>}
        </div>

        {!conexao ? (
          <>
            <p className="m-0 text-[13px] text-ink-2">
              Nenhuma conexão com API do ERP configurada ainda. Informe a URL base HTTPS, o identificador da integração
              e a Chave / Token de API gerados no seu ERP.
            </p>
            {webhookUrlCompleta && (
              <dl className="ficha-erp-fdv">
                <CampoUrlWebhookFdv
                  url={webhookUrlCompleta}
                  statusCopia={statusCopiaWebhook}
                  aoCopiar={() => void copiarWebhookUrl()}
                />
              </dl>
            )}
            <div className="barra-bloco-rest">
              <button
                type="button"
                className="mx-botao"
                data-testid="integracao.erp-configurar"
                disabled={agindo}
                onClick={aoAbrirConfigurar}
              >
                Configurar conexão
              </button>
            </div>
          </>
        ) : (
          <>
            <dl className="ficha-erp-fdv">
              <div className="erp-c4 campo-largo-mob">
                <dt>URL base da API do ERP</dt>
                <dd className="mono-rest" data-testid="integracao.erp-valor-url">
                  {conexao.url_base}
                </dd>
              </div>
              <div className="erp-c3 campo-largo-mob">
                <dt>Identificador da integração</dt>
                <dd className="mono-rest" data-testid="integracao.erp-valor-codigo">
                  {conexao.conector_id}
                </dd>
              </div>
              <div className="erp-c3">
                <dt>Chave / Token de API do ERP</dt>
                <dd className="mono-rest" data-testid="integracao.erp-valor-chave">
                  {conexao.chave_api_mascarada}
                </dd>
              </div>
              <div className="erp-c2">
                <dt>Webhook (HMAC)</dt>
                <dd className="mono-rest" data-testid="integracao.erp-valor-webhook-segredo">
                  {conexao.webhook_segredo_mascarado ?? (conexao.webhook_ativo ? 'Configurado' : 'Desligado')}
                </dd>
              </div>

              <div className="erp-c4 campo-largo-mob">
                <dt>Modo de sincronização</dt>
                <dd>
                  {conexao.webhook_ativo
                    ? `Webhook + Cursor delta a cada ${conexao.cadencia_delta_min} min`
                    : `Cursor delta a cada ${conexao.cadencia_delta_min} min`}
                </dd>
              </div>
              <div className="erp-c4 campo-largo-mob">
                <dt>Último sincronismo</dt>
                <dd className="num-rest">
                  {formatarInstanteFdv(conexao.ultimo_sincronismo_em, fuso)}
                  {formatarUltimoStatusSincronismo(conexao.ultimo_status)}
                </dd>
              </div>
              <div className="erp-c4 campo-largo-mob">
                <dt>Último teste</dt>
                <dd className="num-rest">
                  {conexao.ultimo_teste_em
                    ? `${formatarInstanteFdv(conexao.ultimo_teste_em, fuso)} · ${conexao.ultimo_teste_ok ? 'Validado' : 'Com falha'}`
                    : 'Nunca testada'}
                </dd>
              </div>

              <div className="erp-c6 campo-largo-mob">
                <dt>Transporte HTTP</dt>
                <dd className="num-rest" data-testid="integracao.erp-transporte-http">
                  {formatarTransporteHttpFdv(conexao)}
                </dd>
              </div>
              <div className="erp-c6 campo-largo-mob">
                <dt>Aplicação dos dados</dt>
                <dd className="num-rest" data-testid="integracao.erp-aplicacao-dados">
                  {formatarAplicacaoDadosFdv(conexao)}
                </dd>
              </div>

              {conexao.webhook_rotacao_ativa && conexao.webhook_rotacao_expira_em && (
                <div className="erp-c12 campo-largo-mob">
                  <dt>Rotação de segredo (janela dupla 24 h)</dt>
                  <dd className="num-rest">
                    Segredo anterior aceito até {formatarInstanteFdv(conexao.webhook_rotacao_expira_em, fuso)}.
                  </dd>
                </div>
              )}

              {webhookUrlCompleta && (
                <CampoUrlWebhookFdv
                  url={webhookUrlCompleta}
                  statusCopia={statusCopiaWebhook}
                  aoCopiar={() => void copiarWebhookUrl()}
                />
              )}
            </dl>

            {conexao.aplicacao_dados &&
              conexao.aplicacao_dados.linhas_rejeitadas > 0 &&
              conexao.aplicacao_dados.registros_afetados.length > 0 && (
                <div className="bloco-rejeicoes-erp-fdv" data-testid="integracao.erp-registros-afetados">
                  <h3 className="bloco-rejeicoes-erp-titulo">
                    Registros afetados na aplicação ({conexao.aplicacao_dados.registros_afetados.length})
                  </h3>
                  <div className="cartao-tabela-fdv">
                    <div className="tabela-rolavel-fdv">
                      <table className="tabela-integracoes-fdv tabela-rejeicoes-erp-fdv">
                        <thead>
                          <tr>
                            <th scope="col">Entidade</th>
                            <th scope="col">Identificador</th>
                            <th scope="col">Campo</th>
                            <th scope="col">Mensagem</th>
                          </tr>
                        </thead>
                        <tbody>
                          {conexao.aplicacao_dados.registros_afetados.map((item, idx) => (
                            <tr key={`${item.entidade}-${item.external_id ?? 'sem-id'}-${item.campo ?? 'geral'}-${idx}`}>
                              <td className="mono-rest sem-quebra">{item.entidade}</td>
                              <td className="mono-rest sem-quebra">{item.external_id ?? '—'}</td>
                              <td className="mono-rest sem-quebra">{item.campo ?? '—'}</td>
                              <td>{item.mensagem}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

            {diagnostico && (
              <div
                className={
                  diagnostico.tom === 'sucesso'
                    ? 'retorno-inline-rest'
                    : diagnostico.tom === 'escopo_insuficiente'
                      ? 'retorno-aviso-rest'
                      : 'retorno-erro-rest'
                }
                role={diagnostico.tom === 'sucesso' ? 'status' : 'alert'}
                data-testid={
                  diagnostico.tom === 'escopo_insuficiente'
                    ? 'integracao.erp-alerta-escopo-insuficiente'
                    : 'integracao.erp-resultado-teste'
                }
              >
                <strong>{diagnostico.titulo}</strong>
                <span>{diagnostico.detalhe}</span>
              </div>
            )}

            <div className="barra-bloco-rest">
              <button
                type="button"
                className="mx-botao"
                data-testid="integracao.erp-testar"
                disabled={agindo}
                onClick={() => void aoTestar()}
              >
                Testar conexão
              </button>
              <button
                type="button"
                className="mx-botao-secundario"
                data-testid="integracao.erp-editar"
                disabled={agindo}
                onClick={aoAbrirConfigurar}
              >
                Editar
              </button>
              <button
                type="button"
                className="mx-botao-secundario"
                data-testid="integracao.erp-rotacionar-segredo"
                disabled={agindo}
                onClick={() => setConfirmarRotacaoWebhook(true)}
              >
                Rotacionar segredo
              </button>
              {hubProprioAtivo && (
                <button
                  type="button"
                  className="mx-botao-secundario"
                  data-testid="integracao.erp-iniciar-virada"
                  disabled={agindo}
                  onClick={() =>
                    void aoAlterarModo({
                      modo: 'em_virada_validacao',
                      motivo: 'Início de virada controlada pelo administrador',
                    })
                  }
                >
                  Iniciar virada segura
                </button>
              )}
              <button
                type="button"
                className="mx-botao-destrutivo botao-direita"
                data-testid="integracao.erp-desativar"
                disabled={agindo}
                onClick={() => setConfirmarDesativar(true)}
              >
                Desativar conexão
              </button>
            </div>
          </>
        )}
      </article>

      <Dialog
        open={confirmarRotacaoWebhook}
        title="Rotacionar segredo de webhook (24 h)?"
        largura="padrao"
        onClose={() => setConfirmarRotacaoWebhook(false)}
        footer={
          <div className="mx-rest-rodape">
            <button
              type="button"
              className="mx-botao"
              data-testid="integracao.erp-confirmar-rotacionar"
              disabled={agindo}
              onClick={() => {
                setConfirmarRotacaoWebhook(false);
                void aoRotacionarWebhook();
              }}
            >
              Rotacionar segredo
            </button>
            <button type="button" className="mx-botao-secundario" onClick={() => setConfirmarRotacaoWebhook(false)}>
              Cancelar
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <p className="m-0 text-[13px] text-ink-2">
            Um novo segredo HMAC-SHA256 será gerado e exibido uma única vez. O segredo anterior continua aceito por 24
            horas para permitir a atualização na API do ERP sem queda.
          </p>
        </div>
      </Dialog>

      <Dialog
        open={confirmarDesativar}
        title="Desativar conexão com API do ERP?"
        largura="padrao"
        onClose={() => setConfirmarDesativar(false)}
        footer={
          <div className="mx-rest-rodape">
            <button type="button" className="mx-botao-secundario" onClick={() => setConfirmarDesativar(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="mx-botao-destrutivo botao-direita"
              data-testid="integracao.erp-confirmar-desativar"
              disabled={agindo}
              onClick={() => {
                setConfirmarDesativar(false);
                void aoDesativar();
              }}
            >
              Desativar conexão
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <Notice tone="warning">
            As credenciais cifradas desta conexão serão apagadas imediatamente do cofre do servidor e o sincronismo com
            a API do ERP será interrompido.
          </Notice>
        </div>
      </Dialog>

      <Dialog
        open={confirmarReverterModo}
        title="Reverter para API do FDV?"
        largura="padrao"
        onClose={() => setConfirmarReverterModo(false)}
        footer={
          <div className="mx-rest-rodape">
            <button type="button" className="mx-botao-secundario" onClick={() => setConfirmarReverterModo(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="mx-botao-destrutivo botao-direita"
              data-testid="integracao.erp-confirmar-reverter"
              disabled={agindo}
              onClick={() => {
                setConfirmarReverterModo(false);
                void aoAlterarModo({
                  modo: 'hub_proprio',
                  worker_erp_pausado: true,
                  motivo: 'Reversão controlada para API do FDV pelo administrador',
                });
              }}
            >
              Reverter modo
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <p className="m-0 text-[13px] text-ink-2">
            O consumidor da API do ERP será pausado na mesma transação antes de liberar novamente o recebimento pela API
            do FDV (RN-INT-33).
          </p>
        </div>
      </Dialog>
    </section>
  );
}
