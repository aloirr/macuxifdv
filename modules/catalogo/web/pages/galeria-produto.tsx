/**
 * Seção "Fotos" da janela "Editar produto" (RN-CAT-23, RF-CAT-07, T-0205; simulação `docs/design/galeria-produto-v1045.md`).
 * Grade de 3 colunas, selo "Principal" na 1ª, "+ Adicionar" (várias de uma vez), clicar amplia, ordem por arrastar e Alt+setas.
 * Tudo fica na tela e só grava no Salvar da janela (`enviar`); o Cancelar desfaz. Sem `produto.enriquecer`: só vê e amplia.
 * O envio dos bytes usa o upload de arquivo da plataforma (`PUT /v1/arquivos/:id`, JPEG até `BYTES_MAX_ENVIO_FOTO_PRODUTO`).
 */
import { api, ApiRequestError, apiFetch, baseDaChamada, buildUrl, errorMessage, getToken, renovarAcesso } from '@macuxi/platform-sdk/web';
import { Button, IconChevronLeft, IconChevronRight, IconPlus, IconTrash, IconX, Notice } from '@macuxi/ui/web';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ERROS_GALERIA, ListaFotosProduto, type FotoProdutoBko } from '../../contracts';
import {
  acaoTecladoFoto,
  anuncioDaFoto,
  conferirEscolha,
  controlesDoAmpliar,
  enviarFotoNova,
  galeriaAlterada,
  indiceAposRemover,
  indiceNoAmpliar,
  moverFoto,
  planoDeFotos,
  removerFoto,
  ROTULO_FOTOS,
  rotuloDaFoto,
  semV1,
  textoNDeN,
  tornarPrincipal,
  TIPO_ENVIO_FOTO,
  type FotoDaTela,
} from '../lib/galeria';

const BASE = '/catalogo';

export interface SecaoDeFotos {
  validar: () => boolean;
  enviar: () => Promise<boolean>;
}

/** Bytes da foto na API (`PUT /v1/arquivos/:id`), com o token da sessão; renova o acesso uma vez se vier 401. */
async function enviarBytes(arquivoId: string, arquivo: File): Promise<void> {
  const url = buildUrl(`/arquivos/${arquivoId}`, undefined, baseDaChamada('PUT'));
  const mandar = (token: string | null) => fetch(url, { method: 'PUT', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': TIPO_ENVIO_FOTO }, body: arquivo, cache: 'no-store' });
  let res = await mandar(getToken());
  if (res.status === 401) {
    const novo = await renovarAcesso();
    if (novo) res = await mandar(novo);
  }
  if (!res.ok) throw new Error(res.status === 413 ? 'Foto acima de 2 MB' : `Não foi possível enviar a foto (${res.status}).`);
}

/** Imagem da foto guardada: a API pede o token, então vem como blob (`<img>` não manda cabeçalho). O blob é revogado ao trocar a foto ou desmontar. */
function useImagemDoServidor(url: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (url === null) {
      setSrc(null);
      return;
    }
    let vivo = true;
    let blob: string | null = null;
    void apiFetch(semV1(url))
      .then((r) => r.blob())
      .then((b) => {
        if (!vivo) return;
        blob = URL.createObjectURL(b);
        setSrc(blob);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
      setSrc(null);
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [url]);
  return src ?? undefined;
}

interface Item extends FotoDaTela {
  /** Miniatura (guardada) ou foto inteira (guardada), para a grade e para o ampliar. */
  miniatura: string | null;
  inteira: string | null;
  /** Foto nova: o arquivo e o id do arquivo na plataforma. */
  arquivo?: File;
  arquivoId?: string;
  previa?: string;
}

function Imagem({ item, grande, className }: { item: Item; grande: boolean; className: string }) {
  const doServidor = useImagemDoServidor(item.novo ? null : grande ? item.inteira : item.miniatura);
  const src = item.novo ? item.previa : doServidor;
  if (!src) return <div className={`${className} bg-neutral-soft`} aria-hidden="true" />;
  return <img src={src} alt="" draggable={false} className={`${className} object-contain`} />;
}

export function SecaoFotos({ produtoId, podeEditar, aoAlterar, ref }: { produtoId: string; podeEditar: boolean; aoAlterar: (alterado: boolean) => void; ref: Ref<SecaoDeFotos> }) {
  const qc = useQueryClient();
  const consulta = useQuery({ queryKey: ['catalogo', 'fotos', produtoId], queryFn: async () => ListaFotosProduto.parse(await api<unknown>(`${BASE}/produtos/${produtoId}/fotos`)) });
  const [itens, setItens] = useState<Item[] | null>(null);
  const guardadas = useRef<string[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [anuncio, setAnuncio] = useState('');
  const [aberta, setAberta] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);
  const seletor = useRef<HTMLInputElement>(null);
  const previas = useRef<string[]>([]);

  useEffect(() => {
    if (!consulta.data || itens !== null) return;
    const lista = consulta.data.fotos.map((f: FotoProdutoBko): Item => ({ id: f.midia_id, novo: false, miniatura: f.url_miniatura, inteira: f.url }));
    guardadas.current = lista.map((f) => f.id);
    setItens(lista);
  }, [consulta.data, itens]);
  useEffect(() => () => previas.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => {
    if (itens) aoAlterar(galeriaAlterada(guardadas.current, itens));
  }, [itens, aoAlterar]);

  const lista = itens ?? [];
  const total = lista.length;

  const adicionar = (arquivos: FileList | null) => {
    if (!arquivos || arquivos.length === 0) return;
    const escolhidos = Array.from(arquivos);
    const r = conferirEscolha(escolhidos, total);
    setErros(r.erros);
    const novos = r.aceitos.map((i): Item => {
      const arquivo = escolhidos[i] as File;
      const previa = URL.createObjectURL(arquivo);
      previas.current.push(previa);
      return { id: crypto.randomUUID(), novo: true, miniatura: null, inteira: null, arquivo, arquivoId: crypto.randomUUID(), previa };
    });
    if (novos.length > 0) setItens([...lista, ...novos]);
    if (seletor.current) seletor.current.value = '';
  };

  const mover = (de: number, para: number) => {
    if (de === para) return;
    setItens(moverFoto(lista, de, para));
    setAnuncio(anuncioDaFoto('moveu', para, total));
  };
  const remover = (id: string) => {
    setItens(removerFoto(lista, id));
    setAnuncio(anuncioDaFoto('removeu', 0, total - 1));
  };
  const principal = (id: string) => {
    setItens(tornarPrincipal(lista, id));
    setAnuncio(anuncioDaFoto('principal', 0, total));
  };

  useImperativeHandle(ref, () => ({
    validar: () => true,
    enviar: async () => {
      const plano = planoDeFotos(guardadas.current, lista);
      try {
        for (const id of plano.remover) await api(`${BASE}/produtos/${produtoId}/fotos/${id}`, { method: 'DELETE' });
        for (const id of plano.adicionar) {
          const nova = lista.find((f) => f.id === id);
          if (!nova?.arquivo || !nova.arquivoId) continue;
          const arquivo = nova.arquivo;
          const arquivoId = nova.arquivoId;
          await enviarFotoNova({
            criar: () => api(`${BASE}/produtos/${produtoId}/fotos`, { method: 'POST', body: { id, arquivo_id: arquivoId } }),
            enviarBytes: () => enviarBytes(arquivoId, arquivo),
            apagar: () => api(`${BASE}/produtos/${produtoId}/fotos/${id}`, { method: 'DELETE' }),
          });
        }
        if (plano.ordem) await api(`${BASE}/produtos/${produtoId}/fotos/ordem`, { method: 'PUT', body: { midia_ids: plano.ordem } });
        void qc.invalidateQueries({ queryKey: ['catalogo', 'fotos', produtoId] });
        return true;
      } catch (e) {
        setErros([errorMessage(e)]);
        // a lista mudou por fora: volta a carregar do servidor (o que a pessoa ajeitou aqui se perde, com o aviso na tela)
        if (e instanceof ApiRequestError && e.code === ERROS_GALERIA.desatualizada) {
          setItens(null);
          void consulta.refetch();
        }
        return false;
      }
    },
  }));

  const atual = aberta !== null ? lista[aberta] : undefined;
  const fechar = useCallback(() => setAberta(null), []);

  if (consulta.isError) return <Notice tone="danger">{errorMessage(consulta.error)}</Notice>;
  if (itens === null) return null;
  if (!podeEditar && total === 0) return null;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="catalogo-fotos-titulo" data-testid="catalogo.fotos">
      <h3 id="catalogo-fotos-titulo" className="m-0 text-[15px] font-semibold">
        {ROTULO_FOTOS.secao}
      </h3>
      {erros.length > 0 && (
        <Notice tone="danger" onClose={() => setErros([])}>
          {erros.map((e) => (
            <span key={e} className="block">
              {e}
            </span>
          ))}
        </Notice>
      )}
      <div className="grid grid-cols-3 gap-3" role="list">
        {lista.map((f, i) => (
          <div key={f.id} role="listitem" className="relative">
            <button
              type="button"
              draggable={podeEditar}
              aria-label={rotuloDaFoto(i, total, arrastando === i)}
              aria-keyshortcuts={podeEditar ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
              data-testid={`catalogo.fotos.foto.${i + 1}`}
              onClick={() => setAberta(i)}
              onKeyDown={(e) => {
                if (!podeEditar) return;
                const a = acaoTecladoFoto(e, i, total);
                if (!a) return;
                e.preventDefault();
                mover(i, a.para);
                requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="catalogo.fotos.foto.${a.para + 1}"]`)?.focus());
              }}
              onDragStart={(e) => {
                setArrastando(i);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', f.id);
              }}
              onDragOver={(e) => {
                if (arrastando === null) return;
                e.preventDefault();
                setAlvo(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (arrastando !== null) mover(arrastando, i);
                setArrastando(null);
                setAlvo(null);
              }}
              onDragEnd={() => {
                setArrastando(null);
                setAlvo(null);
              }}
              className={`flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border bg-surface p-1 focus-visible:outline-2 focus-visible:outline-accent ${alvo === i && arrastando !== null && arrastando !== i ? 'border-2 border-dashed border-accent' : 'border-line'} ${arrastando === i ? 'opacity-50' : ''}`}
            >
              <Imagem item={f} grande={false} className="h-full w-full" />
            </button>
            {i === 0 && <span className="pointer-events-none absolute top-2 left-2 rounded-lg bg-accent-soft px-2 py-0.5 text-[13px] font-semibold text-accent-ink">{ROTULO_FOTOS.principal}</span>}
          </div>
        ))}
        {podeEditar && (
          <button
            type="button"
            onClick={() => seletor.current?.click()}
            data-testid="catalogo.fotos.adicionar"
            className="flex aspect-square min-h-12 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-ink-3 bg-surface text-[15px] font-semibold text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <IconPlus size={22} />
            {ROTULO_FOTOS.adicionar}
          </button>
        )}
      </div>
      <input ref={seletor} type="file" multiple accept={TIPO_ENVIO_FOTO} className="hidden" tabIndex={-1} aria-hidden="true" data-testid="catalogo.fotos.arquivo" onChange={(e) => adicionar(e.target.files)} />
      <p role="status" aria-live="polite" className="sr-only">
        {anuncio}
      </p>
      {atual && aberta !== null && (
        <Ampliar
          item={atual}
          indice={aberta}
          total={total}
          podeEditar={podeEditar}
          aoTrocar={setAberta}
          aoFechar={fechar}
          aoRemover={() => {
            const depois = indiceAposRemover(aberta, total - 1);
            remover(atual.id);
            setAberta(depois);
          }}
          aoTornarPrincipal={() => {
            principal(atual.id);
            setAberta(0);
          }}
        />
      )}
    </section>
  );
}

const BOTAO_SETA = 'flex size-12 items-center justify-center rounded-full border border-white/60 bg-ink/60 text-white focus-visible:outline-2 focus-visible:outline-white';

function Ampliar({ item, indice, total, podeEditar, aoTrocar, aoFechar, aoRemover, aoTornarPrincipal }: { item: Item; indice: number; total: number; podeEditar: boolean; aoTrocar: (i: number) => void; aoFechar: () => void; aoRemover: () => void; aoTornarPrincipal: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const c = controlesDoAmpliar(indice, total, podeEditar);
  useEffect(() => {
    caixa.current?.querySelector<HTMLElement>('[data-foco-inicial]')?.focus();
    // Esc fecha só o ampliar: pega na captura, antes do Esc da janela por baixo (que fecharia o cadastro inteiro)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      aoFechar();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [aoFechar]);
  return (
    <div
      ref={caixa}
      role="dialog"
      aria-modal="true"
      aria-label={`${ROTULO_FOTOS.secao} ${textoNDeN(indice, total)}`}
      data-testid="catalogo.fotos.ampliar"
      className="fixed inset-0 z-[60] flex flex-col bg-ink/[.94] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-white"
      onKeyDown={(e) => {
        const i = indiceNoAmpliar(e.key, indice, total);
        if (i !== null) {
          e.preventDefault();
          aoTrocar(i);
        }
      }}
    >
      <div className="flex shrink-0 items-center justify-end gap-3 py-3">
        <span className="text-[15px] font-semibold" data-testid="catalogo.fotos.ampliar.contagem">
          {textoNDeN(indice, total)}
        </span>
        <button type="button" onClick={aoFechar} aria-label={ROTULO_FOTOS.fechar} data-foco-inicial className="flex size-11 items-center justify-center rounded-xl border border-white/80 text-white focus-visible:outline-2 focus-visible:outline-white">
          <IconX size={22} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-wrap content-center items-center justify-center gap-4 sm:flex-nowrap">
        {c.anterior && (
          <button type="button" aria-label={ROTULO_FOTOS.anterior} onClick={() => aoTrocar(indice - 1)} className={`${BOTAO_SETA} order-2 sm:order-1`}>
            <IconChevronLeft size={22} />
          </button>
        )}
        <div className="order-1 flex max-h-full min-h-0 basis-full justify-center sm:order-2 sm:basis-0 sm:flex-1">
          <Imagem item={item} grande className="max-h-[70vh] w-full max-w-[820px] rounded-xl bg-white" />
        </div>
        {c.proxima && (
          <button type="button" aria-label={ROTULO_FOTOS.proxima} onClick={() => aoTrocar(indice + 1)} className={`${BOTAO_SETA} order-3`}>
            <IconChevronRight size={22} />
          </button>
        )}
      </div>
      {(c.remover || c.tornarPrincipal) && (
        <div className="flex shrink-0 justify-center gap-3 pt-4">
          {c.remover && (
            <Button onClick={aoRemover} className="flex-1 text-danger sm:flex-none" data-testid="catalogo.fotos.remover">
              <IconTrash size={18} />
              {ROTULO_FOTOS.remover}
            </Button>
          )}
          {c.tornarPrincipal && (
            <Button onClick={aoTornarPrincipal} className="flex-1 sm:flex-none" data-testid="catalogo.fotos.tornar-principal">
              {ROTULO_FOTOS.tornarPrincipal}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
