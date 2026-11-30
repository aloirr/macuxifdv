'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconChevronRight, IconX } from '@macuxi/ui/web';
import type { FotoDoItem } from '../../../contracts';
import { contadorDoAmpliar, legendaDaFoto, ligarTecladoDoAmpliar, setasDoAmpliar, TEXTOS_FOTOS } from '../../lib/fotos-cliente';
import { ImagemDoArquivo } from './imagem-arquivo';

/** Seta para a esquerda (o kit só tem a da direita; pendência para o designer-ux: `IconChevronLeft`). */
const IconSetaEsquerda = ({ size }: { size: number }) => (
  <span className="flex -scale-x-100">
    <IconChevronRight size={size} />
  </span>
);

const BOTAO_REDONDO = 'absolute top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/40 bg-white/10 text-white hover:bg-white/20';

/**
 * Ampliar foto (RN-CORE-81; simulação 02): tela cheia sobre fundo `ink` a 94%, foto inteira, "n de 3" e setas só com 2 ou mais,
 * ← → trocam, Esc fecha e o foco volta para onde abriu.
 */
export function AmpliarFoto({ tipo, cliente, fotos, inicial, fuso, aoFechar, gatilho }: { tipo: string; cliente: string; fotos: readonly FotoDoItem[]; inicial: number; fuso: string; aoFechar: () => void; gatilho: HTMLElement | null }) {
  const [indice, setIndice] = useState(Math.min(Math.max(inicial, 0), fotos.length - 1));
  const fecharRef = useRef<HTMLButtonElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const total = fotos.length;
  const foto = fotos[indice];
  const setas = setasDoAmpliar(indice, total);
  const contador = contadorDoAmpliar(indice, total);
  const estado = useRef({ indice, total, aoFechar });
  estado.current = { indice, total, aoFechar };

  useEffect(() => {
    fecharRef.current?.focus();
    return ligarTecladoDoAmpliar(window, { ler: () => ({ indice: estado.current.indice, total: estado.current.total }), aoFechar: () => estado.current.aoFechar(), aoIr: setIndice, gatilho });
  }, [gatilho]);

  if (!foto) return null;
  const seta = (dir: -1 | 1, ativa: boolean, rotulo: string, icone: ReactNode) =>
    ativa ? (
      <button type="button" aria-label={rotulo} title={rotulo} className={`${BOTAO_REDONDO} ${dir < 0 ? 'left-6' : 'right-6'}`} onClick={() => setIndice(indice + dir)} data-testid={dir < 0 ? 'fotos.anterior' : 'fotos.proxima'}>
        {icone}
      </button>
    ) : null;
  return (
    <div ref={caixa} role="dialog" aria-modal="true" aria-label={`${tipo} · ${cliente}`} className="fixed inset-0 z-50 flex flex-col bg-ink/[0.94]" data-testid="fotos.ampliar">
      <div className="flex items-start justify-between gap-4 p-5">
        <div className="flex min-w-0 flex-col">
          <span className="text-[17px] font-bold text-white">{tipo}</span>
          <span className="text-[14px] text-faixa-texto">{cliente}</span>
        </div>
        <div className="flex items-center gap-3">
          {contador && <span className="text-[16px] font-semibold text-faixa-texto" data-testid="fotos.contador">{contador}</span>}
          <button ref={fecharRef} type="button" aria-label={TEXTOS_FOTOS.fechar} title={TEXTOS_FOTOS.fechar} className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-white/50 text-white hover:bg-white/10" onClick={aoFechar}>
            <IconX size={22} />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-24">
        <ImagemDoArquivo key={foto.arquivo_id} arquivoId={foto.arquivo_id} lado="original" alt={`${tipo} · ${cliente}`} className="max-h-full max-w-full rounded-[10px] object-contain" escura />
        {seta(-1, setas.anterior, TEXTOS_FOTOS.anterior, <IconSetaEsquerda size={24} />)}
        {seta(1, setas.proxima, TEXTOS_FOTOS.proxima, <IconChevronRight size={24} />)}
      </div>
      <p className="m-0 p-5 text-center text-[16px] text-white" data-testid="fotos.legenda-ampliar">{legendaDaFoto(foto, fuso)}</p>
    </div>
  );
}
