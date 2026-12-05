'use client';

/**
 * Tela `Empresa › Integração` do Superadmin (T-0236 — paridade 1:1 com o Macuxi ERP):
 * - Usa `ControlesIntegracaoEmpresa` (busca + filtro + cartões de integração com Código, Último contato, Chave, Escopos
 *   e barra de botões Endpoints, Editar, Trocar chave, Revogar; modo API REST e modo Conectar ao Macuxi ERP; rodapé fixo
 *   com + Nova chave de API, Baixar Conector, Baixar o guia (PDF) e Documentação (OpenAPI 3.1)).
 * - As entidades (`AbaDados`: Situação, Última carga, Registros, Última alteração, Corrigir no ERP e ações Visualizar log,
 *   Reprocessar, Zerar dados) NÃO ficam soltas embaixo na página: vão DENTRO do modal `Endpoints` (`conteudoEntidades`).
 */
import { useMemo, useState } from 'react';
import { CODIGO_CONECTOR_SEM_PACOTE, type LinkDownloadConector } from '@macuxi/integracao/contracts';
import { ControlesIntegracaoEmpresa } from '@macuxi/integracao/web';
import { Button, formatTime, IconDownload, useToast } from '@macuxi/ui/web';

import {
  baixarDocumentoPublico,
  baixarGuiaConectorPdf,
  ErroPortal,
} from '@/lib/portal-api';
import {
  copiarChaveNoPortal,
  mensagemErroIntegracaoPortal,
  servicoIntegracaoDoPortal,
} from '@/lib/portal-integracao-servico';
import { clienteDoPortal, escopoDoPortal } from '@/lib/portal-monitor';
import { GUIA_PDF_HUB, OPENAPI_HUB } from '@/lib/portal-rotas';

import { AbaDados } from './aba-dados';
import { erroDoGuia } from './aba-integracao';
import { useSessaoPortal } from './base';
import { podeCopiarChave } from './painel-credencial';

export interface EmpresaIntegracaoPortalInfo {
  id: string;
  codigo: string;
  razao_social: string;
  fuso: string;
}

function BaixarConectorPortal({
  operacoes,
  fuso,
}: {
  operacoes: ReturnType<typeof servicoIntegracaoDoPortal>;
  fuso?: string;
}) {
  const toast = useToast();
  const [link, setLink] = useState<LinkDownloadConector | null>(null);
  const [emBreve, setEmBreve] = useState(false);
  const [gerando, setGerando] = useState(false);

  const gerar = async () => {
    if (gerando) return;
    setGerando(true);
    setLink(null);
    try {
      setLink(await operacoes.baixarConector());
    } catch (e) {
      if (
        e instanceof ErroPortal &&
        ((e.status === 404 && [CODIGO_CONECTOR_SEM_PACOTE, 'NAO_ENCONTRADO', 'http_404'].includes(e.codigo)) ||
          [501, 503].includes(e.status))
      ) {
        setEmBreve(true);
      } else if (e instanceof ErroPortal && e.status === 429) {
        toast('warning', 'Muitos links seguidos. Espere um minuto e tente de novo.');
      } else {
        toast('danger', mensagemErroIntegracaoPortal(e));
      }
    } finally {
      setGerando(false);
    }
  };

  if (emBreve) {
    return (
      <span data-testid="integracao.baixar-conector" className="text-[13px] text-ink-2">
        Em breve.
      </span>
    );
  }

  const bytes = link?.tamanho_bytes;
  const pacote =
    bytes &&
    (bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
      : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`);

  return (
    <div data-testid="integracao.baixar-conector" className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="link"
          data-testid="integracao.baixar-conector-gerar"
          onClick={() => void gerar()}
          disabled={gerando}
        >
          <IconDownload size={14} /> {gerando ? 'Gerando o link…' : 'Gerar o link do Conector'}
        </Button>
      </div>
      {link && (
        <div data-testid="integracao.baixar-conector-link" className="flex flex-col gap-0.5 text-[13px]">
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer noopener"
            className="font-semibold text-accent-ink no-underline hover:underline"
          >
            {link.arquivo ? `Baixar ${link.arquivo}` : 'Baixar o Conector'}
          </a>
          {pacote && <span className="text-[12px] text-ink-2">{pacote}</span>}
          <span className="text-[12px] text-ink-2">O link vale até {formatTime(link.expira_em, fuso)}.</span>
          {link.sha256 && <span className="break-all font-mono text-[12px] text-ink-2">SHA-256 {link.sha256}</span>}
        </div>
      )}
    </div>
  );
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
      data-testid="integracao.guia-conector"
      disabled={baixando}
      onClick={() => void baixar()}
    >
      {baixando ? 'Gerando o guia…' : 'Baixar o guia do Conector (PDF)'}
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
  const sessao = useSessaoPortal();
  const toast = useToast();
  const escopo = escopoDoPortal(empresa.id);
  const operacoes = useMemo(() => servicoIntegracaoDoPortal(empresa.id), [empresa.id]);
  const monitor = useMemo(() => clienteDoPortal(empresa.id, false), [empresa.id]);

  const baixarPublico = async (viaProxy: string, nomePadrao: string) => {
    try {
      await baixarDocumentoPublico(viaProxy, nomePadrao);
    } catch (e) {
      const r = erroDoGuia(e);
      if ('indisponivel' in r) toast('warning', 'Ainda não disponível neste servidor.');
      else toast(r.tom, r.mensagem);
    }
  };

  return (
    <ControlesIntegracaoEmpresa
      escopo={escopo}
      operacoes={operacoes}
      monitor={monitor}
      fuso={empresa.fuso}
      podeCopiar={podeCopiarChave(sessao)}
      aoCopiar={(id, senha) => copiarChaveNoPortal(operacoes, id, senha)}
      mensagemDoErro={mensagemErroIntegracaoPortal}
      baixarConector={<BaixarConectorPortal operacoes={operacoes} fuso={empresa.fuso} />}
      acaoGuiaConector={<BotaoGuiaConectorPortal tenant={empresa.id} fuso={empresa.fuso} />}
      aoBaixarGuiaApi={() => void baixarPublico(GUIA_PDF_HUB.viaProxy, 'macuxi-guia-api-v1.pdf')}
      aoBaixarOpenApi={() => void baixarPublico(OPENAPI_HUB.viaProxy, 'macuxi-openapi-hub-v1.json')}
      conteudoEntidades={timeMacuxi ? <AbaDados empresa={empresa} semPainel /> : undefined}
    />
  );
}
