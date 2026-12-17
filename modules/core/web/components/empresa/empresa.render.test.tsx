import { describe, expect, it, vi } from 'vitest';
import { criarShell } from '@macuxi/platform-sdk';
import { moduloWeb } from '../../index';
import { novoQueryClient, renderizar } from '../tarefas/api-simulada';
import { EmpresaDadosPage, FormularioEmpresaDados } from './empresa-dados';
import { EmpresaLicencasPage } from './empresa-licencas';

vi.mock('@macuxi/platform-sdk/web', async (importar) => ({
  ...(await importar<typeof import('@macuxi/platform-sdk/web')>()),
  useSession: () => ({ user: { id: 'admin-a' } }),
}));

describe('T-0226: páginas de empresa do BKO', () => {
  const qc = novoQueryClient();
  qc.setQueryData(['core', 'empresa-dados', 'admin-a'], {
    cnpj: '11222333000181',
    razao_social: 'Empresa da sessão',
    nome_fantasia: 'Empresa A',
    email: `${'a'.repeat(170)}@exemplo.com`,
    codigo: 'AM001',
    fuso: 'America/Manaus',
  });
  qc.setQueryData(['core', 'empresa-logo', 'admin-a'], null);
  qc.setQueryData(['core', 'empresa-licencas', 'admin-a'], {
    plano: 'Exemplo',
    em_uso: 7,
    contratadas: 10,
    modulos: ['core', 'vendedor'],
  });
  qc.setQueryData(['core', 'licencas', 'admin-a'], {
    modulos: ['core', 'vendedor', 'promotor'],
    dependencias: {},
    tenant: { vendedor: true, promotor: false },
    perfis: { vendedor: ['vendedor'] },
    usuarios: [
      { id: '11111111-1111-4111-8111-111111111111', nome: 'Pessoa autorizada', email: 'pessoa@exemplo.com', perfil: 'vendedor', perfil_codigo: 'vendedor', removidos: [] },
    ],
  });
  qc.setQueryData(['core', 'empresa-dados', 'outra-conta'], { razao_social: 'Outra empresa' });

  it('o registro real publica as duas páginas apenas para quem tem a permissão', () => {
    const shell = criarShell('web', [moduloWeb]);
    for (const caminho of ['empresa/dados', 'empresa/licencas']) {
      expect(shell.montar({ perfil: 'admin', modulosAtivos: ['core'] }).pagina(caminho)).toBeTruthy();
      expect(shell.montar({ perfil: 'analista', modulosAtivos: ['core'] }).pagina(caminho)).toBeNull();
    }
  });

  it('abre na consulta da empresa ativa e preserva a permissão do cadastro', () => {
    const html = renderizar(<EmpresaDadosPage />, ['acesso.portal'], qc);
    expect(html).toContain('Dados cadastrais');
    expect(html).toContain('Empresa da sessão');
    expect(html).toContain('empresa-dados.acoes');
    expect(html).not.toContain('empresa-dados.formulario');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('Outra empresa');
    expect(renderizar(<EmpresaDadosPage />, [], qc)).toBe('');
  });

  const editor = (cliente: typeof qc, logoUrl: string | null = null) => renderizar(
    <FormularioEmpresaDados
      dados={cliente.getQueryData(['core', 'empresa-dados', 'admin-a'])!}
      logoUrl={logoUrl}
      logoErro={null}
      aoFechar={() => undefined}
      aoSalvarSucesso={() => undefined}
      aoTentarLogo={() => undefined}
    />,
    ['acesso.portal'],
    cliente,
  );

  it('popup com CNPJ em leitura, isento, regime, IBGE, CNAE, Receita e botões no rodapé', () => {
    const html = editor(qc);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Identificação');
    expect(html).toContain('Endereço');
    expect(html).toContain('Atividades (CNAE)');
    expect(html).toContain('Contato');
    expect(html).toContain('Dados da Receita');
    expect(html).toContain('data-testid="empresa-dados.formulario"');
    expect(html).toContain('value="Empresa da sessão"');
    expect(html).toContain('sm:col-span-6');
    expect(html).toContain('sm:col-span-4');
    expect(html).toContain('sm:col-span-2');
    expect(html).toContain('sm:col-span-7');
    expect(html).toContain('sm:col-span-3');
    // CNPJ em texto puro de leitura (<p>), sem input cinza desabilitado
    expect(html).toMatch(/<p[^>]*data-testid="empresa-dados\.campo-cnpj"[^>]*>11\.222\.333\/0001-81<\/p>/);
    expect(html).not.toMatch(/<input[^>]*data-testid="empresa-dados\.campo-cnpj"/);
    expect(html).toContain('tabular-nums');
    expect(html).not.toContain('font-mono');
    expect(html).toMatch(/<p[^>]*data-testid="empresa-dados\.campo-nome_fantasia"[^>]*>Empresa A<\/p>/);
    expect(html).not.toMatch(/<input[^>]*data-testid="empresa-dados\.campo-nome_fantasia"/);
    expect(html).toContain('data-testid="empresa-dados.campo-inscricao_estadual"');
    expect(html).toContain('data-testid="empresa-dados.campo-inscricao_estadual_isento"');
    expect(html).toContain('border-field bg-ground');
    expect(html).toContain('Isento');
    expect(html).toContain('data-testid="empresa-dados.campo-porte"');
    expect(html).toContain('>Porte<');
    expect(html).toContain('data-testid="empresa-dados.campo-regime_tributario"');
    expect(html).toContain('>Regime tributário<');
    expect(html).toContain('Simples Nacional');
    expect(html).toContain('Regime Normal');
    expect(html).not.toContain('Veio da Receita');
    expect(html).not.toContain('(opcional)');
    expect(html).not.toContain('text-[14px]');
    expect(html.match(/>\*</g)?.length).toBe(2);
    expect(html).toContain('MEI — Microempreendedor Individual');
    expect(html).toContain('Demais (Médio / Grande porte)');
    expect(html).toContain('data-testid="empresa-dados.campo-cep"');
    expect(html).toContain('data-testid="empresa-dados.buscar-cep"');
    expect(html).toContain('>Buscar CEP<');
    const inputNumero = html.match(/<input[^>]*data-testid="empresa-dados\.campo-numero"[^>]*>/)?.[0] ?? '';
    expect(inputNumero).toContain('required');
    expect(inputNumero).toContain('aria-required="true"');
    expect(inputNumero).toContain('maxLength="20"');
    expect(html).toMatch(/Número<span[^>]*>\*<\/span>/);
    expect(html).toContain('data-testid="empresa-dados.campo-municipio_ibge"');
    expect(html).toContain('Código IBGE');
    expect(html).toContain('data-testid="empresa-dados.campo-cnae_principal"');
    expect(html).toContain('data-testid="empresa-dados.campo-cnae_secundarios"');
    expect(html).toContain('data-testid="empresa-dados.receita-leitura"');
    expect(html).toContain('Situação');
    expect(html).toContain('Data da situação');
    expect(html).toContain('Abertura');
    expect(html).toContain('Natureza jurídica');
    expect(html).toContain('Última consulta');
    expect(html).toContain('data-rodape');
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="empresa-dados\.salvar"/);
    expect(html).toContain('data-testid="empresa-dados.receita"');
    expect(html).toContain('data-testid="empresa-dados.cancelar"');
    expect(html.indexOf('data-testid="empresa-dados.salvar"')).toBeLessThan(html.indexOf('data-testid="empresa-dados.receita"'));
    expect(html.indexOf('data-testid="empresa-dados.receita"')).toBeLessThan(html.indexOf('data-testid="empresa-dados.cancelar"'));
    expect(html).toContain('Atualizar pela Receita');
    expect(html).toContain('Editar dados cadastrais');
    expect(html).not.toContain('max-w-[440px]');
    expect(html).not.toContain('Sem logo cadastrada.');
    expect(html).not.toContain('Logo da empresa');
    expect(html).not.toContain('Outra empresa');

    const qcComLogo = novoQueryClient();
    qcComLogo.setQueryData(['core', 'empresa-dados', 'admin-a'], {
      razao_social: 'Empresa da sessão',
      nome_fantasia: 'Empresa A',
      inscricao_estadual: 'ISENTO',
      porte: 'EPP',
      regime_tributario: 'simples',
      situacao_cadastral: 'Ativa',
      data_abertura: '2018-01-15',
      codigo: 'AM001',
      fuso: 'America/Manaus',
    });
    qcComLogo.setQueryData(['core', 'empresa-logo', 'admin-a'], 'blob:logo-a');
    const comLogo = editor(qcComLogo, 'blob:logo-a');
    expect(comLogo).toContain('Logo da empresa');
    expect(comLogo).toContain('src="blob:logo-a"');
    expect(comLogo).toContain('lg:col-span-5');
    expect(comLogo).toContain('lg:col-span-4');
    expect(comLogo).toContain('lg:col-span-3');
    // IE igual a ISENTO inicia checkbox marcado e input desabilitado com placeholder '—' (sem repetir ISENTO duas vezes)
    const inputIe = comLogo.match(/<input[^>]*data-testid="empresa-dados\.campo-inscricao_estadual"[^>]*>/)?.[0] ?? '';
    expect(inputIe).toContain('placeholder="—"');
    expect(inputIe).toContain('disabled');
    expect(comLogo).not.toContain('value="ISENTO"');
    expect(comLogo).toMatch(/data-testid="empresa-dados\.campo-inscricao_estadual_isento"[^>]*checked/);
    expect(comLogo).toMatch(/<option[^>]*value="EPP"[^>]*selected/);
    expect(comLogo).toContain('15/01/2018');
    // Empresa sem CNPJ não exibe botão "Atualizar pela Receita"
    expect(comLogo).not.toContain('Atualizar pela Receita');
  });

  it('ver o plano não concede a gestão de módulos; exibe h1 Licenças, Tabela Padrão Modelo 1 única (desktop e mobile), selo só na exceção e modal com E-mail e rótulo do perfil', () => {
    const resumo = renderizar(<EmpresaLicencasPage />, ['acesso.portal'], qc);
    expect(resumo).toContain('<h1');
    expect(resumo).toContain('Licenças');
    expect(resumo).toContain('Plano Exemplo');
    expect(resumo).toContain('7 de 10');
    expect(resumo).toContain('data-testid="empresa-licencas.tabela"');
    expect(resumo).toContain('bg-accent');
    expect(resumo).toContain('text-[12px]');
    expect(resumo).toContain('<span class="text-ink-2">Regular</span>');
    expect(resumo).not.toContain('sm:hidden');
    expect(resumo).not.toContain('hidden sm:block');
    expect(resumo).not.toContain('acoes-mobile');
    expect(resumo).not.toContain('href="/apps"');
    expect(resumo).not.toContain('empresa-licencas.acoes.vendedor');
    expect(resumo).not.toContain('pb-[72px]');
    expect(resumo).not.toContain('data-testid="empresa-licencas.rodape"');

    const gestao = renderizar(<EmpresaLicencasPage />, ['acesso.portal', 'modulo.gerir_licencas'], qc);
    expect(gestao).toContain('1 usuário');
    expect(gestao).toContain('0 usuários');
    expect(gestao).toContain('Inativa');
    expect(gestao).toContain('empresa-licencas.acoes.vendedor');
    expect(gestao).toContain('Ações');
    expect(gestao).not.toContain('acoes-mobile');
    expect(gestao).not.toContain('pb-[72px]');
    expect(gestao).not.toContain('data-testid="empresa-licencas.rodape"');

    const modal = renderizar(
      <EmpresaLicencasPage moduloModalInicial="vendedor" />,
      ['acesso.portal', 'modulo.gerir_licencas'],
      qc,
    );
    expect(modal).toContain('Usuários ·');
    expect(modal).toContain('Pessoa autorizada');
    expect(modal).toContain('pessoa@exemplo.com');
    expect(modal).toContain('Vendedor');
  });

  it('Nova Tela de Licenças com assinatura PME: steppers em TODAS as 6 linhas, preços +15%, alerta de excedida, 4 KPIs horizontais e barra única no rodapé (zero Macuxi ERP, zero badge verde)', () => {
    const qcAssinatura = novoQueryClient();
    qcAssinatura.setQueryData(['core', 'empresa-licencas', 'admin-a'], {
      plano: 'PME',
      em_uso: 27,
      contratadas: 30,
      modulos: ['core', 'catalogo', 'vendedor', 'gestor', 'promotor', 'pesquisa', 'integracao'],
      assinatura: {
        tenant_id: '0a000000-0000-4000-8000-000000000001',
        plano: {
          id: '00830000-0000-4000-8000-000000000002',
          codigo: 'pme',
          nome: 'PME',
          ordem: 2,
          preco_mensal_centavos: 119700,
          licencas: { vendedor: 20, gestor: 2, bko: 3, promotor: 0 },
          modulos: ['core', 'catalogo', 'vendedor', 'gestor', 'integracao'],
          adicionais: [
            { adicional: 'promotor', preco_unitario_centavos: 8000, incluidos: 0 },
            { adicional: 'pesquisa', preco_unitario_centavos: 1000, incluidos: 0 },
            { adicional: 'treinamento', preco_unitario_centavos: 1000, incluidos: 0 },
          ],
          meses_gratis_anual: 2,
          dias_teste: 14,
          ativo: true,
        },
        ciclo: 'mensal',
        adicionais: [
          { adicional: 'promotor', quantidade: 2 },
          { adicional: 'pesquisa', quantidade: 3 },
        ],
        teste_ate: null,
        paga: true,
        licencas: [
          { item: 'vendedor', contratadas: 22, em_uso: 21 },
          { item: 'gestor', contratadas: 3, em_uso: 3 },
          { item: 'bko', contratadas: 3, em_uso: 2 },
          { item: 'promotor', contratadas: 2, em_uso: 1 },
          { item: 'pesquisa', contratadas: 3, em_uso: 4 },
          { item: 'treinamento', contratadas: 0, em_uso: 0 },
        ],
        valor: { mensal_centavos: 157274, por_ciclo_centavos: 157274, ciclo: 'mensal' },
        desde: '2026-11-15T12:00:00.000Z',
        atualizada_em: '2026-11-15T12:00:00.000Z',
      },
    });
    qcAssinatura.setQueryData(['core', 'licencas', 'admin-a'], {
      modulos: ['core', 'catalogo', 'vendedor', 'gestor', 'promotor', 'pesquisa', 'treinamento', 'integracao'],
      dependencias: {},
      tenant: { core: true, catalogo: true, vendedor: true, gestor: true, promotor: true, pesquisa: true, treinamento: false, integracao: true },
      perfis: { vendedor: ['vendedor', 'pesquisa'] },
      usuarios: [],
    });

    const html = renderizar(<EmpresaLicencasPage />, ['acesso.portal', 'modulo.gerir_licencas'], qcAssinatura);
    expect(html).toContain('data-testid="empresa-licencas.com-assinatura"');
    expect(html).toContain('Plano PME · R$ 1.197,00/mês');
    expect(html).toContain('Ciclo mensal · Anual com 2 meses grátis');
    // Bloco de exceção (Pesquisa: 4 em uso para 3 contratadas)
    expect(html).toContain('data-testid="empresa-licencas.excecoes"');
    expect(html).toContain('LICENCA_EXCEDIDA');
    expect(html).toContain('Ajuste necessário antes de salvar (1)');
    expect(html).toContain('Inative 1 usuário em Ações ▾ → Gerenciar usuários.');
    // Stepper − / + em TODAS as 6 linhas
    for (const item of ['vendedor', 'gestor', 'bko', 'promotor', 'pesquisa', 'treinamento']) {
      expect(html).toContain(`data-testid="empresa-licencas.menos-${item}"`);
      expect(html).toContain(`data-testid="empresa-licencas.mais-${item}"`);
      expect(html).toContain(`data-testid="empresa-licencas.contratadas-${item}"`);
    }
    // Preços unitários e subtotais exatos
    expect(html).toContain('No plano: 20 un · R$ 47,50/un');
    expect(html).toContain('R$ 54,63');
    expect(html).toContain('R$ 76,48');
    expect(html).toContain('R$ 43,70');
    expect(html).toContain('Incluso no plano');
    // 4 KPIs horizontais com totais exatos
    expect(html).toContain('data-testid="empresa-licencas.kpis"');
    expect(html).toContain('R$ 185,74/mês');
    expect(html).toContain('R$ 190,00/mês');
    expect(html).toContain('R$ 1.572,74/mês');
    // Situações sem badge verde em Regular
    expect(html).toContain('<span class="text-ink-2">Regular</span>');
    expect(html).toContain('No limite');
    expect(html).toContain('Excedida');
    expect(html).toContain('Inativa');
    expect(html).not.toContain('bg-success');
    // Barra única inferior
    expect(html).toContain('data-testid="empresa-licencas.salvar"');
    expect(html).toContain('Salvar alterações');
    expect(html).toContain('Trocar plano');
    expect(html).toContain('+ Adicionar módulo');
    // Independência de marca
    expect(html).not.toContain('Macuxi ERP');
  });

  it('Fase FDV-2B (super_admin): EmpresaDadosPage renderiza slots de plataforma (topo, marca editável e extras) sem depender de permissão BKO', () => {
    const qcSa = novoQueryClient();
    qcSa.setQueryData(['core', 'empresa-dados', 'tenant-sa-1'], {
      cnpj: '11222333000181',
      razao_social: 'Empresa Unificada SA',
      nome_fantasia: 'Unificada',
      codigo: 'AM777',
      fuso: 'America/Manaus',
    });

    const html = renderizar(
      <EmpresaDadosPage
        ehSuperAdmin
        chaveEmpresa="tenant-sa-1"
        slotPlataformaTopo={<div data-testid="slot-aviso-criada">Empresa criada com sucesso.</div>}
        slotPlataformaMarca={<div data-testid="slot-cartao-marca">Editor de logo da plataforma</div>}
        slotPlataformaExtras={<div data-testid="slot-cartao-admins">Administradores da empresa</div>}
      />,
      [],
      qcSa,
    );

    expect(html).toContain('Dados cadastrais');
    expect(html).toContain('Empresa Unificada SA');
    expect(html).toContain('data-testid="empresa-dados.plataforma-topo"');
    expect(html).toContain('data-testid="slot-aviso-criada"');
    expect(html).toContain('data-testid="empresa-dados.plataforma-marca"');
    expect(html).toContain('data-testid="slot-cartao-marca"');
    expect(html).not.toContain('empresa-dados.formulario');
    expect(html).toContain('empresa-dados.acoes');
    expect(html).not.toContain('Logo da empresa');
    expect(html).toContain('data-testid="empresa-dados.plataforma-extras"');
    expect(html).toContain('data-testid="slot-cartao-admins"');
  });

  it('Fase FDV-2B (super_admin): EmpresaLicencasPage suporta empresa legada sem assinatura, slotPlanoLegado, Escolher plano e edição de módulos sem plano', () => {
    const qcLegado = novoQueryClient();
    qcLegado.setQueryData(['core', 'empresa-licencas', 'tenant-legado'], {
      plano: null,
      em_uso: 3,
      contratadas: null,
      modulos: ['core', 'vendedor'],
      assinatura: null,
    });
    qcLegado.setQueryData(['core', 'licencas', 'tenant-legado'], {
      modulos: ['core', 'vendedor', 'promotor'],
      dependencias: {},
      tenant: { core: true, vendedor: true, promotor: false },
      perfis: { vendedor: ['vendedor'] },
      usuarios: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nome: 'Vendedor Legado',
          email: 'legado@exemplo.com',
          perfil: 'vendedor',
          perfil_codigo: 'vendedor',
          removidos: [],
        },
      ],
    });

    const html = renderizar(
      <EmpresaLicencasPage
        ehSuperAdmin
        chaveEmpresa="tenant-legado"
        slotPlanoLegado={<div data-testid="slot-legado-aviso">Empresa legada sem plano vinculado.</div>}
        aoEscolherPlano={() => {}}
      />,
      [],
      qcLegado,
    );

    expect(html).toContain('data-testid="empresa-licencas.sem-assinatura"');
    expect(html).toContain('data-testid="empresa-licencas.slot-plano-legado"');
    expect(html).toContain('data-testid="slot-legado-aviso"');
    expect(html).toContain('data-testid="empresa-licencas.linha-vendedor"');
    expect(html).toContain('data-testid="empresa-licencas.linha-promotor"');
    expect(html).toContain('data-testid="empresa-licencas.acoes.promotor"');
    expect(html).toContain('data-testid="empresa-licencas.rodape"');
    expect(html).toContain('data-testid="empresa-licencas.salvar"');
    expect(html).toContain('data-testid="empresa-licencas.escolher-plano"');
    expect(html).toContain('Escolher plano');
    expect(html).toContain('data-testid="empresa-licencas.adicionar-modulo"');
    expect(html).toContain('+ Adicionar módulo');
    expect(html).toContain('Sem alterações pendentes');
  });
});
