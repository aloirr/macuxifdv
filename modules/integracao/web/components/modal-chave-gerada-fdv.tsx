'use client';

import { useEffect, useRef, useState } from 'react';
import { Dialog, Notice } from '@macuxi/ui/web';
import {
  copiarTextoParaAreaTransferencia,
  exemploCabecalhosFdv,
  formatarInstanteFdv,
  resumirEscoposFdv,
} from '../lib/api-rest-fdv';

export interface DadosChaveUnicaFdv {
  readonly tipo: 'chave_criada' | 'chave_rotacionada' | 'webhook_segredo';
  readonly software: string;
  readonly codigo: string;
  readonly chave: string;
  readonly escopos?: readonly string[];
  readonly urlWebhook?: string | null;
  readonly rotacaoExpiraEm?: string | null;
}

/**
 * Modal pós-criação / rotação / geração de segredo de webhook (paridade 1:1 com `ModalChaveGerada` do ERP):
 * - Exibe a chave ou segredo uma única vez (640 px, `largura="janela-media"`);
 * - Botão "Copiar chave" / "Copiar segredo" com feedback imediato ("Copiada!");
 * - Confirmação explícita caso o usuário tente fechar sem copiar.
 */
export function ModalChaveGeradaFdv({
  dados,
  fuso = 'America/Manaus',
  aoFechar,
}: {
  dados: DadosChaveUnicaFdv;
  fuso?: string;
  aoFechar: () => void;
}) {
  const [copiada, setCopiada] = useState<'sim' | 'falhou' | null>(null);
  const [confirmandoFechar, setConfirmandoFechar] = useState(false);
  const btnCopiar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!confirmandoFechar) btnCopiar.current?.focus();
  }, [confirmandoFechar]);

  const ehWebhook = dados.tipo === 'webhook_segredo';
  const titulo = ehWebhook
    ? 'Segredo do webhook gerado — exibido uma única vez'
    : dados.tipo === 'chave_rotacionada'
      ? 'Nova chave gerada — exibida uma única vez'
      : 'Chave gerada — exibida uma única vez';

  const rotacaoFormatada = dados.rotacaoExpiraEm ? formatarInstanteFdv(dados.rotacaoExpiraEm, fuso) : null;
  const aviso = ehWebhook
    ? dados.rotacaoExpiraEm
      ? rotacaoFormatada && rotacaoFormatada !== '—'
        ? `Copie este segredo agora e cadastre-o no webhook do Macuxi ERP. Ele não será exibido novamente; o segredo anterior segue válido por 24 h (janela dupla até ${rotacaoFormatada}).`
        : 'Copie este segredo agora e cadastre-o no webhook do Macuxi ERP. Ele não será exibido novamente; o segredo anterior segue válido por 24 h (janela dupla).'
      : 'Copie este segredo agora e cadastre-o no webhook do Macuxi ERP. Ele não será exibido novamente.'
    : 'Copie esta chave agora. Ela só é exibida uma única vez; cópias posteriores (RN-INT-23) exigem confirmação da sua senha e ficam em auditoria.';

  const copiar = async () => {
    const ok = await copiarTextoParaAreaTransferencia(dados.chave);
    setCopiada(ok ? 'sim' : 'falhou');
  };

  const tentarFechar = () => {
    if (copiada === 'sim') return aoFechar();
    setConfirmandoFechar(true);
  };

  return (
    <>
      <Dialog
        open
        title={titulo}
        largura="janela-media"
        onClose={tentarFechar}
        footer={
          <div className="mx-rest-rodape">
            <button
              ref={btnCopiar}
              type="button"
              className="mx-botao"
              data-testid="integracao.chave-gerada-copiar"
              onClick={() => void copiar()}
            >
              {ehWebhook ? 'Copiar segredo' : 'Copiar chave'}
            </button>
            <button
              type="button"
              className="mx-botao-secundario"
              data-testid="integracao.chave-gerada-fechar"
              onClick={tentarFechar}
            >
              Fechar
            </button>
            <span className="status-rodape-rest" role="status" aria-live="polite" data-testid="integracao.chave-gerada-status">
              {copiada === 'sim'
                ? 'Copiada!'
                : copiada === 'falhou'
                  ? 'Não foi possível copiar automaticamente. Selecione e copie o código acima.'
                  : ''}
            </span>
          </div>
        }
      >
        <div className="mx-rest-modal" data-testid="integracao.modal-chave-gerada">
          <Notice tone="warning">{aviso}</Notice>

          <dl className="faixa-resumo-modal-rest">
            <div>
              <dt>Software</dt>
              <dd>
                <strong>{dados.software}</strong>
              </dd>
            </div>
            <div>
              <dt>Código</dt>
              <dd className="mono-rest">{dados.codigo}</dd>
            </div>
            <div>
              <dt>{ehWebhook ? 'URL do webhook' : 'Escopos'}</dt>
              <dd className={ehWebhook ? 'mono-rest' : undefined}>
                {ehWebhook ? (dados.urlWebhook ?? '—') : resumirEscoposFdv(dados.escopos ?? [])}
              </dd>
            </div>
          </dl>

          <div className="campo-rest">
            <span className="rotulo-rest">
              {ehWebhook ? 'Segredo de assinatura (HMAC-SHA256)' : 'Chave de API'}
            </span>
            <code className="segredo-rest" data-testid="integracao.chave-gerada-valor">
              {dados.chave}
            </code>
          </div>

          {!ehWebhook && (
            <div className="campo-rest">
              <span className="rotulo-rest">Cabeçalhos nas chamadas REST</span>
              <pre className="exemplo-header-rest">{exemploCabecalhosFdv(dados.codigo)}</pre>
            </div>
          )}
        </div>
      </Dialog>

      <Dialog
        open={confirmandoFechar}
        title={ehWebhook ? 'Fechar sem copiar o segredo?' : 'Fechar sem copiar a chave?'}
        largura="padrao"
        onClose={() => setConfirmandoFechar(false)}
        footer={
          <div className="mx-rest-rodape">
            <button type="button" className="mx-botao-secundario" onClick={() => setConfirmandoFechar(false)}>
              Voltar
            </button>
            <button
              type="button"
              className="mx-botao-destrutivo botao-direita"
              data-testid="integracao.chave-gerada-confirmar-fechar"
              onClick={aoFechar}
            >
              Fechar sem copiar
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <p className="m-0 text-[13px] text-ink-2">
            {ehWebhook
              ? 'O segredo não será exibido novamente. Se precisar depois, será necessário rotacioná-lo.'
              : 'Sem copiar agora, você precisará confirmar sua senha (RN-INT-23) ou trocar a chave.'}
          </p>
        </div>
      </Dialog>
    </>
  );
}
