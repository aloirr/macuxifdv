'use client';

/**
 * Grupo Empresa do portal Plataforma (T-0214; spec docs/design/T-0214/README.md §1, §3 e §4), sempre da empresa do seletor:
 * - Dados cadastrais (`/config/empresa/dados`): Dados da empresa, Administradores e Logo (os cartões da antiga aba "Empresa");
 * - Licenças (`/config/empresa/licencas`): Plano (ou Módulos licenciados, na empresa sem plano) e Apps;
 * - Integração (`/config/empresa/integracao`): a `AbaIntegracao` como está (conteúdo da T-0215) e, abaixo, a tabela "Dados por
 *   entidade" da antiga aba Dados (Reprocessar e Zerar dados), até o "Zerar dados" ir para o "Ações ▾" da base na T-0215.
 * O conteúdo é montado de novo quando a empresa do seletor muda (`key`): nada da empresa anterior fica na tela.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ErrorBlock, LoadingBlock, Notice, PageHeader } from '@macuxi/ui/web';

import { mensagemDoErro } from '@/lib/portal-api';
import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';

import { AbaDados } from './aba-dados';
import { AvisoEmpresaCriada, EmpresaDados, EmpresaLicencas } from './aba-empresa';
import { AbaIntegracao } from './aba-integracao';
import { CartaoMarca } from './cartao-logo';
import { MolduraPlataforma } from './moldura-plataforma';
import { PassoEmpresa } from './passo-empresa-legado';
import { useEmpresaDoPortal } from './seletor-empresa';
import { CHAVE_EMPRESAS } from './tela-empresas';

function TelaDaEmpresa({
  titulo,
  testId,
  children,
}: {
  titulo: string;
  testId: string;
  children: (e: EmpresaResumo) => ReactNode;
}) {
  return (
    <MolduraPlataforma titulo={<PageHeader title={titulo} />}>
      <ConteudoDaEmpresa testId={testId}>{children}</ConteudoDaEmpresa>
    </MolduraPlataforma>
  );
}

function ConteudoDaEmpresa({
  testId,
  children,
}: {
  testId: string;
  children: (e: EmpresaResumo) => ReactNode;
}) {
  const { empresas, empresa } = useEmpresaDoPortal();
  if (empresas.isPending) return <LoadingBlock label="Buscando a empresa…" />;
  if (empresas.isError)
    return <ErrorBlock message={mensagemDoErro(empresas.error)} onRetry={() => void empresas.refetch()} />;
  if (!empresa) return <Notice tone="info">Nenhuma empresa ainda.</Notice>;
  return (
    <div key={empresa.id} data-testid={testId} data-empresa={empresa.codigo} className="flex flex-col gap-4">
      {children(empresa)}
    </div>
  );
}

export function TelaEmpresaDados() {
  return (
    <TelaDaEmpresa titulo="Dados cadastrais" testId="plataforma.empresa-dados">
      {(e) => (
        <>
          <AvisoEmpresaCriada tenant={e.id} />
          <EmpresaDados tenant={e.id} fuso={e.fuso} marca={<CartaoMarca tenant={e.id} podeGravar />} />
        </>
      )}
    </TelaDaEmpresa>
  );
}

export function TelaEmpresaLicencas() {
  const qc = useQueryClient();
  return (
    <TelaDaEmpresa titulo="Licenças" testId="plataforma.empresa-licencas">
      {(e) => (
        <EmpresaLicencas
          tenant={e.id}
          fuso={e.fuso}
          modulos={e.modulos}
          semPlano={(comEscolher) => (
            <PassoEmpresa
              existente={{
                id: e.id,
                codigo: e.codigo,
                razao_social: e.razao_social,
                cnpj: e.cnpj,
                fuso: e.fuso,
                modulos: e.modulos,
              }}
              secundario={comEscolher}
              aoGravar={() => void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS })}
            />
          )}
        />
      )}
    </TelaDaEmpresa>
  );
}

export function TelaEmpresaIntegracao() {
  return (
    <TelaDaEmpresa titulo="Integração" testId="plataforma.empresa-integracao">
      {(e) => (
        <>
          <AbaIntegracao tenant={e.id} fuso={e.fuso} />
          <AbaDados empresa={e} />
        </>
      )}
    </TelaDaEmpresa>
  );
}
