'use client';

import { Fragment } from 'react';
import { montarEscopoRestFdv, type AcaoEscopoRestFdv, type EscopoApiRestFdv } from '@macuxi/platform-sdk';
import {
  RECURSOS_MATRIZ_CADASTROS_FDV,
  RECURSOS_MATRIZ_EXCLUSIVOS_FDV,
  RECURSOS_MATRIZ_OPERACIONAIS_FDV,
  ROTULO_ACAO_ESCOPO_FDV,
  TODOS_ESCOPOS_MATRIZ_FDV,
  alternarEscopoMatrizFdv,
  alternarLinhaMatrizFdv,
  alternarTodosEscoposMatrizFdv,
  escoposDoRecursoMatrizFdv,
  estadoSelecaoEscoposFdv,
  type ItemMatrizRecursoFdv,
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
  aoAlternarLinha,
}: {
  prefixo: string;
  secoes: readonly SecaoMatrizFdv[];
  selecionados: ReadonlySet<EscopoApiRestFdv>;
  desabilitado: boolean;
  aoAlternar: (recurso: ItemMatrizRecursoFdv['recurso'], acao: AcaoEscopoRestFdv, marcado: boolean) => void;
  aoAlternarLinha: (recurso: ItemMatrizRecursoFdv['recurso'], marcado: boolean) => void;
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
              {sec.itens.map((item) => {
                const estadoLinha = estadoSelecaoEscoposFdv(selecionados, escoposDoRecursoMatrizFdv(item.recurso));
                return (
                  <tr key={item.recurso} className="linha-recurso" data-recurso={item.recurso}>
                    <td>
                      <label className="recurso-linha-check">
                        <input
                          id={`${prefixo}-${item.recurso}-todos`}
                          type="checkbox"
                          className="mx-checkbox"
                          checked={estadoLinha.todos}
                          ref={(el) => {
                            if (el) el.indeterminate = estadoLinha.parcial;
                          }}
                          disabled={desabilitado}
                          aria-label={`Selecionar todos em ${item.rota}`}
                          data-testid={`integracao.matriz-linha-todos.${item.recurso}`}
                          onChange={(ev) => aoAlternarLinha(item.recurso, ev.target.checked)}
                        />
                        <span className="recurso-info">
                          <span className="recurso-rota">{item.rota}</span>
                          <span className="recurso-nome">{item.nome}</span>
                        </span>
                      </label>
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
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Matriz canônica dos 16 recursos REST do Macuxi FDV × 4 permissões (Ler, Escrever, Lote, Webhook).
 * Paridade 1:1 com a simulação `FDV-REST aprovado` e com `MatrizEscoposRest` do Macuxi ERP:
 * 9 Cadastros à esquerda + 7 recursos à direita (4 Operacionais + 3 Exclusivos FDV).
 */
export function MatrizEscoposFdv({
  titulo = 'Recursos e permissões (16 recursos)',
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
  const estadoTodos = estadoSelecaoEscoposFdv(selecionados, TODOS_ESCOPOS_MATRIZ_FDV);

  const secoesEsquerda: SecaoMatrizFdv[] = [
    { titulo: 'Cadastros (9 recursos)', itens: RECURSOS_MATRIZ_CADASTROS_FDV },
  ];

  const secoesDireita: SecaoMatrizFdv[] = [
    { titulo: 'Operacionais (4 recursos)', itens: RECURSOS_MATRIZ_OPERACIONAIS_FDV },
    { titulo: 'Exclusivos FDV (3 recursos)', itens: RECURSOS_MATRIZ_EXCLUSIVOS_FDV },
  ];

  const alternar = (recurso: ItemMatrizRecursoFdv['recurso'], acao: AcaoEscopoRestFdv, marcado: boolean) => {
    if (desabilitado) return;
    aoAlterar(alternarEscopoMatrizFdv(escopos, recurso, acao, marcado));
  };

  const alternarLinha = (recurso: ItemMatrizRecursoFdv['recurso'], marcado: boolean) => {
    if (desabilitado) return;
    aoAlterar(alternarLinhaMatrizFdv(escopos, recurso, marcado));
  };

  const alternarTodos = (marcado: boolean) => {
    if (desabilitado) return;
    aoAlterar(alternarTodosEscoposMatrizFdv(marcado));
  };

  return (
    <div data-testid="integracao.matriz-escopos">
      <div className="matriz-cab">
        <h3 className="matriz-titulo">{titulo}</h3>
        <label className="matriz-selecionar-todos">
          <input
            id={`${prefixo}-selecionar-todos`}
            type="checkbox"
            className="mx-checkbox"
            checked={estadoTodos.todos}
            ref={(el) => {
              if (el) el.indeterminate = estadoTodos.parcial;
            }}
            disabled={desabilitado}
            data-testid="integracao.matriz-selecionar-todos"
            onChange={(ev) => alternarTodos(ev.target.checked)}
          />
          <span>Selecionar todos os endpoints</span>
        </label>
      </div>

      <div className="grade-modal-horizontal">
        <div className="coluna-modal-rest">
          <TabelaMatrizColunaFdv
            prefixo={prefixo}
            secoes={secoesEsquerda}
            selecionados={selecionados}
            desabilitado={desabilitado}
            aoAlternar={alternar}
            aoAlternarLinha={alternarLinha}
          />
        </div>
        <div className="coluna-modal-rest">
          <TabelaMatrizColunaFdv
            prefixo={prefixo}
            secoes={secoesDireita}
            selecionados={selecionados}
            desabilitado={desabilitado}
            aoAlternar={alternar}
            aoAlternarLinha={alternarLinha}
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
