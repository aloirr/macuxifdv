'use client';

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { ErrorBlock, Panel, cx } from '@macuxi/ui/web';
import type { FotoDoItem } from '../../../contracts';
import { buscarFotosDoCliente, cartoesVisiveis, chaveFotosDoCliente, legendaDaFoto, TEXTOS_FOTOS, type CartaoDeFotos } from '../../lib/fotos-cliente';
import { AmpliarFoto } from './ampliar-foto';
import { ImagemDoArquivo } from './imagem-arquivo';

/** Ícone de ampliar (o kit ainda não tem; pendência para o designer-ux). */
function IconAmpliar({ size = 22 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
    </svg>
  );
}

function IconFoto() {
  return (
    <svg aria-hidden="true" width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m4 18 5-5 4 4 3-3 4 4" />
    </svg>
  );
}

function CartaoDoTipo({ cartao, cliente, fuso, aoAmpliar }: { cartao: CartaoDeFotos; cliente: string; fuso: string; aoAmpliar: (indice: number, gatilho: HTMLElement) => void }) {
  const [destaque, ...anteriores] = cartao.fotos;
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-line p-3.5" aria-label={cartao.nome} data-testid={`fotos.cartao.${cartao.tipo_id}`}>
      <h3 className="m-0 text-[16px] font-semibold">{cartao.nome}</h3>
      {!destaque ? (
        <div className="flex h-[120px] flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-line bg-ground text-ink-2" data-testid="fotos.sem-foto">
          <IconFoto />
          <span className="text-[15px] font-semibold">{TEXTOS_FOTOS.semFoto}</span>
        </div>
      ) : (
        <>
          <div className="relative aspect-video overflow-hidden rounded-[10px]">
            <ImagemDoArquivo arquivoId={destaque.arquivo_id} lado="original" alt={`${cartao.nome} · ${cliente}`} className="h-full w-full object-cover" />
            <button type="button" aria-label={`${TEXTOS_FOTOS.ampliar} ${cartao.nome}`} className="absolute inset-0 cursor-zoom-in bg-transparent" onClick={(e) => aoAmpliar(0, e.currentTarget)} data-testid="fotos.destaque" />
            <button type="button" aria-label={TEXTOS_FOTOS.ampliar} title={TEXTOS_FOTOS.ampliar} className="absolute top-2 right-2 flex h-10 w-10 items-center justify-center rounded-[10px] border border-line bg-surface text-ink hover:bg-neutral-soft" onClick={(e) => aoAmpliar(0, e.currentTarget)} data-testid="fotos.ampliar-botao">
              <IconAmpliar />
            </button>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-2 text-[15px]" data-testid="fotos.legenda">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[13px] font-semibold text-accent-ink">{TEXTOS_FOTOS.maisRecente}</span>
            <span>{legendaDaFoto(destaque, fuso)}</span>
          </p>
          {anteriores.length > 0 && (
            <ul className="m-0 flex list-none flex-col p-0">
              {anteriores.map((f: FotoDoItem, i) => (
                <li key={f.id} className="border-t border-line-2">
                  <button type="button" className="flex h-[60px] w-full items-center gap-3 bg-transparent text-left text-[15px] text-ink" aria-label={`${TEXTOS_FOTOS.ampliar}: ${legendaDaFoto(f, fuso)}`} onClick={(e) => aoAmpliar(i + 1, e.currentTarget)} data-testid="fotos.anterior-linha">
                    <ImagemDoArquivo arquivoId={f.arquivo_id} lado="miniatura" alt="" className="h-12 w-16 shrink-0 rounded-md object-cover" />
                    <span>{legendaDaFoto(f, fuso)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </article>
  );
}

/** Cartões por tipo (sem dados de rede): a seção toda é montada aqui para o teste de tela. */
export function GradeDeFotos({ cartoes, cliente, fuso, colunas = 2 }: { cartoes: readonly CartaoDeFotos[]; cliente: string; fuso: string; colunas?: 1 | 2 }) {
  const [aberto, setAberto] = useState<{ tipoId: string; indice: number } | null>(null);
  const gatilho = useRef<HTMLElement | null>(null);
  const aberta = aberto ? cartoes.find((c) => c.tipo_id === aberto.tipoId) : undefined;
  return (
    <>
      <div className={cx('grid items-start gap-4', colunas === 2 ? 'grid-cols-2' : 'grid-cols-1')} data-testid="fotos.grade">
        {cartoes.map((c) => (
          <CartaoDoTipo
            key={c.tipo_id}
            cartao={c}
            cliente={cliente}
            fuso={fuso}
            aoAmpliar={(indice, el) => {
              gatilho.current = el;
              setAberto({ tipoId: c.tipo_id, indice });
            }}
          />
        ))}
      </div>
      {aberta && aberto && <AmpliarFoto tipo={aberta.nome} cliente={cliente} fotos={aberta.fotos} inicial={aberto.indice} fuso={fuso} gatilho={gatilho.current} aoFechar={() => setAberto(null)} />}
    </>
  );
}

/** Carregando: retângulos `neutral-soft` no lugar dos cartões. */
export function FotosCarregando({ colunas = 2 }: { colunas?: 1 | 2 }) {
  return (
    <div className={cx('grid gap-4', colunas === 2 ? 'grid-cols-2' : 'grid-cols-1')} data-testid="fotos.carregando-secao" aria-busy="true">
      {[0, 1].map((i) => (
        <div key={i} className="h-[300px] animate-pulse rounded-xl bg-neutral-soft" />
      ))}
    </div>
  );
}

/**
 * Seção "Fotos" do cliente no BKO (RN-CORE-81, T-0200): um cartão por tipo, a mais recente em destaque e até 2 anteriores. Usada na
 * ficha do cliente (2 colunas) e na gaveta do pré-cadastro (1 coluna). O tipo que o perfil não abre não aparece.
 */
export function FotosCliente({ clienteId, nomeCliente, fuso, colunas = 2 }: { clienteId: string; nomeCliente: string; fuso: string; colunas?: 1 | 2 }) {
  const q = useQuery({ queryKey: chaveFotosDoCliente(clienteId), queryFn: () => buscarFotosDoCliente(clienteId) });
  const cartoes = q.data ? cartoesVisiveis(q.data) : [];
  if (q.isSuccess && cartoes.length === 0) return null;
  return (
    <Panel title={TEXTOS_FOTOS.titulo} label={TEXTOS_FOTOS.titulo}>
      {q.isPending && <FotosCarregando colunas={colunas} />}
      {q.isError && <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />}
      {q.isSuccess && <GradeDeFotos cartoes={cartoes} cliente={nomeCliente} fuso={fuso} colunas={colunas} />}
    </Panel>
  );
}
