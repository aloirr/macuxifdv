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

  it('a ficha usa RodapeFixo, oculta Logo sem imagem e abre Editar tolerante a e-mail legado', () => {
    const html = renderizar(<EmpresaDadosPage />, ['acesso.portal'], qc);
    expect(html).toContain('Empresa da sessão');
    expect(html).toContain('data-testid="empresa-dados.rodape"');
    expect(html).toContain('Editar');
    expect(html).not.toContain('max-w-[440px]');
    expect(html).not.toContain('Sem logo cadastrada.');
    expect(html).not.toContain('Logo');
    expect(html).not.toContain('Outra empresa');
    expect(renderizar(<EmpresaDadosPage />, [], qc)).toBe('');

    const edicao = renderizar(<EmpresaDadosPage editarInicial />, ['acesso.portal'], qc);
    expect(edicao).toContain('Editar dados cadastrais');
    expect(edicao).toContain('Buscar na Receita');
    expect(edicao).toContain('h-[42px]');
    expect(edicao).not.toContain('Consulta completada pelo CEP.');
    expect(edicao.indexOf('Buscar na Receita')).toBeGreaterThan(edicao.indexOf('Inscrição estadual'));

    const qcComLogo = novoQueryClient();
    qcComLogo.setQueryData(['core', 'empresa-dados', 'admin-a'], {
      razao_social: 'Empresa da sessão',
      nome_fantasia: 'Empresa A',
      codigo: 'AM001',
      fuso: 'America/Manaus',
    });
    qcComLogo.setQueryData(['core', 'empresa-logo', 'admin-a'], 'blob:logo-a');
    expect(renderizar(<EmpresaDadosPage />, ['acesso.portal'], qcComLogo)).toContain('src="blob:logo-a"');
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
