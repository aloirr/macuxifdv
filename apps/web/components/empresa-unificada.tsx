'use client';

/**
 * Composição das telas canônicas do grupo `Empresa` (`/empresa/dados`, `/empresa/licencas`, `/empresa/integracao`) na casca unificada:
 * - Usuário comum do BKO: renderiza diretamente `EmpresaDadosPage`, `EmpresaLicencasPage` e `EmpresaIntegracaoPage` sem slots de plataforma.
 * - `super_admin` (time Macuxi): reutiliza as mesmas telas canônicas do BKO injetando exclusivamente os slots de plataforma
 *   dos PRs #1246 e #1247 (`AvisoEmpresaCriada`, `CartaoMarca`, `CartaoAdmins`, `DialogoEscolherPlano`, `AbaDados` com "Zerar dados").
 */
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EmpresaDadosPage, EmpresaLicencasPage } from '@macuxi/core/web';
import { EmpresaIntegracaoPage } from '@macuxi/integracao/web';
import { FichaAssinaturaSchema } from '@macuxi/platform-sdk';
import { Button, ErrorBlock, LoadingBlock, Notice, useToast } from '@macuxi/ui/web';

import {
  baixarDocumentoPublico,
  baixarGuiaConectorPdf,
  baixarViewsWinthorSql,
  chamarPortal,
  mensagemDoErro,
} from '@/lib/portal-api';
import {
  copiarChaveNoPortal,
  mensagemErroIntegracaoPortal,
  servicoIntegracaoDoPortal,
} from '@/lib/portal-integracao-servico';
import { clienteDoPortal, escopoDoPortal } from '@/lib/portal-monitor';
import { retirarEmpresaCriada, TEXTOS_NOVA_EMPRESA } from '@/lib/portal-nova-empresa';
import { GUIA_PDF_HUB, ROTAS_PORTAL } from '@/lib/portal-rotas';
import { ehTimeMacuxi } from '@/lib/portal-sessao';
import { qk } from '@/lib/queries';
import { useSessao } from '@/lib/session';

import { AbaDados } from './portal/aba-dados';
import { erroDoGuia } from './portal/aba-integracao';
import { useSessaoPortal } from './portal/base';
import { CartaoAdmins } from './portal/cartao-admins';
import { CartaoMarca } from './portal/cartao-logo';
import { DialogoEscolherPlano } from './portal/cartao-plano';
import { podeCopiarChave } from './portal/painel-credencial';
import { useEmpresaDoPortal } from './portal/seletor-empresa';
import { CHAVE_EMPRESAS } from './portal/tela-empresas';

/** "Empresa criada.": exibido uma vez, fechável, no topo de Dados cadastrais da empresa recém-criada. */
export function AvisoEmpresaCriada({ tenant }: { tenant: string }) {
  const [codigo, setCodigo] = useState<string | null>(null);
  useEffect(() => {
    const c = retirarEmpresaCriada(tenant);
    if (c) setCodigo(c);
  }, [tenant]);
  if (!codigo) return null;
  return (
    <div data-testid="empresa-pagina.criada" aria-live="polite">
      <Notice tone="success" onClose={() => setCodigo(null)}>
        {TEXTOS_NOVA_EMPRESA.criada}
      </Notice>
    </div>
  );
}

function useEhSuperAdminAtivo(): boolean {
  const session = useSessao();
  const portalSessao = useSessaoPortal();
  return session.status !== 'authenticated' && ehTimeMacuxi(portalSessao);
}

function BotaoGuiaConectorPortal({ tenant, fuso }: { tenant: string; fuso?: string }) {
  const toast = useToast();
  const [baixando, setBaixando] = useState(false);

  const baixar = async () => {
    if (baixando) return;
    setBaixando(true);
    try {
      await baixarGuiaConectorPdf(tenant, fuso);
    } catch (e) {
      const r = erroDoGuia(e);
      if ('indisponivel' in r) toast('warning', 'Guia do Conector ainda não disponível neste servidor.');
      else toast(r.tom, r.mensagem);
    } finally {
      setBaixando(false);
    }
  };

  return (
    <Button
      type="button"
      variant="primary"
      data-testid="integracao.guia-conector"
      disabled={baixando}
      onClick={() => void baixar()}
    >
      {baixando ? 'Gerando o guia…' : 'Baixar Guia do Conector (PDF)'}
    </Button>
  );
}

function EmpresaDadosPlataforma() {
  const { empresas, empresa } = useEmpresaDoPortal(true);
  if (empresas.isPending) return <LoadingBlock label="Buscando a empresa…" />;
  if (empresas.isError) {
    return <ErrorBlock message={mensagemDoErro(empresas.error)} onRetry={() => void empresas.refetch()} />;
  }
  if (!empresa) return <Notice tone="info">Nenhuma empresa ainda.</Notice>;
  return (
    <EmpresaDadosPage
      ehSuperAdmin
      chaveEmpresa={empresa.id}
      slotPlataformaTopo={<AvisoEmpresaCriada tenant={empresa.id} />}
      slotPlataformaMarca={<CartaoMarca tenant={empresa.id} podeGravar />}
      slotPlataformaExtras={<CartaoAdmins tenant={empresa.id} fuso={empresa.fuso} />}
    />
  );
}

export function EmpresaDadosUnificada() {
  const ehSuperAdmin = useEhSuperAdminAtivo();
  return ehSuperAdmin ? <EmpresaDadosPlataforma /> : <EmpresaDadosPage />;
}

function EmpresaLicencasPlataforma() {
  const qc = useQueryClient();
  const { empresas, empresa } = useEmpresaDoPortal(true);
  const [escolherPlanoAberto, setEscolherPlanoAberto] = useState(false);

  if (empresas.isPending) return <LoadingBlock label="Buscando a empresa…" />;
  if (empresas.isError) {
    return <ErrorBlock message={mensagemDoErro(empresas.error)} onRetry={() => void empresas.refetch()} />;
  }
  if (!empresa) return <Notice tone="info">Nenhuma empresa ainda.</Notice>;

  const atualizarEmpresa = () => {
    void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS });
    void qc.invalidateQueries({ queryKey: qk.modulos });
  };

  return (
    <EmpresaLicencasPage
      ehSuperAdmin
      chaveEmpresa={empresa.id}
      aoEscolherPlano={() => setEscolherPlanoAberto(true)}
      slotPlanoLegado={
        escolherPlanoAberto ? (
          <DialogoEscolherPlano
            tenant={empresa.id}
            aoFechar={() => {
              setEscolherPlanoAberto(false);
              void qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas'] });
              atualizarEmpresa();
            }}
          />
        ) : null
      }
      aoSalvarAssinatura={(payload) =>
        chamarPortal(ROTAS_PORTAL.assinatura(empresa.id), {
          metodo: 'PUT',
          corpo: payload,
          schema: FichaAssinaturaSchema,
        })
      }
      aoAtualizarEmpresa={atualizarEmpresa}
    />
  );
}

export function EmpresaLicencasUnificada() {
  const ehSuperAdmin = useEhSuperAdminAtivo();
  return ehSuperAdmin ? <EmpresaLicencasPlataforma /> : <EmpresaLicencasPage />;
}

function EmpresaIntegracaoPlataforma() {
  const sessao = useSessaoPortal();
  const toast = useToast();
  const { empresas, empresa } = useEmpresaDoPortal(true);
  const tenantId = empresa?.id ?? null;
  const operacoes = useMemo(() => (tenantId ? servicoIntegracaoDoPortal(tenantId) : undefined), [tenantId]);
  const monitor = useMemo(() => (tenantId ? clienteDoPortal(tenantId, false) : undefined), [tenantId]);

  if (empresas.isPending) return <LoadingBlock label="Buscando a empresa…" />;
  if (empresas.isError) {
    return <ErrorBlock message={mensagemDoErro(empresas.error)} onRetry={() => void empresas.refetch()} />;
  }
  if (!empresa || !operacoes || !monitor) return <Notice tone="info">Nenhuma empresa ainda.</Notice>;

  const baixarPublico = async (viaProxy: string, nomePadrao: string) => {
    try {
      await baixarDocumentoPublico(viaProxy, nomePadrao);
    } catch (e) {
      const r = erroDoGuia(e);
      if ('indisponivel' in r) toast('warning', 'Ainda não disponível neste servidor.');
      else toast(r.tom, r.mensagem);
    }
  };

  const baixarViewsWinthor = async () => {
    try {
      await baixarViewsWinthorSql(empresa.id);
    } catch (e) {
      const r = erroDoGuia(e);
      if ('indisponivel' in r) toast('warning', 'Arquivo views-winthor.sql ainda não disponível neste servidor.');
      else toast(r.tom, r.mensagem);
    }
  };

  return (
    <EmpresaIntegracaoPage
      superAdmin
      tenantId={empresa.id}
      escopo={escopoDoPortal(empresa.id)}
      empresaNome={empresa.razao_social}
      empresaCodigo={empresa.codigo}
      fuso={empresa.fuso}
      operacoes={operacoes}
      monitor={monitor}
      podeCopiar={podeCopiarChave(sessao)}
      aoCopiar={(id, senha) => copiarChaveNoPortal(operacoes, id, senha)}
      mensagemDoErro={mensagemErroIntegracaoPortal}
      acaoGuiaConector={<BotaoGuiaConectorPortal tenant={empresa.id} fuso={empresa.fuso} />}
      aoBaixarGuiaApi={() => void baixarPublico(GUIA_PDF_HUB.viaProxy, 'macuxi-guia-api-v1.pdf')}
      aoBaixarViewsWinthor={() => void baixarViewsWinthor()}
      slotAbaDadosPlataforma={<AbaDados empresa={empresa} semPainel />}
    />
  );
}

export function EmpresaIntegracaoUnificada() {
  const ehSuperAdmin = useEhSuperAdminAtivo();
  return ehSuperAdmin ? <EmpresaIntegracaoPlataforma /> : <EmpresaIntegracaoPage />;
}
