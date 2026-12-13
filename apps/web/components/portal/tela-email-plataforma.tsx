'use client';

/**
 * Portal `Plataforma › E-mail` unificado no Macuxi FDV (T-0254, paridade 1:1 com Macuxi ERP):
 * - Um único item no menu `Plataforma` (`E-mail`), substituindo o antigo item separado `E-mail (SMTP)`.
 * - 4 abas oficiais via `<Abas>` do `@macuxi/ui/web` (sublinhado Azul noite, zero cor literal):
 *   1. `Contas e caixas`
 *   2. `Domínio e DNS`
 *   3. `Servidor SMTP` (painel interativo local `<TelaSmtp modo="plataforma" embutido />`)
 *   4. `Entregas`
 * - Zero cruzamento de tabelas entre bancos: `Servidor SMTP` consome `/v1/plataforma/smtp/*` do FDV;
 *   as demais abas apontam diretamente para o painel central de e-mail corporativo e Webmail oficiais.
 */
import { useEffect, useState } from 'react';
import type { StatusSmtp } from '@macuxi/platform-sdk';
import {
  Abas,
  Button,
  LoadingBlock,
  PageHeader,
  PainelAba,
  Panel,
  RodapeFixo,
  type ItemAba,
} from '@macuxi/ui/web';

import { resolverAbaEmail, type AbaEmailPlataforma } from '@/lib/portal-email-aba';
import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { TelaSmtp } from './tela-smtp';

export { resolverAbaEmail, type AbaEmailPlataforma };

export const ABAS_EMAIL_PLATAFORMA: readonly ItemAba<AbaEmailPlataforma>[] = [
  { id: 'contas', rotulo: 'Contas e caixas' },
  { id: 'dominio', rotulo: 'Domínio e DNS' },
  { id: 'smtp', rotulo: 'Servidor SMTP' },
  { id: 'entregas', rotulo: 'Entregas' },
];

const URL_PAINEL_EMAIL_CENTRAL = 'https://erp.macuxifdv.com.br/plataforma/email';
const URL_WEBMAIL = 'https://mail.macuxifdv.com.br';

export interface PropsTelaEmailPlataforma {
  abaInicial?: AbaEmailPlataforma;
  statusSmtpInicial?: StatusSmtp | null;
}

export function TelaEmailPlataforma({
  abaInicial = 'smtp',
  statusSmtpInicial = null,
}: PropsTelaEmailPlataforma) {
  const pode = useTimeMacuxi();
  if (pode === null) return <LoadingBlock label="Carregando painel de e-mail..." />;
  if (!pode) return <SemAcessoTimeMacuxi testId="email.sem-acesso" />;
  return <ConteudoEmailPlataforma abaInicial={abaInicial} statusSmtpInicial={statusSmtpInicial} />;
}

export function ConteudoEmailPlataforma({
  abaInicial = 'smtp',
  statusSmtpInicial = null,
}: PropsTelaEmailPlataforma) {
  const [aba, setAba] = useState<AbaEmailPlataforma>(abaInicial);

  useEffect(() => {
    setAba(abaInicial);
  }, [abaInicial]);

  return (
    <div data-testid="portal-email" className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title="E-mail" />

      <Abas
        idBase="plataforma-email"
        rotulo="Seções de E-mail"
        abas={ABAS_EMAIL_PLATAFORMA}
        valor={aba}
        onChange={setAba}
        testid="email.abas"
      />

      <PainelAba idBase="plataforma-email" id="contas" ativo={aba === 'contas'}>
        {aba === 'contas' && (
          <CartaoPainelCentral
            testId="email.painel.contas"
            titulo="Contas e caixas"
            descricao="Gerencie contas pessoais, caixas compartilhadas, ativações de usuários e assinaturas no painel central de e-mail corporativo."
            destinoPainel={`${URL_PAINEL_EMAIL_CENTRAL}?aba=contas`}
            exibirWebmail
          />
        )}
      </PainelAba>

      <PainelAba idBase="plataforma-email" id="dominio" ativo={aba === 'dominio'}>
        {aba === 'dominio' && (
          <CartaoPainelCentral
            testId="email.painel.dominio"
            titulo="Domínio e DNS"
            descricao="Configure o domínio raiz, subdomínios por empresa, credenciais e validação dos registros DNS no painel central de e-mail."
            destinoPainel={`${URL_PAINEL_EMAIL_CENTRAL}?aba=dominio`}
          />
        )}
      </PainelAba>

      <PainelAba idBase="plataforma-email" id="smtp" ativo={aba === 'smtp'}>
        {aba === 'smtp' && <TelaSmtp modo="plataforma" embutido statusInicial={statusSmtpInicial} />}
      </PainelAba>

      <PainelAba idBase="plataforma-email" id="entregas" ativo={aba === 'entregas'}>
        {aba === 'entregas' && (
          <CartaoPainelCentral
            testId="email.painel.entregas"
            titulo="Entregas"
            descricao="Acompanhe métricas de envio, entregas e rejeições dos últimos 30 dias no painel central de e-mail."
            destinoPainel={`${URL_PAINEL_EMAIL_CENTRAL}?aba=entregas`}
          />
        )}
      </PainelAba>
    </div>
  );
}

function CartaoPainelCentral({
  testId,
  titulo,
  descricao,
  destinoPainel,
  exibirWebmail = false,
}: {
  testId: string;
  titulo: string;
  descricao: string;
  destinoPainel: string;
  exibirWebmail?: boolean;
}) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-1 flex-col gap-5">
      <Panel title={titulo}>
        <p className="m-0 text-[14px] leading-relaxed text-ink-2">{descricao}</p>
      </Panel>

      <RodapeFixo testId={`${testId}.rodape`}>
        <Button
          type="button"
          variant="primary"
          data-testid={`${testId}.abrir-central`}
          onClick={() => {
            window.open(destinoPainel, '_blank', 'noopener,noreferrer');
          }}
        >
          Abrir no painel central
        </Button>
        {exibirWebmail && (
          <Button
            type="button"
            variant="secondary"
            data-testid={`${testId}.abrir-webmail`}
            onClick={() => {
              window.open(URL_WEBMAIL, '_blank', 'noopener,noreferrer');
            }}
          >
            Abrir Webmail
          </Button>
        )}
      </RodapeFixo>
    </div>
  );
}
