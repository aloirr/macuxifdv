/**
 * Testes da tela reutilizável `E-mail (SMTP)` (`/config/smtp` e modo `setup`):
 * - Renderização 100% horizontal (4 KPIs em grade + formulário 12 colunas, MENOS É MAIS);
 * - Ordem dos botões no rodapé único (Regra F12, juntos sem vão gigante):
 *   `Salvar e ativar SMTP` (primário) · `Testar conexão e autenticação` · `Enviar e-mail de teste` · `Deixar pendente` (perigo);
 * - Preservação de senha mascarada quando `tem_senha=true` (placeholder `"Deixe vazio para manter a senha atual"` e omissão do campo no payload);
 * - Exigência de senha quando `tem_senha=false`;
 * - Separação entre `Testar conexão e autenticação` (dns/rede_porta/tls/autenticacao/ok + latência)
 *   e `Enviar e-mail de teste` (exige destinatário, diferencia `remetente_rejeitado`, `destinatario_rejeitado` e `"Mensagem aceita pelo servidor SMTP"`);
 * - Modo pendente sem bloquear o sistema;
 * - Zero vazamento de senha, zero presets não autorizados, zero cor literal e zero `<button>` fora do `<Button>` canônico;
 * - Menu `Plataforma › E-mail (SMTP)` exclusivo Master.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StatusSmtp } from '@macuxi/platform-sdk';

import {
  CAMINHO_SMTP,
  descreverDiagnosticoConexao,
  descreverDiagnosticoEnvio,
  FORMULARIO_SMTP_INICIAL,
  formularioSmtpDeStatus,
  montarConfigSmtpEntrada,
  montarEnviarTesteSmtpEntrada,
} from '@/lib/portal-smtp';
import {
  grupoDaPlataforma,
  ITEM_MENU_SMTP,
  itemAtivoDaPlataforma,
  menuDaSessao,
  trilhaDaPlataforma,
} from '@/lib/portal-plataforma';

const sessaoSim = vi.hoisted(() => ({ timeMacuxi: true as boolean | null }));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso</div>,
  };
});

const { PainelSmtp, TelaSmtp } = await import('@/components/portal/tela-smtp');

const STATUS_SMTP_ATIVO: StatusSmtp = {
  status: 'ativo',
  host: 'smtp.provedor.invalid',
  porta: 587,
  tls: 'starttls',
  usuario: 'postmaster@provedor.invalid',
  tem_senha: true,
  remetente: 'Macuxi <nao-responda@provedor.invalid>',
  escopo: 'produto',
  atualizado_em: '2026-12-08T02:10:00.000Z',
  ultimo_teste: {
    tipo: 'envio',
    ok: true,
    categoria: 'ok',
    mensagem: 'Mensagem aceita pelo servidor SMTP. A entrega final na caixa de entrada depende do provedor de destino.',
    em: '2026-12-08T02:10:00.000Z',
  },
};

const STATUS_SMTP_PENDENTE: StatusSmtp = {
  status: 'pendente',
  tem_senha: false,
  escopo: 'produto',
};

function renderizar(el: React.ReactElement): string {
  const qc = new QueryClient();
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);
}

beforeEach(() => {
  sessaoSim.timeMacuxi = true;
});

describe('Painel Servidor SMTP — layout MENOS É MAIS, Regra F12, campos obrigatórios e zero vazamento (T-0254)', () => {
  it('renderiza 2 KPIs horizontais enxutos, cartão Parâmetros de envio em 12 colunas e os 4 botões F12 juntos na ordem exata', () => {
    const html = renderizar(<PainelSmtp modo="plataforma" embutido status={STATUS_SMTP_ATIVO} />);

    // 2 KPIs horizontais enxutos (sem redundância com os campos do formulário)
    expect(html).toContain('data-testid="smtp.kpis"');
    expect(html).toContain('class="grid grid-cols-2 gap-3"');
    expect(html).not.toContain('sm:grid-cols-2');
    expect(html).toContain('Status do envio');
    expect(html).toContain('Último teste');
    expect(html).not.toContain('Servidor atual');
    expect(html).toContain('07/12 22h10');
    expect(html).toContain('Aceita pelo servidor SMTP');
    expect(html).toContain('Parâmetros de envio');

    // Formulário 12 colunas + campos obrigatórios com destaque e asterisco
    expect(html).toContain('data-testid="smtp.formulario"');
    expect(html).toContain('sm:grid-cols-12');
    expect(html).toContain('STARTTLS');
    expect(html).toContain('TLS implícito');
    expect(html).toContain('Somente este produto');
    expect(html).toContain('ERP e FDV');
    expect(html).toContain('text-danger');
    expect(html).toContain('bg-[#FFF8EB]');

    // Placeholder de preservação de senha quando tem_senha = true, sem vazar senha
    expect(html).toContain('Deixe vazio para manter a senha atual');
    expect(html).not.toContain('segredo');

    // Ordem estrita F12 no rodapé único (todos juntos, principal à esquerda e perigo à direita)
    const idxSalvar = html.indexOf('data-testid="smtp.btn.salvar"');
    const idxTestar = html.indexOf('data-testid="smtp.btn.testar-conexao"');
    const idxEnviar = html.indexOf('data-testid="smtp.btn.enviar-teste"');
    const idxPendente = html.indexOf('data-testid="smtp.btn.pendente"');
    expect(idxSalvar).toBeGreaterThan(-1);
    expect(idxTestar).toBeGreaterThan(idxSalvar);
    expect(idxEnviar).toBeGreaterThan(idxTestar);
    expect(idxPendente).toBeGreaterThan(idxEnviar);
    expect(html).toContain('>Salvar</button>');
    expect(html).toContain('>Testar conexão</button>');
    expect(html).toContain('>Enviar teste</button>');
    expect(html).toContain('>Deixar pendente</button>');
  });

  it('inicia sem presets não autorizados quando status é pendente (campos vazios, apenas placeholders)', () => {
    expect(FORMULARIO_SMTP_INICIAL.host).toBe('');
    expect(FORMULARIO_SMTP_INICIAL.porta).toBe('');
    expect(FORMULARIO_SMTP_INICIAL.usuario).toBe('');
    expect(FORMULARIO_SMTP_INICIAL.senha).toBe('');
    expect(FORMULARIO_SMTP_INICIAL.remetente).toBe('');
    expect(FORMULARIO_SMTP_INICIAL.destinatario).toBe('');

    const html = renderizar(<PainelSmtp modo="setup" status={STATUS_SMTP_PENDENTE} />);
    expect(html).toContain('Pendente');
    expect(html).toContain('Informe a senha SMTP');
    expect(html).toContain('placeholder="Ex.: smtp.provedor.com"');
    expect(html).toContain('placeholder="587 ou 465"');
  });

  it('preserva senha salva quando tem_senha=true e senha vazia; exige senha quando tem_senha=false', () => {
    const formEdit = formularioSmtpDeStatus(STATUS_SMTP_ATIVO);
    expect(formEdit.senha).toBe('');

    // Com tem_senha=true, omitir senha é válido e preserva o segredo na VM
    const okEdit = montarConfigSmtpEntrada(formEdit, { temSenha: true, exigirSenha: true });
    expect(okEdit.ok).toBe(true);
    if (okEdit.ok) {
      expect('senha' in okEdit.dados).toBe(false);
    }

    // Com tem_senha=false, senha vazia é bloqueada
    const semSenha = montarConfigSmtpEntrada(formEdit, { temSenha: false, exigirSenha: true });
    expect(semSenha.ok).toBe(false);
    if (!semSenha.ok) {
      expect(semSenha.erro).toContain('senha SMTP');
    }

    // Nova senha fornecida entra no payload sem expor fora dele
    const comSenha = montarConfigSmtpEntrada({ ...formEdit, senha: 'nova-senha-super-secreta' }, { temSenha: false, exigirSenha: true });
    expect(comSenha.ok).toBe(true);
    if (comSenha.ok) {
      expect(comSenha.dados.senha).toBe('nova-senha-super-secreta');
    }
  });

  it('separa Testar conexão de Enviar teste (exige destinatário preenchido)', () => {
    const formBase = formularioSmtpDeStatus(STATUS_SMTP_ATIVO);

    // Testar conexão NÃO exige destinatário
    const connOk = montarConfigSmtpEntrada(formBase, { temSenha: true, exigirSenha: false });
    expect(connOk.ok).toBe(true);

    // Enviar teste EXIGE destinatário
    const envioSemDest = montarEnviarTesteSmtpEntrada(formBase, { temSenha: true });
    expect(envioSemDest.ok).toBe(false);
    if (!envioSemDest.ok) {
      expect(envioSemDest.erro).toContain('Destinatário obrigatório');
    }

    // Com destinatário válido, passa
    const envioOk = montarEnviarTesteSmtpEntrada(
      { ...formBase, destinatario: 'destino@empresa.invalid' },
      { temSenha: true },
    );
    expect(envioOk.ok).toBe(true);
    if (envioOk.ok) {
      expect(envioOk.dados.destinatario).toBe('destino@empresa.invalid');
    }
  });

  it('diagnostica corretamente categorias de conexão (dns, rede_porta, tls, autenticacao, ok) e envio (remetente_rejeitado, destinatario_rejeitado, aceita_pelo_servidor)', () => {
    const okConn = descreverDiagnosticoConexao({
      ok: true,
      categoria: 'ok',
      mensagem: 'Autenticação STARTTLS concluída.',
      latencia_ms: 142,
    });
    expect(okConn.tom).toBe('ok');
    expect(okConn.titulo).toContain('142 ms');

    for (const [cat, esperado] of [
      ['dns', 'DNS'],
      ['rede_porta', 'porta'],
      ['tls', 'TLS'],
      ['autenticacao', 'autenticação'],
    ] as const) {
      const falha = descreverDiagnosticoConexao({
        ok: false,
        categoria: cat,
        mensagem: `Detalhe ${cat}`,
        latencia_ms: 88,
      });
      expect(falha.tom).toBe('erro');
      expect(falha.titulo).toContain(esperado);
      expect(falha.categoria).toBe(cat);
    }

    const remRej = descreverDiagnosticoEnvio({
      ok: false,
      categoria: 'remetente_rejeitado',
      mensagem: '550 Sender not verified',
      aceita_pelo_servidor: false,
      latencia_ms: 120,
    });
    expect(remRej.tom).toBe('erro');
    expect(remRej.titulo).toContain('Remetente');
    expect(remRej.categoria).toBe('remetente_rejeitado');

    const destRej = descreverDiagnosticoEnvio({
      ok: false,
      categoria: 'destinatario_rejeitado',
      mensagem: '550 User unknown',
      aceita_pelo_servidor: false,
      latencia_ms: 115,
    });
    expect(destRej.tom).toBe('erro');
    expect(destRej.titulo).toContain('Destinatário');
    expect(destRej.categoria).toBe('destinatario_rejeitado');

    const enviado = descreverDiagnosticoEnvio(
      {
        ok: true,
        categoria: 'ok',
        mensagem: '250 OK queued',
        aceita_pelo_servidor: true,
        latencia_ms: 210,
      },
      'teste@empresa.invalid',
    );
    expect(enviado.tom).toBe('ok');
    expect(enviado.titulo).toContain('Mensagem aceita pelo servidor SMTP');
    expect(enviado.detalhe).toContain('Mensagem aceita pelo servidor SMTP');
    expect(enviado.detalhe).toContain('depende do provedor de destino');

    const htmlDiag = renderizar(
      <PainelSmtp modo="plataforma" status={STATUS_SMTP_ATIVO} diagnosticoInicial={remRej} />,
    );
    expect(htmlDiag).toContain('data-categoria="remetente_rejeitado"');
    expect(htmlDiag).toContain('550 Sender not verified');
  });

  it('renderiza confirmação de modo pendente e bloqueia não-time Macuxi em modo plataforma', () => {
    const htmlPend = renderizar(
      <PainelSmtp modo="plataforma" status={STATUS_SMTP_ATIVO} confirmarPendenteInicial />,
    );
    expect(htmlPend).toContain('data-testid="smtp.confirmacao-pendente"');
    expect(htmlPend).toContain('Confirmar deixar pendente');

    sessaoSim.timeMacuxi = false;
    const htmlSemAcesso = renderizar(<TelaSmtp modo="plataforma" />);
    expect(htmlSemAcesso).toContain('data-testid="smtp.sem-acesso"');
  });

  it('integra E-mail unificado no menu Plataforma exclusivamente para o Master e gera trilha correta inclusive para rota legada /config/smtp', () => {
    const naoMaster = menuDaSessao(true, false).find((g) => g.id === 'plataforma')?.itens.map((i) => i.rotulo) ?? [];
    expect(naoMaster).not.toContain('E-mail');
    expect(naoMaster).not.toContain('E-mail (SMTP)');

    const master = menuDaSessao(true, true).find((g) => g.id === 'plataforma');
    expect(master?.itens).toContainEqual(ITEM_MENU_SMTP);
    expect(master?.itens.map((i) => i.rotulo)).not.toContain('E-mail (SMTP)');
    expect(itemAtivoDaPlataforma(CAMINHO_SMTP)).toBe('/config/email');
    expect(itemAtivoDaPlataforma('/config/email')).toBe('/config/email');
    expect(grupoDaPlataforma(CAMINHO_SMTP)).toBe('plataforma');
    expect(trilhaDaPlataforma(CAMINHO_SMTP, '/config/email')).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'E-mail' },
    ]);
  });

  it('cumpre regras de design-de-marca: zero cor literal e zero <button> fora do <Button> canônico', () => {
    const fonte = readFileSync(join(__dirname, 'tela-smtp.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toMatch(/<button\b/);
    expect(fonte).toContain('<RodapeFixo');
  });
});
