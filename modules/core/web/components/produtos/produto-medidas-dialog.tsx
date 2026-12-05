'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, Dialog } from '@macuxi/ui/web';
import type { Medida, ProdutoPreco } from '../../../contracts';
import { corpoDasMedidasDoProduto, opcoesDeMedida } from '../../lib/medidas';
import { CLASSE_CAMPO_BKO } from '../../lib/classes';

const UNIDADES_CAIXA_MASTER_SUGERIDAS = ['CX', 'CAIXA', 'FD', 'FARDO', 'PCT', 'DP'] as const;

/**
 * Edição de Unidade base (UN, BALDE, L, KG, PCT + EAN) e Caixa Master (CAIXA, FARDO, CX, FD + Qtd. por Caixa Master + EAN opcional)
 * lado a lado no desktop (6 + 6 cols, MENOS É MAIS) e empilhadas no mobile (Frente B / 0127; RN-CORE-19).
 */
export function ProdutoMedidasDialog({ produto, medidas, onFechar, onSalvo }: { produto: ProdutoPreco; medidas: readonly Medida[]; onFechar: () => void; onSalvo: (texto: string) => void }) {
  const qc = useQueryClient();
  const [unidade, setUnidade] = useState(produto.unidade);
  const [eanBase, setEanBase] = useState(produto.ean ?? '');
  const [cmUnidade, setCmUnidade] = useState(produto.caixa_master_unidade ?? produto.embalagem_medida ?? '');
  const [cmQtd, setCmQtd] = useState(
    produto.caixa_master_quantidade != null
      ? String(produto.caixa_master_quantidade).replace('.', ',')
      : produto.embalagem_quantidade != null
        ? String(produto.embalagem_quantidade)
        : '',
  );
  const [cmEan, setCmEan] = useState(produto.caixa_master_ean ?? '');
  const [erroApi, setErroApi] = useState<string | null>(null);

  const opcoes = opcoesDeMedida(medidas, [produto.unidade, produto.embalagem_medida]);
  const cmUnidadeLimpa = cmUnidade.trim().toUpperCase();
  const cmQtdNumero = cmQtd.trim() === '' ? null : Number(cmQtd.trim().replace(',', '.'));
  const cmUnidadeMedidaConhecida = medidas.some((m) => m.sigla === cmUnidadeLimpa);
  const cmQtdInteiraValida = cmQtdNumero !== null && Number.isInteger(cmQtdNumero) && cmQtdNumero >= 2 && cmQtdNumero <= 9999;

  // Compatibilidade RN-CORE-19: valida unidade base + embalagem legada quando a Caixa Master é uma medida inteira do tenant
  const conferido = corpoDasMedidasDoProduto(
    {
      unidade,
      embalagem_medida: cmUnidadeLimpa && cmUnidadeMedidaConhecida && cmQtdInteiraValida ? cmUnidadeLimpa : '',
      embalagem_quantidade: cmUnidadeLimpa && cmUnidadeMedidaConhecida && cmQtdInteiraValida ? String(cmQtdNumero) : '',
    },
    medidas,
    { unidade: produto.unidade, embalagem_medida: produto.embalagem_medida },
  );

  const eanBaseLimpo = eanBase.trim().replace(/\D/g, '');
  const cmEanLimpo = cmEan.trim().replace(/\D/g, '');
  let erroCaixa: string | null = null;
  if (eanBaseLimpo !== '' && !/^[0-9]{8,14}$/.test(eanBaseLimpo)) {
    erroCaixa = 'O EAN da unidade base deve ter entre 8 e 14 dígitos.';
  } else if ((cmUnidadeLimpa !== '') !== (cmQtd.trim() !== '')) {
    erroCaixa = 'Informe a unidade e a quantidade da Caixa Master juntas.';
  } else if (cmUnidadeLimpa !== '') {
    if (!/^[A-Z0-9]{1,10}$/.test(cmUnidadeLimpa)) {
      erroCaixa = 'A unidade da Caixa Master deve ter de 1 a 10 letras ou números (ex.: CX, CAIXA, FD, FARDO).';
    } else if (cmUnidadeLimpa === unidade) {
      erroCaixa = 'A unidade da Caixa Master deve ser diferente da unidade base.';
    } else if (cmQtdNumero === null || !Number.isFinite(cmQtdNumero) || cmQtdNumero <= 0) {
      erroCaixa = 'Informe uma quantidade por Caixa Master maior que zero.';
    } else if (cmEanLimpo !== '' && !/^[0-9]{8,14}$/.test(cmEanLimpo)) {
      erroCaixa = 'O EAN da Caixa Master deve ter entre 8 e 14 dígitos.';
    }
  }

  const salvar = useMutation({
    mutationFn: (corpo: {
      unidade: string;
      ean: string | null;
      embalagem_medida: string | null;
      embalagem_quantidade: number | null;
      caixa_master_unidade: string | null;
      caixa_master_quantidade: number | null;
      caixa_master_ean: string | null;
    }) => api(`/core/produtos/${produto.id}/medidas`, { method: 'PUT', body: corpo }),
    onSuccess: async () => {
      onSalvo(`Unidade base e Caixa Master de ${produto.nome} salvas.`);
      await qc.invalidateQueries({ queryKey: ['core'] });
    },
    onError: (e) => setErroApi(errorMessage(e)),
  });

  const podeSalvar = conferido.ok && erroCaixa === null && !salvar.isPending;

  return (
    <Dialog
      open
      title={`Unidade base e Caixa Master · ${produto.nome}`}
      onClose={onFechar}
      footer={
        <>
          <Button
            variant="primary"
            disabled={!podeSalvar}
            onClick={() => {
              if (!conferido.ok || erroCaixa !== null) return;
              salvar.mutate({
                ...conferido.corpo,
                ean: eanBaseLimpo || null,
                caixa_master_unidade: cmUnidadeLimpa || null,
                caixa_master_quantidade: cmUnidadeLimpa && cmQtdNumero !== null ? cmQtdNumero : null,
                caixa_master_ean: cmUnidadeLimpa && cmEanLimpo ? cmEanLimpo : null,
              });
            }}
            data-testid="produtos.medidas-salvar"
          >
            Salvar
          </Button>
          <Button onClick={onFechar}>Cancelar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13px] font-semibold text-ink">
        <div className="grid grid-cols-12 gap-4 max-sm:grid-cols-1" data-testid="produtos.grade-unidades">
          {/* Coluna esquerda (6 cols desktop): Unidade base */}
          <fieldset className="col-span-6 flex flex-col gap-3 rounded-xl border border-field p-3.5 max-sm:col-span-1" data-testid="produtos.bloco-unidade-base">
            <legend className="px-1 text-[13px] font-semibold text-ink">Unidade base</legend>
            <label className="flex flex-col gap-1">
              Unidade (UN, BALDE, L, KG, PCT…)
              <select value={unidade} onChange={(e) => setUnidade(e.target.value)} data-testid="produtos.medida-unidade" className={CLASSE_CAMPO_BKO}>
                {opcoes.map((m) => (
                  <option key={m.sigla} value={m.sigla}>
                    {m.sigla} · {m.descricao}
                    {m.ativo ? '' : ' (inativa)'}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              EAN da unidade base (opcional)
              <input
                inputMode="numeric"
                maxLength={14}
                placeholder="789..."
                value={eanBase}
                onChange={(e) => setEanBase(e.target.value.replace(/\D/g, ''))}
                data-testid="produtos.medida-ean"
                className={`${CLASSE_CAMPO_BKO} font-mono`}
              />
            </label>
          </fieldset>

          {/* Coluna direita (6 cols desktop): Caixa Master */}
          <fieldset className="col-span-6 flex flex-col gap-3 rounded-xl border border-field p-3.5 max-sm:col-span-1" data-testid="produtos.bloco-caixa-master">
            <legend className="px-1 text-[13px] font-semibold text-ink">Caixa Master (opcional)</legend>
            <label className="flex flex-col gap-1">
              Unidade da Caixa Master (CAIXA, FARDO, CX, FD…)
              <input
                list="lista-unidades-caixa-master"
                maxLength={10}
                placeholder="Ex.: CX, CAIXA, FD, FARDO"
                value={cmUnidade}
                onChange={(e) => setCmUnidade(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                data-testid="produtos.caixa-master-unidade"
                className={CLASSE_CAMPO_BKO}
              />
              <datalist id="lista-unidades-caixa-master">
                {UNIDADES_CAIXA_MASTER_SUGERIDAS.filter((s) => s !== unidade).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <label className="flex flex-col gap-1">
              Qtd. por Caixa Master
              <input
                inputMode="decimal"
                placeholder="Ex.: 12"
                disabled={cmUnidadeLimpa === ''}
                value={cmQtd}
                onChange={(e) => setCmQtd(e.target.value.replace(/[^0-9.,]/g, ''))}
                data-testid="produtos.caixa-master-quantidade"
                className={CLASSE_CAMPO_BKO}
              />
            </label>
            <label className="flex flex-col gap-1">
              EAN da Caixa Master (opcional)
              <input
                inputMode="numeric"
                maxLength={14}
                placeholder="1789..."
                disabled={cmUnidadeLimpa === ''}
                value={cmEan}
                onChange={(e) => setCmEan(e.target.value.replace(/\D/g, ''))}
                data-testid="produtos.caixa-master-ean"
                className={`${CLASSE_CAMPO_BKO} font-mono`}
              />
            </label>
          </fieldset>
        </div>

        {!conferido.ok && <p className="font-normal text-danger">{conferido.mensagem}</p>}
        {erroCaixa && <p className="font-normal text-danger">{erroCaixa}</p>}
        {erroApi && <p className="font-normal text-danger">{erroApi}</p>}
      </div>
    </Dialog>
  );
}
