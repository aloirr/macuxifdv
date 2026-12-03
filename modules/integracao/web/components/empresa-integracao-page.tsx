'use client';

import { usePode } from '@macuxi/platform-sdk/react';
import { api, ApiRequestError, getToken, useSession } from '@macuxi/platform-sdk/web';
import { ErrorBlock, LoadingBlock, PageHeader, type ResultadoDaCopia } from '@macuxi/ui/web';
import { useClienteDoBko } from '../lib/cliente';
import { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { escopoDaEmpresa } from '../lib/escopo-empresa';
import { ControlesIntegracaoEmpresa } from './controles-integracao-empresa';
import { BaixarConectorEmpresa, GuiaEmpresa, mensagemDaIntegracao } from './downloads-empresa';

async function copiar(operacoes: ReturnType<typeof servicoIntegracaoDaEmpresa>, id: string, senha: string): Promise<ResultadoDaCopia> {
  try {
    const { chave } = await operacoes.copiarChave(id, senha);
    return { chave };
  } catch (erro) {
    if (erro instanceof ApiRequestError) {
      if (erro.status === 422) return { recusa: 'senha_incorreta' };
      if (erro.status === 429) return { recusa: 'bloqueado' };
      if (erro.status === 409) return { recusa: 'nao_copiavel' };
    }
    return { recusa: 'indisponivel' };
  }
}

/** Área Empresa do BKO: o manifesto, a API e a sessão do tenant governam o acesso. */
export function EmpresaIntegracaoPage() {
  const s = useSession<{ id: string; tenant_id?: string; fuso?: string }>();
  const cliente = useClienteDoBko();
  const podeGerenciar = usePode('conector.gerenciar');
  if (s.status === 'loading') return <LoadingBlock />;
  const escopo = s.status === 'authenticated' && escopoDaEmpresa(s.user, s.token);
  if (!escopo || !podeGerenciar) {
    return <ErrorBlock message="A integração da empresa requer acesso de administrador na sessão da empresa." />;
  }
  const operacoes = servicoIntegracaoDaEmpresa(api, () => escopoDaEmpresa(s.user, getToken() ?? '') === escopo);
  return <>
    <PageHeader title="Integração" />
    <ControlesIntegracaoEmpresa
      escopo={escopo} operacoes={operacoes} monitor={{ ...cliente, ativo: false, escopo }} fuso={s.user?.fuso}
      verDetalhesTecnicos={false} podeCopiar aoCopiar={(id, senha) => copiar(operacoes, id, senha)} mensagemDoErro={mensagemDaIntegracao}
      baixarConector={<BaixarConectorEmpresa baixar={operacoes.baixarConector} fuso={s.user?.fuso} />} guia={<GuiaEmpresa />}
    />
  </>;
}
