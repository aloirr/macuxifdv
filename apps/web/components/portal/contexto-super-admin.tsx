'use client';

/**
 * Adaptador da sessão do portal (`super_admin`, time Macuxi) para a casca unificada (`AppShell`):
 * - Isola todo acesso a `lib/portal-sessao` e `lib/portal-api` dentro da fronteira `components/portal/`;
 * - Registra/limpa `registrarContextoPlataforma(...)` no `@macuxi/platform-sdk/web` para a empresa ativa;
 * - Mantém renovação silenciosa do token de 15 min, `VigiaDeSessao` com `PORTA_DA_SESSAO_PORTAL`,
 *   `<SeletorEmpresa />`, selo `Plataforma`, `<AvisoModoFalso />` e `MenuUsuario` do portal.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { registrarContextoPlataforma, type ContextoPlataformaWeb } from '@macuxi/platform-sdk/web';

import { MenuUsuario, type TrocaDeSenhaNoMenu } from '@/components/menu-usuario';
import { VigiaDeSessao } from '@/components/vigia-sessao';
import { identidadeDoPortal } from '@/lib/menu-usuario';
import { ENTRADA_DO_PORTAL } from '@/lib/portal';
import {
  mensagemDoErro as mensagemDoErroPortal,
  PORTA_DA_SESSAO_PORTAL,
  rastreadorDoPortal,
  renovarSessaoPortal,
  sairDoPortal,
  sessaoAtivaPortal,
} from '@/lib/portal-api';
import { ehMasterNaSessao } from '@/lib/portal-perfis';
import { erroDaTrocaNoPortal, podeTrocarSenhaNoPortal, trocarSenhaNoPortal } from '@/lib/portal-senha';
import {
  ehTimeMacuxi,
  encerrarSessaoPortal,
  estadoDaSessao as estadoDaSessaoPortal,
  fimPeloRelogioDoPortal,
  guardarRetornoPortal,
  lerSessaoPortal,
  retirarSaidaPedida,
  type SessaoPortal,
} from '@/lib/portal-sessao';
import { podeVerUsuariosPlataforma } from '@/lib/portal-usuarios';

import { AvisoModoFalso, useSessaoPortal } from './base';
import { SeletorEmpresa, useEmpresaDoPortal } from './seletor-empresa';

const CHECAR_PORTAL_MS = 30_000;

const SELO_PLATAFORMA = (
  <span
    data-testid="portal.selo-plataforma"
    className="inline-flex shrink-0 items-center rounded-[10px] border border-[var(--mx-cor-azul-claro)] bg-transparent px-[7px] py-[1px] text-[12px] leading-4 font-semibold text-white"
  >
    Plataforma
  </span>
);

function trocaDeSenhaDoPortal(sessao: SessaoPortal, irParaEntrada: () => void): TrocaDeSenhaNoMenu | undefined {
  if (!podeTrocarSenhaNoPortal(sessao)) return undefined;
  return {
    enviar: async (p) => {
      await trocarSenhaNoPortal(p);
      irParaEntrada();
      return false;
    },
    erro: erroDaTrocaNoPortal,
  };
}

export function useContextoSuperAdmin(bkoAutenticado: boolean) {
  const portalSessao = useSessaoPortal();
  const router = useRouter();
  const qc = useQueryClient();

  const estadoPortal = portalSessao ? estadoDaSessaoPortal(portalSessao, Date.now()) : 'ausente';
  const ehSuperAdmin =
    !bkoAutenticado &&
    ehTimeMacuxi(portalSessao) &&
    (estadoPortal === 'valida' || estadoPortal === 'renovar');

  const empresaPortal = useEmpresaDoPortal(ehSuperAdmin);
  const empresaAtual = ehSuperAdmin ? empresaPortal.empresa : null;
  const empresaAtualId = empresaAtual?.id ?? null;

  const sessaoAtiva = useQuery({
    queryKey: ['portal', 'sessao-ativa', portalSessao?.tipo ?? '', portalSessao?.usuario?.nome ?? ''],
    queryFn: sessaoAtivaPortal,
    enabled: ehSuperAdmin,
    retry: false,
    staleTime: 60_000,
  });
  const ehMaster = ehSuperAdmin && ehMasterNaSessao(sessaoAtiva.data);
  const podeVerUsuarios = ehSuperAdmin && podeVerUsuariosPlataforma(sessaoAtiva.data);

  const empresaAtualIdRef = useRef<string | null>(empresaAtualId);
  empresaAtualIdRef.current = empresaAtualId;

  const provedorContextoPlataforma = useCallback((): ContextoPlataformaWeb | null => {
    const atual = lerSessaoPortal();
    const tid = empresaAtualIdRef.current;
    if (!atual || atual.tipo !== 'super_admin' || !tid) return null;
    return {
      token: atual.token,
      tenantId: tid,
      renovar: async () => (await renovarSessaoPortal())?.token ?? null,
      aoExpirar: () => {
        const s = lerSessaoPortal();
        encerrarSessaoPortal(fimPeloRelogioDoPortal(s, Date.now()));
        registrarContextoPlataforma(null);
      },
    };
  }, []);

  if (typeof window !== 'undefined' && ehSuperAdmin && empresaAtualId) {
    registrarContextoPlataforma(provedorContextoPlataforma);
  }

  useEffect(() => {
    if (!ehSuperAdmin || !empresaAtualId) {
      registrarContextoPlataforma(null);
      return;
    }
    registrarContextoPlataforma(provedorContextoPlataforma);
    return () => {
      registrarContextoPlataforma(null);
    };
  }, [ehSuperAdmin, empresaAtualId, provedorContextoPlataforma]);

  useEffect(() => {
    if (!ehSuperAdmin) return;
    // timer-permitido: relógio local da sessão do portal (lê o sessionStorage); rede só para renovar o token perto do fim
    const t = window.setInterval(() => {
      const s = lerSessaoPortal();
      const estado = estadoDaSessaoPortal(s, Date.now());
      if (estado === 'expirada') {
        registrarContextoPlataforma(null);
        encerrarSessaoPortal(fimPeloRelogioDoPortal(s, Date.now()));
      } else if (estado === 'renovar') {
        void renovarSessaoPortal();
      }
    }, CHECAR_PORTAL_MS);
    return () => window.clearInterval(t);
  }, [ehSuperAdmin]);

  const teveSessaoPortal = useRef(false);
  useEffect(() => {
    if (ehSuperAdmin) teveSessaoPortal.current = true;
  }, [ehSuperAdmin]);

  const tratarSaidaOuExpiracao = useCallback((): boolean => {
    if (portalSessao === undefined || ehSuperAdmin) return false;
    if (estadoPortal === 'expirada' && portalSessao) {
      registrarContextoPlataforma(null);
      if (!retirarSaidaPedida()) {
        guardarRetornoPortal({ caminho: `${window.location.pathname}${window.location.hash}`, sessaoTerminou: true });
      }
      encerrarSessaoPortal(fimPeloRelogioDoPortal(portalSessao, Date.now()));
      router.replace(ENTRADA_DO_PORTAL);
      return true;
    }
    if (teveSessaoPortal.current && !retirarSaidaPedida()) {
      guardarRetornoPortal({ caminho: `${window.location.pathname}${window.location.hash}`, sessaoTerminou: true });
    }
    return false;
  }, [portalSessao, ehSuperAdmin, estadoPortal, router]);

  const irParaLogin = () => {
    registrarContextoPlataforma(null);
    qc.clear();
    router.replace(ENTRADA_DO_PORTAL);
  };

  const sairPortal = () => {
    registrarContextoPlataforma(null);
    qc.clear();
    void sairDoPortal().then(() => router.replace(ENTRADA_DO_PORTAL));
  };

  const menuUsuario: ReactNode =
    ehSuperAdmin && portalSessao ? (
      <MenuUsuario
        identidade={identidadeDoPortal(portalSessao)}
        onSair={sairPortal}
        trocarSenha={trocaDeSenhaDoPortal(portalSessao, irParaLogin)}
        soPerfil
        className="shrink-0"
      />
    ) : null;

  return {
    hidrado: portalSessao !== undefined,
    ehSuperAdmin,
    ehMaster,
    podeVerUsuarios,
    empresas: empresaPortal.empresas,
    empresaAtual,
    empresaAtualId,
    nomeOperador: portalSessao?.usuario?.nome ?? 'Plataforma',
    menuUsuario,
    seletorEmpresa: ehSuperAdmin ? <SeletorEmpresa /> : undefined,
    selo: ehSuperAdmin ? SELO_PLATAFORMA : undefined,
    avisoTopo: ehSuperAdmin ? <AvisoModoFalso /> : undefined,
    vigia: ehSuperAdmin ? <VigiaDeSessao porta={PORTA_DA_SESSAO_PORTAL} rastreador={rastreadorDoPortal} /> : null,
    tratarSaidaOuExpiracao,
    mensagemErroEmpresas: empresaPortal.empresas.isError ? mensagemDoErroPortal(empresaPortal.empresas.error) : '',
  };
}
