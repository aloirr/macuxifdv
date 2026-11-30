'use client';

/**
 * Grupo Empresa do portal Plataforma (T-0214; spec docs/design/T-0214/README.md §1, §3 e §4), sempre da empresa do seletor:
 * - Dados cadastrais (`/config/empresa/dados`): Dados da empresa, Administradores e Logo (os cartões da antiga aba "Empresa");
 * - Licenças (`/config/empresa/licencas`): Plano (ou Módulos licenciados, na empresa sem plano) e Apps;
 * - Integração (`/config/empresa/integracao`): a `AbaIntegracao` como está (conteúdo da T-0215) e, abaixo, a tabela "Dados por
 *   entidade" da antiga aba Dados (Reprocessar e Zerar dados), até o "Zerar dados" ir para o "Ações ▾" da base na T-0215.
 * O conteúdo é montado de novo quando a empresa do seletor muda (`key`): nada da empresa anterior fica na tela.
 * O admin do cliente (enquanto a página dele não existe no BKO, `ClienteVaiAoBko`) vê a empresa da sessão e só vê: sem as ações
 * do time Macuxi e sem a tabela "Dados por entidade" (RN-CORE-33; a API recusa os detalhes do monitor a ele).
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
  children: (e: EmpresaResumo, timeMacuxi: boolean) => ReactNode;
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
  children: (e: EmpresaResumo, timeMacuxi: boolean) => ReactNode;
}) {
  const { empresas, empresa, timeMacuxi } = useEmpresaDoPortal();
  if (empresas.isPending) return <LoadingBlock label="Buscando a empresa…" />;
  if (empresas.isError)
    return <ErrorBlock message={mensagemDoErro(empresas.error)} onRetry={() => void empresas.refetch()} />;
  if (!empresa) return <Notice tone="info">Nenhuma empresa ainda.</Notice>;
  return (
    <div key={empresa.id} data-testid={testId} data-empresa={empresa.codigo} className="flex flex-col gap-4">
      {children(empresa, timeMacuxi)}
    </div>
  );
}

export function TelaEmpresaDados() {
  return (
    <TelaDaEmpresa titulo="Dados cadastrais" testId="plataforma.empresa-dados">
      {(e, time) => (
        <>
          <AvisoEmpresaCriada tenant={e.id} />
          <EmpresaDados
            tenant={e.id}
            fuso={e.fuso}
            timeMacuxi={time}
            marca={<CartaoMarca tenant={e.id} podeGravar={time} />}
          />
        </>
      )}
    </TelaDaEmpresa>
  );
}

export function TelaEmpresaLicencas() {
  const qc = useQueryClient();
  return (
    <TelaDaEmpresa titulo="Licenças" testId="plataforma.empresa-licencas">
      {(e, time) => (
        <EmpresaLicencas
          tenant={e.id}
          fuso={e.fuso}
          modulos={e.modulos}
          timeMacuxi={time}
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
      {(e, time) => (
        <>
          <AbaIntegracao tenant={e.id} fuso={e.fuso} />
          {time && <AbaDados empresa={e} />}
        </>
      )}
    </TelaDaEmpresa>
  );
}
