'use client';

/**
 * Tela `Empresa › Integração` do Superadmin:
 * - Usa `ControlesIntegracaoEmpresa` padrão e 100% agnóstica com 4 abas (`API do FDV`, `API do ERP`,
 *   `Conector local`, `Compatibilidade maxPedido (Plug-and-Play)`), encaminhando `x-macuxi-tenant` via `servicoIntegracaoDoPortal`;
 * - Os 2 Guias em PDF moram exclusivamente dentro dos modais (`Endpoints` → `Baixar Guia da API (PDF)`;
 *   `Conector local` → `Baixar Guia do Conector (PDF)` com o link temporário real do instalador).
 * - As entidades (`AbaDados`) vão dentro do modal `Endpoints` (`conteudoEntidades`), nunca soltas na página.
 */
import { useMemo, useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { chaveDoCacheIntegracao, ControlesIntegracaoEmpresa } from '@macuxi/integracao/web';
import { Button, RodapeFixo, useToast } from '@macuxi/ui/web';

import {
  baixarDocumentoPublico,
  baixarGuiaConectorPdf,
  baixarViewsWinthorSql,
} from '@/lib/portal-api';
import {
  copiarChaveNoPortal,
  mensagemErroIntegracaoPortal,
  servicoIntegracaoDoPortal,
} from '@/lib/portal-integracao-servico';
import { clienteDoPortal, escopoDoPortal } from '@/lib/portal-monitor';
import { GUIA_PDF_HUB } from '@/lib/portal-rotas';

import { AbaDados } from './aba-dados';
import { erroDoGuia } from './aba-integracao';
import { useSessaoPortal } from './base';
import { BotaoAtualizar } from './botao-atualizar';
import { podeCopiarChave } from './painel-credencial';

export interface EmpresaIntegracaoPortalInfo {
  id: string;
  codigo: string;
  razao_social: string;
  fuso: string;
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

export function IntegracaoDoPortal({
  empresa,
  timeMacuxi,
}: {
  empresa: EmpresaIntegracaoPortalInfo;
  timeMacuxi: boolean;
}) {
  const qc = useQueryClient();
  const sessao = useSessaoPortal();
  const toast = useToast();
  const escopo = escopoDoPortal(empresa.id);
  const operacoes = useMemo(() => servicoIntegracaoDoPortal(empresa.id), [empresa.id]);
  const monitor = useMemo(() => clienteDoPortal(empresa.id, false), [empresa.id]);
  const chaveCache = chaveDoCacheIntegracao(escopo);
  const buscando = useIsFetching({ queryKey: chaveCache });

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
    <>
      <ControlesIntegracaoEmpresa
        escopo={escopo}
        operacoes={operacoes}
        monitor={monitor}
        empresaNome={empresa.razao_social}
        empresaCodigo={empresa.codigo}
        fuso={empresa.fuso}
        podeCopiar={podeCopiarChave(sessao)}
        aoCopiar={(id, senha) => copiarChaveNoPortal(operacoes, id, senha)}
        mensagemDoErro={mensagemErroIntegracaoPortal}
        acaoGuiaConector={<BotaoGuiaConectorPortal tenant={empresa.id} fuso={empresa.fuso} />}
        aoBaixarGuiaApi={() => void baixarPublico(GUIA_PDF_HUB.viaProxy, 'macuxi-guia-api-v1.pdf')}
        aoBaixarViewsWinthor={() => void baixarViewsWinthor()}
        conteudoEntidades={timeMacuxi ? <AbaDados empresa={empresa} semPainel /> : undefined}
      />
      <RodapeFixo>
        <BotaoAtualizar
          testId="integracao.portal.atualizar"
          atualizando={buscando > 0}
          aoAtualizar={() => qc.refetchQueries({ queryKey: chaveCache })}
        />
      </RodapeFixo>
    </>
  );
}
