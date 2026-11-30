'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconChevronLeft, IconChevronRight, IconX } from '@macuxi/ui/web';
import type { FotoDoItem } from '../../../contracts';
import { contadorDoAmpliar, legendaDaFoto, ligarTecladoDoAmpliar, prenderTabNoAmpliar, setasDoAmpliar, TEXTOS_FOTOS } from '../../lib/fotos-cliente';
import { ImagemDoArquivo } from './imagem-arquivo';

const BOTAO_REDONDO = 'absolute top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-faixa-texto bg-white/[0.14] text-white hover:bg-white/20';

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

  // Diálogo modal: o Tab não sai do ampliar (Fechar e as setas visíveis).
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const lista = Array.from(caixa.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
      prenderTabNoAmpliar(e, lista, document.activeElement);
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, []);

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
          {contador && <span className="text-[15px] font-semibold text-faixa-texto" data-testid="fotos.contador">{contador}</span>}
          <button ref={fecharRef} type="button" aria-label={TEXTOS_FOTOS.fechar} title={TEXTOS_FOTOS.fechar} className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-faixa-texto text-white hover:bg-white/10" onClick={aoFechar}>
            <IconX size={22} />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-24">
        <ImagemDoArquivo key={foto.arquivo_id} arquivoId={foto.arquivo_id} lado="original" alt={`${tipo} · ${cliente}`} className="max-h-full max-w-full rounded-[10px] object-contain" escura />
        {seta(-1, setas.anterior, TEXTOS_FOTOS.anterior, <IconChevronLeft size={24} />)}
        {seta(1, setas.proxima, TEXTOS_FOTOS.proxima, <IconChevronRight size={24} />)}
      </div>
      <p className="m-0 p-5 text-center text-[15px] text-white" data-testid="fotos.legenda-ampliar">{legendaDaFoto(foto, fuso)}</p>
    </div>
  );
}
