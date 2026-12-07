'use client';

/**
 * Seletor de empresa do portal Plataforma (T-0214; spec docs/design/T-0214/README.md §1, "Seletor de empresa"): abaixo da logo no
 * menu lateral (a 390 px, no topo, entre a logo e o avatar). Botão de 44 px, fundo transparente e contorno `border-nav-text`
 * (`bg-nav-active` no hover), nome e código em mono. Abre a lista (320 px; a 390 px, a largura da tela menos 8 px de cada lado)
 * com a busca "Buscar empresa ou código" e uma linha de 44 px por empresa; a atual com fundo `bg-line-2`. Escolher troca a empresa:
 * nas telas de Empresa a tela atual recarrega na outra empresa; nas de Plataforma, abre Dados cadastrais. testIDs: seletor-empresa.*.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CampoBusca, cx, IconChevronDown } from '@macuxi/ui/web';

import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { codigoDaLicenca } from '@/lib/portal-formato';
import {
  assinarEmpresaAtual,
  buscaSemEmpresa,
  empresaDaTela,
  empresaDoEndereco,
  filtrarEmpresas,
  guardarEmpresaAtual,
  lerEmpresaAtual,
} from '@/lib/portal-plataforma';

import { atualizarEmpresaAtualPortal, sessaoAtivaPortal } from '@/lib/portal-api';
import { ehTimeMacuxi, lerSessaoPortal } from '@/lib/portal-sessao';

import { useSessaoPortal } from './base';
import { useEmpresas } from './tela-empresas';

const FOCO = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white';

/** Id guardado (o `?empresa=` do endereço vale primeiro); `null` no servidor. */
function lerEscolha(): string | null {
  return empresaDoEndereco(window.location.search) ?? lerEmpresaAtual();
}

/**
 * Empresa do seletor: a do endereço (`?empresa=`), senão a guardada na aba, senão a última escolhida salva no servidor
 * (`GET /v1/plataforma/sessao`, PR2 #1026), senão a primeira da lista. O `?empresa=` é guardado e sai do endereço (daí em
 * diante, o seletor manda). O admin do cliente, sem seletor: sempre a empresa da sessão (`empresaDaTela`).
 */
export function useEmpresaDoPortal(habilitado = true) {
  const empresas = useEmpresas(habilitado);
  const sessao = useSessaoPortal();
  const escolhida = useSyncExternalStore(assinarEmpresaAtual, lerEscolha, () => null);
  useEffect(() => {
    if (!habilitado) return;
    const doEndereco = empresaDoEndereco(window.location.search);
    if (!doEndereco) return;
    guardarEmpresaAtual(doEndereco);
    if (ehTimeMacuxi(lerSessaoPortal())) {
      void atualizarEmpresaAtualPortal(doEndereco).catch(() => undefined);
    }
    const l = window.location;
    window.history.replaceState(
      window.history.state,
      '',
      `${l.pathname}${buscaSemEmpresa(l.search)}${l.hash}`,
    );
  }, [habilitado]);
  const timeMacuxi = ehTimeMacuxi(sessao);
  const sessaoServidor = useQuery({
    queryKey: ['portal', 'sessao-ativa', sessao?.tipo ?? '', sessao?.usuario?.nome ?? ''],
    queryFn: sessaoAtivaPortal,
    enabled: habilitado && timeMacuxi && escolhida === null,
    retry: false,
    staleTime: 60_000,
  });
  const empresaInicial = escolhida ?? sessaoServidor.data?.empresa?.id ?? sessao?.empresa?.id ?? null;
  const empresa: EmpresaResumo | null = empresas.data
    ? empresaDaTela(empresas.data, empresaInicial, { timeMacuxi, empresa: sessao?.empresa?.id ?? null })
    : null;
  return { empresas, empresa, timeMacuxi };
}

export function SeletorEmpresa({ estreito = false }: { estreito?: boolean }) {
  const { empresas, empresa, timeMacuxi } = useEmpresaDoPortal();
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const caixa = useRef<HTMLDivElement>(null);
  const idLista = useId();

  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false);
    };
    const clique = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !caixa.current?.contains(e.target)) setAberto(false);
    };
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', clique);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('pointerdown', clique);
    };
  }, [aberto]);

  const escolher = (id: string) => {
    setAberto(false);
    setBusca('');
    guardarEmpresaAtual(id);
    if (timeMacuxi) {
      void atualizarEmpresaAtualPortal(id).catch(() => undefined);
    }
    void qc.invalidateQueries();
  };

  const lista = empresas.data ? filtrarEmpresas(empresas.data, busca) : [];

  return (
    <div ref={caixa} className={cx('relative', estreito ? 'min-w-0 max-w-[180px] flex-1' : 'w-full')}>
      <button
        type="button"
        data-testid="seletor-empresa.botao"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={aberto ? idLista : undefined}
        disabled={!empresa}
        onClick={() => setAberto((a) => !a)}
        className={cx(
          'flex h-11 w-full items-center gap-2 rounded-lg border border-nav-text bg-transparent px-2.5 text-left text-white transition-colors hover:bg-nav-active disabled:cursor-default',
          FOCO,
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col leading-4">
          <span className="truncate text-[13px] font-semibold">{empresa?.razao_social ?? 'Carregando…'}</span>
          {!estreito && empresa && (
            <span className="truncate font-mono text-[12px] text-nav-text">
              {codigoDaLicenca(empresa.codigo)}
            </span>
          )}
        </span>
        <IconChevronDown size={16} className="shrink-0 text-nav-text" aria-hidden />
      </button>
      {aberto && (
        <div
          data-testid="seletor-empresa.lista"
          className={cx(
            'z-50 flex max-h-[70vh] flex-col gap-2 rounded-[10px] border border-line bg-surface p-2 text-ink shadow-[0_8px_24px_rgba(22,32,42,0.35)]',
            estreito ? 'fixed inset-x-2 top-16' : 'absolute top-[calc(100%+4px)] left-0 w-[320px]',
          )}
        >
          <CampoBusca
            rotulo="Buscar empresa ou código"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            autoFocus
            className="sm:w-full!"
            data-testid="seletor-empresa.busca"
          />
          <ul
            id={idLista}
            role="listbox"
            aria-label="Empresas"
            className="m-0 flex min-h-0 list-none flex-col overflow-y-auto p-0"
          >
            {lista.map((e) => {
              const atual = e.id === empresa?.id;
              return (
                <li key={e.id} role="option" aria-selected={atual}>
                  <button
                    type="button"
                    data-testid={`seletor-empresa.empresa-${e.codigo}`}
                    onClick={() => escolher(e.id)}
                    className={cx(
                      'flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[13px] hover:bg-line-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                      atual && 'bg-line-2 font-semibold',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{e.razao_social}</span>
                    <span className="shrink-0 font-mono text-[12px] text-ink-2">
                      {codigoDaLicenca(e.codigo)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
