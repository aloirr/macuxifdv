'use client';

import { Fragment } from 'react';
import { montarEscopoRestFdv, type AcaoEscopoRestFdv, type EscopoApiRestFdv } from '@macuxi/platform-sdk';
import {
  OPCOES_PRESET_MATRIZ_FDV,
  RECURSOS_MATRIZ_CADASTROS_FDV,
  RECURSOS_MATRIZ_EXCLUSIVOS_FDV,
  RECURSOS_MATRIZ_OPERACIONAIS_FDV,
  ROTULO_ACAO_ESCOPO_FDV,
  alternarEscopoMatrizFdv,
  aplicarPresetEscoposFdv,
  type ItemMatrizRecursoFdv,
  type PresetMatrizFdvId,
} from '../lib/api-rest-fdv';

interface SecaoMatrizFdv {
  readonly titulo: string;
  readonly itens: readonly ItemMatrizRecursoFdv[];
}

const COLUNAS_ACAO_FDV: readonly {
  key: AcaoEscopoRestFdv;
  campoPermitido: keyof Pick<ItemMatrizRecursoFdv, 'podeLer' | 'podeEscrever' | 'podeLote' | 'podeWebhook'>;
}[] = [
  { key: 'ler', campoPermitido: 'podeLer' },
  { key: 'escrever', campoPermitido: 'podeEscrever' },
  { key: 'lote', campoPermitido: 'podeLote' },
  { key: 'webhook', campoPermitido: 'podeWebhook' },
];

function TabelaMatrizColunaFdv({
  prefixo,
  secoes,
  selecionados,
  desabilitado,
  aoAlternar,
}: {
  prefixo: string;
  secoes: readonly SecaoMatrizFdv[];
  selecionados: ReadonlySet<EscopoApiRestFdv>;
  desabilitado: boolean;
  aoAlternar: (recurso: ItemMatrizRecursoFdv['recurso'], acao: AcaoEscopoRestFdv, marcado: boolean) => void;
}) {
  return (
    <div className="tabela-permissoes-wrap">
      <table className="tabela-permissoes">
        <thead>
          <tr>
            <th>Recurso</th>
            <th>Ler</th>
            <th>Escrever</th>
            <th>Lote</th>
            <th>Webhook</th>
          </tr>
        </thead>
        <tbody>
          {secoes.map((sec) => (
            <Fragment key={sec.titulo}>
              <tr className="linha-grupo">
                <td colSpan={5}>{sec.titulo}</td>
              </tr>
              {sec.itens.map((item) => (
                <tr key={item.recurso} className="linha-recurso" data-recurso={item.recurso}>
                  <td>
                    <div className="recurso-info">
                      <span className="recurso-rota">{item.rota}</span>
                      <span className="recurso-nome">{item.nome}</span>
                    </div>
                  </td>
                  {COLUNAS_ACAO_FDV.map((col) => {
                    const rotulo = ROTULO_ACAO_ESCOPO_FDV[col.key];
                    const permitido = item[col.campoPermitido];
                    if (!permitido) {
                      return (
                        <td key={col.key} className="col-check" title="Operação não aplicável a este recurso">
                          <span className="check-label-mobile">{rotulo}</span>
                          <span className="nao-aplicavel" aria-label={`${rotulo} não aplicável`}>
                            —
                          </span>
                        </td>
                      );
                    }
                    const escopo = montarEscopoRestFdv(item.recurso, col.key);
                    const marcado = escopo !== null && selecionados.has(escopo);
                    const idInput = `${prefixo}-${item.recurso}-${col.key}`;
                    return (
                      <td key={col.key} className="col-check">
                        <span className="check-label-mobile">{rotulo}</span>
                        <input
                          id={idInput}
                          type="checkbox"
                          className="mx-checkbox"
                          checked={marcado}
                          disabled={desabilitado}
                          aria-label={`${rotulo} em ${item.rota}`}
                          onChange={(ev) => aoAlternar(item.recurso, col.key, ev.target.checked)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Matriz canônica dos 17 recursos REST do Macuxi FDV × 4 permissões (Ler, Escrever, Lote, Webhook).
 * Paridade 1:1 com a simulação `FDV-REST aprovado` e com `MatrizEscoposRest` do Macuxi ERP:
 * 9 Cadastros à esquerda + 8 recursos à direita (Cadastros 10 + 4 Operacionais + 3 Exclusivos FDV).
 */
export function MatrizEscoposFdv({
  titulo = 'Recursos e permissões (17 recursos)',
  prefixo,
  escopos,
  aoAlterar,
  desabilitado = false,
  erro,
}: {
  titulo?: string;
  prefixo: string;
  escopos: readonly EscopoApiRestFdv[];
  aoAlterar: (novos: EscopoApiRestFdv[]) => void;
  desabilitado?: boolean;
  erro?: string;
}) {
  const selecionados = new Set<EscopoApiRestFdv>(escopos);

  const secoesEsquerda: SecaoMatrizFdv[] = [
    { titulo: 'Cadastros (1 a 9)', itens: RECURSOS_MATRIZ_CADASTROS_FDV.slice(0, 9) },
  ];

  const secoesDireita: SecaoMatrizFdv[] = [
    { titulo: 'Cadastros (10)', itens: RECURSOS_MATRIZ_CADASTROS_FDV.slice(9, 10) },
    { titulo: 'Operacionais (4 recursos)', itens: RECURSOS_MATRIZ_OPERACIONAIS_FDV },
    { titulo: 'Exclusivos FDV (3 recursos)', itens: RECURSOS_MATRIZ_EXCLUSIVOS_FDV },
  ];

  const aplicar = (preset: PresetMatrizFdvId) => {
    if (desabilitado) return;
    aoAlterar(aplicarPresetEscoposFdv(preset));
  };

  const alternar = (recurso: ItemMatrizRecursoFdv['recurso'], acao: AcaoEscopoRestFdv, marcado: boolean) => {
    if (desabilitado) return;
    aoAlterar(alternarEscopoMatrizFdv(escopos, recurso, acao, marcado));
  };

  return (
    <div data-testid="integracao.matriz-escopos">
      <div className="matriz-cab">
        <h3 className="matriz-titulo">{titulo}</h3>
        {!desabilitado && (
          <div className="atalhos-selecao">
            {OPCOES_PRESET_MATRIZ_FDV.map((op) => (
              <button
                key={op.id}
                type="button"
                className="link-atalho"
                data-testid={`integracao.preset-${op.id}`}
                onClick={() => aplicar(op.id)}
              >
                {op.rotulo}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grade-modal-horizontal">
        <div className="coluna-modal-rest">
          <TabelaMatrizColunaFdv
            prefixo={prefixo}
            secoes={secoesEsquerda}
            selecionados={selecionados}
            desabilitado={desabilitado}
            aoAlternar={alternar}
          />
        </div>
        <div className="coluna-modal-rest">
          <TabelaMatrizColunaFdv
            prefixo={prefixo}
            secoes={secoesDireita}
            selecionados={selecionados}
            desabilitado={desabilitado}
            aoAlternar={alternar}
          />
        </div>
      </div>

      {erro && (
        <p className="erro-campo-rest" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
