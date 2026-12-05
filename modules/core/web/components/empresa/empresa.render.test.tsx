import { describe, expect, it, vi } from 'vitest';
import { criarShell } from '@macuxi/platform-sdk';
import { moduloWeb } from '../../index';
import { novoQueryClient, renderizar } from '../tarefas/api-simulada';
import { EmpresaDadosPage } from './empresa-dados';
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

  it('Simulação Enxuta v4: zero cartão aninhado, títulos fora do cartão, grade 12 col enxuta, IE+Isento com —, Porte sem selo Veio da Receita e sem (opcional)', () => {
    const html = renderizar(<EmpresaDadosPage />, ['acesso.portal'], qc);
    expect(html).toContain('Dados cadastrais');
    expect(html).toContain('Identificação');
    expect(html).toContain('Endereço');
    expect(html).toContain('Contato');
    expect(html).toContain('data-testid="empresa-dados.formulario"');
    expect(html).toContain('value="Empresa da sessão"');
    expect(html).toContain('sm:col-span-6');
    expect(html).toContain('sm:col-span-4');
    expect(html).toContain('sm:col-span-2');
    expect(html).toContain('sm:col-span-7');
    expect(html).toContain('sm:col-span-3');
    // CNPJ em texto leitura com tabular-nums, sem font-mono
    expect(html).toMatch(/data-testid="empresa-dados\.campo-cnpj"[^>]*disabled/);
    expect(html).toContain('tabular-nums');
    expect(html).not.toContain('font-mono');
    expect(html).toMatch(/data-testid="empresa-dados\.campo-nome_fantasia"[^>]*disabled/);
    expect(html).toContain('data-testid="empresa-dados.campo-inscricao_estadual"');
    expect(html).toContain('data-testid="empresa-dados.campo-inscricao_estadual_isento"');
    expect(html).toContain('Isento');
    expect(html).toContain('data-testid="empresa-dados.campo-porte"');
    expect(html).toContain('>Porte<');
    expect(html).not.toContain('Veio da Receita');
    expect(html).not.toContain('(opcional)');
    expect(html).toContain('MEI — Microempreendedor Individual');
    expect(html).toContain('Demais (Médio / Grande porte)');
    expect(html).toContain('data-testid="empresa-dados.campo-cep"');
    expect(html).toContain('data-testid="empresa-dados.buscar-cep"');
    expect(html).toContain('>Buscar CEP<');
    expect(html).toContain('data-testid="empresa-dados.rodape"');
    expect(html).toMatch(/data-testid="empresa-dados\.salvar"[^>]*disabled/);
    expect(html).toContain('data-testid="empresa-dados.receita"');
    expect(html).toContain('Atualizar pela Receita');
    expect(html).not.toContain('Editar dados cadastrais');
    expect(html).not.toContain('max-w-[440px]');
    expect(html).not.toContain('Sem logo cadastrada.');
    expect(html).not.toContain('Logo da empresa');
    expect(html).not.toContain('Outra empresa');
    expect(renderizar(<EmpresaDadosPage />, [], qc)).toBe('');

    const qcComLogo = novoQueryClient();
    qcComLogo.setQueryData(['core', 'empresa-dados', 'admin-a'], {
      razao_social: 'Empresa da sessão',
      nome_fantasia: 'Empresa A',
      inscricao_estadual: 'ISENTO',
      porte: 'EPP',
      codigo: 'AM001',
      fuso: 'America/Manaus',
    });
    qcComLogo.setQueryData(['core', 'empresa-logo', 'admin-a'], 'blob:logo-a');
    const comLogo = renderizar(<EmpresaDadosPage />, ['acesso.portal'], qcComLogo);
    expect(comLogo).toContain('Logo da empresa');
    expect(comLogo).toContain('src="blob:logo-a"');
    expect(comLogo).toContain('lg:col-span-8');
    expect(comLogo).toContain('lg:col-span-4');
    // IE igual a ISENTO inicia checkbox marcado e input desabilitado exibindo '—' (sem repetir ISENTO duas vezes)
    const inputIe = comLogo.match(/<input[^>]*data-testid="empresa-dados\.campo-inscricao_estadual"[^>]*>/)?.[0] ?? '';
    expect(inputIe).toContain('value="—"');
    expect(inputIe).toContain('disabled');
    expect(comLogo).not.toContain('value="ISENTO"');
    expect(comLogo).toMatch(/data-testid="empresa-dados\.campo-inscricao_estadual_isento"[^>]*checked/);
    expect(comLogo).toMatch(/<option[^>]*value="EPP"[^>]*selected/);
    // Empresa sem CNPJ não exibe botão "Atualizar pela Receita"
    expect(comLogo).not.toContain('Atualizar pela Receita');
  });

  it('ver o plano não concede a gestão de módulos; exibe h1 Licenças, selo só na exceção e modal com E-mail e rótulo do perfil', () => {
    const resumo = renderizar(<EmpresaLicencasPage />, ['acesso.portal'], qc);
    expect(resumo).toContain('<h1');
    expect(resumo).toContain('Licenças');
    expect(resumo).toContain('Plano Exemplo');
    expect(resumo).toContain('7 de 10');
    expect(resumo).toContain('Regular');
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
});
